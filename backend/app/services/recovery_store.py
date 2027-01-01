"""Dedicated per-user persistence for Crop Recovery Agent cases.

Strict rules:
- Uses dedicated RECOVERY_FIRESTORE_PROJECT_ID + RECOVERY_FIRESTORE_CREDENTIALS_JSON
  (never touches GCP_PROJECT_ID so STT/TTS/SessionStore/FarmWatch are unaffected).
- Fail-closed: if Firestore is configured (project ID or credentials JSON is set) and
  initialization or any read/write fails, raises RecoveryStorageError and NEVER silently
  falls back to local disk.
- Never logs credentials or private key material.
- Strict per-user ownership: users can only read, update, or delete their own cases.
"""

from __future__ import annotations

import hashlib
import json
import logging
from pathlib import Path
from typing import List, Literal, Optional

from app.config import Settings, get_settings
from app.models.contracts import RecoveryCase, utc_now_iso

logger = logging.getLogger(__name__)


class RecoveryStorageError(RuntimeError):
    """Raised when configured Firestore storage fails (never silently falls back to disk)."""


def _safe_uid(uid: str) -> str:
    return hashlib.sha256(uid.encode("utf-8")).hexdigest()[:32]


class RecoveryStore:
    def __init__(self, settings: Optional[Settings] = None) -> None:
        self.settings = settings or get_settings()
        self._base_dir = Path(self.settings.local_data_dir) / "recovery"
        self._firestore = None
        self._firestore_configured = bool(
            (self.settings.recovery_firestore_project_id or "").strip()
            or (self.settings.recovery_firestore_credentials_json or "").strip()
        )
        self._init_error: Optional[str] = None

        if self._firestore_configured:
            self._init_firestore()
        else:
            self._base_dir.mkdir(parents=True, exist_ok=True)

    def _init_firestore(self) -> None:
        project_id = (self.settings.recovery_firestore_project_id or "").strip()
        creds_raw = (self.settings.recovery_firestore_credentials_json or "").strip()
        if not project_id or not creds_raw:
            self._init_error = (
                "Recovery Firestore is partially configured: both RECOVERY_FIRESTORE_PROJECT_ID "
                "and RECOVERY_FIRESTORE_CREDENTIALS_JSON are required."
            )
            return
        try:
            from google.cloud import firestore  # type: ignore
            from google.oauth2 import service_account  # type: ignore

            info = json.loads(creds_raw)
            if not isinstance(info, dict) or not info.get("private_key"):
                raise ValueError("Invalid service account JSON")
            credentials = service_account.Credentials.from_service_account_info(info)
            self._firestore = firestore.Client(project=project_id, credentials=credentials)
        except Exception as exc:
            # Never log credentials or JSON content
            logger.error("Recovery Firestore initialization failed: %s", type(exc).__name__)
            self._init_error = f"Recovery Firestore failed to initialize ({type(exc).__name__})."
            self._firestore = None

    @property
    def storage_backend(self) -> Literal["firestore", "local"]:
        return "firestore" if self._firestore_configured else "local"

    def _ensure_ready(self) -> None:
        if self._firestore_configured and (self._init_error or self._firestore is None):
            raise RecoveryStorageError(
                self._init_error or "Recovery Firestore is configured but unavailable."
            )

    def _collection(self):
        self._ensure_ready()
        return self._firestore.collection(
            f"{self.settings.firestore_collection_prefix}recovery_cases"
        )

    def _local_user_file(self, uid: str) -> Path:
        self._base_dir.mkdir(parents=True, exist_ok=True)
        return self._base_dir / f"{_safe_uid(uid)}.json"

    def _load_local_map(self, uid: str) -> dict:
        path = self._local_user_file(uid)
        if not path.exists():
            return {}
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            return data if isinstance(data, dict) else {}
        except Exception:
            return {}

    def _save_local_map(self, uid: str, cases_map: dict) -> None:
        path = self._local_user_file(uid)
        path.write_text(json.dumps(cases_map, ensure_ascii=False, indent=2), encoding="utf-8")

    def save_case(self, case: RecoveryCase) -> RecoveryCase:
        self._ensure_ready()
        updated = case.model_copy(
            update={
                "updated_at": utc_now_iso(),
                "storage": self.storage_backend,
            }
        )
        if self._firestore_configured:
            try:
                self._collection().document(updated.case_id).set(updated.model_dump())
                return updated
            except Exception as exc:
                logger.error("Recovery Firestore write failed: %s", type(exc).__name__)
                raise RecoveryStorageError(
                    f"Could not save recovery case to Firestore ({type(exc).__name__})."
                ) from exc

        cases_map = self._load_local_map(updated.uid)
        cases_map[updated.case_id] = updated.model_dump()
        self._save_local_map(updated.uid, cases_map)
        return updated

    def get_case(self, uid: str, case_id: str) -> Optional[RecoveryCase]:
        self._ensure_ready()
        if self._firestore_configured:
            try:
                snap = self._collection().document(case_id).get()
                if not snap.exists:
                    return None
                data = snap.to_dict() or {}
                if data.get("uid") != uid:
                    return None
                return RecoveryCase(**data)
            except RecoveryStorageError:
                raise
            except Exception as exc:
                logger.error("Recovery Firestore read failed: %s", type(exc).__name__)
                raise RecoveryStorageError(
                    f"Could not read recovery case from Firestore ({type(exc).__name__})."
                ) from exc

        cases_map = self._load_local_map(uid)
        raw = cases_map.get(case_id)
        if not raw or raw.get("uid") != uid:
            return None
        return RecoveryCase(**raw)

    def list_cases(self, uid: str) -> List[RecoveryCase]:
        self._ensure_ready()
        if self._firestore_configured:
            try:
                snaps = self._collection().where("uid", "==", uid).stream()
                items = [RecoveryCase(**(s.to_dict() or {})) for s in snaps]
                items.sort(key=lambda c: c.updated_at, reverse=True)
                return items
            except Exception as exc:
                logger.error("Recovery Firestore list failed: %s", type(exc).__name__)
                raise RecoveryStorageError(
                    f"Could not list recovery cases from Firestore ({type(exc).__name__})."
                ) from exc

        cases_map = self._load_local_map(uid)
        items = [RecoveryCase(**raw) for raw in cases_map.values() if raw.get("uid") == uid]
        items.sort(key=lambda c: c.updated_at, reverse=True)
        return items

    def delete_case(self, uid: str, case_id: str) -> bool:
        self._ensure_ready()
        existing = self.get_case(uid, case_id)
        if not existing:
            return False
        if self._firestore_configured:
            try:
                self._collection().document(case_id).delete()
                return True
            except Exception as exc:
                logger.error("Recovery Firestore delete failed: %s", type(exc).__name__)
                raise RecoveryStorageError(
                    f"Could not delete recovery case from Firestore ({type(exc).__name__})."
                ) from exc

        cases_map = self._load_local_map(uid)
        cases_map.pop(case_id, None)
        self._save_local_map(uid, cases_map)
        return True

    def delete_all_cases(self, uid: str) -> int:
        self._ensure_ready()
        existing = self.list_cases(uid)
        if self._firestore_configured:
            try:
                for item in existing:
                    self._collection().document(item.case_id).delete()
                return len(existing)
            except Exception as exc:
                logger.error("Recovery Firestore bulk delete failed: %s", type(exc).__name__)
                raise RecoveryStorageError(
                    f"Could not delete recovery cases from Firestore ({type(exc).__name__})."
                ) from exc

        path = self._local_user_file(uid)
        if path.exists():
            path.unlink()
        return len(existing)


_recovery_store: Optional[RecoveryStore] = None


def get_recovery_store() -> RecoveryStore:
    global _recovery_store
    if _recovery_store is None:
        _recovery_store = RecoveryStore()
    return _recovery_store
