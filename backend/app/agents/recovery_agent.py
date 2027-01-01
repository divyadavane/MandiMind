"""Crop Recovery Agent: true Gemini function-calling loop (Observe -> Decide -> Tool -> Record -> Decide).

Key guarantees:
- Uses native Gemini tool/function calling (not a hardcoded sequence), hard-capped at MAX_TOOL_CALLS = 5.
- 5 tools: get_case, get_weather (Google Weather -> Open-Meteo fallback, never fabricated),
  compare_progress (reuses compare_crop_progress), schedule_followup (approval-gated), escalate.
- Backend-enforced escalation whenever confidence < 80 (0-100 scale, matching guardrails.py)
  or crop is worsening, even if the model skips escalate or hits the 5-call limit.
- Dedicated multilingual (en/hi/mr) chemical & dosage filter: replaces unsafe output with a fixed safe message.
- Handles Gemini timeouts and quota/429 errors cleanly without losing the saved case.
- Labels 1800-180-1551 accurately as Kisan Call Centre (not KVK).
"""

from __future__ import annotations

import asyncio
import json
import logging
import re
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple
from uuid import uuid4

import httpx

from app.agents.farm_watch import _tool_fetch_rain_forecast
from app.agents.progress import (
    ProgressAiUnavailableError,
    ProgressValidationError,
    compare_crop_progress,
)
from app.config import Settings, get_settings
from app.models.contracts import (
    FarmWatchSettings,
    Language,
    RecoveryActionLogEntry,
    RecoveryCase,
    RecoveryCheckRecord,
    RecoveryPendingApproval,
    RecoveryStatus,
    utc_now_iso,
)
from app.services.guardrails import BANNED_PESTICIDES, CIBRC_ALLOWLIST
from app.services.recovery_store import RecoveryStore, get_recovery_store

logger = logging.getLogger(__name__)

MAX_TOOL_CALLS = 5
LOW_CONFIDENCE_THRESHOLD = 80  # 0-100 scale matching backend/app/services/guardrails.py

OPEN_METEO_FORECAST_URL = "https://api.open-meteo.com/v1/forecast"

# Comprehensive chemical / pesticide / fungicide / dose terms across English, Marathi, and Hindi
_CHEMICAL_TERMS_ALL_LANGS = (
    set(BANNED_PESTICIDES)
    | set(CIBRC_ALLOWLIST.keys())
    | {
        # English
        "fungicide",
        "insecticide",
        "pesticide",
        "bactericide",
        "herbicide",
        "chemical spray",
        "mancozeb",
        "carbendazim",
        "chlorothalonil",
        "copper oxychloride",
        "azoxystrobin",
        "imidacloprid",
        "thiamethoxam",
        "metalaxyl",
        "propiconazole",
        "tebuconazole",
        "bordeaux",
        "dimethoate",
        "profenofos",
        "cypermethrin",
        "streptocycline",
        # Marathi
        "बुरशीनाशक",
        "कीटकनाशक",
        "रासायनिक फवारणी",
        "मॅन्कोझेब",
        "कार्बेन्डाझिम",
        "कॉपर ऑक्सीक्लोराईड",
        "इमिडाक्लोप्रिड",
        "औषध मात्रा",
        "फवारणीचे औषध",
        # Hindi
        "फफूंदनाशक",
        "कीटनाशक",
        "रासायनिक छिड़काव",
        "मैनकोज़ेब",
        "मैंकोजेब",
        "कार्बेन्डाजिम",
        "कॉपर ऑक्सीक्लोराइड",
        "इमिडाक्लोप्रिड",
        "दवा की मात्रा",
        "छिड़काव की दवा",
    }
)

_DOSE_REGEX_ALL_LANGS = re.compile(
    r"(?:\b\d+(?:\.\d+)?\s*(?:ml|g|gm|grams?|mg|kg|tsp|tbsp|cc)\b)"
    r"|(?:\d+(?:\.\d+)?\s*(?:मिली|ग्रॅम|ग्राम|लिटर|लीटर|चमचा|चम्मच))"
    r"|(?:\b(?:per\s+lit(?:er|re)|per\s+acre|per\s+pump|ml/l|g/l|gm/l)\b)"
    r"|(?:प्रति\s*(?:लिटर|लीटर|पंप|एकर|एकड़))",
    re.IGNORECASE,
)

SAFE_FIXED_RECOVERY_MESSAGE: Dict[Language, str] = {
    "mr": (
        "खराब झालेली खालची पाने वेगळी काढा, झाडांभोवती हवा खेळती ठेवा आणि मुळांजवळ मर्यादित पाणी द्या. "
        "कोणत्याही औषधासाठी किंवा मात्रेसाठी कृपया स्थानिक कृषी अधिकारी किंवा किसान कॉल सेंटर (1800-180-1551) यांच्याशी संपर्क साधा."
    ),
    "hi": (
        "खराब निचली पत्तियाँ हटाएँ, पौधों के बीच हवा का संचार बनाए रखें और जड़ के पास सीमित सिंचाई करें। "
        "किसी भी दवा या मात्रा के लिए कृपया स्थानीय कृषि अधिकारी या किसान कॉल सेंटर (1800-180-1551) से संपर्क करें।"
    ),
    "en": (
        "Remove heavily affected lower leaves, keep airflow open around plants, and water only at the root zone. "
        "For any verified treatment or dosage, please contact your local agriculture officer or Kisan Call Centre (1800-180-1551)."
    ),
}

ESCALATION_GUIDANCE: Dict[Language, str] = {
    "mr": (
        "कृपया तुमच्या स्थानिक कृषी अधिकाऱ्यांना पीक दाखवा किंवा किसान कॉल सेंटर (1800-180-1551) वर संपर्क साधा."
    ),
    "hi": (
        "कृपया अपनी फसल स्थानीय कृषि अधिकारी को दिखाएँ या किसान कॉल सेंटर (1800-180-1551) पर संपर्क करें।"
    ),
    "en": (
        "Please consult your local agriculture officer or call the Kisan Call Centre (1800-180-1551) for verified guidance."
    ),
}


def enforce_no_chemical_or_dose(text: str, language: Language) -> Tuple[str, bool]:
    """Check English, Hindi & Marathi text for any chemical name or dose.

    If detected, replaces the ENTIRE output with SAFE_FIXED_RECOVERY_MESSAGE[language].
    Also strips stray percentage numbers.
    """
    if not text or not text.strip():
        return SAFE_FIXED_RECOVERY_MESSAGE.get(language, SAFE_FIXED_RECOVERY_MESSAGE["mr"]), False
    lowered = text.lower()
    if any(term in lowered for term in _CHEMICAL_TERMS_ALL_LANGS) or _DOSE_REGEX_ALL_LANGS.search(text):
        return SAFE_FIXED_RECOVERY_MESSAGE.get(language, SAFE_FIXED_RECOVERY_MESSAGE["mr"]), True
    # Strip any percentages so numeric confidence never leaks
    cleaned = re.sub(r"\b\d+(?:\.\d+)?\s*(?:%|percent|टक्के|प्रतिशत)\b|\d+(?:\.\d+)?%", "", text, flags=re.IGNORECASE)
    cleaned = re.sub(r"\s{2,}", " ", cleaned).strip()
    return cleaned or SAFE_FIXED_RECOVERY_MESSAGE.get(language, SAFE_FIXED_RECOVERY_MESSAGE["mr"]), False


async def _fetch_open_meteo_forecast(lat: float, lon: float) -> Dict[str, Any]:
    """Free Open-Meteo 48h precipitation forecast fallback (no API key required)."""
    async with httpx.AsyncClient(timeout=6.0) as client:
        resp = await client.get(
            OPEN_METEO_FORECAST_URL,
            params={
                "latitude": lat,
                "longitude": lon,
                "hourly": "precipitation_probability,precipitation",
                "forecast_days": 2,
                "timezone": "auto",
            },
        )
    if resp.status_code != 200:
        return {"ok": False, "error": f"Open-Meteo returned HTTP {resp.status_code}"}
    data = resp.json()
    hourly = data.get("hourly") or {}
    probs = [float(p or 0) for p in (hourly.get("precipitation_probability") or [])[:24]]
    precips = [float(p or 0) for p in (hourly.get("precipitation") or [])[:24]]
    if not probs and not precips:
        return {"ok": False, "error": "Open-Meteo returned empty forecast"}
    max_prob = max(probs) if probs else 0.0
    max_hourly = max(precips) if precips else 0.0
    total_24h = sum(precips) if precips else 0.0
    rain_expected = max_prob >= 60 or max_hourly >= 2.0 or total_24h >= 5.0
    return {
        "ok": True,
        "source": "Open-Meteo",
        "rain_expected": rain_expected,
        "max_prob_pct": int(round(max_prob)),
        "max_hourly_mm": round(max_hourly, 1),
        "total_24h_mm": round(total_24h, 1),
    }


async def _tool_get_weather(case: RecoveryCase, cfg: Settings) -> Dict[str, Any]:
    """Tool 2: Try existing Google Weather forecast first, else Open-Meteo; never fabricate data."""
    if case.location_consented and case.lat is not None and case.lon is not None:
        if (cfg.google_weather_api_key or "").strip():
            fw_settings = FarmWatchSettings(
                enabled=True,
                language=case.language,
                crop=case.crop,
                village=case.village,
                district=case.district,
                location_consented=True,
                lat=case.lat,
                lon=case.lon,
            )
            log, data = await _tool_fetch_rain_forecast(fw_settings, cfg)
            if log.status == "ok" and data is not None:
                return {
                    "ok": True,
                    "source": "Google Weather",
                    "rain_expected": bool(data.get("warning_triggered")),
                    "max_prob_pct": data.get("max_prob_pct", 0),
                    "max_hourly_mm": data.get("max_hourly_mm", 0.0),
                    "total_24h_mm": data.get("total_24h_mm", 0.0),
                }
        try:
            return await _fetch_open_meteo_forecast(case.lat, case.lon)
        except Exception as exc:
            return {"ok": False, "error": f"Weather fetch failed ({type(exc).__name__})"}

    return {
        "ok": False,
        "error": "Farm GPS location is not available (location consent not granted or coordinates missing).",
    }


def _build_gemini_tool_declarations():
    from google.genai import types

    return [
        types.Tool(
            function_declarations=[
                types.FunctionDeclaration(
                    name="get_case",
                    description="Read the current recovery case: crop, diagnosis, confidence (0-100), status, and past checks.",
                    parameters=types.Schema(type=types.Type.OBJECT, properties={}),
                ),
                types.FunctionDeclaration(
                    name="get_weather",
                    description="Fetch the next 24h rain forecast for the farm's location.",
                    parameters=types.Schema(type=types.Type.OBJECT, properties={}),
                ),
                types.FunctionDeclaration(
                    name="compare_progress",
                    description="Compare the earlier leaf photo with the newly uploaded follow-up photo.",
                    parameters=types.Schema(type=types.Type.OBJECT, properties={}),
                ),
                types.FunctionDeclaration(
                    name="schedule_followup",
                    description="Propose a dated follow-up check reminder for the farmer to approve (never auto-scheduled).",
                    parameters=types.Schema(
                        type=types.Type.OBJECT,
                        properties={
                            "days_from_now": types.Schema(
                                type=types.Type.INTEGER,
                                description="Recommended number of days until the next leaf photo check (1 to 14).",
                            ),
                            "reason": types.Schema(
                                type=types.Type.STRING,
                                description="Short one-line reason why this check date is recommended.",
                            ),
                        },
                        required=["days_from_now", "reason"],
                    ),
                ),
                types.FunctionDeclaration(
                    name="escalate",
                    description="Escalate the case to a local agriculture officer and Kisan Call Centre (1800-180-1551) when confidence is low (<80) or the crop is worsening.",
                    parameters=types.Schema(
                        type=types.Type.OBJECT,
                        properties={
                            "reason": types.Schema(
                                type=types.Type.STRING,
                                description="Short one-line reason for escalating.",
                            ),
                        },
                        required=["reason"],
                    ),
                ),
            ]
        )
    ]


def _parse_final_model_json(text: str) -> Dict[str, Any]:
    cleaned = (text or "").strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", cleaned, flags=re.DOTALL).strip()
    try:
        parsed = json.loads(cleaned)
        return parsed if isinstance(parsed, dict) else {}
    except Exception:
        return {}


async def _invoke_gemini_turn(
    *,
    contents: List[Any],
    system_instruction: str,
    tools: List[Any],
    cfg: Settings,
):
    """Single Gemini function-calling turn (separated for clean mocking in tests)."""
    from google import genai
    from google.genai import types

    if not cfg.effective_gemini_key:
        raise RuntimeError("GEMINI_KEY_MISSING")

    client = genai.Client(api_key=cfg.effective_gemini_key)
    return await asyncio.wait_for(
        asyncio.to_thread(
            client.models.generate_content,
            model=cfg.gemini_model,
            contents=contents,
            config=types.GenerateContentConfig(
                tools=tools,
                system_instruction=system_instruction,
                temperature=0.2,
            ),
        ),
        timeout=cfg.gemini_timeout_seconds,
    )


def _classify_ai_error(exc: Exception, language: Language) -> str:
    msg = str(exc).lower()
    if isinstance(exc, asyncio.TimeoutError) or "timeout" in msg:
        if language == "mr":
            return "AI प्रतिसादाला वेळ लागला (timeout). तुमचा केस सुरक्षित जतन केला आहे — कृपया थोड्या वेळाने पुन्हा प्रयत्न करा."
        if language == "hi":
            return "AI से उत्तर मिलने में समय लग गया (timeout)। आपका केस सुरक्षित सहेजा गया है — कृपया थोड़ी देर बाद फिर प्रयास करें।"
        return "AI request timed out. Your case is safely saved — please try again shortly."
    if "429" in msg or "quota" in msg or "resource_exhausted" in msg:
        if language == "mr":
            return "AI कोटा तात्पुरता संपला आहे. तुमचा केस सुरक्षित जतन केला आहे — कृपया थोड्या वेळाने पुन्हा प्रयत्न करा."
        if language == "hi":
            return "AI कोटा अस्थायी रूप से पूरा हो गया है। आपका केस सुरक्षित सहेजा गया है — कृपया थोड़ी देर बाद फिर प्रयास करें।"
        return "AI quota limit reached temporarily. Your case is safely saved — please try again later."
    if "gemini_key_missing" in msg:
        return "Live Gemini API key is not configured on the backend. Case saved without AI plan."
    if language == "mr":
        return "AI सेवेशी संपर्क होऊ शकला नाही. तुमचा केस सुरक्षित जतन केला आहे."
    if language == "hi":
        return "AI सेवा से संपर्क नहीं हो सका। आपका केस सुरक्षित सहेजा गया है।"
    return "Could not reach the AI service. Your case is safely saved."


async def run_recovery_agent(
    case: RecoveryCase,
    *,
    trigger: str = "initial",
    old_photo_base64: Optional[str] = None,
    new_photo_base64: Optional[str] = None,
    old_date: str = "",
    new_date: str = "",
    reference_now: Optional[datetime] = None,
    is_simulated: bool = False,
    store: Optional[RecoveryStore] = None,
    settings: Optional[Settings] = None,
) -> Tuple[RecoveryCase, Optional[str]]:
    """Run the Observe -> Decide -> Tool -> Record -> Decide loop (max 5 tool calls).

    Returns (persisted_case, optional_warning). Never loses the case on AI error.
    """
    from google.genai import types

    st = store or get_recovery_store()
    cfg = settings or get_settings()
    now_dt = reference_now or datetime.now(timezone.utc)
    lang: Language = case.language
    lang_name = "Hindi" if lang == "hi" else ("English" if lang == "en" else "Marathi")

    working_case = case.model_copy(deep=True)
    new_logs: List[RecoveryActionLogEntry] = []
    step_counter = len(working_case.action_log)
    tool_calls_made = 0
    last_progress_verdict: Optional[str] = None
    model_escalated = False
    warning_msg: Optional[str] = None

    has_followup_photos = bool(old_photo_base64 and new_photo_base64)
    system_instruction = (
        f"You are the MandiMind Crop Recovery Agent helping a farmer track a {working_case.crop} crop until it recovers. "
        f"Write all farmer-facing text strictly in {lang_name} ({lang}). "
        "You have 5 tools: get_case, get_weather, compare_progress, schedule_followup, escalate. "
        f"You may call at most {MAX_TOOL_CALLS} tools in total per run. "
        "Observe -> decide which tool is useful -> inspect result -> decide next step. "
        "STRICT SAFETY RULES: "
        "1. NEVER mention any pesticide, fungicide, insecticide, chemical name, or dose in any language. "
        "2. If confidence < 80 or compare_progress shows 'looks_worse', call escalate to advise contacting a local agriculture officer or Kisan Call Centre (1800-180-1551). "
        "3. Never fabricate weather or photo results if a tool returns ok=false; honestly say it was unavailable. "
        "4. Use schedule_followup to propose a next check date (requires farmer approval). "
        "When finished calling tools, reply with strict JSON ONLY: "
        '{"status": "monitoring"|"improving"|"worsening"|"escalated"|"recovered", '
        '"current_plan": "<2-3 short non-chemical steps in ' + lang_name + '>", '
        '"summary_reason": "<one-line reason>"}'
    )

    sim_note = f" (Simulated date: {now_dt.date().isoformat()})" if is_simulated else ""
    user_prompt = (
        f"Trigger: {trigger}{sim_note}. Current date: {now_dt.date().isoformat()}. "
        f"Crop: {working_case.crop}. Initial diagnosis: {working_case.disease_text}. "
        f"Follow-up photos attached: {'yes' if has_followup_photos else 'no'}. "
        "Use your tools to inspect the case, check weather (and compare progress if follow-up photos are attached), "
        "and decide the safe recovery plan."
    )

    tools = _build_gemini_tool_declarations()
    contents: List[Any] = [types.Content(role="user", parts=[types.Part.from_text(text=user_prompt)])]
    final_parsed: Dict[str, Any] = {}

    try:
        for _turn in range(MAX_TOOL_CALLS + 2):
            resp = await _invoke_gemini_turn(
                contents=contents,
                system_instruction=system_instruction,
                tools=tools,
                cfg=cfg,
            )

            fn_calls = list(getattr(resp, "function_calls", None) or [])
            if not fn_calls:
                final_parsed = _parse_final_model_json(getattr(resp, "text", "") or "")
                break

            # Append model's tool-call turn to conversation
            candidates = getattr(resp, "candidates", None) or []
            if candidates and getattr(candidates[0], "content", None):
                contents.append(candidates[0].content)

            fn_response_parts: List[Any] = []
            limit_hit = False

            for call in fn_calls:
                fn_name = str(getattr(call, "name", "") or "")
                fn_args = dict(getattr(call, "args", None) or {})

                if tool_calls_made >= MAX_TOOL_CALLS:
                    limit_hit = True
                    step_counter += 1
                    new_logs.append(
                        RecoveryActionLogEntry(
                            step=step_counter,
                            tool=fn_name or "step_limit",
                            status="blocked",
                            reason=f"Stopped at maximum {MAX_TOOL_CALLS} tool calls per run.",
                            summary="Step limit reached.",
                            created_at=utc_now_iso(),
                        )
                    )
                    fn_response_parts.append(
                        types.Part.from_function_response(
                            name=fn_name or "step_limit",
                            response={"ok": False, "error": f"Maximum {MAX_TOOL_CALLS} tool calls reached. Provide final JSON now."},
                        )
                    )
                    break

                tool_calls_made += 1
                step_counter += 1
                tool_result: Dict[str, Any]
                log_status = "ok"
                log_reason = ""
                log_summary = ""

                if fn_name == "get_case":
                    tool_result = {
                        "ok": True,
                        "case_id": working_case.case_id,
                        "crop": working_case.crop,
                        "disease_text": working_case.disease_text,
                        "confidence": working_case.confidence,
                        "status": working_case.status,
                        "past_checks": [c.model_dump() for c in working_case.checks[-5:]],
                    }
                    log_reason = "Reviewed current diagnosis, confidence, and past checks."
                    log_summary = f"Status: {working_case.status}, checks: {len(working_case.checks)}"

                elif fn_name == "get_weather":
                    tool_result = await _tool_get_weather(working_case, cfg)
                    if tool_result.get("ok"):
                        rain_flag = "Rain expected" if tool_result.get("rain_expected") else "No rain warning"
                        log_reason = f"Checked 24h farm weather via {tool_result.get('source')}."
                        log_summary = f"{rain_flag} (total {tool_result.get('total_24h_mm', 0)} mm)"
                    else:
                        log_status = "error"
                        log_reason = "Weather forecast unavailable (not fabricated)."
                        log_summary = str(tool_result.get("error") or "Weather tool failed")

                elif fn_name == "compare_progress":
                    if not has_followup_photos:
                        tool_result = {"ok": False, "error": "No follow-up photo pair was provided for this run."}
                        log_status = "error"
                        log_reason = "Skipped comparison because a photo is missing."
                        log_summary = tool_result["error"]
                    else:
                        try:
                            cmp_res = await compare_crop_progress(
                                crop=working_case.crop,
                                language=lang,
                                old_photo_base64=old_photo_base64,
                                new_photo_base64=new_photo_base64,
                                old_date=old_date or working_case.created_at,
                                new_date=new_date or now_dt.isoformat(),
                                previous_disease=working_case.disease_text,
                                settings=cfg,
                            )
                            last_progress_verdict = cmp_res.status
                            safe_reason, _ = enforce_no_chemical_or_dose(cmp_res.reason, lang)
                            working_case.checks.append(
                                RecoveryCheckRecord(
                                    check_id=f"chk-{uuid4().hex[:8]}",
                                    checked_at=now_dt.isoformat(),
                                    verdict=cmp_res.status,
                                    summary=safe_reason,
                                    is_simulated=is_simulated,
                                )
                            )
                            if cmp_res.status == "looks_better":
                                working_case.status = "improving"
                            elif cmp_res.status == "looks_worse":
                                working_case.status = "worsening"
                            tool_result = {
                                "ok": True,
                                "verdict": cmp_res.status,
                                "reason": safe_reason,
                                "too_different_to_compare": cmp_res.too_different_to_compare,
                            }
                            log_reason = "Compared earlier and new leaf photos."
                            log_summary = f"Verdict: {cmp_res.status} — {safe_reason[:120]}"
                        except (ProgressValidationError, ProgressAiUnavailableError) as exc:
                            tool_result = {"ok": False, "error": str(exc)}
                            log_status = "error"
                            log_reason = "Photo comparison failed (no result fabricated)."
                            log_summary = str(exc)

                elif fn_name == "schedule_followup":
                    days_raw = int(fn_args.get("days_from_now") or 3)
                    days = max(1, min(14, days_raw))
                    target_date = (now_dt + timedelta(days=days)).date().isoformat()
                    raw_note = str(fn_args.get("reason") or "")
                    safe_note, _ = enforce_no_chemical_or_dose(raw_note, lang)
                    working_case.next_check_date = target_date
                    working_case.pending_approval = RecoveryPendingApproval(
                        approval_id=f"rapr-{uuid4().hex[:8]}",
                        kind="followup_reminder",
                        next_check_date=target_date,
                        note=safe_note,
                        status="pending",
                    )
                    tool_result = {
                        "ok": True,
                        "status": "pending_farmer_approval",
                        "next_check_date": target_date,
                    }
                    log_reason = safe_note
                    log_summary = f"Proposed in-app reminder for {target_date} (waiting for farmer approval)."

                elif fn_name == "escalate":
                    model_escalated = True
                    raw_esc = str(fn_args.get("reason") or "")
                    safe_esc, _ = enforce_no_chemical_or_dose(raw_esc, lang)
                    working_case.status = "escalated"
                    working_case.escalation_reason = f"{safe_esc} {ESCALATION_GUIDANCE[lang]}".strip()
                    tool_result = {
                        "ok": True,
                        "status": "escalated",
                        "helpline": "Kisan Call Centre 1800-180-1551",
                    }
                    log_reason = safe_esc
                    log_summary = "Escalated to local agriculture officer / Kisan Call Centre (1800-180-1551)."

                else:
                    tool_result = {"ok": False, "error": f"Unknown tool: {fn_name}"}
                    log_status = "error"
                    log_reason = "Requested unknown tool."
                    log_summary = tool_result["error"]

                new_logs.append(
                    RecoveryActionLogEntry(
                        step=step_counter,
                        tool=fn_name,
                        status=log_status,  # type: ignore[arg-type]
                        reason=log_reason,
                        summary=log_summary,
                        created_at=utc_now_iso(),
                    )
                )
                fn_response_parts.append(
                    types.Part.from_function_response(name=fn_name, response=tool_result)
                )

            contents.append(types.Content(role="user", parts=fn_response_parts))
            if limit_hit:
                # Give model one final text-only turn or stop cleanly
                break

    except Exception as exc:
        logger.warning("Recovery agent AI error: %s", type(exc).__name__)
        warning_msg = _classify_ai_error(exc, lang)
        step_counter += 1
        new_logs.append(
            RecoveryActionLogEntry(
                step=step_counter,
                tool="recovery_model",
                status="error",
                reason=warning_msg,
                summary=f"AI error ({type(exc).__name__}); case preserved.",
                created_at=utc_now_iso(),
            )
        )

    # Apply final model status & plan (strictly sanitized against chemicals/doses in all 3 languages)
    valid_statuses = {"monitoring", "improving", "worsening", "escalated", "recovered"}
    proposed_status = str(final_parsed.get("status") or "").strip().lower()
    if proposed_status in valid_statuses and working_case.status != "escalated":
        working_case.status = proposed_status  # type: ignore[assignment]

    raw_plan = str(final_parsed.get("current_plan") or "").strip()
    if raw_plan:
        safe_plan, was_replaced = enforce_no_chemical_or_dose(raw_plan, lang)
        working_case.current_plan = safe_plan
        if was_replaced:
            step_counter += 1
            new_logs.append(
                RecoveryActionLogEntry(
                    step=step_counter,
                    tool="safety_guardrail",
                    status="blocked",
                    reason="Replaced chemical/dosage wording with safe non-chemical guidance.",
                    summary="Chemical/dose guardrail triggered.",
                    created_at=utc_now_iso(),
                )
            )
    elif not working_case.current_plan:
        working_case.current_plan = SAFE_FIXED_RECOVERY_MESSAGE[lang]

    # BACKEND-ENFORCED ESCALATION (#5): runs even if the model skipped escalate or hit the 5-call limit
    must_escalate_low_conf = working_case.confidence < LOW_CONFIDENCE_THRESHOLD
    must_escalate_worsening = (
        last_progress_verdict == "looks_worse" or working_case.status == "worsening"
    )
    if must_escalate_low_conf or must_escalate_worsening:
        working_case.status = "escalated"
        if not model_escalated:
            esc_cause = (
                "Crop condition is worsening."
                if must_escalate_worsening
                else "Diagnosis confidence is below the safe threshold (80/100)."
            )
            working_case.escalation_reason = f"{esc_cause} {ESCALATION_GUIDANCE[lang]}"
            step_counter += 1
            new_logs.append(
                RecoveryActionLogEntry(
                    step=step_counter,
                    tool="escalate",
                    status="ok",
                    reason=f"Backend safety rule enforced escalation: {esc_cause}",
                    summary="Escalated to local agriculture officer / Kisan Call Centre (1800-180-1551).",
                    created_at=utc_now_iso(),
                )
            )

    working_case.action_log.extend(new_logs)
    persisted = st.save_case(working_case)
    return persisted, warning_msg
