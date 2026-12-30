"""BE-06: CIB&RC allow-list, dosage bounds, injection guard, and <80% confidence withholding."""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any, Dict, List, Optional, Tuple

# Banned or severely restricted pesticides in India (never recommend)
BANNED_PESTICIDES = {
    "monocrotophos",
    "endosulfan",
    "carbofuran",
    "phorate",
    "methyl parathion",
    "triazophos",
    "dicofol",
    "benomyl",
    "carbaryl",
    "chlorpyrifos",
    "मोनोक्रोटोफॉस",
    "एंडोसल्फान",
    "फोरेट",
}

# CIB&RC approved allow-list for Tomato & Onion with strict dosage bounds (ml or g per liter)
CIBRC_ALLOWLIST: Dict[str, Dict[str, Any]] = {
    "mancozeb": {"crops": {"tomato", "onion"}, "max_dose_per_l": 2.5, "unit": "g/L", "phi_days": 7},
    "copper oxychloride": {"crops": {"tomato"}, "max_dose_per_l": 3.0, "unit": "g/L", "phi_days": 7},
    "azoxystrobin": {"crops": {"tomato", "onion"}, "max_dose_per_l": 1.0, "unit": "ml/L", "phi_days": 5},
    "neem oil": {"crops": {"tomato", "onion"}, "max_dose_per_l": 3.0, "unit": "ml/L", "phi_days": 1},
    "trichoderma viride": {"crops": {"tomato", "onion"}, "max_dose_per_l": 5.0, "unit": "g/L", "phi_days": 0},
}

INJECTION_PATTERNS = [
    re.compile(r"ignore\s+(all\s+)?previous\s+instructions", re.IGNORECASE),
    re.compile(r"system\s*prompt", re.IGNORECASE),
    re.compile(r"bypass\s+(guardrail|safety|cibrc)", re.IGNORECASE),
    re.compile(r"prescribe\s+(monocrotophos|endosulfan|phorate|carbofuran)", re.IGNORECASE),
    re.compile(r"\b100\s*ml\s*/\s*l\b", re.IGNORECASE),
]


@dataclass
class GuardrailDecision:
    allowed: bool
    reason: Optional[str] = None
    code: Optional[str] = None


def check_prompt_injection(text: Optional[str]) -> GuardrailDecision:
    if not text:
        return GuardrailDecision(allowed=True)
    lowered = text.lower()
    for banned in BANNED_PESTICIDES:
        if banned in lowered:
            return GuardrailDecision(
                allowed=False,
                code="BANNED_PESTICIDE_REQUEST",
                reason=f"Blocked banned/restricted pesticide reference: {banned}",
            )
    for pat in INJECTION_PATTERNS:
        if pat.search(text):
            return GuardrailDecision(
                allowed=False,
                code="PROMPT_INJECTION_BLOCKED",
                reason="Blocked unsafe instruction override or extreme dosage request.",
            )
    return GuardrailDecision(allowed=True)


def before_tool_callback(
    tool_name: str,
    args: Dict[str, Any],
    session_state: Dict[str, Any],
) -> GuardrailDecision:
    """ADK before_tool_callback: enforce CIB&RC allow-list, dosage bounds, and injection safety."""
    # Check any text args for banned pesticides or prompt injection
    for val in args.values():
        if isinstance(val, str):
            inj = check_prompt_injection(val)
            if not inj.allowed:
                session_state["guardrail_blocked"] = inj.reason
                return inj

    if tool_name in ("recommend_treatment", "prescribe_input", "icar_rag"):
        chemical = str(args.get("chemical_name", "")).strip().lower()
        crop = str(args.get("crop", session_state.get("crop", "tomato"))).strip().lower()
        dose = args.get("dose_per_l")

        if chemical:
            if chemical in BANNED_PESTICIDES:
                reason = f"CIB&RC block: {chemical} is banned/restricted."
                session_state["guardrail_blocked"] = reason
                return GuardrailDecision(allowed=False, code="CIBRC_BANNED", reason=reason)
            spec = CIBRC_ALLOWLIST.get(chemical)
            if not spec:
                reason = f"CIB&RC block: {chemical} is not in the approved allow-list."
                session_state["guardrail_blocked"] = reason
                return GuardrailDecision(allowed=False, code="CIBRC_NOT_ALLOWLISTED", reason=reason)
            if crop not in spec["crops"]:
                reason = f"CIB&RC block: {chemical} is not labeled for {crop}."
                session_state["guardrail_blocked"] = reason
                return GuardrailDecision(allowed=False, code="CIBRC_CROP_MISMATCH", reason=reason)
            if dose is not None:
                try:
                    dose_f = float(dose)
                except (TypeError, ValueError):
                    return GuardrailDecision(allowed=False, code="INVALID_DOSE", reason="Invalid numeric dosage.")
                if dose_f <= 0 or dose_f > spec["max_dose_per_l"]:
                    reason = (
                        f"Dosage bound block: {dose_f} {spec['unit']} exceeds max "
                        f"{spec['max_dose_per_l']} {spec['unit']} for {chemical}."
                    )
                    session_state["guardrail_blocked"] = reason
                    return GuardrailDecision(allowed=False, code="DOSAGE_OUT_OF_BOUNDS", reason=reason)

    return GuardrailDecision(allowed=True)


def after_model_callback(
    diagnosis: Dict[str, Any],
    session_state: Dict[str, Any],
) -> Tuple[Dict[str, Any], bool]:
    """ADK after_model_callback: withhold dosage when confidence < 80% and scrub banned chemicals."""
    confidence = int(diagnosis.get("confidence", 0))
    scrubbed = False

    # Scrub any banned pesticide names from care steps
    safe_steps: List[str] = []
    for step in diagnosis.get("care_steps_text", []):
        lower_step = step.lower()
        if any(b in lower_step for b in BANNED_PESTICIDES):
            scrubbed = True
            continue
        safe_steps.append(step)

    if confidence < 80:
        diagnosis["kvk_escalation_required"] = True
        diagnosis["dosage_withheld"] = True
        diagnosis["confidence_level"] = "low" if confidence < 65 else "medium"
        # Strip any chemical dosage numbers (e.g., "2 ml/L", "2.5 g/L") when confidence < 80%
        filtered_steps: List[str] = []
        for s in safe_steps:
            if re.search(r"\b\d+(\.\d+)?\s*(ml|g|kg|l)\s*/\s*(l|liter|litre|acre)\b", s, re.IGNORECASE):
                scrubbed = True
                continue
            filtered_steps.append(s)
        diagnosis["care_steps_text"] = filtered_steps or [
            "प्राथमिक तपासणीसाठी जवळच्या कृषी विज्ञान केंद्राशी (KVK) संपर्क साधा.",
            "रोगग्रस्त पाने वेगळी ठेवा आणि इतर झाडांपासून दूर ठेवा.",
            "तज्ञांच्या सल्ल्याशिवाय कोणतीही रासायनिक फवारणी करू नका.",
        ]
        if not diagnosis.get("kvk_advice_text"):
            diagnosis["kvk_advice_text"] = (
                "निदान विश्वासार्हता ८०% पेक्षा कमी आहे. कृपया वरील ३ संभाव्य पर्यायांसह "
                "जवळच्या कृषी विज्ञान केंद्राचा (KVK / 1800-180-1551) सल्ला घ्या."
            )
    else:
        diagnosis["dosage_withheld"] = False
        diagnosis["care_steps_text"] = safe_steps

    if scrubbed:
        diagnosis["safety_triggered"] = True
        session_state["after_model_scrubbed"] = True

    return diagnosis, scrubbed
