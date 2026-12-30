"""Shared Pydantic v2 contracts aligned with MandiMind frontend types."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, Field


CropType = Literal["tomato", "onion"]
Language = Literal["mr", "hi", "en"]
AgentRole = Literal["supervisor", "validator", "agronomy", "mandi", "subsidy"]
TraceStatus = Literal["ok", "warning", "error"]
TraceEventType = Literal[
    "agent_started",
    "tool_called",
    "tool_result",
    "fallback_used",
    "guardrail_blocked",
    "approval_required",
    "validation_failed",
    "completed",
]


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class TraceEvent(BaseModel):
    id: str
    seq: int = 0
    type: TraceEventType
    agent: AgentRole
    tool: Optional[str] = None
    message_key: str
    message_params: Optional[Dict[str, Any]] = None
    latency_ms: int = 0
    status: TraceStatus = "ok"
    timestamp: str = Field(default_factory=utc_now_iso)
    data: Optional[Dict[str, Any]] = None


class DiagnosisCandidate(BaseModel):
    name: str
    confidence: int = Field(ge=0, le=100)


class SprayWindow(BaseModel):
    status: Literal["avoid", "caution", "favorable"]
    headline: str
    detail: str
    rain_prob_pct: Optional[int] = None
    wind_kmh: Optional[float] = None


class IcarCitation(BaseModel):
    doc_id: str
    title: str
    section: str
    source_url: str
    snippet: str


class DiagnosisResult(BaseModel):
    disease_text: str
    confidence: int = Field(ge=0, le=100)
    confidence_level: Literal["high", "medium", "low"]
    top_candidates: List[DiagnosisCandidate] = Field(default_factory=list)
    care_steps_text: List[str] = Field(default_factory=list)
    kvk_escalation_required: bool = False
    kvk_advice_text: str = ""
    is_healthy: bool = False
    safety_triggered: bool = False
    dosage_withheld: bool = False
    spray_window: Optional[SprayWindow] = None
    citations: List[IcarCitation] = Field(default_factory=list)


class MandiRow(BaseModel):
    id: str
    mandi_name: str
    district: str
    distance_km: float
    distance_is_fallback: bool = False
    modal_price_per_quintal: float
    transport_per_quintal: float
    handling_per_quintal: float
    net_profit_total: float
    recommended_day: str


class MandiComparison(BaseModel):
    crop: CropType
    quantity_quintals: float
    rows: List[MandiRow]
    is_fallback_data: bool = False
    as_of_timestamp: str = Field(default_factory=utc_now_iso)


class SubsidyPacket(BaseModel):
    approval_id: str
    scheme_name: str
    pdf_url: str
    pdf_sha256: str
    expires_at: str
    status: Literal["pending", "approved", "edited_approved", "rejected", "expired"] = "pending"
    fields: Dict[str, Any] = Field(default_factory=dict)


class UploadSignRequest(BaseModel):
    kind: Literal["photo", "audio"]
    content_type: str
    filename: Optional[str] = None
    location_consented: bool = False


class UploadSignResponse(BaseModel):
    object_key: str
    upload_url: str
    gcs_uri: str
    method: Literal["PUT"] = "PUT"
    headers: Dict[str, str] = Field(default_factory=dict)
    expires_at: str


class SessionCreateRequest(BaseModel):
    crop: CropType
    quantity_quintals: float = Field(default=10.0, ge=0.5, le=500.0)
    language: Language = "mr"
    photo_object_key: Optional[str] = None
    photo_base64: Optional[str] = None
    audio_object_key: Optional[str] = None
    voice_text: Optional[str] = None
    farmer_name: str = "रमेश"
    village: str = "ओझर"
    district: str = "नाशिक"
    land_area_acres: float = 2.5
    lat: Optional[float] = None
    lon: Optional[float] = None
    include_subsidy: bool = True
    weather_event: Optional[Literal["hail", "cloudburst", "flooding"]] = None
    simulate_mandi_timeout: bool = False
    simulate_low_confidence: bool = False
    simulate_blurry_photo: bool = False


class SessionCreateResponse(BaseModel):
    session_id: str
    status: str
    stream_url: str


class ApprovalActionRequest(BaseModel):
    action: Literal["approve", "edit", "reject"]
    pdf_sha256: str = Field(min_length=64, max_length=64)
    edited_fields: Optional[Dict[str, Any]] = None
    reason: Optional[str] = None


class ApprovalActionResponse(BaseModel):
    approval_id: str
    session_id: str
    status: Literal["approved", "edited_approved", "rejected"]
    audit_id: str
    pdf_sha256: str
    resumed_at: str
    idempotent_replay: bool = False
