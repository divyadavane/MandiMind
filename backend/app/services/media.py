"""BE-02: Image quality check, Cloud STT v2 (Chirp mr-IN), Cloud TTS (~60-word Marathi), and GCS signed URLs."""

from __future__ import annotations

import io
import logging
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Dict, Optional, Tuple
from uuid import uuid4

from PIL import Image, ImageFilter, ImageStat

from app.config import Settings, get_settings

logger = logging.getLogger(__name__)


@dataclass
class ImageQualityResult:
    ok: bool
    status: str  # ok | blurry | too_dark | too_small
    sharpness_score: float
    mean_brightness: float
    reason_mr: Optional[str] = None
    tip_mr: Optional[str] = None


def check_image_quality(image_bytes: bytes, force_blurry: bool = False) -> ImageQualityResult:
    """Check leaf image sharpness and brightness using Pillow edge-variance."""
    if force_blurry:
        return ImageQualityResult(
            ok=False,
            status="blurry",
            sharpness_score=8.5,
            mean_brightness=120.0,
            reason_mr="फोटो थोडा अस्पष्ट किंवा हललेला आहे.",
            tip_mr="कृपया दिवसाच्या उजेडात पानाचा जवळून आणि स्पष्ट फोटो काढा.",
        )

    try:
        img = Image.open(io.BytesIO(image_bytes)).convert("L")
    except Exception:
        return ImageQualityResult(
            ok=False,
            status="blurry",
            sharpness_score=0.0,
            mean_brightness=0.0,
            reason_mr="फोटो वाचता आला नाही.",
            tip_mr="कृपया पानाचा नवीन स्पष्ट फोटो काढा.",
        )

    w, h = img.size
    if w < 120 or h < 120:
        return ImageQualityResult(
            ok=False,
            status="too_small",
            sharpness_score=0.0,
            mean_brightness=0.0,
            reason_mr="फोटो खूप लहान आहे.",
            tip_mr="कृपया पानाच्या जवळ जाऊन स्पष्ट फोटो काढा.",
        )

    # Edge-filter variance on interior pixels (excluding 2px border artifact)
    edges = img.filter(ImageFilter.FIND_EDGES).crop((2, 2, w - 2, h - 2))
    edge_stat = ImageStat.Stat(edges)
    sharpness = float(edge_stat.var[0])
    brightness = float(ImageStat.Stat(img).mean[0])

    # Threshold calibrated so flat/blurred images fail while normal leaf photos pass
    if sharpness < 18.0:
        return ImageQualityResult(
            ok=False,
            status="blurry",
            sharpness_score=round(sharpness, 2),
            mean_brightness=round(brightness, 2),
            reason_mr="फोटो अस्पष्ट आहे — पानावरील डाग स्पष्ट दिसत नाहीत.",
            tip_mr="कृपया दिवसाच्या उजेडात कॅमेरा स्थिर ठेवून जवळून फोटो काढा.",
        )
    if brightness < 30.0:
        return ImageQualityResult(
            ok=False,
            status="too_dark",
            sharpness_score=round(sharpness, 2),
            mean_brightness=round(brightness, 2),
            reason_mr="फोटो खूप अंधारात काढलेला आहे.",
            tip_mr="कृपया सूर्यप्रकाशात पानाचा फोटो काढा.",
        )

    return ImageQualityResult(
        ok=True,
        status="ok",
        sharpness_score=round(sharpness, 2),
        mean_brightness=round(brightness, 2),
    )


def sign_upload_url(
    kind: str,
    content_type: str,
    filename: Optional[str],
    settings: Optional[Settings] = None,
) -> Tuple[str, str, str, Dict[str, str], str]:
    """Generate a GCS V4 signed PUT URL or a local dev upload URL."""
    cfg = settings or get_settings()
    ext = "jpg" if kind == "photo" else "webm"
    if filename and "." in filename:
        ext = filename.rsplit(".", 1)[-1].lower()[:8]
    object_key = f"uploads/{kind}/{uuid4().hex}.{ext}"
    expires_at = (datetime.now(timezone.utc) + timedelta(seconds=cfg.signed_url_ttl_seconds)).isoformat()
    headers = {"Content-Type": content_type}

    if cfg.gcs_bucket_name:
        try:
            from google.cloud import storage

            client = storage.Client(project=cfg.gcp_project_id or None)
            bucket = client.bucket(cfg.gcs_bucket_name)
            blob = bucket.blob(object_key)
            signed_url = blob.generate_signed_url(
                version="v4",
                expiration=timedelta(seconds=cfg.signed_url_ttl_seconds),
                method="PUT",
                content_type=content_type,
            )
            return object_key, signed_url, f"gs://{cfg.gcs_bucket_name}/{object_key}", headers, expires_at
        except Exception as exc:
            logger.warning("GCS signed PUT URL failed, falling back to local upload: %s", exc)

    local_url = f"{cfg.api_base_url.rstrip('/')}/v1/uploads/local/{object_key}"
    return object_key, local_url, f"local://{object_key}", headers, expires_at


def upload_bytes_and_sign_get(
    object_key: str,
    payload: bytes,
    content_type: str,
    local_route_prefix: str,
    settings: Optional[Settings] = None,
) -> Tuple[str, str]:
    """Store bytes to GCS (with short-lived V4 GET signed URL) or local_data_dir."""
    cfg = settings or get_settings()
    if cfg.gcs_bucket_name:
        try:
            from google.cloud import storage

            client = storage.Client(project=cfg.gcp_project_id or None)
            bucket = client.bucket(cfg.gcs_bucket_name)
            blob = bucket.blob(object_key)
            blob.upload_from_string(payload, content_type=content_type)
            signed_url = blob.generate_signed_url(
                version="v4",
                expiration=timedelta(seconds=cfg.signed_url_ttl_seconds),
                method="GET",
            )
            return f"gs://{cfg.gcs_bucket_name}/{object_key}", signed_url
        except Exception as exc:
            logger.warning("GCS upload failed, falling back to local storage: %s", exc)

    local_path = Path(cfg.local_data_dir) / object_key
    local_path.parent.mkdir(parents=True, exist_ok=True)
    local_path.write_bytes(payload)
    filename = local_path.name
    return f"local://{object_key}", f"{cfg.api_base_url.rstrip('/')}{local_route_prefix}/{filename}"


def load_uploaded_bytes(object_key: str, settings: Optional[Settings] = None) -> Optional[bytes]:
    cfg = settings or get_settings()
    if cfg.gcs_bucket_name:
        try:
            from google.cloud import storage

            client = storage.Client(project=cfg.gcp_project_id or None)
            blob = client.bucket(cfg.gcs_bucket_name).blob(object_key)
            if blob.exists():
                return blob.download_as_bytes()
        except Exception as exc:
            logger.warning("GCS download failed for %s: %s", object_key, exc)

    local_path = Path(cfg.local_data_dir) / object_key
    if local_path.exists():
        return local_path.read_bytes()
    return None


async def transcribe_marathi_audio(
    audio_bytes: Optional[bytes],
    fallback_text: Optional[str] = None,
    settings: Optional[Settings] = None,
) -> Tuple[str, str]:
    """Transcribe Marathi audio using Cloud Speech-to-Text v2 (Chirp mr-IN)."""
    cfg = settings or get_settings()
    if audio_bytes and cfg.gcp_project_id:
        try:
            from google.cloud.speech_v2 import SpeechClient
            from google.cloud.speech_v2.types import cloud_speech

            client = SpeechClient()
            recognizer = f"projects/{cfg.gcp_project_id}/locations/global/recognizers/_"
            config = cloud_speech.RecognitionConfig(
                auto_decoding_config=cloud_speech.AutoDetectDecodingConfig(),
                language_codes=["mr-IN"],
                model="chirp_2",
            )
            request = cloud_speech.RecognizeRequest(
                recognizer=recognizer,
                config=config,
                content=audio_bytes,
            )
            response = client.recognize(request=request)
            transcript = " ".join(
                alt.transcript
                for result in response.results
                for alt in result.alternatives[:1]
            ).strip()
            if transcript:
                return transcript, "cloud_stt_v2_chirp"
        except Exception as exc:
            logger.warning("Cloud STT v2 fallback triggered: %s", exc)

    if fallback_text and fallback_text.strip():
        return fallback_text.strip(), "typed_input"

    return "माझ्या टोमॅटोच्या पानांवर तपकिरी डाग दिसत आहेत, काय करू आणि कुठे विकू?", "default_marathi_prompt"


def build_marathi_summary_script(
    crop: str,
    disease_text: str,
    confidence: int,
    top_mandi_name: str,
    net_profit: float,
    kvk_escalation: bool,
) -> str:
    """Build a ~60-word farmer-friendly Marathi summary script."""
    crop_mr = "टोमॅटो" if crop == "tomato" else "कांदा"
    if kvk_escalation:
        return (
            f"तुमच्या {crop_mr} पानांची तपासणी पूर्ण झाली आहे. "
            f"निदान विश्वासार्हता {confidence} टक्के असल्यामुळे कोणतीही औषध मात्रा सुचवलेली नाही. "
            f"कृपया जवळच्या कृषी विज्ञान केंद्राशी संपर्क साधा. "
            f"तसेच {top_mandi_name} बाजारपेठेत विक्री केल्यास अंदाजे {int(net_profit):,} रुपये निव्वळ नफा मिळू शकतो. "
            f"आवश्यक असल्यास पीक नुकसान अर्ज तपासून मंजूर करा."
        )
    return (
        f"तुमच्या {crop_mr} पिकावर {disease_text} ची लक्षणे दिसत आहेत आणि विश्वासार्हता {confidence} टक्के आहे. "
        f"सध्या सुरक्षित प्रतिबंधात्मक उपाय म्हणून खराब पाने काढून टाका आणि हवा खेळती ठेवा. "
        f"विक्रीसाठी {top_mandi_name} ही सर्वात फायदेशीर मंडी असून अंदाजे {int(net_profit):,} रुपये निव्वळ नफा मिळू शकतो. "
        f"हवामानानुसार फवारणीची योग्य वेळ तपासा."
    )


async def synthesize_marathi_tts(
    script_text: str,
    settings: Optional[Settings] = None,
) -> Tuple[Optional[str], str]:
    """Synthesize ~60-word Marathi TTS via Cloud Text-to-Speech and return a short-lived signed URL."""
    cfg = settings or get_settings()
    if cfg.gcp_project_id:
        try:
            from google.cloud import texttospeech

            client = texttospeech.TextToSpeechClient()
            synthesis_input = texttospeech.SynthesisInput(text=script_text)
            voice = texttospeech.VoiceSelectionParams(
                language_code="mr-IN",
                name="mr-IN-Wavenet-A",
            )
            audio_config = texttospeech.AudioConfig(
                audio_encoding=texttospeech.AudioEncoding.MP3,
                speaking_rate=0.95,
            )
            response = client.synthesize_speech(
                input=synthesis_input,
                voice=voice,
                audio_config=audio_config,
            )
            object_key = f"tts/summary-{uuid4().hex[:12]}.mp3"
            _, signed_url = upload_bytes_and_sign_get(
                object_key=object_key,
                payload=response.audio_content,
                content_type="audio/mpeg",
                local_route_prefix="/v1/media/tts",
                settings=cfg,
            )
            return signed_url, "cloud_tts_mr_in"
        except Exception as exc:
            logger.warning("Cloud TTS unavailable, returning transcript-only: %s", exc)

    return None, "browser_tts_fallback"
