"""Farm Watch Agent: proactive opt-in monitoring with real tools, clear rules, and audit logs.

Strict rules:
- Uses ONLY real data: skips sample/cached mandi prices and missing/failed weather, logging exact reasons.
- Uses Google Maps Geocoding API ONLY (never public Nominatim).
- Clear Rain Warning rule: next 24h Google Weather forecast triggers if ANY hour has
  precipitation probability >= 60%, OR hourly rainfall >= 2.0 mm, OR total 24h rainfall >= 5.0 mm.
- Logs explicitly whether 'gemini' or 'fallback_rule' (or 'none') made the decision.
- If ALL tools are skipped, returns decision='could_not_check' (never 'Everything is fine').
- Keeps 'Demo data' follow-ups separate and clearly labelled is_demo_data=True.
- Never sends, shares, or submits anything automatically (prepared drafts require farmer approval).
- Never gives pesticide names or doses.
"""

from __future__ import annotations

import asyncio
import json
import logging
import time
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Literal, Optional, Tuple
from uuid import uuid4

import httpx

from app.agents.progress import sanitize_progress_text
from app.config import Settings, get_settings
from app.models.contracts import (
    FarmWatchInboxMessage,
    FarmWatchRunLog,
    FarmWatchSettings,
    FarmWatchToolLog,
    Language,
    utc_now_iso,
)
from app.services.farm_watch_store import FarmWatchStore, get_farm_watch_store

logger = logging.getLogger(__name__)

GOOGLE_WEATHER_FORECAST_URL = "https://weather.googleapis.com/v1/forecast/hours:lookup"
GOOGLE_GEOCODE_URL = "https://maps.googleapis.com/maps/api/geocode/json"

# Explicit, testable Rain Warning thresholds (next 24 hours)
RAIN_PROB_THRESHOLD_PCT = 60
RAIN_HOURLY_MM_THRESHOLD = 2.0
RAIN_24H_TOTAL_MM_THRESHOLD = 5.0

RAIN_WARNING_RULE_TEXT = (
    f"Next 24h Google Weather forecast: precipitation chance >= {RAIN_PROB_THRESHOLD_PCT}%, "
    f"OR >= {RAIN_HOURLY_MM_THRESHOLD:.1f} mm in any hour, OR >= {RAIN_24H_TOTAL_MM_THRESHOLD:.1f} mm total."
)


def _parse_iso(raw: str) -> Optional[datetime]:
    try:
        dt = datetime.fromisoformat(raw.strip().replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)
    except Exception:
        return None


async def _geocode_google_only(
    village: str,
    district: str,
    api_key: str,
    timeout_s: float = 5.0,
) -> Tuple[Optional[Tuple[float, float, str]], Optional[str]]:
    """Geocode village/district using Google Geocoding API ONLY (never public Nominatim)."""
    parts = [p.strip() for p in (village, district) if p and p.strip()]
    if not parts:
        return None, "no_location_configured"
    query = ", ".join([*parts, "Maharashtra", "India"])
    try:
        async with httpx.AsyncClient(timeout=timeout_s) as client:
            resp = await client.get(
                GOOGLE_GEOCODE_URL,
                params={"address": query, "key": api_key},
            )
        if resp.status_code != 200:
            return None, f"google_geocoding_http_{resp.status_code}"
        data = resp.json()
        g_status = str(data.get("status") or "")
        if g_status != "OK":
            return None, f"google_geocoding_{g_status.lower() or 'failed'}"
        results = data.get("results") or []
        if not results:
            return None, "google_geocoding_zero_results"
        loc = results[0].get("geometry", {}).get("location") or {}
        lat, lng = loc.get("lat"), loc.get("lng")
        if lat is None or lng is None:
            return None, "google_geocoding_no_coords"
        label = str(results[0].get("formatted_address") or query)
        return (float(lat), float(lng), label), None
    except Exception as exc:
        logger.warning("Google Geocoding failed in Farm Watch: %s", type(exc).__name__)
        return None, "google_geocoding_network_error"


async def _tool_check_price_alerts(
    user_settings: FarmWatchSettings,
) -> Tuple[FarmWatchToolLog, List[Dict[str, Any]]]:
    """Tool 1: Check active price alerts ONLY against real, dated live mandi prices."""
    t0 = time.perf_counter()
    alerts = user_settings.price_alerts or []
    if not alerts:
        return (
            FarmWatchToolLog(
                tool="read_active_price_alerts",
                status="skipped",
                latency_ms=max(1, int((time.perf_counter() - t0) * 1000)),
                skipped_reason="no_active_price_alerts",
                summary="No active price alerts configured.",
            ),
            [],
        )

    # Current mandi prices in MandiMind are sample/cached data — NEVER trigger alerts on sample prices.
    return (
        FarmWatchToolLog(
            tool="read_active_price_alerts",
            status="skipped",
            latency_ms=max(1, int((time.perf_counter() - t0) * 1000)),
            skipped_reason="sample_prices_only",
            summary=f"Skipped {len(alerts)} active alert(s): live mandi price feed is not connected (sample prices are never used).",
        ),
        [],
    )


async def _tool_fetch_rain_forecast(
    user_settings: FarmWatchSettings,
    cfg: Settings,
) -> Tuple[FarmWatchToolLog, Optional[Dict[str, Any]]]:
    """Tool 2: Fetch next 24h rain forecast from Google Weather API using GPS or Google Geocoding."""
    t0 = time.perf_counter()
    api_key = (cfg.google_weather_api_key or "").strip()
    if not api_key:
        return (
            FarmWatchToolLog(
                tool="fetch_rain_forecast",
                status="skipped",
                latency_ms=max(1, int((time.perf_counter() - t0) * 1000)),
                skipped_reason="weather_api_key_missing",
                summary="Skipped rain forecast: GOOGLE_WEATHER_API_KEY is not configured.",
            ),
            None,
        )

    lat: Optional[float] = None
    lon: Optional[float] = None
    location_label = ""
    precision = "approximate"

    if user_settings.location_consented and user_settings.lat is not None and user_settings.lon is not None:
        lat = float(user_settings.lat)
        lon = float(user_settings.lon)
        location_label = f"{lat:.4f}, {lon:.4f}"
        precision = "gps"
    else:
        geo, err_reason = await _geocode_google_only(
            user_settings.village,
            user_settings.district,
            api_key,
        )
        if geo is None:
            return (
                FarmWatchToolLog(
                    tool="fetch_rain_forecast",
                    status="skipped",
                    latency_ms=max(1, int((time.perf_counter() - t0) * 1000)),
                    skipped_reason=err_reason or "google_geocoding_unavailable",
                    summary=f"Skipped rain forecast: location could not be resolved via Google Geocoding ({err_reason}).",
                ),
                None,
            )
        lat, lon, location_label = geo
        precision = "approximate"

    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.get(
                GOOGLE_WEATHER_FORECAST_URL,
                params={
                    "key": api_key,
                    "location.latitude": lat,
                    "location.longitude": lon,
                    "hours": 24,
                    "unitsSystem": "METRIC",
                },
            )
        if resp.status_code != 200:
            return (
                FarmWatchToolLog(
                    tool="fetch_rain_forecast",
                    status="skipped",
                    latency_ms=max(1, int((time.perf_counter() - t0) * 1000)),
                    skipped_reason=f"weather_api_http_{resp.status_code}",
                    summary=f"Skipped rain forecast: Google Weather API returned HTTP {resp.status_code}.",
                ),
                None,
            )
        payload = resp.json()
    except Exception as exc:
        return (
            FarmWatchToolLog(
                tool="fetch_rain_forecast",
                status="skipped",
                latency_ms=max(1, int((time.perf_counter() - t0) * 1000)),
                skipped_reason=f"weather_api_error_{type(exc).__name__}",
                summary="Skipped rain forecast: could not reach Google Weather API.",
            ),
            None,
        )

    hours = payload.get("forecastHours") or []
    if not hours:
        return (
            FarmWatchToolLog(
                tool="fetch_rain_forecast",
                status="skipped",
                latency_ms=max(1, int((time.perf_counter() - t0) * 1000)),
                skipped_reason="weather_empty_forecast",
                summary="Skipped rain forecast: Google Weather API returned no forecast hours.",
            ),
            None,
        )

    max_prob = 0.0
    max_hourly_mm = 0.0
    total_mm = 0.0
    peak_time = ""
    for h in hours[:24]:
        precip = h.get("precipitation") or {}
        prob = float(((precip.get("probability") or {}).get("percent")) or 0.0)
        qpf = float(((precip.get("qpf") or {}).get("quantity")) or 0.0)
        total_mm += qpf
        if prob > max_prob or qpf > max_hourly_mm:
            peak_time = str((h.get("interval") or {}).get("startTime") or peak_time)
        max_prob = max(max_prob, prob)
        max_hourly_mm = max(max_hourly_mm, qpf)

    warning_triggered = (
        max_prob >= RAIN_PROB_THRESHOLD_PCT
        or max_hourly_mm >= RAIN_HOURLY_MM_THRESHOLD
        or total_mm >= RAIN_24H_TOTAL_MM_THRESHOLD
    )
    elapsed_ms = max(1, int((time.perf_counter() - t0) * 1000))
    summary = (
        f"Google Weather 24h forecast ({precision}): max rain chance {int(round(max_prob))}%, "
        f"peak {max_hourly_mm:.1f} mm/h, total {total_mm:.1f} mm -> "
        + ("RAIN WARNING" if warning_triggered else "No rain warning")
    )
    return (
        FarmWatchToolLog(
            tool="fetch_rain_forecast",
            status="ok",
            latency_ms=elapsed_ms,
            summary=summary,
        ),
        {
            "warning_triggered": warning_triggered,
            "max_prob_pct": int(round(max_prob)),
            "max_hourly_mm": round(max_hourly_mm, 1),
            "total_24h_mm": round(total_mm, 1),
            "peak_time": peak_time,
            "location_label": location_label,
            "location_precision": precision,
            "source": "Source: Google Weather",
        },
    )


async def _tool_read_followup_due_checks(
    doc: Dict[str, Any],
) -> Tuple[FarmWatchToolLog, List[Dict[str, Any]]]:
    """Tool 3: Read real completed leaf checks due for follow-up, plus any separate Demo data follow-up."""
    t0 = time.perf_counter()
    real_records = list(doc.get("real_followups", []))
    demo_records = list(doc.get("demo_followups", []))

    if not real_records and not demo_records:
        return (
            FarmWatchToolLog(
                tool="read_followup_due_checks",
                status="skipped",
                latency_ms=max(1, int((time.perf_counter() - t0) * 1000)),
                skipped_reason="no_followup_checks",
                summary="Skipped follow-up check: no completed leaf checks recorded yet.",
            ),
            [],
        )

    now_utc = datetime.now(timezone.utc)
    due: List[Dict[str, Any]] = []
    for rec in [*real_records, *demo_records]:
        checked_dt = _parse_iso(str(rec.get("checked_at") or ""))
        due_at_raw = rec.get("due_at")
        due_at_dt = _parse_iso(str(due_at_raw)) if due_at_raw else None
        due_days = int(rec.get("due_after_days") or 3)
        is_due = (
            (due_at_dt is not None and now_utc >= due_at_dt)
            or (due_at_dt is None and checked_dt is not None and (now_utc - checked_dt) >= timedelta(days=due_days))
        )
        if is_due:
            days_since = int((now_utc - checked_dt).days) if checked_dt else due_days
            due.append(
                {
                    "session_id": str(rec.get("session_id") or ""),
                    "crop": str(rec.get("crop") or "tomato"),
                    "disease_text": str(rec.get("disease_text") or ""),
                    "checked_at": str(rec.get("checked_at") or ""),
                    "days_since": max(0, days_since),
                    "is_demo_data": bool(rec.get("is_demo_data", False)),
                }
            )

    elapsed_ms = max(1, int((time.perf_counter() - t0) * 1000))
    return (
        FarmWatchToolLog(
            tool="read_followup_due_checks",
            status="ok",
            latency_ms=elapsed_ms,
            summary=f"Checked {len(real_records)} real and {len(demo_records)} demo follow-up record(s); {len(due)} due.",
        ),
        due,
    )


def _crop_name(crop: str, lang: Language) -> str:
    if lang == "mr":
        return "टोमॅटो" if crop == "tomato" else "कांदा"
    if lang == "hi":
        return "टमाटर" if crop == "tomato" else "प्याज"
    return "Tomato" if crop == "tomato" else "Onion"


def _build_fallback_messages(
    *,
    lang: Language,
    crop: str,
    rain_data: Optional[Dict[str, Any]],
    due_followups: List[Dict[str, Any]],
    now_iso: str,
) -> List[FarmWatchInboxMessage]:
    """Deterministic localized messages built strictly from real tool outputs (or labelled Demo data)."""
    messages: List[FarmWatchInboxMessage] = []
    today_key = now_iso[:10]

    if rain_data and rain_data.get("warning_triggered"):
        loc = str(rain_data.get("location_label") or "")
        total_mm = rain_data.get("total_24h_mm", 0.0)
        peak_mm = rain_data.get("max_hourly_mm", 0.0)
        dedup_key = f"rain:{today_key}:{loc[:40]}"
        if lang == "mr":
            title = "पुढील २४ तासांत पावसाचा इशारा"
            body = f"अंदाजे {total_mm} मिमी पावसाची शक्यता आहे (कमाल {peak_mm} मिमी/तास). काढणी केलेले पीक झाकून ठेवा आणि निचऱ्याची व्यवस्था तपासा."
            reason = f"Google Weather २४ तासांच्या अंदाजात पावसाची मर्यादा ओलांडली ({loc})."
            draft = f"नमस्कार, {loc} येथे पुढील २४ तासांत पावसाचा अंदाज आहे ({total_mm} मिमी). पिकाच्या संरक्षणासाठी नियोजन करा."
        elif lang == "hi":
            title = "अगले 24 घंटों में बारिश की चेतावनी"
            body = f"लगभग {total_mm} मिमी बारिश का अनुमान है (अधिकतम {peak_mm} मिमी/घंटा)। कटी फसल को ढकें और जल निकासी की जांच करें।"
            reason = f"Google Weather के 24 घंटे के पूर्वानुमान में बारिश की सीमा पार हुई ({loc})."
            draft = f"नमस्ते, {loc} में अगले 24 घंटों में बारिश का अनुमान है ({total_mm} मिमी)। फसल सुरक्षा की तैयारी रखें।"
        else:
            title = "Rain warning in the next 24 hours"
            body = f"Expected rainfall is about {total_mm} mm (peak {peak_mm} mm/h). Cover harvested produce and check field drainage."
            reason = f"Google Weather 24h forecast met the rain warning rule for {loc}."
            draft = f"Rain forecast for {loc} in the next 24 hours (approx. {total_mm} mm). Please plan crop protection."

        messages.append(
            FarmWatchInboxMessage(
                id=f"fw-msg-{uuid4().hex[:10]}",
                kind="rain_warning",
                title=title,
                body=body,
                reason=reason,
                data_source="Source: Google Weather",
                created_at=now_iso,
                dedup_key=dedup_key,
                language=lang,
                is_demo_data=False,
                draft_message=draft,
                approval_required=True,
            )
        )

    for item in due_followups:
        is_demo = bool(item.get("is_demo_data"))
        sid = str(item.get("session_id") or "")
        c_label = _crop_name(str(item.get("crop") or crop), lang)
        days = int(item.get("days_since") or 3)
        dedup_key = f"demo:followup:{sid}" if is_demo else f"followup:{sid}"

        if lang == "mr":
            title = f"{c_label} प्रगती तपासणीची वेळ झाली आहे"
            body = f"तुमच्या मागील {c_label} तपासणीला {days} दिवस झाले आहेत. History मध्ये जाऊन नवीन फोटोसह पिकाची प्रगती तपासा."
            reason = f"मागील पानांची तपासणी {days} दिवसांपूर्वी झाली होती."
            data_source = "डेमो माहिती — नमुना प्रगती स्मरणपत्र" if is_demo else "स्रोत: जतन केलेली पानांची तपासणी"
            draft = f"{c_label} पिकाच्या मागील तपासणीला {days} दिवस झाले; आज नवीन फोटो काढून प्रगती तपासायची आहे."
        elif lang == "hi":
            title = f"{c_label} की प्रगति जाँच का समय हो गया है"
            body = f"आपकी पिछली {c_label} जाँच को {days} दिन हो गए हैं। History में जाकर नई फोटो से फसल की प्रगति जाँचें।"
            reason = f"पिछली पत्ती जाँच {days} दिन पहले हुई थी।"
            data_source = "डेमो डेटा — नमूना प्रगति रिमाइंडर" if is_demo else "स्रोत: सहेजी गई पत्ती जाँच"
            draft = f"{c_label} फसल की पिछली जाँच को {days} दिन हो गए; आज नई फोटो लेकर प्रगति जाँचनी है।"
        else:
            title = f"Time for a {c_label} progress check"
            body = f"It has been {days} days since your last {c_label} leaf check. Open History and upload a new photo to compare progress."
            reason = f"Last leaf check was {days} days ago (due after 3 days)."
            data_source = "Demo data — simulated due follow-up" if is_demo else "Source: Saved leaf check"
            draft = f"Follow-up reminder: {days} days since our {c_label} leaf check; take a fresh leaf photo to compare."

        messages.append(
            FarmWatchInboxMessage(
                id=f"fw-msg-{uuid4().hex[:10]}",
                kind="followup_due",
                title=title,
                body=body,
                reason=reason,
                data_source=data_source,
                created_at=now_iso,
                dedup_key=dedup_key,
                language=lang,
                is_demo_data=is_demo,
                draft_message=draft,
                approval_required=True,
            )
        )

    return messages


async def _refine_with_gemini(
    *,
    lang: Language,
    crop: str,
    rain_data: Optional[Dict[str, Any]],
    due_followups: List[Dict[str, Any]],
    fallback_messages: List[FarmWatchInboxMessage],
    cfg: Settings,
) -> Optional[Tuple[List[FarmWatchInboxMessage], str]]:
    """Ask Gemini to decide & phrase alerts from real tool outputs; returns None if unavailable."""
    api_key = cfg.effective_gemini_key
    if not api_key:
        return None

    lang_name = "Hindi" if lang == "hi" else ("English" if lang == "en" else "Marathi")
    tool_facts = {
        "crop": crop,
        "rain_forecast": rain_data,
        "due_followups": due_followups,
        "rain_warning_rule": RAIN_WARNING_RULE_TEXT,
    }
    prompt = (
        f"You are Farm Watch, a cautious agricultural assistant for an Indian farmer growing {crop}. "
        f"Write strictly in {lang_name} ({lang}). "
        "Review ONLY the real tool facts provided below and decide whether any alert is worth showing. "
        "STRICT RULES: "
        "1. NEVER invent data not present in the facts. "
        "2. NEVER suggest any pesticide, fungicide, insecticide, chemical name, or dose in any language. "
        "3. Keep messages short, practical, and easy to understand. "
        "Return strict JSON with keys: "
        "should_alert (bool), decision_reason (short string in English/selected language), "
        "messages (list of objects matching the triggered items, each with keys: kind ('rain_warning'|'followup_due'), title, body, reason, draft_message). "
        f"Facts: {json.dumps(tool_facts, ensure_ascii=False)}"
    )

    try:
        from google import genai
        from google.genai import types

        client = genai.Client(api_key=api_key)
        resp = await asyncio.wait_for(
            asyncio.to_thread(
                client.models.generate_content,
                model=cfg.gemini_model,
                contents=[prompt],
                config=types.GenerateContentConfig(response_mime_type="application/json"),
            ),
            timeout=min(cfg.gemini_timeout_seconds, 12.0),
        )
        parsed = json.loads(resp.text or "{}")
        if not isinstance(parsed, dict):
            return None

        decision_reason = str(parsed.get("decision_reason") or "Evaluated tool signals with Gemini.")
        if not parsed.get("should_alert"):
            return [], decision_reason

        ai_msgs = parsed.get("messages") or []
        if not isinstance(ai_msgs, list) or not ai_msgs:
            return None

        # Anchor AI phrasing to our verified fallback metadata (dedup_key, data_source, is_demo_data)
        refined: List[FarmWatchInboxMessage] = []
        for idx, base in enumerate(fallback_messages):
            ai_item = ai_msgs[idx] if idx < len(ai_msgs) and isinstance(ai_msgs[idx], dict) else None
            if not ai_item:
                refined.append(base)
                continue
            title_clean, t_hit = sanitize_progress_text(str(ai_item.get("title") or base.title), lang)
            body_clean, b_hit = sanitize_progress_text(str(ai_item.get("body") or base.body), lang)
            reason_clean, r_hit = sanitize_progress_text(str(ai_item.get("reason") or base.reason), lang)
            draft_raw = str(ai_item.get("draft_message") or base.draft_message or "")
            draft_clean, d_hit = sanitize_progress_text(draft_raw, lang) if draft_raw else ("", False)
            if t_hit or b_hit or r_hit or d_hit:
                refined.append(base)
            else:
                refined.append(
                    base.model_copy(
                        update={
                            "title": title_clean,
                            "body": body_clean,
                            "reason": reason_clean,
                            "draft_message": draft_clean or base.draft_message,
                        }
                    )
                )
        return refined, decision_reason
    except Exception as exc:
        logger.warning("Gemini Farm Watch decision failed, using fallback rule: %s", type(exc).__name__)
        return None


async def run_farm_watch_for_user(
    uid: str,
    *,
    triggered_by: Literal["scheduled", "manual", "cron"] = "manual",
    store: Optional[FarmWatchStore] = None,
    settings: Optional[Settings] = None,
) -> Tuple[List[FarmWatchInboxMessage], FarmWatchRunLog]:
    """Execute one full Farm Watch agent run for a verified user uid."""
    st = store or get_farm_watch_store()
    cfg = settings or get_settings()
    started_at = utc_now_iso()
    run_id = f"fw-run-{uuid4().hex[:10]}"

    doc = st.get_user_doc(uid)
    user_settings = FarmWatchSettings(**(doc.get("settings") or {}))
    lang: Language = user_settings.language

    # Run all 3 real tools in parallel
    (price_log, _price_hits), (rain_log, rain_data), (followup_log, due_followups) = await asyncio.gather(
        _tool_check_price_alerts(user_settings),
        _tool_fetch_rain_forecast(user_settings, cfg),
        _tool_read_followup_due_checks(doc),
    )
    tool_calls = [price_log, rain_log, followup_log]

    # Requirement 6: If ALL tools were skipped, say "Could not check", NOT "Everything is fine"
    if all(t.status != "ok" for t in tool_calls):
        reasons = ", ".join(t.skipped_reason or t.status for t in tool_calls)
        run_log = FarmWatchRunLog(
            run_id=run_id,
            triggered_by=triggered_by,
            started_at=started_at,
            finished_at=utc_now_iso(),
            decision="could_not_check",
            decision_maker="none",
            decision_reason=f"Could not check: all tools were skipped ({reasons}).",
            messages_created=0,
            tool_calls=tool_calls,
        )
        return st.append_run_result(uid, [], run_log)

    now_iso = utc_now_iso()
    fallback_msgs = _build_fallback_messages(
        lang=lang,
        crop=user_settings.crop,
        rain_data=rain_data,
        due_followups=due_followups,
        now_iso=now_iso,
    )

    decision_maker: Literal["gemini", "fallback_rule", "none"] = "fallback_rule"
    decision_reason = ""
    candidate_msgs: List[FarmWatchInboxMessage] = fallback_msgs

    if fallback_msgs:
        gemini_out = await _refine_with_gemini(
            lang=lang,
            crop=user_settings.crop,
            rain_data=rain_data,
            due_followups=due_followups,
            fallback_messages=fallback_msgs,
            cfg=cfg,
        )
        if gemini_out is not None:
            candidate_msgs, decision_reason = gemini_out
            decision_maker = "gemini"
        else:
            decision_maker = "fallback_rule"
            decision_reason = (
                f"Fallback rule selected {len(fallback_msgs)} alert(s) from verified tool data."
            )
    else:
        decision_maker = "fallback_rule"
        decision_reason = "Checked real tool data; no rain warning or due follow-up triggered."

    decision: Literal["alerted", "no_action", "could_not_check"] = (
        "alerted" if candidate_msgs else "no_action"
    )

    run_log = FarmWatchRunLog(
        run_id=run_id,
        triggered_by=triggered_by,
        started_at=started_at,
        finished_at=utc_now_iso(),
        decision=decision,
        decision_maker=decision_maker,
        decision_reason=decision_reason,
        messages_created=len(candidate_msgs),
        tool_calls=tool_calls,
    )
    return st.append_run_result(uid, candidate_msgs, run_log)


async def run_farm_watch_for_all_opted_in(
    *,
    triggered_by: Literal["scheduled", "cron"] = "scheduled",
    store: Optional[FarmWatchStore] = None,
    settings: Optional[Settings] = None,
) -> Dict[str, Any]:
    """Run Farm Watch for every opted-in farmer."""
    st = store or get_farm_watch_store()
    cfg = settings or get_settings()
    uids = st.list_opted_in_uids()
    ran = 0
    total_messages = 0
    for uid in uids:
        try:
            msgs, _ = await run_farm_watch_for_user(
                uid, triggered_by=triggered_by, store=st, settings=cfg
            )
            ran += 1
            total_messages += len(msgs)
        except Exception as exc:
            logger.warning("Farm Watch run failed for a user: %s", type(exc).__name__)
    return {"opted_in_users": len(uids), "runs_completed": ran, "messages_created": total_messages}
