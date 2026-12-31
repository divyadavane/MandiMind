"""Session, SSE event log, HITL approval, Idempotency-Key, and immutable audit store."""

from __future__ import annotations

import asyncio
import json
import logging
import os
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional
from uuid import uuid4

from app.config import Settings, get_settings
from app.models.contracts import TraceEvent, utc_now_iso

logger = logging.getLogger(__name__)


@dataclass
class ApprovalRecord:
    approval_id: str
    session_id: str
    pdf_sha256: str
    gcs_uri: str
    pdf_url: str
    scheme_name: str
    fields: Dict[str, Any]
    expires_at: datetime
    status: str = "pending"  # pending | approved | edited_approved | rejected | expired
    decision_event: asyncio.Event = field(default_factory=asyncio.Event)
    decision_payload: Optional[Dict[str, Any]] = None
    audit_id: Optional[str] = None


@dataclass
class SessionRecord:
    session_id: str
    uid: str
    crop: str
    quantity_quintals: float
    language: str
    status: str = "running"
    state: Dict[str, Any] = field(default_factory=dict)
    events: List[TraceEvent] = field(default_factory=list)
    subscribers: List[asyncio.Queue[Optional[TraceEvent]]] = field(default_factory=list)
    done: bool = False
    created_at: str = field(default_factory=utc_now_iso)


class SessionStore:
    """Thread/async-safe store with optional Firestore persistence for audit logs & PDFs."""

    def __init__(self, settings: Optional[Settings] = None) -> None:
        self.settings = settings or get_settings()
        self.sessions: Dict[str, SessionRecord] = {}
        self.approvals: Dict[str, ApprovalRecord] = {}
        self.idempotency_cache: Dict[str, Dict[str, Any]] = {}
        self.audit_logs: List[Dict[str, Any]] = []
        self._firestore_client: Any = None
        self._local_dir = Path(self.settings.local_data_dir)
        self._local_dir.mkdir(parents=True, exist_ok=True)

    def _get_firestore(self) -> Any:
        if self._firestore_client is not None:
            return self._firestore_client
        if not self.settings.gcp_project_id:
            return None
        try:
            from google.cloud import firestore

            self._firestore_client = firestore.Client(project=self.settings.gcp_project_id)
            return self._firestore_client
        except Exception as exc:
            logger.debug("Firestore unavailable, using local store: %s", exc)
            return None

    def create_session(self, session_id: str, uid: str, crop: str, quantity_quintals: float, language: str) -> SessionRecord:
        rec = SessionRecord(
            session_id=session_id,
            uid=uid,
            crop=crop,
            quantity_quintals=quantity_quintals,
            language=language,
        )
        self.sessions[session_id] = rec
        return rec

    def get_session(self, session_id: str) -> Optional[SessionRecord]:
        return self.sessions.get(session_id)

    async def emit_event(self, session_id: str, event: TraceEvent) -> None:
        rec = self.sessions.get(session_id)
        if not rec:
            return
        event.seq = len(rec.events) + 1
        rec.events.append(event)
        for q in list(rec.subscribers):
            await q.put(event)

    async def close_stream(self, session_id: str) -> None:
        rec = self.sessions.get(session_id)
        if not rec:
            return
        rec.done = True
        for q in list(rec.subscribers):
            await q.put(None)

    def register_approval(
        self,
        session_id: str,
        pdf_sha256: str,
        gcs_uri: str,
        pdf_url: str,
        scheme_name: str,
        fields: Dict[str, Any],
        ttl_seconds: Optional[int] = None,
    ) -> ApprovalRecord:
        ttl = ttl_seconds if ttl_seconds is not None else self.settings.approval_ttl_seconds
        approval_id = f"apr-{uuid4().hex[:12]}"
        rec = ApprovalRecord(
            approval_id=approval_id,
            session_id=session_id,
            pdf_sha256=pdf_sha256,
            gcs_uri=gcs_uri,
            pdf_url=pdf_url,
            scheme_name=scheme_name,
            fields=fields,
            expires_at=datetime.now(timezone.utc) + timedelta(seconds=ttl),
        )
        self.approvals[approval_id] = rec
        self._persist_pdf_record(rec)
        return rec

    def _persist_pdf_record(self, rec: ApprovalRecord) -> None:
        doc = {
            "approval_id": rec.approval_id,
            "session_id": rec.session_id,
            "pdf_sha256": rec.pdf_sha256,
            "gcs_uri": rec.gcs_uri,
            "scheme_name": rec.scheme_name,
            "expires_at": rec.expires_at.isoformat(),
            "created_at": utc_now_iso(),
        }
        fs = self._get_firestore()
        if fs is not None:
            try:
                col = f"{self.settings.firestore_collection_prefix}subsidy_pdfs"
                fs.collection(col).document(rec.approval_id).set(doc)
                return
            except Exception as exc:
                logger.warning("Failed to persist pdf_sha256 to Firestore: %s", exc)
        # Local fallback file
        pdf_meta_path = self._local_dir / f"{rec.approval_id}.json"
        pdf_meta_path.write_text(json.dumps(doc, ensure_ascii=False, indent=2), encoding="utf-8")

    def write_immutable_audit_log(self, entry: Dict[str, Any]) -> str:
        audit_id = f"aud-{uuid4().hex[:12]}"
        record = {
            "audit_id": audit_id,
            "immutable": True,
            "recorded_at": utc_now_iso(),
            **entry,
        }
        self.audit_logs.append(record)
        fs = self._get_firestore()
        if fs is not None:
            try:
                col = f"{self.settings.firestore_collection_prefix}audit_logs"
                fs.collection(col).document(audit_id).set(record)
                return audit_id
            except Exception as exc:
                logger.warning("Failed to write audit log to Firestore: %s", exc)
        audit_file = self._local_dir / "audit_logs.jsonl"
        with audit_file.open("a", encoding="utf-8") as f:
            f.write(json.dumps(record, ensure_ascii=False) + "\n")
        return audit_id

    @staticmethod
    def _is_cloud_run() -> bool:
        return bool(os.getenv("K_SERVICE"))

    def save_feedback(
        self,
        *,
        uid: str,
        session_id: str,
        crop: str,
        helpful: bool,
        reason: Optional[str],
        comment: Optional[str],
    ) -> tuple[Dict[str, Any], str]:
        """Persist non-PII feedback. On Cloud Run, requires Firestore (never writes local files)."""
        feedback_id = f"fb-{uuid4().hex[:12]}"
        clean_comment = comment.strip()[:300] if comment and comment.strip() else None
        record: Dict[str, Any] = {
            "feedback_id": feedback_id,
            "uid": uid,
            "session_id": session_id,
            "crop": crop,
            "helpful": helpful,
            "reason": reason,
            "comment": clean_comment,
            "saved_at": utc_now_iso(),
        }

        fs = self._get_firestore()
        if fs is not None:
            try:
                col = f"{self.settings.firestore_collection_prefix}feedback"
                fs.collection(col).document(feedback_id).set(record)
                return record, "firestore"
            except Exception as exc:
                if self._is_cloud_run():
                    raise RuntimeError(f"Firestore feedback write failed on Cloud Run: {exc}") from exc
                logger.warning("Firestore feedback write failed locally, falling back to local file: %s", exc)
        elif self._is_cloud_run():
            raise RuntimeError("Firestore is required for feedback storage on Cloud Run.")

        fb_file = self._local_dir / "feedback_logs.jsonl"
        with fb_file.open("a", encoding="utf-8") as f:
            f.write(json.dumps(record, ensure_ascii=False) + "\n")
        return record, "local"

    def delete_user_feedback(self, uid: str) -> tuple[int, str]:
        """Delete ONLY feedback records owned by `uid` (verified by backend auth)."""
        fs = self._get_firestore()
        if fs is not None:
            try:
                col = f"{self.settings.firestore_collection_prefix}feedback"
                docs = list(fs.collection(col).where("uid", "==", uid).stream())
                for doc in docs:
                    doc.reference.delete()
                return len(docs), "firestore"
            except Exception as exc:
                if self._is_cloud_run():
                    raise RuntimeError(f"Firestore feedback delete failed on Cloud Run: {exc}") from exc
                logger.warning("Firestore feedback delete failed locally: %s", exc)
        elif self._is_cloud_run():
            raise RuntimeError("Firestore is required for feedback deletion on Cloud Run.")

        fb_file = self._local_dir / "feedback_logs.jsonl"
        if not fb_file.exists():
            return 0, "local"

        kept: List[str] = []
        deleted = 0
        for line in fb_file.read_text(encoding="utf-8").splitlines():
            if not line.strip():
                continue
            try:
                obj = json.loads(line)
            except json.JSONDecodeError:
                continue
            if obj.get("uid") == uid:
                deleted += 1
            else:
                kept.append(json.dumps(obj, ensure_ascii=False))

        fb_file.write_text(("\n".join(kept) + "\n") if kept else "", encoding="utf-8")
        return deleted, "local"


_store: Optional[SessionStore] = None


def get_session_store() -> SessionStore:
    global _store
    if _store is None:
        _store = SessionStore()
    return _store
