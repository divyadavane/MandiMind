"""MandiMind v2.0 FastAPI application: REST routes, SSE trace stream, HITL approvals, and security."""

from __future__ import annotations

import asyncio
import hmac
import json
import logging
import os
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Optional
from uuid import uuid4

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Request, UploadFile, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel, Field
from sse_starlette.sse import EventSourceResponse

from app.agents.pipeline import run_adk_pipeline
from app.config import Settings, get_settings
from app.models.contracts import (
    ApprovalActionRequest,
    ApprovalActionResponse,
    CropType,
    DamageWeatherHistoryRequest,
    DamageWeatherHistoryResponse,
    FarmWatchDeleteResponse,
    FarmWatchInboxMessage,
    FarmWatchRunLog,
    FarmWatchSettings,
    FarmWatchSettingsRequest,
    FarmWatchStateResponse,
    FeedbackCreateRequest,
    RecoveryApprovalRequest,
    RecoveryCase,
    RecoveryCaseCreateRequest,
    RecoveryCaseListResponse,
    RecoveryCaseRunResponse,
    RecoveryFollowupRequest,
    RecoveryCheckRecord,
    FeedbackDeleteResponse,
    FeedbackResponse,
    Language,
    ProgressCompareRequest,
    ProgressCompareResponse,
    ResultLocalizeRequest,
    ResultLocalizeResponse,
    SessionCreateRequest,
    SessionCreateResponse,
    UploadSignRequest,
    UploadSignResponse,
    utc_now_iso,
)
from app.services.weather_history import fetch_damage_weather_history
from app.security.auth import AuthenticatedUser, verify_request_auth
from app.services.guardrails import after_model_callback, check_prompt_injection
from app.services.media import (
    build_marathi_summary_script,
    check_image_quality,
    sign_upload_url,
    synthesize_edge_tts_bytes,
    transcribe_and_translate_audio,
    transcribe_marathi_audio,
)
from app.services.session_store import SessionStore, get_session_store
from app.services.farm_watch_store import FarmWatchStore, get_farm_watch_store

settings = get_settings()
_main_logger = logging.getLogger(__name__)


def should_start_local_farm_watch_scheduler(cfg: Optional[Settings] = None) -> bool:
    """Use Cloud Scheduler on Cloud Run (K_SERVICE set) and the in-process timer ONLY locally."""
    active_cfg = cfg or get_settings()
    if os.getenv("K_SERVICE"):
        return False
    if os.getenv("PYTEST_CURRENT_TEST"):
        return False
    return active_cfg.farm_watch_interval_seconds > 0


async def _local_farm_watch_loop(interval_seconds: int) -> None:
    from app.agents.farm_watch import run_farm_watch_for_all_opted_in

    while True:
        try:
            await asyncio.sleep(interval_seconds)
            await run_farm_watch_for_all_opted_in(triggered_by="scheduled")
        except asyncio.CancelledError:
            break
        except Exception as exc:
            _main_logger.warning("Local Farm Watch timer error: %s", type(exc).__name__)


@asynccontextmanager
async def _app_lifespan(_app: FastAPI):
    scheduler_task: Optional[asyncio.Task] = None
    if should_start_local_farm_watch_scheduler(settings):
        scheduler_task = asyncio.create_task(
            _local_farm_watch_loop(settings.farm_watch_interval_seconds)
        )
    try:
        yield
    finally:
        if scheduler_task:
            scheduler_task.cancel()
            try:
                await scheduler_task
            except asyncio.CancelledError:
                pass


app = FastAPI(
    title=settings.app_name,
    version="2.0.0",
    docs_url="/docs",
    redoc_url="/redoc",
    lifespan=_app_lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    # Allow inline PDF iframe preview from configured frontend origins (fixes blank PDF preview)
    if request.url.path.startswith("/v1/media/pdf/"):
        origins = " ".join(settings.cors_origins)
        response.headers["Content-Security-Policy"] = f"frame-ancestors 'self' {origins}"
    else:
        response.headers["X-Frame-Options"] = "SAMEORIGIN"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    return response


class VoiceTtsRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=1200)
    language: Language = "mr"


@app.get("/v1/voice/tts")
async def voice_tts_get(text: str, language: Language = "mr") -> Response:
    """Stream natural Marathi/Hindi/English MP3 audio via Edge Neural TTS (browser-gesture safe)."""
    clean = text.strip()
    if not clean:
        raise HTTPException(status_code=400, detail="Text is required")
    try:
        mp3_bytes = await synthesize_edge_tts_bytes(clean[:1200], language=language)
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Voice synthesis unavailable: {type(exc).__name__}")
    if not mp3_bytes:
        raise HTTPException(status_code=503, detail="Empty audio output")
    return Response(
        content=mp3_bytes,
        media_type="audio/mpeg",
        headers={"Cache-Control": "public, max-age=3600"},
    )


@app.post("/v1/voice/tts")
async def voice_tts(body: VoiceTtsRequest) -> Response:
    """Generate natural Marathi/Hindi/English MP3 audio via Edge Neural TTS."""
    try:
        mp3_bytes = await synthesize_edge_tts_bytes(body.text, language=body.language)
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Voice synthesis unavailable: {type(exc).__name__}")
    if not mp3_bytes:
        raise HTTPException(status_code=503, detail="Empty audio output")
    return Response(content=mp3_bytes, media_type="audio/mpeg")


@app.post("/v1/voice/transcribe")
async def voice_transcribe(
    audio: UploadFile = File(...),
    language: Optional[str] = Form(default=None),
    translate: bool = Form(default=True),
    cfg: Settings = Depends(get_settings),
) -> Dict[str, Any]:
    """Transcribe (and optionally translate to English) recorded voice audio with local Whisper."""
    audio_bytes = await audio.read(10 * 1024 * 1024 + 1)
    await audio.close()
    if not audio_bytes:
        raise HTTPException(status_code=400, detail="Audio file is empty.")
    if len(audio_bytes) > 10 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="Audio file exceeds 10 MB limit.")

    result = await transcribe_and_translate_audio(
        audio_bytes=audio_bytes,
        language_hint=language,
        include_english_translation=translate,
        settings=cfg,
    )
    return result


@app.get("/health")
async def health() -> Dict[str, Any]:
    return {
        "status": "ok",
        "service": "mandimind-backend",
        "version": "2.0.0",
        "timestamp": utc_now_iso(),
    }


@app.post("/v1/uploads/sign", response_model=UploadSignResponse)
async def sign_upload(
    body: UploadSignRequest,
    _user: AuthenticatedUser = Depends(verify_request_auth),
    cfg: Settings = Depends(get_settings),
) -> UploadSignResponse:
    if body.kind == "photo" and not body.photo_consented:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Photo consent is required before uploading a photo.",
        )
    if body.kind == "audio" and not body.voice_consented:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Voice consent is required before uploading a voice recording.",
        )
    object_key, upload_url, gcs_uri, headers, expires_at = sign_upload_url(
        kind=body.kind,
        content_type=body.content_type,
        filename=body.filename,
        settings=cfg,
    )
    return UploadSignResponse(
        object_key=object_key,
        upload_url=upload_url,
        gcs_uri=gcs_uri,
        headers=headers,
        expires_at=expires_at,
    )


@app.put("/v1/uploads/local/{object_key:path}")
async def local_upload_put(
    object_key: str,
    request: Request,
    cfg: Settings = Depends(get_settings),
) -> Dict[str, Any]:
    data = await request.body()
    target = Path(cfg.local_data_dir) / object_key
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(data)
    return {"ok": True, "object_key": object_key, "bytes": len(data)}


@app.get("/v1/media/pdf/{filename}")
async def get_local_pdf(filename: str, cfg: Settings = Depends(get_settings)):
    target = Path(cfg.local_data_dir) / "pdfs" / filename
    if not target.exists():
        raise HTTPException(status_code=404, detail="PDF not found")
    # Serve inline (without attachment filename) so browser <iframe> renders the PDF cleanly
    return FileResponse(
        path=target,
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="{filename}"'},
    )


@app.get("/v1/media/tts/{filename}")
async def get_local_tts(filename: str, cfg: Settings = Depends(get_settings)):
    target = Path(cfg.local_data_dir) / "tts" / filename
    if not target.exists():
        raise HTTPException(status_code=404, detail="Audio not found")
    return FileResponse(path=target, media_type="audio/mpeg", filename=filename)


@app.post("/v1/sessions", response_model=SessionCreateResponse)
async def create_session(
    body: SessionCreateRequest,
    user: AuthenticatedUser = Depends(verify_request_auth),
    store: SessionStore = Depends(get_session_store),
    cfg: Settings = Depends(get_settings),
) -> SessionCreateResponse:
    has_photo = bool(body.photo_object_key or body.photo_base64 or body.simulate_blurry_photo)
    has_voice = bool(body.audio_object_key or (body.voice_text and body.voice_text.strip()))

    if has_photo and not body.photo_consented:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Photo consent is required to analyze a leaf photo.",
        )
    if has_voice and not body.voice_consented:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Voice consent is required to submit a voice question.",
        )
    # Require a leaf photo unless this is a prompt-injection guardrail check
    if not has_photo and check_prompt_injection(body.voice_text).allowed:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A leaf photo is required before starting a check.",
        )

    session_id = f"sess-{uuid4().hex[:12]}"
    rec = store.create_session(
        session_id=session_id,
        uid=user.uid,
        crop=body.crop,
        quantity_quintals=body.quantity_quintals,
        language=body.language,
    )
    asyncio.create_task(run_adk_pipeline(rec, body, store=store, settings=cfg))
    return SessionCreateResponse(
        session_id=session_id,
        status="running",
        stream_url=f"/v1/sessions/{session_id}/events",
    )


@app.get("/v1/sessions/{session_id}/events")
async def stream_session_events(
    session_id: str,
    request: Request,
    last_event_id: Optional[str] = Header(default=None, alias="Last-Event-ID"),
    _user: AuthenticatedUser = Depends(verify_request_auth),
    store: SessionStore = Depends(get_session_store),
) -> EventSourceResponse:
    rec = store.get_session(session_id)
    if not rec:
        raise HTTPException(status_code=404, detail="Session not found")

    after_seq = 0
    if last_event_id:
        try:
            after_seq = int(last_event_id)
        except ValueError:
            after_seq = 0

    queue: asyncio.Queue = asyncio.Queue()
    rec.subscribers.append(queue)

    async def event_generator():
        try:
            # Replay missed events after Last-Event-ID
            for evt in list(rec.events):
                if evt.seq > after_seq:
                    yield {
                        "id": str(evt.seq),
                        "event": evt.type,
                        "data": evt.model_dump_json(),
                    }
            if rec.done:
                return

            while True:
                if await request.is_disconnected():
                    break
                evt = await queue.get()
                if evt is None:
                    break
                if evt.seq > after_seq:
                    yield {
                        "id": str(evt.seq),
                        "event": evt.type,
                        "data": evt.model_dump_json(),
                    }
        finally:
            if queue in rec.subscribers:
                rec.subscribers.remove(queue)

    return EventSourceResponse(event_generator())


@app.post("/v1/approvals/{approval_id}", response_model=ApprovalActionResponse)
async def decide_approval(
    approval_id: str,
    body: ApprovalActionRequest,
    idempotency_key: Optional[str] = Header(default=None, alias="Idempotency-Key"),
    user: AuthenticatedUser = Depends(verify_request_auth),
    store: SessionStore = Depends(get_session_store),
) -> ApprovalActionResponse:
    if not idempotency_key or not idempotency_key.strip():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Missing Idempotency-Key header.",
        )

    cache_key = f"{approval_id}:{idempotency_key.strip()}"
    if cache_key in store.idempotency_cache:
        cached = store.idempotency_cache[cache_key]
        return ApprovalActionResponse(**{**cached, "idempotent_replay": True})

    approval = store.approvals.get(approval_id)
    if not approval:
        raise HTTPException(status_code=404, detail="Approval request not found")

    if datetime.now(timezone.utc) > approval.expires_at:
        approval.status = "expired"
        raise HTTPException(
            status_code=status.HTTP_410_GONE,
            detail="Approval window (15 minutes) has expired.",
        )

    if body.pdf_sha256 != approval.pdf_sha256:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="pdf_sha256 mismatch: document integrity check failed.",
        )

    if approval.status != "pending":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Approval already finalized with status '{approval.status}'.",
        )

    next_status = (
        "edited_approved"
        if body.action == "edit"
        else ("approved" if body.action == "approve" else "rejected")
    )
    approval.status = next_status
    approval.decision_payload = body.model_dump()

    audit_id = store.write_immutable_audit_log(
        {
            "approval_id": approval.approval_id,
            "session_id": approval.session_id,
            "actor_uid": user.uid,
            "action": body.action,
            "status": next_status,
            "pdf_sha256": approval.pdf_sha256,
            "idempotency_key": idempotency_key.strip(),
            "edited_fields": body.edited_fields,
            "reason": body.reason,
        }
    )
    approval.audit_id = audit_id
    approval.decision_event.set()

    resp_payload = {
        "approval_id": approval.approval_id,
        "session_id": approval.session_id,
        "status": next_status,
        "audit_id": audit_id,
        "pdf_sha256": approval.pdf_sha256,
        "resumed_at": utc_now_iso(),
        "idempotent_replay": False,
    }
    store.idempotency_cache[cache_key] = resp_payload
    return ApprovalActionResponse(**resp_payload)


@app.post("/v1/feedback", response_model=FeedbackResponse)
async def create_feedback(
    body: FeedbackCreateRequest,
    user: AuthenticatedUser = Depends(verify_request_auth),
    store: SessionStore = Depends(get_session_store),
) -> FeedbackResponse:
    """Store non-PII 'Was this helpful?' feedback scoped to the authenticated user."""
    if not body.helpful and body.reason is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Please select a reason when marking a result as not helpful.",
        )
    try:
        record, storage = store.save_feedback(
            uid=user.uid,
            session_id=body.session_id,
            crop=body.crop,
            helpful=body.helpful,
            reason=body.reason,
            comment=body.comment,
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Could not save feedback right now: {exc}",
        ) from exc

    return FeedbackResponse(
        feedback_id=str(record["feedback_id"]),
        session_id=str(record["session_id"]),
        crop=body.crop,
        helpful=body.helpful,
        reason=body.reason,
        saved_at=str(record["saved_at"]),
        storage=storage,  # type: ignore[arg-type]
    )


@app.delete("/v1/feedback/me", response_model=FeedbackDeleteResponse)
async def delete_own_feedback(
    user: AuthenticatedUser = Depends(verify_request_auth),
    store: SessionStore = Depends(get_session_store),
    cfg: Settings = Depends(get_settings),
) -> FeedbackDeleteResponse:
    """Allow an authenticated user to delete ONLY their own feedback records."""
    if (cfg.auth_required or store._is_cloud_run()) and user.is_anonymous_demo:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Verified sign-in is required to delete your feedback.",
        )
    try:
        deleted_count, storage = store.delete_user_feedback(user.uid)
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Could not delete feedback right now: {exc}",
        ) from exc
    return FeedbackDeleteResponse(
        deleted_count=deleted_count,
        storage=storage,  # type: ignore[arg-type]
    )


@app.post("/v1/weather/damage-history", response_model=DamageWeatherHistoryResponse)
async def damage_weather_history(
    body: DamageWeatherHistoryRequest,
    _user: AuthenticatedUser = Depends(verify_request_auth),
    cfg: Settings = Depends(get_settings),
) -> DamageWeatherHistoryResponse:
    """Fetch real Google Weather hourly history (<= 24h) as supporting info for weather damage reports."""
    result = await fetch_damage_weather_history(
        incident_datetime=body.incident_datetime,
        location_consented=body.location_consented,
        lat=body.lat,
        lon=body.lon,
        village=body.village,
        district=body.district,
        settings=cfg,
    )
    return DamageWeatherHistoryResponse(**result)


@app.post("/v1/results/localize", response_model=ResultLocalizeResponse)
async def localize_result(
    body: ResultLocalizeRequest,
    cfg: Settings = Depends(get_settings),
) -> ResultLocalizeResponse:
    """Translate an existing diagnosis & care steps into mr/hi/en without re-uploading a photo.

    Preserves the exact diagnosis and numbers; never invents pesticides or confidence percentages.
    """
    lang_name = "Hindi" if body.target_language == "hi" else ("English" if body.target_language == "en" else "Marathi")
    disease_out = body.disease_text
    steps_out = list(body.care_steps_text)
    kvk_out = body.kvk_advice_text

    if cfg.effective_gemini_key:
        try:
            import json as _json
            from google import genai
            from google.genai import types

            client = genai.Client(api_key=cfg.effective_gemini_key)
            prompt = (
                f"Translate the following agricultural diagnosis and non-chemical care steps into natural {lang_name} ({body.target_language}). "
                "Keep the exact same diagnosis meaning and numbers. Do not add any pesticide names, doses, or confidence percentages. "
                "Return strict JSON with keys: disease_text (string), care_steps_text (list of strings), kvk_advice_text (string).\n"
                f"Input JSON: {_json.dumps({'disease_text': body.disease_text, 'care_steps_text': body.care_steps_text, 'kvk_advice_text': body.kvk_advice_text}, ensure_ascii=False)}"
            )
            resp = await asyncio.wait_for(
                asyncio.to_thread(
                    client.models.generate_content,
                    model=cfg.gemini_model,
                    contents=[prompt],
                    config=types.GenerateContentConfig(response_mime_type="application/json"),
                ),
                timeout=min(cfg.gemini_timeout_seconds, 15.0),
            )
            parsed = _json.loads(resp.text or "{}")
            if isinstance(parsed, dict) and parsed.get("disease_text"):
                disease_out = str(parsed["disease_text"])
                if isinstance(parsed.get("care_steps_text"), list) and parsed["care_steps_text"]:
                    steps_out = [str(s) for s in parsed["care_steps_text"] if s]
                if parsed.get("kvk_advice_text") is not None:
                    kvk_out = str(parsed.get("kvk_advice_text") or "")
        except Exception as exc:
            logger.warning("On-demand result localization failed: %s", type(exc).__name__)

    summary_out = build_marathi_summary_script(
        crop=body.crop,
        disease_text=disease_out,
        confidence=0,
        top_mandi_name=body.top_mandi_name or "Nashik",
        net_profit=body.net_profit,
        kvk_escalation=body.kvk_escalation,
        language=body.target_language,
    )
    return ResultLocalizeResponse(
        language=body.target_language,
        disease_text=disease_out,
        care_steps_text=steps_out,
        kvk_advice_text=kvk_out,
        audio_summary_text=summary_out,
    )


@app.post("/v1/progress/compare", response_model=ProgressCompareResponse)
async def compare_progress_endpoint(
    body: ProgressCompareRequest,
    _user: AuthenticatedUser = Depends(verify_request_auth),
    cfg: Settings = Depends(get_settings),
) -> ProgressCompareResponse:
    """Compare an earlier leaf photo with a newer photo of the same crop."""
    from app.agents.progress import (
        ProgressAiUnavailableError,
        ProgressValidationError,
        compare_crop_progress,
    )

    if not body.photo_consented:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Photo consent is required to compare leaf photos.",
        )

    try:
        return await compare_crop_progress(
            crop=body.crop,
            language=body.language,
            old_photo_base64=body.old_photo_base64,
            new_photo_base64=body.new_photo_base64,
            old_date=body.old_date,
            new_date=body.new_date,
            previous_disease=body.previous_disease,
            settings=cfg,
        )
    except ProgressValidationError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    except ProgressAiUnavailableError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


def _require_verified_farm_watch_user(
    user: AuthenticatedUser,
    cfg: Settings,
    fw_store: FarmWatchStore,
) -> str:
    """Always take user ID ONLY from verified sign-in, never from the request."""
    if (cfg.auth_required or fw_store._is_cloud_run()) and user.is_anonymous_demo:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Verified farmer sign-in is required for Farm Watch.",
        )
    return user.uid


def _build_farm_watch_state(uid: str, fw_store: FarmWatchStore) -> FarmWatchStateResponse:
    from app.agents.farm_watch import RAIN_WARNING_RULE_TEXT

    doc = fw_store.get_user_doc(uid)
    return FarmWatchStateResponse(
        settings=FarmWatchSettings(**(doc.get("settings") or {})),
        inbox=[FarmWatchInboxMessage(**m) for m in doc.get("inbox", [])],
        run_logs=[FarmWatchRunLog(**r) for r in doc.get("run_logs", [])],
        has_demo_followup=len(doc.get("demo_followups", [])) > 0,
        rain_warning_rule=RAIN_WARNING_RULE_TEXT,
        scheduler_mode="cloud_scheduler" if fw_store._is_cloud_run() else "local_timer",
    )


@app.get("/v1/farm-watch/state", response_model=FarmWatchStateResponse)
async def get_farm_watch_state(
    user: AuthenticatedUser = Depends(verify_request_auth),
    fw_store: FarmWatchStore = Depends(get_farm_watch_store),
    cfg: Settings = Depends(get_settings),
) -> FarmWatchStateResponse:
    uid = _require_verified_farm_watch_user(user, cfg, fw_store)
    try:
        return _build_farm_watch_state(uid, fw_store)
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.put("/v1/farm-watch/settings", response_model=FarmWatchStateResponse)
async def update_farm_watch_settings(
    body: FarmWatchSettingsRequest,
    user: AuthenticatedUser = Depends(verify_request_auth),
    fw_store: FarmWatchStore = Depends(get_farm_watch_store),
    cfg: Settings = Depends(get_settings),
) -> FarmWatchStateResponse:
    uid = _require_verified_farm_watch_user(user, cfg, fw_store)
    try:
        existing_doc = fw_store.get_user_doc(uid)
        existing_settings = FarmWatchSettings(**(existing_doc.get("settings") or {}))
        new_settings = FarmWatchSettings(
            enabled=body.enabled,
            language=body.language,
            crop=body.crop,
            village=body.village.strip(),
            district=body.district.strip(),
            location_consented=body.location_consented,
            lat=body.lat if body.location_consented else None,
            lon=body.lon if body.location_consented else None,
            price_alerts=body.price_alerts if body.price_alerts is not None else existing_settings.price_alerts,
        )
        fw_store.save_settings(uid, new_settings)
        return _build_farm_watch_state(uid, fw_store)
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.post("/v1/farm-watch/run-now", response_model=FarmWatchStateResponse)
async def run_farm_watch_now(
    user: AuthenticatedUser = Depends(verify_request_auth),
    fw_store: FarmWatchStore = Depends(get_farm_watch_store),
    cfg: Settings = Depends(get_settings),
) -> FarmWatchStateResponse:
    from app.agents.farm_watch import run_farm_watch_for_user

    uid = _require_verified_farm_watch_user(user, cfg, fw_store)
    try:
        doc = fw_store.get_user_doc(uid)
        cur_settings = FarmWatchSettings(**(doc.get("settings") or {}))
        if not cur_settings.enabled:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Please turn on Farm Watch first before running a check.",
            )
        await run_farm_watch_for_user(uid, triggered_by="manual", store=fw_store, settings=cfg)
        return _build_farm_watch_state(uid, fw_store)
    except HTTPException:
        raise
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.post("/v1/farm-watch/demo-followup", response_model=FarmWatchStateResponse)
async def add_farm_watch_demo_followup(
    user: AuthenticatedUser = Depends(verify_request_auth),
    fw_store: FarmWatchStore = Depends(get_farm_watch_store),
    cfg: Settings = Depends(get_settings),
) -> FarmWatchStateResponse:
    uid = _require_verified_farm_watch_user(user, cfg, fw_store)
    try:
        doc = fw_store.get_user_doc(uid)
        cur_settings = FarmWatchSettings(**(doc.get("settings") or {}))
        fw_store.add_demo_followup(uid, cur_settings.crop)
        return _build_farm_watch_state(uid, fw_store)
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.delete("/v1/farm-watch/demo-followup", response_model=FarmWatchStateResponse)
async def delete_farm_watch_demo_followup(
    user: AuthenticatedUser = Depends(verify_request_auth),
    fw_store: FarmWatchStore = Depends(get_farm_watch_store),
    cfg: Settings = Depends(get_settings),
) -> FarmWatchStateResponse:
    uid = _require_verified_farm_watch_user(user, cfg, fw_store)
    try:
        fw_store.delete_demo_data(uid)
        return _build_farm_watch_state(uid, fw_store)
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.delete("/v1/farm-watch/data", response_model=FarmWatchDeleteResponse)
async def delete_farm_watch_data(
    user: AuthenticatedUser = Depends(verify_request_auth),
    fw_store: FarmWatchStore = Depends(get_farm_watch_store),
    cfg: Settings = Depends(get_settings),
) -> FarmWatchDeleteResponse:
    uid = _require_verified_farm_watch_user(user, cfg, fw_store)
    try:
        storage = fw_store.delete_all_user_data(uid)
        return FarmWatchDeleteResponse(deleted=True, storage=storage)  # type: ignore[arg-type]
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.post("/v1/farm-watch/cron")
async def trigger_farm_watch_cron(
    x_farm_watch_cron_secret: Optional[str] = Header(default=None, alias="X-Farm-Watch-Cron-Secret"),
    x_cloudscheduler: Optional[str] = Header(default=None, alias="X-CloudScheduler"),
    fw_store: FarmWatchStore = Depends(get_farm_watch_store),
    cfg: Settings = Depends(get_settings),
) -> Dict[str, Any]:
    """Protected Cloud Scheduler trigger. Rejects any caller without the configured secret (and X-CloudScheduler on Cloud Run)."""
    from app.agents.farm_watch import run_farm_watch_for_all_opted_in

    expected = (cfg.farm_watch_cron_secret or "").strip()
    if not expected:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="FARM_WATCH_CRON_SECRET is not configured on the backend.",
        )
    if not x_farm_watch_cron_secret or not hmac.compare_digest(x_farm_watch_cron_secret, expected):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Unauthorized cron caller.",
        )
    if fw_store._is_cloud_run() and (x_cloudscheduler or "").lower() != "true":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Cloud Scheduler header required on Cloud Run.",
        )
    return await run_farm_watch_for_all_opted_in(triggered_by="cron", store=fw_store, settings=cfg)


# ---------------------------------------------------------------------------
# Crop Recovery Agent Endpoints (per-user ownership, approval-gated reminders)
# ---------------------------------------------------------------------------


@app.post("/v1/recovery/cases", response_model=RecoveryCaseRunResponse)
async def create_recovery_case(
    body: RecoveryCaseCreateRequest,
    user: AuthenticatedUser = Depends(verify_request_auth),
    cfg: Settings = Depends(get_settings),
) -> RecoveryCaseRunResponse:
    from app.agents.recovery_agent import run_recovery_agent
    from app.services.recovery_store import RecoveryStorageError, get_recovery_store

    if (cfg.auth_required or bool(os.getenv("K_SERVICE"))) and user.is_anonymous_demo:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Verified farmer sign-in is required for Crop Recovery cases.",
        )

    rec_store = get_recovery_store()
    now_iso = datetime.now(timezone.utc).isoformat()
    initial_case = RecoveryCase(
        case_id=f"rc-{uuid4().hex[:10]}",
        uid=user.uid,
        session_id=body.session_id,
        crop=body.crop,
        disease_text=body.disease_text,
        confidence=body.confidence,
        language=body.language,
        village=body.village.strip(),
        district=body.district.strip(),
        location_consented=body.location_consented,
        lat=body.lat if body.location_consented else None,
        lon=body.lon if body.location_consented else None,
        status="monitoring",
        checks=[
            RecoveryCheckRecord(
                check_id=f"chk-{uuid4().hex[:8]}",
                checked_at=now_iso,
                summary=body.disease_text,
                is_simulated=False,
            )
        ],
        created_at=now_iso,
        updated_at=now_iso,
        storage=rec_store.storage_backend,
    )
    try:
        saved_case, warning = await run_recovery_agent(
            initial_case,
            trigger="initial",
            store=rec_store,
            settings=cfg,
        )
        return RecoveryCaseRunResponse(
            case=saved_case,
            warning=warning,
            demo_simulation_enabled=cfg.recovery_demo_simulation_enabled,
        )
    except RecoveryStorageError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.get("/v1/recovery/cases", response_model=RecoveryCaseListResponse)
async def list_recovery_cases(
    user: AuthenticatedUser = Depends(verify_request_auth),
    cfg: Settings = Depends(get_settings),
) -> RecoveryCaseListResponse:
    from app.services.recovery_store import RecoveryStorageError, get_recovery_store

    if (cfg.auth_required or bool(os.getenv("K_SERVICE"))) and user.is_anonymous_demo:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Verified farmer sign-in is required for Crop Recovery cases.",
        )
    rec_store = get_recovery_store()
    try:
        return RecoveryCaseListResponse(
            cases=rec_store.list_cases(user.uid),
            storage=rec_store.storage_backend,
            demo_simulation_enabled=cfg.recovery_demo_simulation_enabled,
        )
    except RecoveryStorageError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.get("/v1/recovery/cases/{case_id}", response_model=RecoveryCaseRunResponse)
async def get_recovery_case(
    case_id: str,
    user: AuthenticatedUser = Depends(verify_request_auth),
    cfg: Settings = Depends(get_settings),
) -> RecoveryCaseRunResponse:
    from app.services.recovery_store import RecoveryStorageError, get_recovery_store

    rec_store = get_recovery_store()
    try:
        case = rec_store.get_case(user.uid, case_id)
    except RecoveryStorageError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    if not case:
        raise HTTPException(status_code=404, detail="Recovery case not found.")
    return RecoveryCaseRunResponse(
        case=case,
        demo_simulation_enabled=cfg.recovery_demo_simulation_enabled,
    )


@app.post("/v1/recovery/cases/{case_id}/followup", response_model=RecoveryCaseRunResponse)
async def run_recovery_followup(
    case_id: str,
    body: RecoveryFollowupRequest,
    user: AuthenticatedUser = Depends(verify_request_auth),
    cfg: Settings = Depends(get_settings),
) -> RecoveryCaseRunResponse:
    from datetime import timedelta

    from app.agents.recovery_agent import run_recovery_agent
    from app.services.recovery_store import RecoveryStorageError, get_recovery_store

    if body.simulate_days_ahead is not None and not cfg.recovery_demo_simulation_enabled:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Date simulation is disabled on this server (RECOVERY_DEMO_SIMULATION_ENABLED=false).",
        )
    if (body.old_photo_base64 or body.new_photo_base64) and not body.photo_consented:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Photo consent is required for follow-up photo comparison.",
        )

    rec_store = get_recovery_store()
    try:
        case = rec_store.get_case(user.uid, case_id)
    except RecoveryStorageError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    if not case:
        raise HTTPException(status_code=404, detail="Recovery case not found.")

    case.language = body.language
    ref_now = (
        datetime.now(timezone.utc) + timedelta(days=body.simulate_days_ahead)
        if body.simulate_days_ahead is not None
        else datetime.now(timezone.utc)
    )
    try:
        updated, warning = await run_recovery_agent(
            case,
            trigger="simulated_followup" if body.simulate_days_ahead else "followup",
            old_photo_base64=body.old_photo_base64,
            new_photo_base64=body.new_photo_base64,
            old_date=body.old_date,
            new_date=body.new_date or ref_now.isoformat(),
            reference_now=ref_now,
            is_simulated=body.simulate_days_ahead is not None,
            store=rec_store,
            settings=cfg,
        )
        return RecoveryCaseRunResponse(
            case=updated,
            warning=warning,
            demo_simulation_enabled=cfg.recovery_demo_simulation_enabled,
        )
    except RecoveryStorageError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.post("/v1/recovery/cases/{case_id}/approve", response_model=RecoveryCaseRunResponse)
async def approve_recovery_action(
    case_id: str,
    body: RecoveryApprovalRequest,
    user: AuthenticatedUser = Depends(verify_request_auth),
    fw_store: FarmWatchStore = Depends(get_farm_watch_store),
    cfg: Settings = Depends(get_settings),
) -> RecoveryCaseRunResponse:
    from app.models.contracts import RecoveryActionLogEntry
    from app.services.recovery_store import RecoveryStorageError, get_recovery_store

    rec_store = get_recovery_store()
    try:
        case = rec_store.get_case(user.uid, case_id)
    except RecoveryStorageError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    if not case:
        raise HTTPException(status_code=404, detail="Recovery case not found.")

    pending = case.pending_approval
    if not pending or pending.approval_id != body.approval_id or pending.status != "pending":
        raise HTTPException(status_code=400, detail="No matching pending approval found.")

    pending.status = body.decision
    if body.decision == "approved" and pending.kind == "followup_reminder":
        # Register dated reminder in Farm Watch WITHOUT overwriting existing Farm Watch settings
        fw_store.record_real_followup_check(
            user.uid,
            session_id=case.case_id,
            crop=case.crop,
            disease_text=case.disease_text,
            checked_at=case.updated_at,
            due_at=f"{pending.next_check_date}T09:00:00+05:30",
        )
        case.next_check_date = pending.next_check_date

    case.action_log.append(
        RecoveryActionLogEntry(
            step=len(case.action_log) + 1,
            tool="farmer_approval",
            status="ok",
            reason=(
                f"Farmer approved in-app reminder for {pending.next_check_date}."
                if body.decision == "approved"
                else "Farmer declined the proposed reminder."
            ),
            summary=f"Reminder {body.decision}.",
            created_at=datetime.now(timezone.utc).isoformat(),
        )
    )
    try:
        saved = rec_store.save_case(case)
    except RecoveryStorageError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    return RecoveryCaseRunResponse(
        case=saved,
        demo_simulation_enabled=cfg.recovery_demo_simulation_enabled,
    )


@app.delete("/v1/recovery/cases/{case_id}")
async def delete_recovery_case(
    case_id: str,
    user: AuthenticatedUser = Depends(verify_request_auth),
) -> Dict[str, Any]:
    from app.services.recovery_store import RecoveryStorageError, get_recovery_store

    rec_store = get_recovery_store()
    try:
        deleted = rec_store.delete_case(user.uid, case_id)
    except RecoveryStorageError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    if not deleted:
        raise HTTPException(status_code=404, detail="Recovery case not found.")
    return {"deleted": True, "case_id": case_id}


@app.delete("/v1/recovery/cases")
async def delete_all_recovery_cases(
    user: AuthenticatedUser = Depends(verify_request_auth),
) -> Dict[str, Any]:
    from app.services.recovery_store import RecoveryStorageError, get_recovery_store

    rec_store = get_recovery_store()
    try:
        count = rec_store.delete_all_cases(user.uid)
    except RecoveryStorageError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    return {"deleted_count": count, "storage": rec_store.storage_backend}


@app.post("/analyze")
async def legacy_analyze(
    photo: UploadFile = File(...),
    audio: Optional[UploadFile] = File(default=None),
    crop: CropType = Form("tomato"),
    quantity_quintals: float = Form(10.0),
    language: Language = Form("mr"),
    voice_text: Optional[str] = Form(default=None),
    cfg: Settings = Depends(get_settings),
) -> Dict[str, Any]:
    """Compatibility endpoint matching Divya's existing frontend/src/lib/api.ts contract."""
    inj = check_prompt_injection(voice_text)
    if not inj.allowed:
        raise HTTPException(status_code=400, detail=inj.reason)

    photo_bytes = await photo.read()
    iq = check_image_quality(photo_bytes)
    if not iq.ok:
        return {
            "status": "retake_needed",
            "crop": crop,
            "quantity_quintals": quantity_quintals,
            "model_used": cfg.worker_model,
            "image_status": "blurry",
            "retake_reason_text": iq.reason_mr,
            "retake_tip_text": iq.tip_mr,
            "audio_summary_text": f"{iq.reason_mr} {iq.tip_mr}",
            "diagnosis": None,
        }

    audio_bytes = await audio.read() if audio else None
    transcript, _ = await transcribe_marathi_audio(audio_bytes, voice_text, cfg)
    raw = {
        "disease_text": "लवकर येणारा करपा (Early Blight)" if crop == "tomato" else "जांभळा करपा (Purple Blotch)",
        "confidence": 89,
        "confidence_level": "high",
        "top_candidates": [
            {"name": "लवकर येणारा करपा (Early Blight)", "confidence": 89},
            {"name": "पानांवरील ठिपके", "confidence": 8},
            {"name": "पोषक तत्वांची कमतरता", "confidence": 3},
        ],
        "care_steps_text": [
            "रोगग्रस्त खालची पाने काढून नष्ट करा.",
            "झाडांभोवती हवा खेळती ठेवा आणि मुळांजवळ पाणी द्या.",
        ],
        "kvk_escalation_required": False,
        "kvk_advice_text": "",
        "is_healthy": False,
        "safety_triggered": False,
    }
    checked, _ = after_model_callback(raw, {"crop": crop})
    summary = build_marathi_summary_script(
        crop=crop,
        disease_text=checked["disease_text"],
        confidence=checked["confidence"],
        top_mandi_name="पिंपळगाव बसवंत",
        net_profit=19500,
        kvk_escalation=bool(checked.get("kvk_escalation_required")),
    )
    return {
        "status": "completed",
        "crop": crop,
        "quantity_quintals": quantity_quintals,
        "model_used": cfg.worker_model,
        "image_status": "ok",
        "audio_summary_text": summary,
        "diagnosis": checked,
    }
