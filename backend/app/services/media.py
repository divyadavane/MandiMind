"""BE-02: Image quality check, Cloud STT v2 (Chirp mr-IN), Cloud TTS (~60-word Marathi), and GCS signed URLs."""

from __future__ import annotations

import asyncio
import hashlib
import io
import logging
import os
import tempfile
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Dict, Optional, Tuple
from uuid import uuid4

from PIL import Image, ImageFilter, ImageStat

from app.config import Settings, get_settings

logger = logging.getLogger(__name__)

# Lazy-loaded local Whisper model + in-memory TTS cache (no disk persistence of user audio)
_whisper_model = None
_tts_cache: Dict[str, bytes] = {}

EDGE_TTS_VOICES: Dict[str, str] = {
    "mr": "mr-IN-AarohiNeural",
    "hi": "hi-IN-SwaraNeural",
    "en": "en-IN-NeerjaNeural",
}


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


def _get_whisper_model(model_size: str):
    global _whisper_model
    if _whisper_model is None:
        from faster_whisper import WhisperModel

        logger.info("Loading local faster-whisper model '%s' (cpu, int8)...", model_size)
        _whisper_model = WhisperModel(model_size, device="cpu", compute_type="int8")
    return _whisper_model


def _run_whisper_sync(
    audio_bytes: bytes,
    model_size: str,
    language_hint: Optional[str] = None,
    include_english_translation: bool = False,
) -> Tuple[str, str, Optional[str]]:
    """Transcribe (and optionally translate to English) using local faster-whisper."""
    model = _get_whisper_model(model_size)
    tmp_path = None
    try:
        with tempfile.NamedTemporaryFile(suffix=".webm", delete=False) as tmp:
            tmp.write(audio_bytes)
            tmp_path = tmp.name

        lang_arg = language_hint if language_hint in ("mr", "hi", "en") else None
        segments, info = model.transcribe(
            tmp_path,
            task="transcribe",
            language=lang_arg,
            beam_size=2,
            vad_filter=True,
        )
        transcript = " ".join(seg.text.strip() for seg in segments if seg.text).strip()
        detected_lang = getattr(info, "language", None) or lang_arg or "mr"

        translated_en: Optional[str] = None
        if include_english_translation and detected_lang != "en" and transcript:
            en_segments, _ = model.transcribe(
                tmp_path,
                task="translate",
                language=detected_lang,
                beam_size=2,
                vad_filter=True,
            )
            translated_en = " ".join(
                seg.text.strip() for seg in en_segments if seg.text
            ).strip() or None

        return transcript, detected_lang, translated_en
    finally:
        if tmp_path and os.path.exists(tmp_path):
            try:
                os.remove(tmp_path)
            except OSError:
                pass


async def transcribe_and_translate_audio(
    audio_bytes: bytes,
    language_hint: Optional[str] = None,
    include_english_translation: bool = True,
    settings: Optional[Settings] = None,
) -> Dict[str, Optional[str]]:
    """Transcribe recorded voice audio with local Whisper and optionally translate to English."""
    cfg = settings or get_settings()
    if not audio_bytes or len(audio_bytes) < 64:
        return {
            "transcript": "",
            "detected_language": language_hint or "mr",
            "translated_english": None,
            "provider": "empty_audio",
        }

    if cfg.whisper_enabled:
        try:
            transcript, detected_lang, translated_en = await asyncio.to_thread(
                _run_whisper_sync,
                audio_bytes,
                cfg.whisper_model_size,
                language_hint,
                include_english_translation,
            )
            if transcript:
                return {
                    "transcript": transcript,
                    "detected_language": detected_lang,
                    "translated_english": translated_en,
                    "provider": f"faster_whisper_{cfg.whisper_model_size}",
                }
        except Exception as exc:
            logger.warning("Local Whisper transcription failed: %s", exc)

    return {
        "transcript": "",
        "detected_language": language_hint or "mr",
        "translated_english": None,
        "provider": "whisper_unavailable",
    }


async def transcribe_marathi_audio(
    audio_bytes: Optional[bytes],
    fallback_text: Optional[str] = None,
    settings: Optional[Settings] = None,
) -> Tuple[str, str]:
    """Transcribe Marathi audio using Cloud STT v2 (Chirp mr-IN) or local faster-whisper."""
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

    if audio_bytes and cfg.whisper_enabled and len(audio_bytes) >= 512:
        try:
            res = await transcribe_and_translate_audio(
                audio_bytes,
                language_hint=None,
                include_english_translation=False,
                settings=cfg,
            )
            if res.get("transcript"):
                return str(res["transcript"]), str(res["provider"])
        except Exception as exc:
            logger.warning("Local Whisper fallback triggered: %s", exc)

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


async def synthesize_edge_tts_bytes(
    text: str,
    language: str = "mr",
) -> bytes:
    """Synthesize natural Marathi/Hindi/English MP3 audio via Microsoft Edge Neural TTS."""
    clean_text = text.strip()[:1200]
    if not clean_text:
        return b""

    lang_key = (language or "mr")[:2].lower()
    voice = EDGE_TTS_VOICES.get(lang_key, EDGE_TTS_VOICES["mr"])
    cache_key = hashlib.sha256(f"{voice}:{clean_text}".encode("utf-8")).hexdigest()

    if cache_key in _tts_cache:
        return _tts_cache[cache_key]

    import edge_tts

    communicate = edge_tts.Communicate(clean_text, voice=voice, rate="-5%")
    audio_chunks: list[bytes] = []
    async for chunk in communicate.stream():
        if chunk.get("type") == "audio" and chunk.get("data"):
            audio_chunks.append(chunk["data"])

    audio_bytes = b"".join(audio_chunks)
    if audio_bytes:
        # Keep cache bounded (~64 entries)
        if len(_tts_cache) >= 64:
            _tts_cache.pop(next(iter(_tts_cache)))
        _tts_cache[cache_key] = audio_bytes
    return audio_bytes


async def synthesize_marathi_tts(
    script_text: str,
    settings: Optional[Settings] = None,
    language: str = "mr",
) -> Tuple[Optional[str], str]:
    """Synthesize ~60-word Marathi/Hindi/English TTS via Cloud TTS or free Edge Neural TTS."""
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
            logger.warning("Cloud TTS unavailable, trying Edge Neural TTS: %s", exc)

    if cfg.edge_tts_enabled:
        try:
            mp3_bytes = await synthesize_edge_tts_bytes(script_text, language=language)
            if mp3_bytes:
                object_key = f"tts/summary-{uuid4().hex[:12]}.mp3"
                _, signed_url = upload_bytes_and_sign_get(
                    object_key=object_key,
                    payload=mp3_bytes,
                    content_type="audio/mpeg",
                    local_route_prefix="/v1/media/tts",
                    settings=cfg,
                )
                return signed_url, "edge_tts_neural"
        except Exception as exc:
            logger.warning("Edge Neural TTS unavailable, returning transcript-only: %s", exc)

    return None, "browser_tts_fallback"
