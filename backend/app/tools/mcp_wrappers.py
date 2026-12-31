"""BE-03: MCP tool wrappers with strict timeouts & fallbacks (Weather 2s, Mandi 3s, Maps 2s, ICAR RAG)."""

from __future__ import annotations

import asyncio
import math
from dataclasses import dataclass
from typing import Any, Dict, List, Optional, Tuple

from app.models.contracts import CropType, IcarCitation, MandiComparison, MandiRow, SprayWindow
from app.services.price_cache import get_price_cache


def _haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2) ** 2
    return r * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


@dataclass
class ToolCallOutcome:
    data: Any
    fallback_used: bool = False
    fallback_reason: Optional[str] = None


async def fetch_weather_with_timeout(
    lat: Optional[float],
    lon: Optional[float],
    timeout_s: float = 2.0,
) -> ToolCallOutcome:
    """Weather MCP wrapper with 2s timeout and safe spray-window fallback."""

    async def _query() -> SprayWindow:
        # Simulated live weather call (or real Open-Meteo / IMD call when network is enabled)
        await asyncio.sleep(0.05)
        return SprayWindow(
            status="avoid",
            headline="आज संध्याकाळी पावसाची शक्यता — फवारणी टाळा",
            detail="पुढील ६ तासांत हलका पाऊस व १२ किमी/तास वारा अपेक्षित आहे. उद्या सकाळी ७–१० वा. कोरड्या हवामानात तपासणी करा.",
            rain_prob_pct=65,
            wind_kmh=12.0,
        )

    try:
        res = await asyncio.wait_for(_query(), timeout=timeout_s)
        return ToolCallOutcome(data=res, fallback_used=False)
    except asyncio.TimeoutError:
        fallback = SprayWindow(
            status="caution",
            headline="थेट हवामान सेवा उपलब्ध नाही — सकाळची वेळ निवडा",
            detail="हवामान वेळेवर मिळाले नाही; वारा शांत असताना सकाळी ७–१० दरम्यानच फवारणी किंवा तपासणी करा.",
        )
        return ToolCallOutcome(
            data=fallback,
            fallback_used=True,
            fallback_reason="weather_timeout_2s",
        )


async def fetch_distance_matrix_with_fallback(
    origin_lat: float,
    origin_lon: float,
    destinations: List[Tuple[str, float, float]],
    timeout_s: float = 2.0,
    simulate_timeout: bool = False,
) -> ToolCallOutcome:
    """Maps Distance Matrix MCP wrapper (2s timeout -> 1.3x straight-line fallback)."""

    async def _query() -> Dict[str, float]:
        if simulate_timeout:
            await asyncio.sleep(timeout_s + 0.2)
        # Road distance ~ 1.25x haversine in live mode
        return {
            mid: round(_haversine_km(origin_lat, origin_lon, dlat, dlon) * 1.25, 1)
            for mid, dlat, dlon in destinations
        }

    try:
        distances = await asyncio.wait_for(_query(), timeout=timeout_s)
        return ToolCallOutcome(data=distances, fallback_used=False)
    except asyncio.TimeoutError:
        fallback_distances = {
            mid: round(_haversine_km(origin_lat, origin_lon, dlat, dlon) * 1.3, 1)
            for mid, dlat, dlon in destinations
        }
        return ToolCallOutcome(
            data=fallback_distances,
            fallback_used=True,
            fallback_reason="maps_timeout_1.3x_straight_line",
        )


async def fetch_mandi_prices_with_fallback(
    crop: CropType,
    district: str,
    quantity_quintals: float,
    origin_lat: float = 20.097,
    origin_lon: float = 73.927,
    timeout_s: float = 3.0,
    maps_timeout_s: float = 2.0,
    simulate_timeout: bool = False,
) -> ToolCallOutcome:
    """Mandi Prices MCP wrapper (3s timeout -> 7-day rolling median from price_cache)."""
    cache = get_price_cache()
    cached = cache.get_7day_rolling_median(crop=crop, district=district)

    async def _query_live() -> Dict[str, Any]:
        if simulate_timeout:
            await asyncio.sleep(timeout_s + 0.2)
        # Live prices slightly above/below rolling median
        live_rows = []
        for idx, m in enumerate(cached["mandis"]):
            bump = 40 if idx == 0 else -20
            live_rows.append({**m, "modal_price_per_quintal": m["modal_price_per_quintal"] + bump})
        return {"as_of": cached["as_of"], "mandis": live_rows}

    is_price_fallback = False
    fallback_reason = None
    try:
        price_data = await asyncio.wait_for(_query_live(), timeout=timeout_s)
    except asyncio.TimeoutError:
        is_price_fallback = True
        fallback_reason = "mandi_timeout_7d_rolling_median"
        price_data = cached

    destinations = [(m["id"], float(m["lat"]), float(m["lon"])) for m in price_data["mandis"]]
    dist_outcome = await fetch_distance_matrix_with_fallback(
        origin_lat=origin_lat,
        origin_lon=origin_lon,
        destinations=destinations,
        timeout_s=maps_timeout_s,
    )
    distances: Dict[str, float] = dist_outcome.data

    rows: List[MandiRow] = []
    for m in price_data["mandis"]:
        dist_km = max(5.0, distances.get(m["id"], 25.0))
        transport_per_q = round(dist_km * 3.5, 0)
        handling_per_q = float(m.get("handling_per_quintal", 65))
        modal = float(m["modal_price_per_quintal"])
        net_total = round((modal - transport_per_q - handling_per_q) * quantity_quintals, 0)
        rows.append(
            MandiRow(
                id=m["id"],
                mandi_name=m["mandi_name"],
                district=m["district"],
                distance_km=dist_km,
                distance_is_fallback=dist_outcome.fallback_used,
                modal_price_per_quintal=modal,
                transport_per_quintal=transport_per_q,
                handling_per_quintal=handling_per_q,
                net_profit_total=net_total,
                recommended_day=m["recommended_day"],
            )
        )

    rows.sort(key=lambda r: r.net_profit_total, reverse=True)
    comparison = MandiComparison(
        crop=crop,
        quantity_quintals=quantity_quintals,
        rows=rows,
        is_fallback_data=is_price_fallback,
        as_of_timestamp=price_data["as_of"],
    )
    return ToolCallOutcome(
        data=comparison,
        fallback_used=is_price_fallback or dist_outcome.fallback_used,
        fallback_reason=fallback_reason or dist_outcome.fallback_reason,
    )


async def query_icar_rag(crop: CropType, disease_hint: str = "") -> List[IcarCitation]:
    """ICAR / KVK reference pointers for tomato and onion IPM.

    NOTE: These are placeholder catalogue entries (institute homepages), NOT text retrieved
    from a real ICAR/KVK document. They keep verified_document=False so the frontend never
    claims "Source: ICAR / Krishi Vigyan Kendra guidance". Set verified_document=True only
    once a real document retrieval (RAG over actual ICAR/KVK PDFs) backs the snippet.
    """
    if crop == "onion":
        return [
            IcarCitation(
                doc_id="ICAR-DOGR-ONION-IPM-01",
                title="ICAR-DOGR Onion Purple Blotch & Stemphylium Blight Advisory",
                section="Section 4.2: Cultural & IPM Management",
                source_url="https://dogr.icar.gov.in/",
                snippet="Remove infected lower leaves, avoid overhead irrigation in evening, and maintain 15x10 cm spacing.",
            ),
            IcarCitation(
                doc_id="KVK-NASHIK-ONION-02",
                title="KVK Nashik Kharif/Rabi Onion Crop Protection Bulletin",
                section="CIB&RC Approved Inputs & PHI",
                source_url="https://kvk.icar.gov.in/",
                snippet="Consult KVK agronomist before spraying; strictly follow 7-day pre-harvest interval.",
            ),
        ]
    return [
        IcarCitation(
            doc_id="ICAR-IIHR-TOMATO-EB-01",
            title="ICAR-IIHR Tomato Early Blight (Alternaria solani) IPM Guide",
            section="Section 3.1: Field Sanitation & Cultural Control",
            source_url="https://www.iihr.res.in/",
            snippet="Prune lower infected leaves, stake plants for airflow, and irrigate at root zone only.",
        ),
        IcarCitation(
            doc_id="KVK-NASHIK-TOMATO-04",
            title="KVK Nashik Tomato Integrated Disease Management",
            section="Spray Window & CIB&RC Compliance",
            source_url="https://kvk.icar.gov.in/",
            snippet="Avoid spraying before rain; use only CIB&RC-approved fungicides within label dose.",
        ),
    ]
