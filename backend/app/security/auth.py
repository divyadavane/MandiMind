"""Firebase JWT, App Check verification, and per-user sliding-window rate limiter."""

from __future__ import annotations

import logging
import time
from collections import defaultdict, deque
from dataclasses import dataclass
from typing import Deque, Dict, Optional

from fastapi import Depends, Header, HTTPException, Request, status

from app.config import Settings, get_settings

logger = logging.getLogger(__name__)

_firebase_initialized = False


def _ensure_firebase(settings: Settings) -> bool:
    global _firebase_initialized
    if _firebase_initialized:
        return True
    if not settings.firebase_project_id and not settings.gcp_project_id:
        return False
    try:
        import firebase_admin
        from firebase_admin import credentials

        if not firebase_admin._apps:
            firebase_admin.initialize_app(
                options={"projectId": settings.firebase_project_id or settings.gcp_project_id}
            )
        _firebase_initialized = True
        return True
    except Exception as exc:
        logger.warning("Firebase Admin initialization skipped: %s", exc)
        return False


@dataclass
class AuthenticatedUser:
    uid: str
    email: Optional[str] = None
    app_check_verified: bool = False
    is_anonymous_demo: bool = False


class SlidingWindowRateLimiter:
    """In-memory per-user sliding-window rate limiter (60s window)."""

    def __init__(self, max_requests_per_minute: int = 30) -> None:
        self.max_requests = max(1, max_requests_per_minute)
        self._buckets: Dict[str, Deque[float]] = defaultdict(deque)

    def check(self, key: str) -> None:
        now = time.monotonic()
        cutoff = now - 60.0
        bucket = self._buckets[key]
        while bucket and bucket[0] < cutoff:
            bucket.popleft()
        if len(bucket) >= self.max_requests:
            retry_after = max(1, int(60 - (now - bucket[0])))
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Rate limit exceeded. Please wait before retrying.",
                headers={"Retry-After": str(retry_after)},
            )
        bucket.append(now)


_rate_limiter: Optional[SlidingWindowRateLimiter] = None


def get_rate_limiter(settings: Settings = Depends(get_settings)) -> SlidingWindowRateLimiter:
    global _rate_limiter
    if _rate_limiter is None or _rate_limiter.max_requests != settings.rate_limit_per_minute:
        _rate_limiter = SlidingWindowRateLimiter(settings.rate_limit_per_minute)
    return _rate_limiter


async def verify_request_auth(
    request: Request,
    authorization: Optional[str] = Header(default=None),
    x_firebase_appcheck: Optional[str] = Header(default=None, alias="X-Firebase-AppCheck"),
    settings: Settings = Depends(get_settings),
    limiter: SlidingWindowRateLimiter = Depends(get_rate_limiter),
) -> AuthenticatedUser:
    """Verify Firebase Bearer JWT and optional X-Firebase-AppCheck, then enforce rate limit."""
    forwarded_for = (request.headers.get("x-forwarded-for") or "").split(",")[0].strip()
    client_host = forwarded_for or (request.client.host if request.client else "local")
    uid = f"anon:{client_host}"
    email: Optional[str] = None
    app_check_ok = False
    is_demo = True

    if authorization and authorization.lower().startswith("bearer "):
        token = authorization[7:].strip()
        if token and token not in ("demo-token", "dev-token"):
            project_id = (settings.firebase_project_id or settings.gcp_project_id or "").strip()
            verified_claims = None
            last_err: Optional[Exception] = None

            # Primary: verify Firebase JWT signature against Google's public certs (works on Render without GCP ADC)
            if project_id:
                try:
                    from google.auth.transport import requests as google_requests
                    from google.oauth2 import id_token as google_id_token

                    verified_claims = google_id_token.verify_firebase_token(
                        token,
                        google_requests.Request(),
                        audience=project_id,
                    )
                except Exception as exc:
                    last_err = exc

            # Secondary: Firebase Admin SDK verification when initialized
            if verified_claims is None and _ensure_firebase(settings):
                try:
                    from firebase_admin import auth as fb_auth

                    verified_claims = fb_auth.verify_id_token(token)
                except Exception as exc:
                    last_err = exc

            if isinstance(verified_claims, dict) and (
                verified_claims.get("uid") or verified_claims.get("user_id") or verified_claims.get("sub")
            ):
                uid = str(
                    verified_claims.get("uid")
                    or verified_claims.get("user_id")
                    or verified_claims.get("sub")
                )
                email = verified_claims.get("email")
                is_demo = False
            elif settings.auth_required:
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail=f"Invalid Firebase ID token: {last_err}",
                )
        elif settings.auth_required:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Valid Firebase Bearer token required.",
            )
    elif settings.auth_required:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing Authorization: Bearer <token> header.",
        )

    if settings.firebase_app_check_enforce:
        if not x_firebase_appcheck:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Missing X-Firebase-AppCheck header.",
            )
        if _ensure_firebase(settings):
            try:
                from firebase_admin import app_check

                app_check.verify_token(x_firebase_appcheck)
                app_check_ok = True
            except Exception as exc:
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail=f"Invalid App Check token: {exc}",
                ) from exc

    limiter.check(uid)
    return AuthenticatedUser(
        uid=uid,
        email=email,
        app_check_verified=app_check_ok,
        is_anonymous_demo=is_demo,
    )
