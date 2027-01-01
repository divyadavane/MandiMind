"""Tests for Crop Recovery Agent — Stage 1 (Storage & Farm Watch dated reminders) + Stage 2 (Agent loop & safety)."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest

from app.config import Settings
from app.models.contracts import FarmWatchSettings, RecoveryCase, utc_now_iso
from app.services.farm_watch_store import FarmWatchStore
from app.services.recovery_store import RecoveryStorageError, RecoveryStore


def test_stage1_recovery_store_local_isolation_and_firestore_fail_closed(tmp_path):
    """Per-user isolation on local store, and fail-closed when Firestore is configured but fails (never silently falls back)."""
    local_cfg = Settings(
        local_data_dir=str(tmp_path),
        recovery_firestore_project_id="",
        recovery_firestore_credentials_json="",
    )
    store = RecoveryStore(settings=local_cfg)
    assert store.storage_backend == "local"

    now = utc_now_iso()
    case_a = RecoveryCase(
        case_id="rc-a1",
        uid="user-a",
        session_id="sess-1",
        crop="tomato",
        disease_text="Early Blight",
        confidence=86,
        language="en",
        created_at=now,
        updated_at=now,
    )
    case_b = RecoveryCase(
        case_id="rc-b1",
        uid="user-b",
        session_id="sess-2",
        crop="onion",
        disease_text="Purple Blotch",
        confidence=88,
        language="mr",
        created_at=now,
        updated_at=now,
    )
    store.save_case(case_a)
    store.save_case(case_b)

    # Strict per-user isolation
    assert store.get_case("user-a", "rc-a1") is not None
    assert store.get_case("user-a", "rc-b1") is None
    assert [c.case_id for c in store.list_cases("user-a")] == ["rc-a1"]
    assert store.delete_case("user-a", "rc-b1") is False
    assert store.get_case("user-b", "rc-b1") is not None

    # Firestore configured with bad credentials -> MUST raise RecoveryStorageError, never silently write to disk
    bad_fs_cfg = Settings(
        local_data_dir=str(tmp_path),
        recovery_firestore_project_id="mandi-mind-7bd51",
        recovery_firestore_credentials_json="{not-valid-json",
    )
    bad_store = RecoveryStore(settings=bad_fs_cfg)
    assert bad_store.storage_backend == "firestore"
    with pytest.raises(RecoveryStorageError):
        bad_store.save_case(case_a)
    with pytest.raises(RecoveryStorageError):
        bad_store.list_cases("user-a")


@pytest.mark.asyncio
async def test_stage1_farm_watch_dated_reminder_preserves_settings(tmp_path):
    """Adding a dated recovery reminder to Farm Watch must NOT overwrite existing settings and triggers on due_at."""
    from app.agents.farm_watch import _tool_read_followup_due_checks

    cfg = Settings(local_data_dir=str(tmp_path), gcp_project_id="")
    fw_store = FarmWatchStore(settings=cfg)

    # Farmer already configured Farm Watch settings
    orig_settings = FarmWatchSettings(
        enabled=True,
        language="hi",
        crop="onion",
        village="Lasalgaon",
        district="Nashik",
    )
    fw_store.save_settings("user-r1", orig_settings)

    # Add a dated reminder due 1 hour ago
    past_due = (datetime.now(timezone.utc) - timedelta(hours=1)).isoformat()
    fw_store.record_real_followup_check(
        "user-r1",
        session_id="rc-reminder-1",
        crop="tomato",
        disease_text="Recovery check",
        due_at=past_due,
    )

    doc = fw_store.get_user_doc("user-r1")
    # Settings must remain untouched!
    assert doc["settings"]["enabled"] is True
    assert doc["settings"]["language"] == "hi"
    assert doc["settings"]["village"] == "Lasalgaon"

    tool_log, due = await _tool_read_followup_due_checks(doc)
    assert tool_log.status == "ok"
    assert len(due) == 1
    assert due[0]["session_id"] == "rc-reminder-1"


# ---------------------------------------------------------------------------
# Stage 2 Tests: Mocked Gemini Function Calling, Weather, Safety & Limits
# ---------------------------------------------------------------------------


class _FakeFnCall:
    def __init__(self, name: str, args: dict | None = None):
        self.name = name
        self.args = args or {}


class _FakeGeminiResp:
    def __init__(self, *, function_calls=None, text: str = ""):
        self.function_calls = function_calls or []
        self.text = text
        self.candidates = []


def test_stage2_chemical_and_dose_replaced_in_en_hi_mr():
    """Chemical names or doses in English, Hindi, or Marathi must be replaced with the safe fixed message."""
    from app.agents.recovery_agent import (
        SAFE_FIXED_RECOVERY_MESSAGE,
        enforce_no_chemical_or_dose,
    )

    samples = [
        ("en", "Spray mancozeb 2.5 g/L on tomato leaves."),
        ("mr", "टोमॅटोवर मॅन्कोझेब 2 ग्रॅम प्रति लिटर बुरशीनाशक फवारा."),
        ("hi", "प्याज पर फफूंदनाशक 3 मिली प्रति लीटर छिड़काव करें।"),
    ]
    for lang, bad_text in samples:
        safe, replaced = enforce_no_chemical_or_dose(bad_text, lang)  # type: ignore[arg-type]
        assert replaced is True
        assert safe == SAFE_FIXED_RECOVERY_MESSAGE[lang]
        assert "1800-180-1551" in safe


@pytest.mark.asyncio
async def test_stage2_rain_forecast_approval_and_ownership(tmp_path, monkeypatch):
    """Rain forecast adjusts plan, reminder stays pending until farmer approves, and users cannot access others' cases."""
    import json
    from unittest.mock import AsyncMock

    import httpx

    from app.config import get_settings
    from app.main import app
    from app.security.auth import AuthenticatedUser, verify_request_auth
    from app.services import farm_watch_store as fw_mod
    from app.services import recovery_store as rec_mod

    cfg = get_settings()
    monkeypatch.setattr(cfg, "local_data_dir", str(tmp_path))
    monkeypatch.setattr(cfg, "recovery_firestore_project_id", "")
    monkeypatch.setattr(cfg, "recovery_firestore_credentials_json", "")
    monkeypatch.setattr(cfg, "google_weather_api_key", "")
    monkeypatch.setattr(rec_mod, "_recovery_store", RecoveryStore(settings=cfg))
    monkeypatch.setattr(fw_mod, "_farm_watch_store", FarmWatchStore(settings=cfg))

    # Mock Open-Meteo rain forecast
    monkeypatch.setattr(
        "app.agents.recovery_agent._fetch_open_meteo_forecast",
        AsyncMock(
            return_value={
                "ok": True,
                "source": "Open-Meteo",
                "rain_expected": True,
                "max_prob_pct": 80,
                "max_hourly_mm": 4.2,
                "total_24h_mm": 12.5,
            }
        ),
    )

    # Mock Gemini multi-turn function calling: get_case -> get_weather -> schedule_followup -> final JSON
    turns = iter(
        [
            _FakeGeminiResp(function_calls=[_FakeFnCall("get_case")]),
            _FakeGeminiResp(function_calls=[_FakeFnCall("get_weather")]),
            _FakeGeminiResp(
                function_calls=[
                    _FakeFnCall(
                        "schedule_followup",
                        {"days_from_now": 3, "reason": "Re-check leaves after expected rain."},
                    )
                ]
            ),
            _FakeGeminiResp(
                text=json.dumps(
                    {
                        "status": "monitoring",
                        "current_plan": "Rain is expected. Clear field drainage and remove lower spotted leaves.",
                        "summary_reason": "Adjusted plan for incoming rain.",
                    }
                )
            ),
        ]
    )
    monkeypatch.setattr(
        "app.agents.recovery_agent._invoke_gemini_turn",
        AsyncMock(side_effect=lambda **kwargs: next(turns)),
    )

    current_uid = {"uid": "farmer-a"}

    async def _fake_auth():
        return AuthenticatedUser(uid=current_uid["uid"], is_anonymous_demo=False)

    app.dependency_overrides[verify_request_auth] = _fake_auth
    try:
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            r = await client.post(
                "/v1/recovery/cases",
                json={
                    "session_id": "sess-rain-1",
                    "crop": "tomato",
                    "disease_text": "Early Blight",
                    "confidence": 88,
                    "language": "en",
                    "location_consented": True,
                    "lat": 20.097,
                    "lon": 73.927,
                },
            )
            assert r.status_code == 200
            case = r.json()["case"]
            assert case["status"] == "monitoring"
            assert "Rain" in case["current_plan"]
            assert case["pending_approval"]["status"] == "pending"
            assert [e["tool"] for e in case["action_log"]] == [
                "get_case",
                "get_weather",
                "schedule_followup",
            ]

            # Before approval, Farm Watch must NOT have the reminder yet
            fw_doc_before = fw_mod.get_farm_watch_store().get_user_doc("farmer-a")
            assert len(fw_doc_before["real_followups"]) == 0

            # User B cannot read or approve User A's case
            current_uid["uid"] = "farmer-b"
            r_b = await client.get(f"/v1/recovery/cases/{case['case_id']}")
            assert r_b.status_code == 404

            # User A approves the reminder -> Farm Watch gets dated reminder
            current_uid["uid"] = "farmer-a"
            r_apr = await client.post(
                f"/v1/recovery/cases/{case['case_id']}/approve",
                json={
                    "approval_id": case["pending_approval"]["approval_id"],
                    "decision": "approved",
                },
            )
            assert r_apr.status_code == 200
            assert r_apr.json()["case"]["pending_approval"]["status"] == "approved"
            fw_doc_after = fw_mod.get_farm_watch_store().get_user_doc("farmer-a")
            assert len(fw_doc_after["real_followups"]) == 1
            assert fw_doc_after["real_followups"][0]["due_at"] is not None
    finally:
        app.dependency_overrides.pop(verify_request_auth, None)


@pytest.mark.asyncio
async def test_stage2_worsening_low_conf_tool_failure_step_limit_sim_and_quota(tmp_path, monkeypatch):
    """Verify backend-enforced escalation (worsening & low conf), honest tool failure, 5-call limit, demo flag, and quota preservation."""
    import asyncio
    import json
    from unittest.mock import AsyncMock

    import httpx

    from app.agents.recovery_agent import run_recovery_agent
    from app.config import get_settings
    from app.main import app
    from app.models.contracts import ProgressCompareResponse
    from app.security.auth import AuthenticatedUser, verify_request_auth
    from app.services import recovery_store as rec_mod

    cfg = get_settings()
    monkeypatch.setattr(cfg, "local_data_dir", str(tmp_path))
    monkeypatch.setattr(cfg, "recovery_firestore_project_id", "")
    monkeypatch.setattr(cfg, "recovery_firestore_credentials_json", "")
    monkeypatch.setattr(cfg, "google_weather_api_key", "")
    store = RecoveryStore(settings=cfg)
    monkeypatch.setattr(rec_mod, "_recovery_store", store)

    now = utc_now_iso()

    # 1. Low confidence (<80) MUST escalate in backend code even if model skips escalate tool
    low_case = RecoveryCase(
        case_id="rc-low",
        uid="u1",
        session_id="s-low",
        crop="onion",
        disease_text="Uncertain leaf spots",
        confidence=62,
        language="en",
        created_at=now,
        updated_at=now,
    )
    monkeypatch.setattr(
        "app.agents.recovery_agent._invoke_gemini_turn",
        AsyncMock(
            return_value=_FakeGeminiResp(
                text=json.dumps({"status": "monitoring", "current_plan": "Monitor leaves."})
            )
        ),
    )
    saved_low, _ = await run_recovery_agent(low_case, store=store, settings=cfg)
    assert saved_low.status == "escalated"
    assert "Kisan Call Centre (1800-180-1551)" in (saved_low.escalation_reason or "")

    # 2. Worsening crop MUST escalate even if model skips escalate
    worse_case = RecoveryCase(
        case_id="rc-worse",
        uid="u1",
        session_id="s-worse",
        crop="tomato",
        disease_text="Early Blight",
        confidence=88,
        language="en",
        created_at=now,
        updated_at=now,
    )
    monkeypatch.setattr(
        "app.agents.recovery_agent.compare_crop_progress",
        AsyncMock(
            return_value=ProgressCompareResponse(
                status="looks_worse",
                reason="More leaves have dark lesions.",
                advise_kvk=True,
                too_different_to_compare=False,
                model_used="gemini-2.5-flash",
                language="en",
                old_date=now,
                new_date=now,
                compared_at=now,
            )
        ),
    )
    worse_turns = iter(
        [
            _FakeGeminiResp(function_calls=[_FakeFnCall("compare_progress")]),
            _FakeGeminiResp(
                text=json.dumps({"status": "monitoring", "current_plan": "Keep checking."})
            ),
        ]
    )
    monkeypatch.setattr(
        "app.agents.recovery_agent._invoke_gemini_turn",
        AsyncMock(side_effect=lambda **kwargs: next(worse_turns)),
    )
    saved_worse, _ = await run_recovery_agent(
        worse_case,
        trigger="followup",
        old_photo_base64="data:image/jpeg;base64,/9j/",
        new_photo_base64="data:image/jpeg;base64,/9j/",
        store=store,
        settings=cfg,
    )
    assert saved_worse.status == "escalated"
    assert any(e.tool == "escalate" for e in saved_worse.action_log)

    # 3. Weather tool failure logged honestly (status='error'), never fabricated
    fail_w_case = RecoveryCase(
        case_id="rc-wfail",
        uid="u1",
        session_id="s-wf",
        crop="tomato",
        disease_text="Early Blight",
        confidence=85,
        language="en",
        location_consented=True,
        lat=20.0,
        lon=73.9,
        created_at=now,
        updated_at=now,
    )
    monkeypatch.setattr(
        "app.agents.recovery_agent._fetch_open_meteo_forecast",
        AsyncMock(side_effect=RuntimeError("Open-Meteo down")),
    )
    wf_turns = iter(
        [
            _FakeGeminiResp(function_calls=[_FakeFnCall("get_weather")]),
            _FakeGeminiResp(
                text=json.dumps({"status": "monitoring", "current_plan": "Weather unavailable; monitor leaves."})
            ),
        ]
    )
    monkeypatch.setattr(
        "app.agents.recovery_agent._invoke_gemini_turn",
        AsyncMock(side_effect=lambda **kwargs: next(wf_turns)),
    )
    saved_wf, _ = await run_recovery_agent(fail_w_case, store=store, settings=cfg)
    w_entries = [e for e in saved_wf.action_log if e.tool == "get_weather"]
    assert len(w_entries) == 1
    assert w_entries[0].status == "error"

    # 4. Step limit: model requesting >5 tool calls is hard-stopped at 5
    loop_case = RecoveryCase(
        case_id="rc-limit",
        uid="u1",
        session_id="s-lim",
        crop="tomato",
        disease_text="Early Blight",
        confidence=88,
        language="en",
        created_at=now,
        updated_at=now,
    )
    monkeypatch.setattr(
        "app.agents.recovery_agent._invoke_gemini_turn",
        AsyncMock(return_value=_FakeGeminiResp(function_calls=[_FakeFnCall("get_case")])),
    )
    saved_lim, _ = await run_recovery_agent(loop_case, store=store, settings=cfg)
    ok_calls = [e for e in saved_lim.action_log if e.tool == "get_case" and e.status == "ok"]
    blocked_calls = [e for e in saved_lim.action_log if e.status == "blocked"]
    assert len(ok_calls) == 5
    assert len(blocked_calls) == 1

    # 5. Gemini timeout / quota error preserves the saved case with a clear warning
    monkeypatch.setattr(
        "app.agents.recovery_agent._invoke_gemini_turn",
        AsyncMock(side_effect=asyncio.TimeoutError()),
    )
    saved_to, warn_to = await run_recovery_agent(loop_case, store=store, settings=cfg)
    assert warn_to is not None and "timed out" in warn_to.lower()
    assert store.get_case("u1", "rc-limit") is not None

    monkeypatch.setattr(
        "app.agents.recovery_agent._invoke_gemini_turn",
        AsyncMock(side_effect=RuntimeError("429 RESOURCE_EXHAUSTED quota")),
    )
    _, warn_q = await run_recovery_agent(loop_case, store=store, settings=cfg)
    assert warn_q is not None and "quota" in warn_q.lower()

    # 6. Demo simulation rejected (403) when flag is False, accepted when True
    async def _u1_auth():
        return AuthenticatedUser(uid="u1", is_anonymous_demo=False)

    app.dependency_overrides[verify_request_auth] = _u1_auth
    try:
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            monkeypatch.setattr(cfg, "recovery_demo_simulation_enabled", False)
            r_sim_no = await client.post(
                "/v1/recovery/cases/rc-limit/followup",
                json={"language": "en", "simulate_days_ahead": 3},
            )
            assert r_sim_no.status_code == 403

            monkeypatch.setattr(cfg, "recovery_demo_simulation_enabled", True)
            monkeypatch.setattr(
                "app.agents.recovery_agent._invoke_gemini_turn",
                AsyncMock(
                    return_value=_FakeGeminiResp(
                        text=json.dumps({"status": "monitoring", "current_plan": "Day 3 check complete."})
                    )
                ),
            )
            r_sim_yes = await client.post(
                "/v1/recovery/cases/rc-limit/followup",
                json={"language": "en", "simulate_days_ahead": 3},
            )
            assert r_sim_yes.status_code == 200
            assert "Day 3" in r_sim_yes.json()["case"]["current_plan"]
    finally:
        app.dependency_overrides.pop(verify_request_auth, None)

