"""Backend persistence for Farm Watch (per verified user uid).

- Uses Firestore on Cloud Run (refuses local file fallback when K_SERVICE is set).
- Uses backend/.local_data/farm_watch/<safe_uid>.json locally.
- Keeps demo_followups strictly separate from real followup_checks.
"""

from __future__ import annotations

import hashlib
import json
import logging
import os
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from app.config import Settings, get_settings
from app.models.contracts import (
    CropType,
    FarmWatchFollowupRecord,
    FarmWatchInboxMessage,
    FarmWatchRunLog,
    FarmWatchSettings,
    utc_now_iso,
)

logger = logging.getLogger(__name__)


def _safe_uid_filename(uid: str) -> str:
    return hashlib.sha256(uid.encode("utf-8")).hexdigest()[:32]


def _default_user_doc(uid: str) -> Dict[str, Any]:
    return {
        "uid": uid,
        "settings": FarmWatchSettings().model_dump(),
        "real_followups": [],
        "demo_followups": [],
        "inbox": [],
        "sent_dedup_keys": [],
        "run_logs": [],
    }


class FarmWatchStore:
    def __init__(self, settings: Optional[Settings] = None) -> None:
        self.settings = settings or get_settings()
        self._base_dir = Path(self.settings.local_data_dir) / "farm_watch"
        self._base_dir.mkdir(parents=True, exist_ok=True)
        self._firestore = None
        if self.settings.gcp_project_id:
            try:
                from google.cloud import firestore  # type: ignore

                self._firestore = firestore.Client(project=self.settings.gcp_project_id)
            except Exception as exc:
                logger.warning("Firestore unavailable for FarmWatchStore: %s", exc)

    def _is_cloud_run(self) -> bool:
        return bool(os.getenv("K_SERVICE"))

    def _ensure_storage_ready(self) -> None:
        if self._is_cloud_run() and not self._firestore:
            raise RuntimeError(
                "Farm Watch storage requires Firestore on Cloud Run (local files are disabled)."
            )

    @property
    def storage_backend(self) -> str:
        return "firestore" if self._firestore else "local"

    def _collection_name(self) -> str:
        return f"{self.settings.firestore_collection_prefix}farm_watch"

    def _local_path(self, uid: str) -> Path:
        return self._base_dir / f"{_safe_uid_filename(uid)}.json"

    def get_user_doc(self, uid: str) -> Dict[str, Any]:
        self._ensure_storage_ready()
        if self._firestore:
            snap = self._firestore.collection(self._collection_name()).document(uid).get()
            if snap.exists:
                data = snap.to_dict() or {}
                base = _default_user_doc(uid)
                base.update(data)
                return base
            return _default_user_doc(uid)

        path = self._local_path(uid)
        if not path.exists():
            return _default_user_doc(uid)
        try:
            raw = json.loads(path.read_text(encoding="utf-8"))
            base = _default_user_doc(uid)
            if isinstance(raw, dict):
                base.update(raw)
            return base
        except Exception:
            return _default_user_doc(uid)

    def _write_user_doc(self, uid: str, doc: Dict[str, Any]) -> None:
        self._ensure_storage_ready()
        doc["uid"] = uid
        if self._firestore:
            self._firestore.collection(self._collection_name()).document(uid).set(doc)
            return
        path = self._local_path(uid)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(doc, ensure_ascii=False, indent=2), encoding="utf-8")

    def save_settings(self, uid: str, settings: FarmWatchSettings) -> FarmWatchSettings:
        doc = self.get_user_doc(uid)
        updated = settings.model_copy(update={"updated_at": utc_now_iso()})
        doc["settings"] = updated.model_dump()
        self._write_user_doc(uid, doc)
        return updated

    def record_real_followup_check(
        self,
        uid: str,
        *,
        session_id: str,
        crop: CropType,
        disease_text: str,
        checked_at: Optional[str] = None,
        due_after_days: int = 3,
        due_at: Optional[str] = None,
    ) -> None:
        """Record metadata for a real completed leaf check or dated reminder (never overwrites settings)."""
        doc = self.get_user_doc(uid)
        existing = [r for r in doc.get("real_followups", []) if r.get("session_id") != session_id]
        rec = FarmWatchFollowupRecord(
            session_id=session_id,
            crop=crop,
            disease_text=disease_text[:200],
            checked_at=checked_at or utc_now_iso(),
            due_after_days=due_after_days,
            due_at=due_at,
            is_demo_data=False,
        )
        existing.insert(0, rec.model_dump())
        doc["real_followups"] = existing[:30]
        self._write_user_doc(uid, doc)

    def add_demo_followup(self, uid: str, crop: CropType) -> FarmWatchFollowupRecord:
        """Add a clearly labelled Demo data follow-up kept separate from real records."""
        doc = self.get_user_doc(uid)
        four_days_ago = (datetime.now(timezone.utc) - timedelta(days=4)).isoformat()
        rec = FarmWatchFollowupRecord(
            session_id=f"demo-followup-{crop}",
            crop=crop,
            disease_text="Demo leaf check (4 days ago)",
            checked_at=four_days_ago,
            due_after_days=3,
            is_demo_data=True,
        )
        doc["demo_followups"] = [rec.model_dump()]
        # Clear any old demo dedup key so "Run now" can demonstrate it fresh when added
        doc["sent_dedup_keys"] = [
            k for k in doc.get("sent_dedup_keys", []) if not str(k).startswith("demo:")
        ]
        self._write_user_doc(uid, doc)
        return rec

    def delete_demo_data(self, uid: str) -> None:
        """Delete demo follow-ups, demo inbox messages, and demo dedup keys without touching real data."""
        doc = self.get_user_doc(uid)
        doc["demo_followups"] = []
        doc["inbox"] = [m for m in doc.get("inbox", []) if not m.get("is_demo_data")]
        doc["sent_dedup_keys"] = [
            k for k in doc.get("sent_dedup_keys", []) if not str(k).startswith("demo:")
        ]
        self._write_user_doc(uid, doc)

    def append_run_result(
        self,
        uid: str,
        new_messages: List[FarmWatchInboxMessage],
        run_log: FarmWatchRunLog,
    ) -> Tuple[List[FarmWatchInboxMessage], FarmWatchRunLog]:
        doc = self.get_user_doc(uid)
        dedup_set = set(doc.get("sent_dedup_keys", []))
        accepted: List[FarmWatchInboxMessage] = []

        for msg in new_messages:
            if msg.dedup_key in dedup_set:
                continue
            dedup_set.add(msg.dedup_key)
            accepted.append(msg)

        # Keep run_log.messages_created accurate after dedup
        final_log = run_log.model_copy(update={"messages_created": len(accepted)})

        inbox_raw = [m.model_dump() for m in accepted] + list(doc.get("inbox", []))
        logs_raw = [final_log.model_dump()] + list(doc.get("run_logs", []))

        doc["inbox"] = inbox_raw[:50]
        doc["run_logs"] = logs_raw[:25]
        doc["sent_dedup_keys"] = list(dedup_set)[-200:]
        self._write_user_doc(uid, doc)
        return accepted, final_log

    def list_opted_in_uids(self) -> List[str]:
        self._ensure_storage_ready()
        uids: List[str] = []
        if self._firestore:
            docs = self._firestore.collection(self._collection_name()).stream()
            for snap in docs:
                data = snap.to_dict() or {}
                if (data.get("settings") or {}).get("enabled") is True and data.get("uid"):
                    uids.append(str(data["uid"]))
            return uids

        for path in self._base_dir.glob("*.json"):
            try:
                raw = json.loads(path.read_text(encoding="utf-8"))
                if (raw.get("settings") or {}).get("enabled") is True and raw.get("uid"):
                    uids.append(str(raw["uid"]))
            except Exception:
                continue
        return uids

    def delete_all_user_data(self, uid: str) -> str:
        """Delete ALL Farm Watch data (settings, alerts, followups, demo, inbox, logs) for uid only."""
        self._ensure_storage_ready()
        if self._firestore:
            self._firestore.collection(self._collection_name()).document(uid).delete()
            return "firestore"
        path = self._local_path(uid)
        if path.exists():
            path.unlink()
        return "local"


_farm_watch_store: Optional[FarmWatchStore] = None


def get_farm_watch_store() -> FarmWatchStore:
    global _farm_watch_store
    if _farm_watch_store is None:
        _farm_watch_store = FarmWatchStore()
    return _farm_watch_store
