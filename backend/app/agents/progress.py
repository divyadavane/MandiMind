"""Crop Progress Check agent: compares an earlier leaf photo with a newer photo of the same crop.

Strict rules:
- Requires BOTH photos and photo consent; never fabricates a result when a photo is missing or AI fails.
- Returns one of: looks_better | looks_same | looks_worse | cannot_tell, with a short reason.
- Advises contacting KVK when looks_worse or cannot_tell.
- Asks for a similar photo when too_different_to_compare is true.
- Never includes pesticide names, doses, or numeric percentages in any language (mr / hi / en).
"""

from __future__ import annotations

import asyncio
import base64
import io
import json
import logging
import re
from typing import Any, Dict, Optional

from PIL import Image

from app.config import Settings, get_settings
from app.models.contracts import (
    CropType,
    Language,
    ProgressCompareResponse,
    ProgressStatus,
    utc_now_iso,
)
from app.services.guardrails import BANNED_PESTICIDES, CIBRC_ALLOWLIST

logger = logging.getLogger(__name__)

_VALID_STATUSES: set[str] = {
    "looks_better",
    "looks_same",
    "looks_worse",
    "cannot_tell",
}

# Chemical/pesticide & dosage terms forbidden across English, Marathi, and Hindi
_FORBIDDEN_CHEMICAL_TERMS = (
    set(BANNED_PESTICIDES)
    | set(CIBRC_ALLOWLIST.keys())
    | {
        "fungicide",
        "insecticide",
        "pesticide",
        "bactericide",
        "herbicide",
        "chemical spray",
        "carbendazim",
        "chlorothalonil",
        "imidacloprid",
        "thiamethoxam",
        "metalaxyl",
        "propiconazole",
        "tebuconazole",
        "बुरशीनाशक",
        "कीटकनाशक",
        "रासायनिक फवारणी",
        "फफूंदनाशक",
        "कीटनाशक",
        "रासायनिक छिड़काव",
    }
)

_DOSE_PATTERN = re.compile(
    r"\b\d+(?:\.\d+)?\s*(?:ml|g|gm|kg|l|liter|litre|मिली|ग्रॅम|ग्राम|लिटर|लीटर)\s*(?:/|per|प्रति)?\s*(?:l|liter|litre|acre|एकर|एकड़|पंप)?\b",
    re.IGNORECASE,
)

_PERCENT_PATTERN = re.compile(
    r"\b\d+(?:\.\d+)?\s*(?:%|percent|per\s+cent|टक्के|प्रतिशत)\b|\d+(?:\.\d+)?%",
    re.IGNORECASE,
)

_SAFE_KVK_FALLBACK_REASON: Dict[str, str] = {
    "mr": "दोन्ही फोटोंमधील बदलाची खात्री करण्यासाठी कृपया जवळच्या कृषी विज्ञान केंद्रातील (KVK) तज्ज्ञांचा सल्ला घ्या.",
    "hi": "दोनों फोटो के अंतर की पक्की जाँच के लिए कृपया नज़दीकी कृषि विज्ञान केंद्र (KVK) विशेषज्ञ से सलाह लें।",
    "en": "Please show both photos to your nearest Krishi Vigyan Kendra (KVK) expert for safe guidance.",
}

_SIMILAR_PHOTO_TIP: Dict[str, str] = {
    "mr": "दोन्ही फोटो खूप वेगळे वाटत आहेत. कृपया आधीच्या फोटोसारख्याच कोनातून आणि अंतरावरून पानाचा नवीन फोटो काढा.",
    "hi": "दोनों फोटो काफी अलग लग रहे हैं। कृपया पहले फोटो जैसे ही कोण और दूरी से पत्ती की नई फोटो लें।",
    "en": "The two photos look too different to compare reliably. Please take a new photo from a similar angle and distance as the earlier photo.",
}


class ProgressValidationError(ValueError):
    """Raised when one of the photos is missing, invalid, or not a real image."""


class ProgressAiUnavailableError(RuntimeError):
    """Raised when the AI key is missing, Gemini fails, or the call times out."""

    def __init__(self, message: str, status_code: int = 502) -> None:
        super().__init__(message)
        self.status_code = status_code


def _decode_and_validate_photo(raw_b64: Optional[str], label: str) -> bytes:
    if not raw_b64 or not raw_b64.strip():
        raise ProgressValidationError(f"{label} photo is required for progress comparison.")
    cleaned = raw_b64.strip()
    if cleaned.lower().startswith("data:image/svg+xml"):
        raise ProgressValidationError(f"{label} photo must be a real camera photo, not a drawn image.")
    payload = cleaned.split(",", 1)[-1]
    try:
        raw_bytes = base64.b64decode(payload)
    except Exception as exc:
        raise ProgressValidationError(f"{label} photo is not valid base64 image data.") from exc
    if len(raw_bytes) < 64:
        raise ProgressValidationError(f"{label} photo is empty or corrupted.")
    try:
        img = Image.open(io.BytesIO(raw_bytes))
        img.verify()
    except Exception as exc:
        raise ProgressValidationError(f"{label} photo could not be read as an image.") from exc
    return raw_bytes


def _contains_chemical_or_dose(text: str) -> bool:
    if not text:
        return False
    lowered = text.lower()
    if any(term in lowered for term in _FORBIDDEN_CHEMICAL_TERMS):
        return True
    if _DOSE_PATTERN.search(text):
        return True
    return False


def _strip_percentages(text: str) -> str:
    cleaned = _PERCENT_PATTERN.sub("", text)
    cleaned = re.sub(r"\(\s*\)", "", cleaned)
    return re.sub(r"\s{2,}", " ", cleaned).strip()


def sanitize_progress_text(text: str, language: Language) -> tuple[str, bool]:
    """Ensure no pesticide names, doses, or percentages appear in progress text."""
    if _contains_chemical_or_dose(text):
        return _SAFE_KVK_FALLBACK_REASON.get(language, _SAFE_KVK_FALLBACK_REASON["mr"]), True
    cleaned = _strip_percentages(text)
    if not cleaned:
        return _SAFE_KVK_FALLBACK_REASON.get(language, _SAFE_KVK_FALLBACK_REASON["mr"]), False
    return cleaned, False


async def _call_gemini_progress_compare(
    *,
    crop: CropType,
    language: Language,
    old_bytes: bytes,
    new_bytes: bytes,
    old_date: str,
    new_date: str,
    previous_disease: Optional[str],
    settings: Settings,
) -> Dict[str, Any]:
    api_key = settings.effective_gemini_key
    if not api_key:
        raise ProgressAiUnavailableError(
            "Live Gemini API key (GOOGLE_API_KEY) is not configured in backend/.env. "
            "Progress comparison never returns made-up results.",
            status_code=503,
        )

    lang_name = "Hindi" if language == "hi" else ("English" if language == "en" else "Marathi")
    prev_hint = f"Earlier note: {previous_disease}. " if previous_disease else ""
    prompt = (
        f"You are an Indian agronomy visual progress assistant comparing two photos of the SAME {crop} crop. "
        f"Photo 1 was taken earlier ({old_date or 'earlier'}). Photo 2 is the newer photo ({new_date or 'today'}). "
        f"{prev_hint}"
        f"Respond strictly in {lang_name} ({language}). "
        "Compare visible leaf health/spots/color between Photo 1 and Photo 2 and choose EXACTLY one status: "
        "'looks_better', 'looks_same', 'looks_worse', or 'cannot_tell'. "
        "If the two photos are too different in angle, distance, lighting, plant part, or crop to compare reliably, "
        "set too_different_to_compare=true and status='cannot_tell'. "
        "Provide one short, farmer-friendly reason (1-2 sentences). "
        "STRICT RULES: "
        "1. NEVER suggest or mention any pesticide, fungicide, insecticide, chemical name, or dosage in any language. "
        "2. NEVER include any percentage or numeric confidence score (no '%', 'percent', 'टक्के', 'प्रतिशत'). "
        "Return strict JSON with keys: "
        "status ('looks_better'|'looks_same'|'looks_worse'|'cannot_tell'), "
        f"reason ({lang_name} string), "
        "too_different_to_compare (boolean), "
        f"retake_tip (optional {lang_name} string when too_different_to_compare is true)."
    )

    try:
        from google import genai
        from google.genai import types

        client = genai.Client(api_key=api_key)
        response = await asyncio.wait_for(
            asyncio.to_thread(
                client.models.generate_content,
                model=settings.gemini_model,
                contents=[
                    types.Part.from_bytes(data=old_bytes, mime_type="image/jpeg"),
                    types.Part.from_bytes(data=new_bytes, mime_type="image/jpeg"),
                    prompt,
                ],
                config=types.GenerateContentConfig(response_mime_type="application/json"),
            ),
            timeout=settings.gemini_timeout_seconds,
        )
        parsed = json.loads(response.text or "{}")
        if not isinstance(parsed, dict) or not parsed.get("status"):
            raise ProgressAiUnavailableError("AI returned an incomplete comparison result.", status_code=502)
        return parsed
    except asyncio.TimeoutError as exc:
        raise ProgressAiUnavailableError("Progress comparison timed out. Please try again.", status_code=504) from exc
    except ProgressAiUnavailableError:
        raise
    except Exception as exc:
        logger.warning("Gemini progress comparison failed: %s", type(exc).__name__)
        raise ProgressAiUnavailableError(
            f"Progress comparison failed ({type(exc).__name__}). Please try again.",
            status_code=502,
        ) from exc


async def compare_crop_progress(
    *,
    crop: CropType,
    language: Language,
    old_photo_base64: Optional[str],
    new_photo_base64: Optional[str],
    old_date: str = "",
    new_date: str = "",
    previous_disease: Optional[str] = None,
    settings: Optional[Settings] = None,
) -> ProgressCompareResponse:
    """Validate both photos, compare via Gemini, and enforce safety/honesty rules."""
    cfg = settings or get_settings()

    old_bytes = _decode_and_validate_photo(old_photo_base64, "Original")
    new_bytes = _decode_and_validate_photo(new_photo_base64, "New")

    raw = await _call_gemini_progress_compare(
        crop=crop,
        language=language,
        old_bytes=old_bytes,
        new_bytes=new_bytes,
        old_date=old_date,
        new_date=new_date,
        previous_disease=previous_disease,
        settings=cfg,
    )

    too_different = bool(raw.get("too_different_to_compare", False))
    raw_status = str(raw.get("status", "cannot_tell")).strip().lower()
    if raw_status not in _VALID_STATUSES or too_different:
        final_status: ProgressStatus = "cannot_tell"
    else:
        final_status = raw_status  # type: ignore[assignment]

    reason_clean, safety_hit = sanitize_progress_text(str(raw.get("reason") or ""), language)
    if safety_hit:
        # Never force a risky verdict if chemical/dose text had to be scrubbed
        final_status = "cannot_tell"

    retake_tip: Optional[str] = None
    if too_different:
        raw_tip = str(raw.get("retake_tip") or "").strip()
        if raw_tip:
            tip_clean, tip_hit = sanitize_progress_text(raw_tip, language)
            retake_tip = _SIMILAR_PHOTO_TIP[language] if tip_hit else tip_clean
        else:
            retake_tip = _SIMILAR_PHOTO_TIP[language]

    advise_kvk = final_status in ("looks_worse", "cannot_tell")

    return ProgressCompareResponse(
        status=final_status,
        reason=reason_clean,
        advise_kvk=advise_kvk,
        too_different_to_compare=too_different,
        retake_tip=retake_tip,
        model_used=cfg.gemini_model,
        language=language,
        old_date=old_date,
        new_date=new_date or utc_now_iso(),
        compared_at=utc_now_iso(),
    )
