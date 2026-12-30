"""BE-04: Schemes MCP + deterministic PDF filler (ReportLab + pypdf) with GCS + pdf_sha256."""

from __future__ import annotations

import hashlib
import io
from typing import Any, Dict, List, Optional

from PIL import Image
from pypdf import PdfReader
from reportlab.lib.pagesizes import A4
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas

from app.config import Settings, get_settings
from app.models.contracts import SubsidyPacket
from app.services.media import upload_bytes_and_sign_get
from app.services.session_store import SessionStore, get_session_store


def find_eligible_schemes(
    crop: str,
    weather_event: Optional[str],
    land_area_acres: float,
) -> List[Dict[str, str]]:
    """Schemes MCP matcher for PMFBY and Maharashtra state horticulture relief."""
    schemes = [
        {
            "scheme_id": "PMFBY-MH-2026",
            "scheme_name": "Pradhan Mantri Fasal Bima Yojana (PMFBY) — Localized Calamity / Crop Loss",
            "helpline": "14447",
            "deadline_note": "Report localized weather damage within 72 hours.",
        }
    ]
    if crop in ("tomato", "onion") and land_area_acres <= 5.0:
        schemes.append(
            {
                "scheme_id": "NHM-MH-IPM-2026",
                "scheme_name": "Maharashtra State Horticulture & IPM Support Advisory",
                "helpline": "1800-180-1551",
                "deadline_note": "Attach KVK/Taluka Agriculture Officer verification.",
            }
        )
    return schemes


def _build_deterministic_pdf(
    fields: Dict[str, Any],
    leaf_photo_bytes: Optional[bytes],
) -> bytes:
    """Render a deterministic PDF with ReportLab embedding the leaf photo, verified via pypdf."""
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=A4)
    c.setAuthor("MandiMind v2.0")
    c.setTitle(f"MandiMind Advisory & Scheme Packet - {fields.get('session_id', '')}")

    width, height = A4
    y = height - 50

    c.setFont("Helvetica-Bold", 16)
    c.drawString(48, y, "MandiMind v2.0 - Farmer Advisory & Scheme Claim Packet")
    y -= 24

    c.setFont("Helvetica", 10)
    c.drawString(48, y, f"Scheme: {fields.get('scheme_name', 'PMFBY')}")
    y -= 18
    c.drawString(48, y, f"Session ID: {fields.get('session_id', '')}")
    y -= 16
    c.drawString(48, y, f"Farmer: {fields.get('farmer_name', '')} | Village: {fields.get('village', '')}, {fields.get('district', '')}")
    y -= 16
    c.drawString(48, y, f"Crop: {fields.get('crop', '')} | Quantity: {fields.get('quantity_quintals', '')} quintals | Land: {fields.get('land_area_acres', '')} acres")
    y -= 16
    c.drawString(48, y, f"Diagnosis: {fields.get('disease_text', '')} (Confidence: {fields.get('confidence', 0)}%)")
    y -= 16
    c.drawString(48, y, f"Top Mandi: {fields.get('top_mandi', '')} | Est. Net Profit: INR {fields.get('top_net_profit', 0)}")
    y -= 16
    if fields.get("weather_event"):
        c.drawString(48, y, f"Weather Event: {fields['weather_event']} (Report within 72h to Helpline 14447)")
        y -= 16

    y -= 12
    c.setFont("Helvetica-Bold", 11)
    c.drawString(48, y, "Embedded Field / Leaf Photo Evidence:")
    y -= 14

    if leaf_photo_bytes:
        try:
            img = Image.open(io.BytesIO(leaf_photo_bytes)).convert("RGB")
            img_buf = io.BytesIO()
            img.save(img_buf, format="JPEG", quality=85)
            img_buf.seek(0)
            c.drawImage(ImageReader(img_buf), 48, max(80, y - 200), width=240, height=180, preserveAspectRatio=True)
            y -= 200
        except Exception:
            c.setFont("Helvetica", 9)
            c.drawString(48, y - 14, "[Photo could not be decoded as raster image]")
            y -= 24
    else:
        c.setFont("Helvetica", 9)
        c.drawString(48, y - 14, "[No photo attached]")
        y -= 24

    c.setFont("Helvetica-Oblique", 8)
    c.drawString(48, 42, "Generated deterministically by MandiMind v2.0. Requires farmer HITL approval before submission.")
    c.showPage()
    c.save()

    pdf_bytes = buf.getvalue()
    # Validate PDF structure with pypdf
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
    """Create PDF, compute pdf_sha256, upload to GCS/local, and register HITL approval record."""
    cfg = settings or get_settings()
    st = store or get_session_store()

    schemes = find_eligible_schemes(
        crop=str(fields.get("crop", "tomato")),
        weather_event=fields.get("weather_event"),
        land_area_acres=float(fields.get("land_area_acres", 2.0)),
    )
    primary_scheme = schemes[0]["scheme_name"]
    enriched_fields = {**fields, "scheme_name": primary_scheme, "session_id": session_id}

    pdf_bytes = _build_deterministic_pdf(enriched_fields, leaf_photo_bytes)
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
        scheme_name=primary_scheme,
        pdf_url=pdf_url,
        pdf_sha256=pdf_sha256,
        expires_at=approval.expires_at.isoformat(),
        status="pending",
        fields=enriched_fields,
    )
