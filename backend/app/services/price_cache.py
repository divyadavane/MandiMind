"""7-day rolling median mandi price_cache with Firestore + local JSON refresh helper."""

from __future__ import annotations

import json
import logging
from datetime import datetime, timezone
from pathlib import Path
from statistics import median
from typing import Any, Dict, List, Optional

from app.config import Settings, get_settings
from app.models.contracts import CropType

logger = logging.getLogger(__name__)

# Seeded 7-day rolling prices (INR/quintal) for Nashik / Pune / Mumbai mandis
DEFAULT_PRICE_CACHE: Dict[str, Dict[str, Any]] = {
    "tomato:नाशिक": {
        "as_of": "2026-12-30T08:00:00Z",
        "mandis": [
            {
                "id": "pimpalgaon",
                "mandi_name": "पिंपळगाव बसवंत",
                "district": "नाशिक",
                "lat": 20.168,
                "lon": 73.987,
                "history_7d": [1950, 2000, 2050, 2020, 2080, 2100, 2050],
                "handling_per_quintal": 65,
                "recommended_day": "उद्या सकाळी (७–१० वा.)",
            },
            {
                "id": "lasalgaon",
                "mandi_name": "लासलगाव",
                "district": "नाशिक",
                "lat": 20.143,
                "lon": 74.228,
                "history_7d": [1880, 1920, 1940, 1900, 1960, 1980, 1930],
                "handling_per_quintal": 60,
                "recommended_day": "पुढील २ दिवसांत",
            },
            {
                "id": "vashi",
                "mandi_name": "वाशी APMC",
                "district": "मुंबई उपनगर",
                "lat": 19.076,
                "lon": 73.005,
                "history_7d": [2350, 2400, 2420, 2380, 2450, 2440, 2410],
                "handling_per_quintal": 95,
                "recommended_day": "शुक्रवार सकाळी",
            },
        ],
    },
    "onion:नाशिक": {
        "as_of": "2026-12-30T08:00:00Z",
        "mandis": [
            {
                "id": "lasalgaon",
                "mandi_name": "लासलगाव",
                "district": "नाशिक",
                "lat": 20.143,
                "lon": 74.228,
                "history_7d": [2100, 2150, 2180, 2140, 2200, 2220, 2170],
                "handling_per_quintal": 60,
                "recommended_day": "उद्या सकाळी (८–११ वा.)",
            },
            {
                "id": "pimpalgaon",
                "mandi_name": "पिंपळगाव बसवंत",
                "district": "नाशिक",
                "lat": 20.168,
                "lon": 73.987,
                "history_7d": [2050, 2080, 2100, 2090, 2120, 2150, 2110],
                "handling_per_quintal": 65,
                "recommended_day": "पुढील २ दिवसांत",
            },
            {
                "id": "pune_gultekdi",
                "mandi_name": "पुणे गुलटेकडी",
                "district": "पुणे",
                "lat": 18.493,
                "lon": 73.868,
                "history_7d": [2280, 2300, 2320, 2290, 2350, 2360, 2310],
                "handling_per_quintal": 85,
                "recommended_day": "गुरुवार सकाळी",
            },
        ],
    },
}


class PriceCacheService:
    """Manages 7-day rolling median mandi prices in Firestore + local JSON fallback."""

    def __init__(self, settings: Optional[Settings] = None) -> None:
        self.settings = settings or get_settings()
        self._cache_file = Path(self.settings.local_data_dir) / "price_cache.json"
        self._cache_file.parent.mkdir(parents=True, exist_ok=True)
        if not self._cache_file.exists():
            self._cache_file.write_text(
                json.dumps(DEFAULT_PRICE_CACHE, ensure_ascii=False, indent=2),
                encoding="utf-8",
            )

    def _load_local(self) -> Dict[str, Any]:
        try:
            return json.loads(self._cache_file.read_text(encoding="utf-8"))
        except Exception:
            return dict(DEFAULT_PRICE_CACHE)

    def get_7day_rolling_median(self, crop: CropType, district: str = "नाशिक") -> Dict[str, Any]:
        data = self._load_local()
        key = f"{crop}:{district}"
        entry = data.get(key) or data.get(f"{crop}:नाशिक") or next(iter(data.values()))
        mandis_out: List[Dict[str, Any]] = []
        for m in entry.get("mandis", []):
            hist = m.get("history_7d") or [2000]
            med = float(median(hist[-7:]))
            mandis_out.append({**m, "modal_price_per_quintal": med})
        return {
            "as_of": entry.get("as_of", datetime.now(timezone.utc).isoformat()),
            "mandis": mandis_out,
        }

    def refresh_price_cache(
        self,
        crop: CropType,
        district: str,
        mandis: List[Dict[str, Any]],
    ) -> Dict[str, Any]:
        """BE-07 helper: refresh price_cache in local JSON and Firestore (if configured)."""
        now_iso = datetime.now(timezone.utc).isoformat()
        key = f"{crop}:{district}"
        payload = {"as_of": now_iso, "mandis": mandis}

        data = self._load_local()
        data[key] = payload
        self._cache_file.write_text(
            json.dumps(data, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )

        if self.settings.gcp_project_id:
            try:
                from google.cloud import firestore

                fs = firestore.Client(project=self.settings.gcp_project_id)
                col = f"{self.settings.firestore_collection_prefix}price_cache"
                fs.collection(col).document(key).set(payload)
            except Exception as exc:
                logger.warning("Firestore price_cache refresh skipped: %s", exc)

        return payload


_price_cache: Optional[PriceCacheService] = None


def get_price_cache() -> PriceCacheService:
    global _price_cache
    if _price_cache is None:
        _price_cache = PriceCacheService()
    return _price_cache
