"""BE-04: Devanagari-shaped PDF generator (fpdf2 + uharfbuzz + Noto Sans Devanagari) with strict separation between Crop Advice PDF and Weather Damage Report PDF."""

from __future__ import annotations

import hashlib
import io
from pathlib import Path
from typing import Any, Dict, List, Optional

from fpdf import FPDF
from PIL import Image
from pypdf import PdfReader

from app.config import Settings, get_settings
from app.models.contracts import SubsidyPacket
from app.services.media import upload_bytes_and_sign_get
from app.services.session_store import SessionStore, get_session_store

BUNDLED_DEVANAGARI_FONT = (
    Path(__file__).resolve().parent.parent / "assets" / "fonts" / "NotoSansDevanagari-Regular.ttf"
)

PDF_COPY: Dict[str, Dict[str, str]] = {
    "mr": {
        "advice_title": "मंडीमाईंड — पीक सल्ला अहवाल",
        "advice_subtitle": "सुरक्षित प्राथमिक काळजी व बाजारभाव मार्गदर्शक",
        "damage_title": "मंडीमाईंड — हवामान नुकसान अहवाल (मसुदा)",
        "damage_subtitle": "अ‍ॅपमधून सादर होत नाही — ७२ तासांत Crop Insurance अ‍ॅप किंवा १४४४७ वर नोंद करा",
        "session_id": "सत्र क्रमांक",
        "farmer": "शेतकरी",
        "location": "गाव / जिल्हा",
        "crop": "पीक",
        "quantity": "प्रमाण",
        "quintals": "क्विंटल",
        "land_area": "क्षेत्र (एकर)",
        "care_heading": "सुरक्षित प्राथमिक काळजी (रासायनिक औषध नाही)",
        "kvk_heading": "कृषी विज्ञान केंद्र (KVK) सल्ला",
        "mandi_heading": "नमुना मंडी नफा अंदाज (थेट भाव नाही)",
        "top_mandi": "सर्वोत्तम मंडी",
        "est_profit": "अंदाजे निव्वळ नफा",
        "weather_event": "हवामान आपत्ती",
        "deadline_note": "सूचना: हा अहवाल शासकीय पोर्टलवर आपोआप सादर होत नाही. नुकसान झाल्यापासून ७२ तासांच्या आत Crop Insurance अ‍ॅपवर किंवा हेल्पलाइन १४४४७ वर संपर्क साधा.",
        "photo_heading": "जोडलेला फोटो पुरावा",
        "no_photo": "फोटो जोडलेला नाही",
        "footer_advice": "मंडीमाईंड पीक सल्ला पत्रक — योग्य उपचारासाठी जवळच्या KVK तज्ज्ञांचा सल्ला घ्या.",
        "footer_damage": "मंडीमाईंड हवामान नुकसान मसुदा — शेतकरी पडताळणीसाठी (अ‍ॅपमधून सादर होत नाही).",
        "crop_tomato": "टोमॅटो",
        "crop_onion": "कांदा",
        "event_hail": "गारपीट",
        "event_cloudburst": "ढगफुटी",
        "event_flooding": "पूर / अतिवृष्टी",
    },
    "hi": {
        "advice_title": "मंडीमाईंड — फसल सलाह रिपोर्ट",
        "advice_subtitle": "सुरक्षित प्राथमिक देखभाल और मंडी मार्गदर्शन",
        "damage_title": "मंडीमाईंड — मौसम नुकसान रिपोर्ट (ड्राफ्ट)",
        "damage_subtitle": "ऐप से सबमिट नहीं होता — ७२ घंटे में Crop Insurance ऐप या १४४४७ पर रिपोर्ट करें",
        "session_id": "सत्र संख्या",
        "farmer": "किसान",
        "location": "गाँव / ज़िला",
        "crop": "फसल",
        "quantity": "मात्रा",
        "quintals": "क्विंटल",
        "land_area": "क्षेत्रफल (एकड़)",
        "care_heading": "सुरक्षित प्राथमिक देखभाल (कोई रासायनिक दवा नहीं)",
        "kvk_heading": "कृषि विज्ञान केंद्र (KVK) सलाह",
        "mandi_heading": "नमूना मंडी मुनाफा अनुमान (लाइव भाव नहीं)",
        "top_mandi": "सर्वश्रेष्ठ मंडी",
        "est_profit": "अनुमानित शुद्ध मुनाफा",
        "weather_event": "मौसम आपदा",
        "deadline_note": "नोट: यह ऐप सरकारी पोर्टल पर रिपोर्ट सबमिट नहीं करता। कृपया नुकसान के ७२ घंटे के भीतर Crop Insurance ऐप या हेल्पलाइन १४४४७ पर संपर्क करें।",
        "photo_heading": "संलग्न फोटो साक्ष्य",
        "no_photo": "कोई फोटो संलग्न नहीं",
        "footer_advice": "मंडीमाईंड फसल सलाह पत्रक — सही उपचार के लिए नज़दीकी KVK विशेषज्ञ से संपर्क करें।",
        "footer_damage": "मंडीमाईंड मौसम नुकसान ड्राफ्ट — केवल किसान संदर्भ हेतु।",
        "crop_tomato": "टमाटर",
        "crop_onion": "प्याज",
        "event_hail": "ओलावृष्टि",
        "event_cloudburst": "बादल फटना",
        "event_flooding": "बाढ़ / जलभराव",
    },
    "en": {
        "advice_title": "MandiMind — Crop Advice Summary",
        "advice_subtitle": "Safe First-Step Care & Market Guidance",
        "damage_title": "MandiMind — Weather Damage Report (Draft)",
        "damage_subtitle": "App does not submit — report within 72 hours via Crop Insurance app or Helpline 14447",
        "session_id": "Session ID",
        "farmer": "Farmer",
        "location": "Village / District",
        "crop": "Crop",
        "quantity": "Quantity",
        "quintals": "quintals",
        "land_area": "Land Area (acres)",
        "care_heading": "Safe First-Step Cultural Care (No Chemical Doses)",
        "kvk_heading": "Krishi Vigyan Kendra (KVK) Guidance",
        "mandi_heading": "Sample Mandi Net-Profit Estimate (Not Live)",
        "top_mandi": "Top Mandi",
        "est_profit": "Est. Net Profit",
        "weather_event": "Weather Event",
        "deadline_note": "Notice: This app does not submit claims. Report weather damage within 72 hours via the official Crop Insurance app or Helpline 14447.",
        "photo_heading": "Attached Photo Evidence",
        "no_photo": "No photo attached",
        "footer_advice": "MandiMind Crop Advice Sheet — consult your local KVK officer for verified inputs.",
        "footer_damage": "MandiMind Weather Damage Draft — for farmer reference only (not submitted by app).",
        "crop_tomato": "Tomato",
        "crop_onion": "Onion",
        "event_hail": "Hailstorm",
        "event_cloudburst": "Cloudburst",
        "event_flooding": "Flooding",
    },
}


def _resolve_devanagari_font() -> Optional[Path]:
    candidates = [
        BUNDLED_DEVANAGARI_FONT,
        Path(r"C:\Windows\Fonts\mangal.ttf"),
        Path(r"C:\Windows\Fonts\Nirmala.ttf"),
        Path("/usr/share/fonts/truetype/noto/NotoSansDevanagari-Regular.ttf"),
    ]
    for path in candidates:
        if path.exists():
            return path
    return None


def find_eligible_schemes(
    crop: str,
    weather_event: Optional[str],
    land_area_acres: float,
) -> List[Dict[str, str]]:
    """Return weather damage info ONLY when a weather event is present; otherwise crop advisory."""
    if weather_event in ("hail", "cloudburst", "flooding"):
        return [
            {
                "scheme_id": "WEATHER-DAMAGE-72H",
                "scheme_name": "Weather Damage Report (Draft — Report within 72h via Crop Insurance app / 14447)",
                "helpline": "14447",
                "deadline_note": "Report localized weather damage within 72 hours.",
            }
        ]
    return [
        {
            "scheme_id": "CROP-ADVICE-KVK",
            "scheme_name": f"MandiMind Crop Advice Summary ({crop}, {land_area_acres} acres)",
            "helpline": "1800-180-1551",
            "deadline_note": "Consult local KVK / Agriculture Officer for approved treatments.",
        }
    ]


def _build_deterministic_pdf(
    fields: Dict[str, Any],
    leaf_photo_bytes: Optional[bytes],
    document_type: str = "crop_advice",
    language: str = "mr",
) -> bytes:
    """Render a Devanagari-shaped PDF with fpdf2 + uharfbuzz, strictly separating Crop Advice from Weather Damage."""
    lang = language if language in PDF_COPY else "mr"
    copy = PDF_COPY[lang]

    pdf = FPDF(orientation="P", unit="mm", format="A4")
    pdf.set_auto_page_break(auto=True, margin=16)
    pdf.set_author("MandiMind v2.0")

    font_path = _resolve_devanagari_font()
    use_deva_font = font_path is not None
    if use_deva_font and font_path is not None:
        pdf.add_font("Deva", "", str(font_path))
        # Enable HarfBuzz OpenType text shaping so Devanagari conjuncts & matras render accurately
        hb_lang = "MAR" if lang == "mr" else ("HIN" if lang == "hi" else "ENG")
        try:
            pdf.set_text_shaping(use_shaping_engine=True, script="deva", language=hb_lang)
        except Exception:
            pdf.set_text_shaping(use_shaping_engine=True)
        font_name = "Deva"
    else:
        font_name = "Helvetica"

    is_damage = document_type == "weather_damage"
    title_text = copy["damage_title"] if is_damage else copy["advice_title"]
    subtitle_text = copy["damage_subtitle"] if is_damage else copy["advice_subtitle"]
    pdf.set_title(f"{title_text} - {fields.get('session_id', '')}")

    pdf.add_page()

    # Header banner
    pdf.set_fill_color(18, 85, 46) if not is_damage else pdf.set_fill_color(180, 83, 9)
    pdf.rect(12, 12, 186, 22, style="F")
    pdf.set_xy(16, 15)
    pdf.set_text_color(255, 255, 255)
    pdf.set_font(font_name, size=15)
    pdf.multi_cell(178, 8, title_text)
    pdf.set_x(16)
    pdf.set_font(font_name, size=9)
    pdf.multi_cell(178, 5, subtitle_text)

    pdf.ln(6)
    pdf.set_text_color(22, 33, 20)
    pdf.set_font(font_name, size=10.5)

    crop_raw = str(fields.get("crop", "tomato"))
    crop_label = copy["crop_onion"] if crop_raw == "onion" else copy["crop_tomato"]
    qty = fields.get("quantity_quintals", 10)

    meta_lines = [
        f"{copy['session_id']}: {fields.get('session_id', '')}",
        f"{copy['farmer']}: {fields.get('farmer_name', '')}  |  {copy['location']}: {fields.get('village', '')}, {fields.get('district', '')}",
        f"{copy['crop']}: {crop_label}  |  {copy['quantity']}: {qty} {copy['quintals']}  |  {copy['land_area']}: {fields.get('land_area_acres', '')}",
    ]
    for line in meta_lines:
        pdf.set_x(14)
        pdf.multi_cell(182, 6.5, line)

    pdf.ln(3)

    if is_damage:
        event_raw = str(fields.get("weather_event", "hail"))
        event_label = copy.get(f"event_{event_raw}", event_raw)
        pdf.set_x(14)
        pdf.set_font(font_name, size=11)
        pdf.multi_cell(182, 7, f"{copy['weather_event']}: {event_label}")
        pdf.ln(2)
        pdf.set_fill_color(255, 248, 230)
        pdf.set_draw_color(180, 83, 9)
        pdf.set_x(14)
        pdf.set_font(font_name, size=10)
        pdf.multi_cell(182, 6.5, copy["deadline_note"], border=1, fill=True)
        pdf.ln(4)
    else:
        # Crop Advice PDF: strictly NO disease diagnosis claim and NO PMFBY wording
        care_steps: List[str] = [str(s) for s in (fields.get("care_steps_text") or []) if str(s).strip()]
        pdf.set_x(14)
        pdf.set_font(font_name, size=11.5)
        pdf.multi_cell(182, 7, copy["care_heading"])
        pdf.set_font(font_name, size=10)
        for idx, step in enumerate(care_steps[:5], start=1):
            pdf.set_x(16)
            pdf.multi_cell(178, 6, f"{idx}. {step}")

        kvk_note = str(fields.get("kvk_advice_text") or "").strip()
        if kvk_note:
            pdf.ln(2)
            pdf.set_x(14)
            pdf.set_font(font_name, size=11)
            pdf.multi_cell(182, 6.5, copy["kvk_heading"])
            pdf.set_x(16)
            pdf.set_font(font_name, size=10)
            pdf.multi_cell(178, 6, kvk_note)

        if fields.get("top_mandi"):
            pdf.ln(2)
            pdf.set_x(14)
            pdf.set_font(font_name, size=11)
            pdf.multi_cell(182, 6.5, copy["mandi_heading"])
            pdf.set_x(16)
            pdf.set_font(font_name, size=10)
            pdf.multi_cell(
                178,
                6,
                f"{copy['top_mandi']}: {fields.get('top_mandi')}  |  {copy['est_profit']}: INR {int(fields.get('top_net_profit', 0))}",
            )
        pdf.ln(4)

    # Embedded photo evidence
    pdf.set_x(14)
    pdf.set_font(font_name, size=11)
    pdf.multi_cell(182, 6.5, copy["photo_heading"])
    pdf.ln(1)

    if leaf_photo_bytes:
        try:
            img = Image.open(io.BytesIO(leaf_photo_bytes)).convert("RGB")
            img_buf = io.BytesIO()
            img.save(img_buf, format="JPEG", quality=85)
            img_buf.seek(0)
            pdf.image(img_buf, x=14, w=82)
            pdf.ln(4)
        except Exception:
            pdf.set_x(14)
            pdf.set_font(font_name, size=9.5)
            pdf.multi_cell(182, 6, copy["no_photo"])
    else:
        pdf.set_x(14)
        pdf.set_font(font_name, size=9.5)
        pdf.multi_cell(182, 6, copy["no_photo"])

    # Footer
    pdf.set_y(-22)
    pdf.set_x(14)
    pdf.set_font(font_name, size=8.5)
    pdf.set_text_color(80, 90, 80)
    pdf.multi_cell(182, 5, copy["footer_damage"] if is_damage else copy["footer_advice"])

    raw_out = pdf.output()
    pdf_bytes = bytes(raw_out) if isinstance(raw_out, (bytes, bytearray)) else raw_out.encode("latin1")

    reader = PdfReader(io.BytesIO(pdf_bytes))
    if len(reader.pages) < 1:
        raise ValueError("Generated PDF has 0 pages")
    return pdf_bytes


def generate_and_store_subsidy_pdf(
    session_id: str,
    fields: Dict[str, Any],
    leaf_photo_bytes: Optional[bytes],
    store: Optional[SessionStore] = None,
    settings: Optional[Settings] = None,
) -> SubsidyPacket:
    """Create session-specific Crop Advice PDF or Weather Damage PDF with Devanagari shaping + pdf_sha256."""
    cfg = settings or get_settings()
    st = store or get_session_store()

    weather_event = fields.get("weather_event")
    document_type = "weather_damage" if weather_event in ("hail", "cloudburst", "flooding") else "crop_advice"
    language = str(fields.get("language", "mr"))

    schemes = find_eligible_schemes(
        crop=str(fields.get("crop", "tomato")),
        weather_event=weather_event,
        land_area_acres=float(fields.get("land_area_acres", 2.0)),
    )
    primary_scheme = schemes[0]["scheme_name"]

    # Never store disease_text inside the advice/damage PDF fields
    sanitized_fields = {k: v for k, v in fields.items() if k != "disease_text"}
    enriched_fields = {
        **sanitized_fields,
        "document_type": document_type,
        "scheme_name": primary_scheme,
        "session_id": session_id,
    }

    pdf_bytes = _build_deterministic_pdf(
        enriched_fields,
        leaf_photo_bytes,
        document_type=document_type,
        language=language,
    )
    pdf_sha256 = hashlib.sha256(pdf_bytes).hexdigest()

    object_key = f"pdfs/{session_id}-{pdf_sha256[:10]}.pdf"
    gcs_uri, pdf_url = upload_bytes_and_sign_get(
        object_key=object_key,
        payload=pdf_bytes,
        content_type="application/pdf",
        local_route_prefix="/v1/media/pdf",
        settings=cfg,
    )

    approval = st.register_approval(
        session_id=session_id,
        pdf_sha256=pdf_sha256,
        gcs_uri=gcs_uri,
        pdf_url=pdf_url,
        scheme_name=primary_scheme,
        fields=enriched_fields,
    )

    return SubsidyPacket(
        approval_id=approval.approval_id,
        document_type=document_type,  # type: ignore[arg-type]
        scheme_name=primary_scheme,
        pdf_url=pdf_url,
        pdf_sha256=pdf_sha256,
        expires_at=approval.expires_at.isoformat(),
        status="pending",
        fields=enriched_fields,
    )
