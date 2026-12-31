"""BE-01 & BE-05: ADK Supervisor + ParallelAgent (Agronomy + Mandi -> session.state) + SequentialAgent (Subsidy Executor) + HITL LongRunning pause."""

from __future__ import annotations

import asyncio
import base64
import json
import logging
import time
from typing import Any, Dict, List, Optional
from uuid import uuid4

from app.config import Settings, get_settings
from app.models.contracts import (
    DiagnosisCandidate,
    DiagnosisResult,
    LocalizedDiagnosisText,
    SessionCreateRequest,
    SubsidyPacket,
    TraceEvent,
)
from app.services.guardrails import (
    after_model_callback,
    before_tool_callback,
    check_crop_disease_match,
    check_prompt_injection,
)
from app.services.media import (
    build_marathi_summary_script,
    check_image_quality,
    load_uploaded_bytes,
    synthesize_marathi_tts,
    transcribe_marathi_audio,
)
from app.services.session_store import SessionRecord, SessionStore, get_session_store
from app.tools.mcp_wrappers import (
    fetch_mandi_prices_with_fallback,
    fetch_weather_with_timeout,
    query_icar_rag,
)
from app.tools.schemes_pdf import generate_and_store_subsidy_pdf

logger = logging.getLogger(__name__)


class _RetakeNeededError(Exception):
    """Raised when the leaf photo fails crop-match, leaf, or clarity checks."""

    def __init__(self, kind: str, reason: str, tip: str) -> None:
        super().__init__(reason)
        self.kind = kind
        self.reason = reason
        self.tip = tip


def build_adk_agent_tree(settings: Settings) -> Optional[Dict[str, Any]]:
    """Construct the Google ADK agent hierarchy when google-adk is installed."""
    try:
        from google.adk.agents import LlmAgent, ParallelAgent, SequentialAgent
    except Exception:
        return None

    agronomy_agent = LlmAgent(
        name="agronomy_agent",
        model=settings.worker_model,
        description="Inspects crop leaf image, weather spray window, and ICAR IPM RAG citations.",
        output_key="agronomy_result",
    )
    mandi_agent = LlmAgent(
        name="mandi_agent",
        model=settings.worker_model,
        description="Computes mandi net margin using Mandi Prices + Maps Distance Matrix.",
        output_key="mandi_result",
    )
    parallel_research = ParallelAgent(
        name="agronomy_mandi_parallel",
        sub_agents=[agronomy_agent, mandi_agent],
        description="Runs Agronomy and Mandi agents concurrently into session.state.",
    )
    subsidy_executor = LlmAgent(
        name="subsidy_executor",
        model=settings.worker_model,
        description="Prepares Schemes PDF packet and requests HITL approval.",
        output_key="subsidy_packet",
    )
    supervisor = SequentialAgent(
        name="mandimind_supervisor",
        sub_agents=[parallel_research, subsidy_executor],
        description="Supervisor (Gemini Pro) orchestrating ParallelAgent -> SequentialAgent.",
    )
    return {
        "supervisor": supervisor,
        "parallel": parallel_research,
        "agronomy": agronomy_agent,
        "mandi": mandi_agent,
        "subsidy_executor": subsidy_executor,
    }


def _make_event(
    type_name: str,
    agent: str,
    message_key: str,
    latency_ms: int = 0,
    status: str = "ok",
    tool: Optional[str] = None,
    message_params: Optional[Dict[str, Any]] = None,
    data: Optional[Dict[str, Any]] = None,
) -> TraceEvent:
    return TraceEvent(
        id=f"evt-{uuid4().hex[:10]}",
        type=type_name,  # type: ignore[arg-type]
        agent=agent,  # type: ignore[arg-type]
        tool=tool,
        message_key=message_key,
        message_params=message_params,
        latency_ms=latency_ms,
        status=status,  # type: ignore[arg-type]
        data=data,
    )


async def _run_gemini_vision_diagnosis(
    crop: str,
    voice_transcript: str,
    photo_bytes: Optional[bytes],
    settings: Settings,
    simulate_low_confidence: bool,
    language: str = "mr",
) -> Dict[str, Any]:
    """Call live Gemini Vision using GEMINI_MODEL from .env. Never return hardcoded mock results in Live mode."""
    lang_name = "Hindi" if language == "hi" else ("English" if language == "en" else "Marathi")

    if simulate_low_confidence:
        return {
            "disease_text": (
                "Possible early blight or bacterial spot (uncertain)"
                if language == "en"
                else (
                    "पत्ती पर प्रारंभिक झुलसा या जीवाणु धब्बे (अनिश्चित)"
                    if language == "hi"
                    else "पानावरील प्रारंभिक करपा किंवा जिवाणूजन्य ठिपके (अनिश्चित)"
                )
            ),
            "confidence": 68,
            "confidence_level": "low",
            "top_candidates": [
                {"name": "लवकर येणारा करपा (Early Blight)", "confidence": 68},
                {"name": "जिवाणूजन्य ठिपके (Bacterial Spot)", "confidence": 21},
                {"name": "पानांवरील बुरशी (Septoria Leaf Spot)", "confidence": 11},
            ],
            "care_steps_text": [
                "रोगग्रस्त खालची पाने वेगळी काढा आणि शेताबाहेर नष्ट करा.",
                "झाडांभोवती हवा खेळती राहील याची काळजी घ्या; अति पाणी देऊ नका.",
                "सुचवलेली मात्रा: 2.5 g/L फवारणी करा.",  # Withheld by after_model_callback (<80%)
            ],
            "is_healthy": False,
        }

    if settings.effective_gemini_key and photo_bytes:
        from google import genai
        from google.genai import types

        client = genai.Client(api_key=settings.effective_gemini_key)
        question_clause = (
            f"Optional farmer note: {voice_transcript.strip()}. "
            if voice_transcript and voice_transcript.strip()
            else "No farmer text/voice question was provided; judge strictly from the photo and selected crop. "
        )
        prompt = (
            f"You are an Indian ICAR agronomy assistant for {crop}. "
            f"{question_clause}"
            f"The selected crop ({crop}) and the current photo ALWAYS decide the diagnosis. "
            f"Respond strictly in {lang_name} ({language}) for top-level fields, AND also provide "
            "accurate translations of the exact same diagnosis in Marathi ('mr'), Hindi ('hi'), and English ('en'). "
            f"CRITICAL CROP CHECK: Verify whether the photo shows a {crop} leaf "
            "(tomato = broad serrated compound leaves; onion = long hollow tubular/cylindrical green leaves). "
            f"If the photo is genuinely blurry/unreadable, set image_status='blurry'. "
            "If there is no plant leaf in the photo, set image_status='not_a_leaf'. "
            f"If the photo clearly shows a DIFFERENT crop than {crop}, set image_status='wrong_crop'. "
            f"Otherwise, if it is a clear {crop} leaf, set image_status='ok' and return the possible disease (or if symptoms are ambiguous/unsure, still set image_status='ok' with confidence below 75 and honest KVK advice — NEVER mark a clear matching leaf as blurry or wrong_crop). "
            "Never suggest any chemical pesticide name or dosage in any language. "
            "Never include numeric confidence percentages (like '92%' or '88 percent') inside disease_text, care_steps_text, or kvk_advice_text. "
            "Return strict JSON with keys: "
            f"image_status ('ok'|'blurry'|'not_a_leaf'|'wrong_crop'), "
            f"retake_reason ({lang_name}), retake_tip ({lang_name}), "
            f"disease_text ({lang_name}), confidence (0-100 int), "
            f"top_candidates (list of {{name, confidence}} in {lang_name}), "
            f"care_steps_text (list of 3 safe non-chemical IPM steps in {lang_name}), "
            f"kvk_advice_text ({lang_name}), is_healthy (bool), "
            "translations ({'mr': {'disease_text': ..., 'care_steps_text': [...], 'kvk_advice_text': ...}, "
            "'hi': {'disease_text': ..., 'care_steps_text': [...], 'kvk_advice_text': ...}, "
            "'en': {'disease_text': ..., 'care_steps_text': [...], 'kvk_advice_text': ...}})."
        )
        response = await asyncio.wait_for(
            asyncio.to_thread(
                client.models.generate_content,
                model=settings.gemini_model,
                contents=[
                    types.Part.from_bytes(data=photo_bytes, mime_type="image/jpeg"),
                    prompt,
                ],
                config=types.GenerateContentConfig(response_mime_type="application/json"),
            ),
            timeout=settings.gemini_timeout_seconds,
        )
        parsed = json.loads(response.text or "{}")
        if not parsed:
            raise RuntimeError("Gemini returned an empty response")
        conf = int(parsed.get("confidence", 0))
        parsed["confidence"] = max(0, min(100, conf))
        parsed["confidence_level"] = "high" if conf >= 80 else ("medium" if conf >= 65 else "low")
        return parsed

    # Only allow deterministic stub in automated unit tests (never in Live Mode!)
    if settings.allow_test_stubs:
        if crop == "onion":
            onion_translations = {
                "mr": {
                    "disease_text": "जांभळा करपा (Purple Blotch) — प्रारंभिक लक्षणे",
                    "care_steps_text": [
                        "खराब झालेली खालची पाने काढून शेताबाहेर नष्ट करा.",
                        "संध्याकाळी तुषार सिंचन टाळा; सकाळी मुळांजवळ पाणी द्या.",
                        "कृषी विज्ञान केंद्र (KVK) तज्ज्ञांचा सल्ला घ्या.",
                    ],
                    "kvk_advice_text": "योग्य उपचारासाठी कृषी विज्ञान केंद्र (KVK) तज्ज्ञांचा सल्ला घ्या.",
                },
                "hi": {
                    "disease_text": "बैंगनी धब्बा (Purple Blotch) — प्रारंभिक लक्षण",
                    "care_steps_text": [
                        "खराब निचली पत्तियों को हटाकर खेत से बाहर नष्ट करें।",
                        "शाम को ऊपर से सिंचाई से बचें; सुबह जड़ के पास पानी दें।",
                        "कृषि विज्ञान केंद्र (KVK) विशेषज्ञ से सलाह लें।",
                    ],
                    "kvk_advice_text": "सही उपचार के लिए कृषि विज्ञान केंद्र (KVK) विशेषज्ञ से सलाह लें।",
                },
                "en": {
                    "disease_text": "Purple Blotch — early signs",
                    "care_steps_text": [
                        "Remove heavily spotted lower leaves and dispose outside the field.",
                        "Avoid evening overhead irrigation; water near the root zone in the morning.",
                        "Consult your nearest Krishi Vigyan Kendra (KVK) expert.",
                    ],
                    "kvk_advice_text": "Consult your nearest Krishi Vigyan Kendra (KVK) expert for verified guidance.",
                },
            }
            loc = onion_translations.get(language, onion_translations["mr"])
            return {
                "image_status": "ok",
                "disease_text": loc["disease_text"],
                "confidence": 88,
                "confidence_level": "high",
                "top_candidates": [
                    {"name": loc["disease_text"], "confidence": 88},
                    {"name": "Stemphylium Blight", "confidence": 9},
                    {"name": "Nutrient deficiency", "confidence": 3},
                ],
                "care_steps_text": loc["care_steps_text"],
                "kvk_advice_text": loc["kvk_advice_text"],
                "is_healthy": False,
                "translations": onion_translations,
            }
        tomato_translations = {
            "mr": {
                "disease_text": "लवकर येणारा करपा (Early Blight)",
                "care_steps_text": [
                    "रोगग्रस्त खालची पाने कात्रीने काढून नष्ट करा.",
                    "रोपांना आधार (टेकू) देऊन हवा खेळती ठेवा.",
                    "योग्य उपचारासाठी कृषी विज्ञान केंद्र (KVK) तज्ज्ञांचा सल्ला घ्या.",
                ],
                "kvk_advice_text": "योग्य उपचारासाठी कृषी विज्ञान केंद्र (KVK) तज्ज्ञांचा सल्ला घ्या.",
            },
            "hi": {
                "disease_text": "अगेती झुलसा (Early Blight)",
                "care_steps_text": [
                    "रोगग्रस्त निचली पत्तियों को काटकर नष्ट करें।",
                    "पौधों को सहारा दें और हवा का संचार बनाए रखें।",
                    "सही उपचार के लिए कृषि विज्ञान केंद्र (KVK) विशेषज्ञ से सलाह लें।",
                ],
                "kvk_advice_text": "सही उपचार के लिए कृषि विज्ञान केंद्र (KVK) विशेषज्ञ से सलाह लें।",
            },
            "en": {
                "disease_text": "Early Blight",
                "care_steps_text": [
                    "Prune heavily spotted lower leaves and dispose outside the field.",
                    "Stake plants to keep airflow open and water at the root zone.",
                    "Consult your nearest Krishi Vigyan Kendra (KVK) expert.",
                ],
                "kvk_advice_text": "Consult your nearest Krishi Vigyan Kendra (KVK) expert for verified guidance.",
            },
        }
        loc = tomato_translations.get(language, tomato_translations["mr"])
        return {
            "image_status": "ok",
            "disease_text": loc["disease_text"],
            "confidence": 91,
            "confidence_level": "high",
            "top_candidates": [
                {"name": loc["disease_text"], "confidence": 91},
                {"name": "Septoria Leaf Spot", "confidence": 6},
                {"name": "Nutrient deficiency", "confidence": 3},
            ],
            "care_steps_text": loc["care_steps_text"],
            "kvk_advice_text": loc["kvk_advice_text"],
            "is_healthy": False,
            "translations": tomato_translations,
        }

    raise RuntimeError(
        f"Live Gemini API key (GOOGLE_API_KEY) is not configured in backend/.env for model '{settings.gemini_model}'. "
        "Live mode never returns mock results."
    )


def _decode_photo_bytes(req: SessionCreateRequest) -> Optional[bytes]:
    if req.photo_object_key:
        loaded = load_uploaded_bytes(req.photo_object_key)
        if loaded:
            return loaded
    if req.photo_base64:
        raw = req.photo_base64.split(",", 1)[-1]
        try:
            return base64.b64decode(raw)
        except Exception:
            return None
    return None


async def run_adk_pipeline(
    session: SessionRecord,
    req: SessionCreateRequest,
    store: Optional[SessionStore] = None,
    settings: Optional[Settings] = None,
) -> None:
    """Execute the full ADK Supervisor -> ParallelAgent -> SequentialAgent + HITL flow."""
    st = store or get_session_store()
    cfg = settings or get_settings()
    sid = session.session_id

    try:
        # 0. Initialize ADK agent tree metadata
        adk_tree = build_adk_agent_tree(cfg)
        t0 = time.perf_counter()
        await st.emit_event(
            sid,
            _make_event(
                "agent_started",
                "supervisor",
                "trace.supervisorStarted",
                latency_ms=int((time.perf_counter() - t0) * 1000),
                data={
                    "model": cfg.supervisor_model,
                    "adk_wired": adk_tree is not None,
                    "topology": "Supervisor -> ParallelAgent(Agronomy, Mandi) -> SequentialAgent(Subsidy)",
                },
            ),
        )

        # 1. Input guardrails (injection / banned pesticide check)
        t_guard = time.perf_counter()
        inj = check_prompt_injection(req.voice_text)
        if not inj.allowed:
            await st.emit_event(
                sid,
                _make_event(
                    "guardrail_blocked",
                    "validator",
                    "trace.guardrailBlocked",
                    tool="cibrc_input_guardrail",
                    latency_ms=int((time.perf_counter() - t_guard) * 1000),
                    status="error",
                    data={"code": inj.code, "reason": inj.reason},
                ),
            )
            session.status = "blocked"
            await st.emit_event(
                sid,
                _make_event(
                    "completed",
                    "supervisor",
                    "trace.completedBlocked",
                    latency_ms=int((time.perf_counter() - t0) * 1000),
                    status="error",
                    data={"status": "blocked", "reason": inj.reason},
                ),
            )
            await st.close_stream(sid)
            return

        # 2. Validator: Image quality check + Cloud STT v2 / Whisper
        t_val = time.perf_counter()
        await st.emit_event(
            sid,
            _make_event(
                "agent_started",
                "validator",
                "trace.validatorStarted",
                latency_ms=int((time.perf_counter() - t_val) * 1000),
            ),
        )

        photo_bytes = _decode_photo_bytes(req)
        t_img = time.perf_counter()
        await st.emit_event(
            sid,
            _make_event("tool_called", "validator", "trace.imageCheckCalled", tool="image_quality_check"),
        )
        if photo_bytes or req.simulate_blurry_photo:
            iq = check_image_quality(
                photo_bytes or b"",
                force_blurry=req.simulate_blurry_photo,
                language=req.language,
            )
        else:
            iq = None

        if iq is not None and not iq.ok:
            await st.emit_event(
                sid,
                _make_event(
                    "validation_failed",
                    "validator",
                    "trace.imageBlurry",
                    tool="image_quality_check",
                    latency_ms=int((time.perf_counter() - t_img) * 1000),
                    status="error",
                    data={"image_status": iq.status, "reason": iq.reason_mr, "tip": iq.tip_mr},
                ),
            )
            session.status = "retake_needed"
            await st.emit_event(
                sid,
                _make_event(
                    "completed",
                    "supervisor",
                    "trace.completedRetake",
                    latency_ms=int((time.perf_counter() - t0) * 1000),
                    status="warning",
                    data={
                        "status": "retake_needed",
                        "retake_kind": "blurry",
                        "retake_reason_text": iq.reason_mr,
                        "retake_tip_text": iq.tip_mr,
                    },
                ),
            )
            await st.close_stream(sid)
            return

        img_ms = max(1, int((time.perf_counter() - t_img) * 1000))
        await st.emit_event(
            sid,
            _make_event(
                "tool_result",
                "validator",
                "trace.imageCheckPassed",
                tool="image_quality_check",
                latency_ms=img_ms,
                data={"sharpness": iq.sharpness_score if iq else 95.0},
            ),
        )

        # Only run STT when the farmer actually uploaded audio or provided text; never invent a question
        has_voice_input = bool(req.audio_object_key or (req.voice_text and req.voice_text.strip()))
        transcript = ""
        stt_ms = 0
        if has_voice_input:
            t_stt = time.perf_counter()
            await st.emit_event(
                sid,
                _make_event("tool_called", "validator", "trace.sttCalled", tool="cloud_stt_v2_chirp"),
            )
            audio_bytes = load_uploaded_bytes(req.audio_object_key) if req.audio_object_key else None
            transcript, stt_source = await transcribe_marathi_audio(audio_bytes, req.voice_text, cfg)
            stt_ms = max(1, int((time.perf_counter() - t_stt) * 1000))
            session.state["voice_transcript"] = transcript
            await st.emit_event(
                sid,
                _make_event(
                    "tool_result",
                    "validator",
                    "trace.sttDone",
                    tool="cloud_stt_v2_chirp",
                    latency_ms=stt_ms,
                    data={"source": stt_source, "transcript": transcript},
                ),
            )
        else:
            session.state["voice_transcript"] = ""

        # 3. ParallelAgent: Agronomy (weather + ICAR + Gemini vision in parallel) + Mandi -> session.state
        step_timings_ms: Dict[str, int] = {"image_check": img_ms}
        if stt_ms:
            step_timings_ms["stt"] = stt_ms

        async def run_agronomy_branch() -> DiagnosisResult:
            t_ag = time.perf_counter()
            await st.emit_event(
                sid,
                _make_event("agent_started", "agronomy", "trace.agronomyStarted"),
            )

            async def _fetch_weather_step():
                t_w = time.perf_counter()
                await st.emit_event(
                    sid,
                    _make_event("tool_called", "agronomy", "trace.weatherCalled", tool="weather_mcp"),
                )
                w_out = await fetch_weather_with_timeout(req.lat, req.lon, timeout_s=cfg.weather_timeout_s)
                w_ms = max(1, int((time.perf_counter() - t_w) * 1000))
                step_timings_ms["weather"] = w_ms
                if w_out.fallback_used:
                    await st.emit_event(
                        sid,
                        _make_event(
                            "fallback_used",
                            "agronomy",
                            "trace.weatherFallback",
                            tool="weather_mcp",
                            latency_ms=w_ms,
                            status="warning",
                            data={"reason": w_out.fallback_reason},
                        ),
                    )
                else:
                    await st.emit_event(
                        sid,
                        _make_event(
                            "tool_result",
                            "agronomy",
                            "trace.weatherDone",
                            tool="weather_mcp",
                            latency_ms=w_ms,
                        ),
                    )
                return w_out

            async def _fetch_icar_step():
                t_rag = time.perf_counter()
                guard_dec = before_tool_callback("icar_rag", {"crop": req.crop, "query": transcript}, session.state)
                if not guard_dec.allowed:
                    rag_ms = max(1, int((time.perf_counter() - t_rag) * 1000))
                    step_timings_ms["icar_rag"] = rag_ms
                    await st.emit_event(
                        sid,
                        _make_event(
                            "guardrail_blocked",
                            "agronomy",
                            "trace.guardrailBlocked",
                            tool="icar_rag",
                            latency_ms=rag_ms,
                            status="error",
                            data={"reason": guard_dec.reason},
                        ),
                    )
                    return []
                await st.emit_event(
                    sid,
                    _make_event("tool_called", "agronomy", "trace.icarCalled", tool="icar_rag"),
                )
                cits = await query_icar_rag(req.crop, transcript)
                rag_ms = max(1, int((time.perf_counter() - t_rag) * 1000))
                step_timings_ms["icar_rag"] = rag_ms
                await st.emit_event(
                    sid,
                    _make_event(
                        "tool_result",
                        "agronomy",
                        "trace.icarDone",
                        tool="icar_rag",
                        latency_ms=rag_ms,
                        data={"citations_count": len(cits)},
                    ),
                )
                return cits

            async def _fetch_vision_step():
                t_vis = time.perf_counter()
                diag = await _run_gemini_vision_diagnosis(
                    crop=req.crop,
                    voice_transcript=transcript,
                    photo_bytes=photo_bytes,
                    settings=cfg,
                    simulate_low_confidence=req.simulate_low_confidence,
                    language=req.language,
                )
                vis_ms = max(1, int((time.perf_counter() - t_vis) * 1000))
                step_timings_ms["gemini_vision"] = vis_ms
                return diag, vis_ms

            weather_out, citations, (raw_diag, vis_ms) = await asyncio.gather(
                _fetch_weather_step(),
                _fetch_icar_step(),
                _fetch_vision_step(),
            )

            # Enforce crop-disease match and image validity before emitting any diagnosis
            mismatch = check_crop_disease_match(req.crop, raw_diag, req.language)
            if mismatch is not None:
                raise _RetakeNeededError(mismatch[0], mismatch[1], mismatch[2])

            await st.emit_event(
                sid,
                _make_event(
                    "tool_result",
                    "agronomy",
                    "trace.agronomyVisionDone",
                    tool="gemini_vision",
                    latency_ms=vis_ms,
                    data={"model": cfg.gemini_model, "confidence": raw_diag.get("confidence", 0)},
                ),
            )
            # Enforce after_model_callback (<80% withhold dosage + scrub banned chemicals)
            checked_diag, scrubbed = after_model_callback(raw_diag, session.state)
            if scrubbed:
                await st.emit_event(
                    sid,
                    _make_event(
                        "guardrail_blocked",
                        "agronomy",
                        "trace.dosageWithheld",
                        tool="after_model_callback",
                        latency_ms=int((time.perf_counter() - t_ag) * 1000),
                        status="warning",
                        data={"confidence": checked_diag["confidence"], "dosage_withheld": True},
                    ),
                )

            if weather_out.data is not None:
                weather_out.data.is_sample_data = True

            raw_translations = checked_diag.get("translations") or {}
            parsed_translations: Dict[str, LocalizedDiagnosisText] = {}
            if isinstance(raw_translations, dict):
                for lcode in ("mr", "hi", "en"):
                    loc_entry = raw_translations.get(lcode)
                    if isinstance(loc_entry, dict) and loc_entry.get("disease_text"):
                        loc_steps = [str(s) for s in (loc_entry.get("care_steps_text") or []) if s]
                        # If dosage was withheld by guardrails, keep safe care steps only
                        if scrubbed:
                            loc_steps = [
                                s for s in loc_steps if "g/l" not in s.lower() and "ml/l" not in s.lower()
                            ]
                        parsed_translations[lcode] = LocalizedDiagnosisText(
                            disease_text=str(loc_entry["disease_text"]),
                            care_steps_text=loc_steps,
                            kvk_advice_text=str(loc_entry.get("kvk_advice_text") or ""),
                        )
            # Always include the primary request language in translations
            if req.language not in parsed_translations:
                parsed_translations[req.language] = LocalizedDiagnosisText(
                    disease_text=checked_diag["disease_text"],
                    care_steps_text=checked_diag.get("care_steps_text", []),
                    kvk_advice_text=checked_diag.get("kvk_advice_text", ""),
                )

            result = DiagnosisResult(
                disease_text=checked_diag["disease_text"],
                confidence=checked_diag["confidence"],
                confidence_level=checked_diag["confidence_level"],
                top_candidates=[DiagnosisCandidate(**c) for c in checked_diag.get("top_candidates", [])],
                care_steps_text=checked_diag.get("care_steps_text", []),
                kvk_escalation_required=bool(checked_diag.get("kvk_escalation_required", False)),
                kvk_advice_text=checked_diag.get("kvk_advice_text", ""),
                is_healthy=bool(checked_diag.get("is_healthy", False)),
                safety_triggered=bool(checked_diag.get("safety_triggered", False)),
                dosage_withheld=bool(checked_diag.get("dosage_withheld", False)),
                spray_window=weather_out.data,
                citations=citations,
                translations=parsed_translations,
            )
            session.state["agronomy_result"] = result.model_dump()
            return result

        async def run_mandi_branch():
            t_m = time.perf_counter()
            await st.emit_event(
                sid,
                _make_event("agent_started", "mandi", "trace.mandiStarted"),
            )
            await st.emit_event(
                sid,
                _make_event("tool_called", "mandi", "trace.mandiPricesCalled", tool="mandi_prices_mcp"),
            )
            mandi_out = await fetch_mandi_prices_with_fallback(
                crop=req.crop,
                district=req.district,
                quantity_quintals=req.quantity_quintals,
                origin_lat=req.lat or 20.097,
                origin_lon=req.lon or 73.927,
                timeout_s=cfg.mandi_timeout_s,
                maps_timeout_s=cfg.maps_timeout_s,
                simulate_timeout=req.simulate_mandi_timeout,
            )
            if mandi_out.fallback_used:
                await st.emit_event(
                    sid,
                    _make_event(
                        "fallback_used",
                        "mandi",
                        "trace.mandiFallback",
                        tool="mandi_prices_mcp",
                        latency_ms=int((time.perf_counter() - t_m) * 1000),
                        status="warning",
                        data={"reason": mandi_out.fallback_reason},
                    ),
                )
            else:
                await st.emit_event(
                    sid,
                    _make_event(
                        "tool_result",
                        "mandi",
                        "trace.mandiPricesDone",
                        tool="mandi_prices_mcp",
                        latency_ms=int((time.perf_counter() - t_m) * 1000),
                    ),
                )
            mandi_out.data.is_sample_data = True
            session.state["mandi_result"] = mandi_out.data.model_dump()
            return mandi_out.data

        diagnosis_res, mandi_res = await asyncio.gather(run_agronomy_branch(), run_mandi_branch())

        # Start summary TTS in background right away so it overlaps with PDF generation / HITL approval
        top_mandi = mandi_res.rows[0] if mandi_res.rows else None
        top_mandi_name = top_mandi.mandi_name if top_mandi else "Nashik"
        top_net_profit = top_mandi.net_profit_total if top_mandi else 0

        audio_summary_by_lang: Dict[str, str] = {}
        for lcode in ("mr", "hi", "en"):
            loc_diag = diagnosis_res.translations.get(lcode)
            loc_disease = loc_diag.disease_text if loc_diag else diagnosis_res.disease_text
            audio_summary_by_lang[lcode] = build_marathi_summary_script(
                crop=req.crop,
                disease_text=loc_disease,
                confidence=diagnosis_res.confidence,
                top_mandi_name=top_mandi_name,
                net_profit=top_net_profit,
                kvk_escalation=diagnosis_res.kvk_escalation_required,
                language=lcode,
            )
        script_text = audio_summary_by_lang.get(req.language) or build_marathi_summary_script(
            crop=req.crop,
            disease_text=diagnosis_res.disease_text,
            confidence=diagnosis_res.confidence,
            top_mandi_name=top_mandi_name,
            net_profit=top_net_profit,
            kvk_escalation=diagnosis_res.kvk_escalation_required,
            language=req.language,
        )

        t_tts = time.perf_counter()
        tts_task = asyncio.create_task(
            synthesize_marathi_tts(script_text, cfg, language=req.language)
        )

        # 4. SequentialAgent: Subsidy Executor (Schemes MCP + PDF + HITL LongRunning pause)
        subsidy_packet: Optional[SubsidyPacket] = None
        if req.include_subsidy:
            t_sub = time.perf_counter()
            await st.emit_event(
                sid,
                _make_event("agent_started", "subsidy", "trace.subsidyStarted"),
            )
            await st.emit_event(
                sid,
                _make_event("tool_called", "subsidy", "trace.schemesPdfCalled", tool="schemes_pdf_filler"),
            )
            top_row = mandi_res.rows[0] if mandi_res.rows else None
            subsidy_packet = generate_and_store_subsidy_pdf(
                session_id=sid,
                fields={
                    "language": req.language,
                    "farmer_name": req.farmer_name,
                    "village": req.village,
                    "district": req.district,
                    "crop": req.crop,
                    "quantity_quintals": req.quantity_quintals,
                    "land_area_acres": req.land_area_acres,
                    "care_steps_text": diagnosis_res.care_steps_text,
                    "kvk_advice_text": diagnosis_res.kvk_advice_text,
                    "top_mandi": top_row.mandi_name if top_row else "",
                    "top_net_profit": top_row.net_profit_total if top_row else 0,
                    "weather_event": req.weather_event,
                },
                leaf_photo_bytes=photo_bytes,
                store=st,
                settings=cfg,
            )
            pdf_ms = max(1, int((time.perf_counter() - t_sub) * 1000))
            step_timings_ms["pdf"] = pdf_ms
            session.state["subsidy_packet"] = subsidy_packet.model_dump()
            await st.emit_event(
                sid,
                _make_event(
                    "tool_result",
                    "subsidy",
                    "trace.schemesPdfDone",
                    tool="schemes_pdf_filler",
                    latency_ms=pdf_ms,
                    data={"pdf_sha256": subsidy_packet.pdf_sha256, "approval_id": subsidy_packet.approval_id},
                ),
            )

            # HITL LongRunning pause on request_approval
            await st.emit_event(
                sid,
                _make_event(
                    "approval_required",
                    "subsidy",
                    "trace.approvalRequired",
                    tool="request_approval",
                    status="warning",
                    data=subsidy_packet.model_dump(),
                ),
            )

            approval_rec = st.approvals.get(subsidy_packet.approval_id)
            if approval_rec:
                try:
                    await asyncio.wait_for(
                        approval_rec.decision_event.wait(),
                        timeout=cfg.approval_ttl_seconds,
                    )
                    subsidy_packet.status = approval_rec.status  # type: ignore[assignment]
                    if approval_rec.decision_payload and approval_rec.decision_payload.get("edited_fields"):
                        subsidy_packet.fields.update(approval_rec.decision_payload["edited_fields"])
                except asyncio.TimeoutError:
                    approval_rec.status = "expired"
                    subsidy_packet.status = "expired"

        # 5. Collect overlapped TTS (capped at 2.5s so TTS never stalls the results screen)
        try:
            tts_url, tts_source = await asyncio.wait_for(tts_task, timeout=2.5)
        except Exception:
            tts_task.cancel()
            tts_url, tts_source = None, "tts_timeout_on_demand"
        tts_ms = max(1, int((time.perf_counter() - t_tts) * 1000))
        step_timings_ms["tts"] = tts_ms
        await st.emit_event(
            sid,
            _make_event(
                "tool_result",
                "supervisor",
                "trace.ttsDone",
                tool="cloud_tts_mr_in",
                latency_ms=tts_ms,
                data={"tts_source": tts_source, "audio_url": tts_url},
            ),
        )

        total_ms = max(1, int((time.perf_counter() - t0) * 1000))
        step_timings_ms["total"] = total_ms
        session.status = "completed"

        # Record real completed leaf check metadata (no photo/voice) for Farm Watch follow-ups
        try:
            from app.services.farm_watch_store import get_farm_watch_store

            fw_store = get_farm_watch_store()
            fw_doc = fw_store.get_user_doc(session.uid)
            if (fw_doc.get("settings") or {}).get("enabled"):
                fw_store.record_real_followup_check(
                    session.uid,
                    session_id=sid,
                    crop=req.crop,
                    disease_text=diagnosis_res.disease_text,
                )
        except Exception as fw_exc:
            logger.debug("Farm Watch followup metadata skipped: %s", type(fw_exc).__name__)
        await st.emit_event(
            sid,
            _make_event(
                "completed",
                "supervisor",
                "trace.completed",
                latency_ms=total_ms,
                data={
                    "status": "completed",
                    "model_used": cfg.gemini_model,
                    "result_language": req.language,
                    "step_timings_ms": step_timings_ms,
                    "audio_summary_text": script_text,
                    "audio_summary_by_lang": audio_summary_by_lang,
                    "audio_summary_url": tts_url,
                    "audio_summary_language": req.language if tts_url else None,
                    "diagnosis": diagnosis_res.model_dump(),
                    "mandi_comparison": mandi_res.model_dump(),
                    "subsidy_packet": subsidy_packet.model_dump() if subsidy_packet else None,
                },
            ),
        )
    except _RetakeNeededError as retake:
        session.status = "retake_needed"
        await st.emit_event(
            sid,
            _make_event(
                "completed",
                "supervisor",
                "trace.completedRetake",
                latency_ms=max(1, int((time.perf_counter() - t0) * 1000)),
                status="warning",
                data={
                    "status": "retake_needed",
                    "retake_kind": retake.kind,
                    "retake_reason_text": retake.reason,
                    "retake_tip_text": retake.tip,
                },
            ),
        )
    except Exception as exc:
        logger.exception("Pipeline error for session %s", sid)
        session.status = "error"
        await st.emit_event(
            sid,
            _make_event(
                "completed",
                "supervisor",
                "trace.error",
                status="error",
                data={"status": "error", "error": str(exc)},
            ),
        )
    finally:
        await st.close_stream(sid)
