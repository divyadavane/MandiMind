"""Google Maps Platform Weather API (history/hours:lookup) for Weather Damage Reports.

Strict rules:
- Uses GOOGLE_WEATHER_API_KEY only on the backend (never exposed to frontend).
- Uses exact GPS coordinates when location consent is granted; otherwise geocodes
  village + district and labels location_precision='approximate'.
- Never invents or returns mock weather. If the damage is > 24 hours old or the API
  fails/is unconfigured, returns available=False with 'Weather data not available'.
- Supporting information only — never proves or rejects farmer-reported damage.
"""

from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional, Tuple

import httpx

from app.config import Settings, get_settings
from app.models.contracts import utc_now_iso

logger = logging.getLogger(__name__)

GOOGLE_WEATHER_HISTORY_URL = "https://weather.googleapis.com/v1/history/hours:lookup"
GOOGLE_GEOCODE_URL = "https://maps.googleapis.com/maps/api/geocode/json"
NOMINATIM_GEOCODE_URL = "https://nominatim.openstreetmap.org/search"
GOOGLE_WEATHER_ATTRIBUTION = (
    "Powered by Google Weather (Google Maps Platform). "
    "Supporting information only — does not prove or reject crop damage."
)


def _parse_iso_utc(raw: str) -> Optional[datetime]:
    try:
        cleaned = raw.strip().replace("Z", "+00:00")
        dt = datetime.fromisoformat(cleaned)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)
    except Exception:
        return None


async def _geocode_village_district(
    village: str,
    district: str,
    api_key: str,
    timeout_s: float = 5.0,
) -> Optional[Tuple[float, float, str]]:
    """Geocode village + district via Google Geocoding API, falling back to free OpenStreetMap Nominatim."""
    parts = [part.strip() for part in (village, district) if part and part.strip()]
    if not parts:
        return None
    query = ", ".join([*parts, "Maharashtra", "India"])

    async with httpx.AsyncClient(timeout=timeout_s) as client:
        # 1. Try Google Geocoding API first (when enabled on project)
        try:
            resp = await client.get(
                GOOGLE_GEOCODE_URL,
                params={"address": query, "key": api_key},
            )
            if resp.status_code == 200:
                data = resp.json()
                results = data.get("results") or []
                if results:
                    loc = results[0].get("geometry", {}).get("location") or {}
                    lat = loc.get("lat")
                    lng = loc.get("lng")
                    if lat is not None and lng is not None:
                        formatted = str(results[0].get("formatted_address") or query)
                        return float(lat), float(lng), formatted
        except Exception as exc:
            logger.debug("Google Geocoding fallback triggered: %s", type(exc).__name__)

        # 2. Free fallback: OpenStreetMap Nominatim (no billing required)
        candidate_queries = [query]
        if district and district.strip() and village and village.strip():
            candidate_queries.append(f"{district.strip()}, Maharashtra, India")

        for candidate in candidate_queries:
            try:
                nom_resp = await client.get(
                    NOMINATIM_GEOCODE_URL,
                    params={"q": candidate, "format": "json", "limit": 1},
                    headers={"User-Agent": "MandiMind/1.0 (agricultural-weather-assistant)"},
                )
                if nom_resp.status_code != 200:
                    continue
                nom_data = nom_resp.json()
                if isinstance(nom_data, list) and nom_data:
                    lat_str = nom_data[0].get("lat")
                    lon_str = nom_data[0].get("lon")
                    if lat_str is not None and lon_str is not None:
                        label = str(nom_data[0].get("display_name") or candidate)
                        return float(lat_str), float(lon_str), label
            except Exception as exc:
                logger.debug("Nominatim geocoding failed: %s", type(exc).__name__)

    return None


def _select_closest_hour(
    history_hours: list[Dict[str, Any]],
    target_dt: datetime,
) -> Optional[Dict[str, Any]]:
    """Pick the hourly bucket closest to the farmer's damage date/time."""
    best_item: Optional[Dict[str, Any]] = None
    best_delta: Optional[float] = None
    for item in history_hours:
        interval = item.get("interval") or {}
        start_str = interval.get("startTime")
        if not start_str:
            continue
        start_dt = _parse_iso_utc(str(start_str))
        if not start_dt:
            continue
        delta = abs((start_dt - target_dt).total_seconds())
        if best_delta is None or delta < best_delta:
            best_delta = delta
            best_item = item
    return best_item


def _unavailable(
    reason: str,
    fetched_at: str,
    location_precision: str = "unavailable",
    location_label: Optional[str] = None,
) -> Dict[str, Any]:
    return {
        "available": False,
        "reason": reason,
        "message": "Weather data not available",
        "source": None,
        "attribution": None,
        "fetched_at": fetched_at,
        "location_precision": location_precision,
        "location_label": location_label,
        "observed_at": None,
        "rainfall_mm": None,
        "wind_kmh": None,
        "wind_gust_kmh": None,
        "condition_text": None,
    }


async def fetch_damage_weather_history(
    *,
    incident_datetime: str,
    location_consented: bool,
    lat: Optional[float] = None,
    lon: Optional[float] = None,
    village: str = "",
    district: str = "",
    settings: Optional[Settings] = None,
) -> Dict[str, Any]:
    """Fetch real hourly weather history from Google Maps Platform Weather API (<= 24h old)."""
    cfg = settings or get_settings()
    fetched_at = utc_now_iso()

    target_dt = _parse_iso_utc(incident_datetime)
    if target_dt is None:
        return _unavailable("invalid_datetime", fetched_at)

    now_utc = datetime.now(timezone.utc)
    age = now_utc - target_dt
    # Google Weather history/hours:lookup covers only the last 24 hours
    if age > timedelta(hours=24) or age < timedelta(minutes=-10):
        return _unavailable("older_than_24h", fetched_at)

    api_key = (cfg.google_weather_api_key or "").strip()
    if not api_key:
        return _unavailable("key_not_configured", fetched_at)

    resolved_lat: Optional[float] = None
    resolved_lon: Optional[float] = None
    location_precision = "unavailable"
    location_label: Optional[str] = None

    if location_consented and lat is not None and lon is not None:
        resolved_lat = float(lat)
        resolved_lon = float(lon)
        location_precision = "gps"
        location_label = f"{resolved_lat:.4f}, {resolved_lon:.4f}"
    else:
        try:
            geocoded = await _geocode_village_district(village, district, api_key)
        except Exception as exc:
            logger.warning("Geocoding failed for weather history: %s", type(exc).__name__)
            geocoded = None
        if geocoded is None:
            return _unavailable("location_unavailable", fetched_at)
        resolved_lat, resolved_lon, location_label = geocoded
        location_precision = "approximate"

    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.get(
                GOOGLE_WEATHER_HISTORY_URL,
                params={
                    "key": api_key,
                    "location.latitude": resolved_lat,
                    "location.longitude": resolved_lon,
                    "hours": 24,
                    "unitsSystem": "METRIC",
                },
            )
        if resp.status_code != 200:
            logger.warning("Google Weather history returned HTTP %s", resp.status_code)
            return _unavailable(
                "api_unavailable",
                fetched_at,
                location_precision=location_precision,
                location_label=location_label,
            )
        payload = resp.json()
    except Exception as exc:
        logger.warning("Google Weather history call failed: %s", type(exc).__name__)
        return _unavailable(
            "api_unavailable",
            fetched_at,
            location_precision=location_precision,
            location_label=location_label,
        )

    history_hours = payload.get("historyHours") or []
    matched = _select_closest_hour(history_hours, target_dt)
    if not matched:
        return _unavailable(
            "api_unavailable",
            fetched_at,
            location_precision=location_precision,
            location_label=location_label,
        )

    precip = (matched.get("precipitation") or {}).get("qpf") or {}
    rainfall_val = precip.get("quantity")

    wind_obj = matched.get("wind") or {}
    wind_speed_val = (wind_obj.get("speed") or {}).get("value")
    wind_gust_val = (wind_obj.get("gust") or {}).get("value")

    cond_obj = matched.get("weatherCondition") or {}
    cond_text = (cond_obj.get("description") or {}).get("text") or cond_obj.get("type")

    observed_at = (matched.get("interval") or {}).get("startTime")

    return {
        "available": True,
        "reason": None,
        "message": None,
        "source": "Source: Google Weather",
        "attribution": GOOGLE_WEATHER_ATTRIBUTION,
        "fetched_at": fetched_at,
        "location_precision": location_precision,
        "location_label": location_label,
        "observed_at": str(observed_at) if observed_at else None,
        "rainfall_mm": float(rainfall_val) if rainfall_val is not None else 0.0,
        "wind_kmh": float(wind_speed_val) if wind_speed_val is not None else None,
        "wind_gust_kmh": float(wind_gust_val) if wind_gust_val is not None else None,
        "condition_text": str(cond_text) if cond_text else None,
    }
