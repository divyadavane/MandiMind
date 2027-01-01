"""Application configuration via environment variables."""

from functools import lru_cache
from pathlib import Path
from typing import List

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """MandiMind backend settings loaded from environment or .env."""

    model_config = SettingsConfigDict(
        env_file=str(Path(__file__).resolve().parent.parent / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "MandiMind Backend v2.0"
    app_env: str = "development"
    api_base_url: str = "http://localhost:8000"
    render_external_url: str = ""
    allowed_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    # Gemini / ADK (model name always comes from .env, default gemini-3.8-flash)
    google_api_key: str = ""
    gemini_api_key: str = ""
    google_weather_api_key: str = ""
    gemini_model: str = "gemini-3.8-flash"
    gemini_timeout_seconds: float = 25.0
    adk_enabled: bool = True
    allow_test_stubs: bool = False

    # GCP / Firebase
    gcp_project_id: str = ""
    gcp_location: str = "asia-south1"
    gcs_bucket_name: str = ""
    firestore_collection_prefix: str = "mandimind_"
    firebase_project_id: str = ""
    firebase_app_check_enforce: bool = False
    auth_required: bool = False

    # Rate limiting & timeouts
    rate_limit_per_minute: int = 30
    weather_timeout_s: float = 2.0
    mandi_timeout_s: float = 3.0
    maps_timeout_s: float = 2.0
    approval_ttl_seconds: int = 900  # 15 minutes
    signed_url_ttl_seconds: int = 900  # 15 minutes

    # Local storage for dev/test when GCS/Firestore are not configured
    local_data_dir: str = str(Path(__file__).resolve().parent.parent / ".local_data")

    # Local Whisper STT/translation & Neural Edge TTS (free, no extra API keys)
    whisper_enabled: bool = True
    whisper_model_size: str = "small"
    edge_tts_enabled: bool = True

    # Farm Watch scheduler (Cloud Scheduler calls /v1/farm-watch/cron on Cloud Run; in-process timer runs locally only)
    farm_watch_cron_secret: str = ""
    farm_watch_interval_seconds: int = 21600  # 6 hours locally

    # Crop Recovery Agent dedicated Firestore storage (kept separate from GCP_PROJECT_ID so STT/TTS/FarmWatch are unaffected)
    recovery_firestore_project_id: str = ""
    recovery_firestore_credentials_json: str = ""
    recovery_demo_simulation_enabled: bool = False

    @property
    def effective_gemini_key(self) -> str:
        return self.google_api_key or self.gemini_api_key

    @property
    def supervisor_model(self) -> str:
        return self.gemini_model

    @property
    def worker_model(self) -> str:
        return self.gemini_model

    @property
    def cors_origins(self) -> List[str]:
        return [o.strip().rstrip("/") for o in self.allowed_origins.split(",") if o.strip()]

    def model_post_init(self, __context: object) -> None:
        # On Render, RENDER_EXTERNAL_URL is set automatically; use it if API_BASE_URL is still local
        if self.render_external_url and (
            "localhost" in self.api_base_url or "127.0.0.1" in self.api_base_url
        ):
            self.api_base_url = self.render_external_url.strip().rstrip("/")


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
