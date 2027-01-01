"""Shared Pydantic v2 contracts aligned with MandiMind frontend types."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, ConfigDict, Field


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
    is_sample_data: bool = True


class IcarCitation(BaseModel):
    doc_id: str
    title: str
    section: str
    source_url: str
    snippet: str
    # True ONLY when the text was retrieved from a real ICAR/KVK document at source_url.
    # Placeholder/catalogue entries must stay False so the UI shows "AI estimate, confirm with KVK".
    verified_document: bool = False


class LocalizedDiagnosisText(BaseModel):
    disease_text: str
    care_steps_text: List[str] = Field(default_factory=list)
    kvk_advice_text: str = ""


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
    translations: Dict[str, LocalizedDiagnosisText] = Field(default_factory=dict)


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
    is_sample_data: bool = True
    as_of_timestamp: str = Field(default_factory=utc_now_iso)


class SubsidyPacket(BaseModel):
    approval_id: str
    document_type: Literal["crop_advice", "weather_damage"] = "crop_advice"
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
    photo_consented: bool = True
    voice_consented: bool = True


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
    photo_consented: bool = True
    voice_consented: bool = True
    location_consented: bool = True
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


FeedbackReason = Literal[
    "wrong_disease",
    "wrong_price",
    "hard_to_understand",
    "other",
]


class FeedbackCreateRequest(BaseModel):
    """Strict schema: forbids photo, voice, or personal details (PII)."""

    model_config = ConfigDict(extra="forbid")

    session_id: str = Field(min_length=1, max_length=64)
    crop: CropType
    helpful: bool
    reason: Optional[FeedbackReason] = None
    comment: Optional[str] = Field(default=None, max_length=300)


class FeedbackResponse(BaseModel):
    feedback_id: str
    session_id: str
    crop: CropType
    helpful: bool
    reason: Optional[FeedbackReason] = None
    saved_at: str
    storage: Literal["firestore", "local"]


class FeedbackDeleteResponse(BaseModel):
    deleted_count: int
    storage: Literal["firestore", "local"]


class DamageWeatherHistoryRequest(BaseModel):
    incident_datetime: str = Field(min_length=8, max_length=64)
    location_consented: bool = False
    lat: Optional[float] = None
    lon: Optional[float] = None
    village: str = ""
    district: str = ""


class DamageWeatherHistoryResponse(BaseModel):
    available: bool
    reason: Optional[str] = None
    message: Optional[str] = None
    source: Optional[str] = None
    attribution: Optional[str] = None
    fetched_at: str
    location_precision: Literal["gps", "approximate", "unavailable"] = "unavailable"
    location_label: Optional[str] = None
    observed_at: Optional[str] = None
    rainfall_mm: Optional[float] = None
    wind_kmh: Optional[float] = None
    wind_gust_kmh: Optional[float] = None
    condition_text: Optional[str] = None


class ResultLocalizeRequest(BaseModel):
    crop: CropType
    target_language: Language
    disease_text: str = Field(min_length=1, max_length=500)
    care_steps_text: List[str] = Field(default_factory=list)
    kvk_advice_text: str = ""
    top_mandi_name: str = ""
    net_profit: float = 0.0
    kvk_escalation: bool = False


class ResultLocalizeResponse(BaseModel):
    language: Language
    disease_text: str
    care_steps_text: List[str] = Field(default_factory=list)
    kvk_advice_text: str = ""
    audio_summary_text: str = ""


ProgressStatus = Literal[
    "looks_better",
    "looks_same",
    "looks_worse",
    "cannot_tell",
]


class ProgressCompareRequest(BaseModel):
    crop: CropType
    language: Language = "mr"
    photo_consented: bool = False
    old_photo_base64: Optional[str] = None
    new_photo_base64: Optional[str] = None
    old_date: str = ""
    new_date: str = ""
    previous_disease: Optional[str] = None


class ProgressCompareResponse(BaseModel):
    status: ProgressStatus
    reason: str
    advise_kvk: bool
    too_different_to_compare: bool
    retake_tip: Optional[str] = None
    model_used: str
    language: Language
    old_date: str
    new_date: str
    compared_at: str


class FarmWatchPriceAlert(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(min_length=1, max_length=64)
    crop: CropType
    mandi: str = Field(min_length=1, max_length=120)
    target_price_per_quintal: float = Field(gt=0)


class FarmWatchFollowupRecord(BaseModel):
    session_id: str
    crop: CropType
    disease_text: str = ""
    checked_at: str
    due_after_days: int = 3
    due_at: Optional[str] = None
    is_demo_data: bool = False


class FarmWatchSettingsRequest(BaseModel):
    """Strict schema: NEVER accepts uid or user_id from request body."""

    model_config = ConfigDict(extra="forbid")

    enabled: bool = False
    language: Language = "mr"
    crop: CropType = "tomato"
    village: str = Field(default="", max_length=120)
    district: str = Field(default="", max_length=120)
    location_consented: bool = False
    lat: Optional[float] = None
    lon: Optional[float] = None
    price_alerts: Optional[List[FarmWatchPriceAlert]] = None


class FarmWatchSettings(BaseModel):
    enabled: bool = False
    language: Language = "mr"
    crop: CropType = "tomato"
    village: str = ""
    district: str = ""
    location_consented: bool = False
    lat: Optional[float] = None
    lon: Optional[float] = None
    price_alerts: List[FarmWatchPriceAlert] = Field(default_factory=list)
    updated_at: Optional[str] = None


class FarmWatchToolLog(BaseModel):
    tool: str
    status: Literal["ok", "skipped", "error"]
    latency_ms: int = 0
    skipped_reason: Optional[str] = None
    summary: str = ""


class FarmWatchInboxMessage(BaseModel):
    id: str
    kind: Literal["rain_warning", "price_alert", "followup_due"]
    title: str
    body: str
    reason: str
    data_source: str
    created_at: str
    dedup_key: str
    language: Language = "mr"
    is_demo_data: bool = False
    draft_message: Optional[str] = None
    approval_required: bool = True
    read: bool = False


class FarmWatchRunLog(BaseModel):
    run_id: str
    triggered_by: Literal["scheduled", "manual", "cron"]
    started_at: str
    finished_at: str
    decision: Literal["alerted", "no_action", "could_not_check"]
    decision_maker: Literal["gemini", "fallback_rule", "none"]
    decision_reason: str
    messages_created: int = 0
    tool_calls: List[FarmWatchToolLog] = Field(default_factory=list)


class FarmWatchStateResponse(BaseModel):
    settings: FarmWatchSettings
    inbox: List[FarmWatchInboxMessage] = Field(default_factory=list)
    run_logs: List[FarmWatchRunLog] = Field(default_factory=list)
    has_demo_followup: bool = False
    rain_warning_rule: str
    scheduler_mode: Literal["cloud_scheduler", "local_timer"]


class FarmWatchDeleteResponse(BaseModel):
    deleted: bool
    storage: Literal["firestore", "local"]


RecoveryStatus = Literal[
    "monitoring",
    "improving",
    "worsening",
    "escalated",
    "recovered",
]


class RecoveryCheckRecord(BaseModel):
    check_id: str
    checked_at: str
    verdict: Optional[str] = None
    summary: str = ""
    is_simulated: bool = False


class RecoveryActionLogEntry(BaseModel):
    step: int
    tool: str
    status: Literal["ok", "error", "blocked"]
    reason: str
    summary: str
    created_at: str


class RecoveryPendingApproval(BaseModel):
    approval_id: str
    kind: Literal["followup_reminder"] = "followup_reminder"
    next_check_date: str
    note: str
    status: Literal["pending", "approved", "declined"] = "pending"


class RecoveryCase(BaseModel):
    case_id: str
    uid: str
    session_id: str
    crop: CropType
    disease_text: str
    confidence: int = Field(ge=0, le=100)
    language: Language = "mr"
    village: str = ""
    district: str = ""
    location_consented: bool = False
    lat: Optional[float] = None
    lon: Optional[float] = None
    status: RecoveryStatus = "monitoring"
    current_plan: str = ""
    next_check_date: Optional[str] = None
    escalation_reason: Optional[str] = None
    pending_approval: Optional[RecoveryPendingApproval] = None
    checks: List[RecoveryCheckRecord] = Field(default_factory=list)
    action_log: List[RecoveryActionLogEntry] = Field(default_factory=list)
    created_at: str
    updated_at: str
    storage: Literal["firestore", "local"] = "local"


class RecoveryCaseCreateRequest(BaseModel):
    """Strict schema: never accepts uid/user_id from request body."""

    model_config = ConfigDict(extra="forbid")

    session_id: str = Field(min_length=1, max_length=64)
    crop: CropType
    disease_text: str = Field(min_length=1, max_length=300)
    confidence: int = Field(ge=0, le=100)
    language: Language = "mr"
    village: str = Field(default="", max_length=120)
    district: str = Field(default="", max_length=120)
    location_consented: bool = False
    lat: Optional[float] = None
    lon: Optional[float] = None


class RecoveryFollowupRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    language: Language = "mr"
    photo_consented: bool = False
    old_photo_base64: Optional[str] = None
    new_photo_base64: Optional[str] = None
    old_date: str = ""
    new_date: str = ""
    simulate_days_ahead: Optional[int] = Field(default=None, ge=1, le=30)


class RecoveryApprovalRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    approval_id: str = Field(min_length=1, max_length=64)
    decision: Literal["approved", "declined"]


class RecoveryCaseListResponse(BaseModel):
    cases: List[RecoveryCase] = Field(default_factory=list)
    storage: Literal["firestore", "local"] = "local"
    demo_simulation_enabled: bool = False


class RecoveryCaseRunResponse(BaseModel):
    case: RecoveryCase
    warning: Optional[str] = None
    demo_simulation_enabled: bool = False
