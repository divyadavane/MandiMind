import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Keyboard,
  Languages,
  Loader2,
  Mic,
  Pause,
  Play,
  Square,
  Trash2,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { API_BASE_URL } from '../../lib/api';

const MAX_RECORDING_SECONDS = 60;

interface VoiceRecorderProps {
  recordedText: string | null;
  onVoiceChange: (transcript: string | null) => void;
  onAudioBlobChange?: (blob: Blob | null) => void;
}

function formatDuration(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function getSupportedMimeType(): string | undefined {
  if (typeof MediaRecorder === 'undefined') return undefined;
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type));
}

export function VoiceRecorder({
  recordedText,
  onVoiceChange,
  onAudioBlobChange,
}: VoiceRecorderProps) {
  const { t, i18n } = useTranslation();
  const [isRecording, setIsRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [recordedDuration, setRecordedDuration] = useState(0);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [translatedEnglish, setTranslatedEnglish] = useState<string | null>(null);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [showTyping, setShowTyping] = useState(false);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const secondsRef = useRef(0);

  const cleanupStream = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      cleanupStream();
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
      if (audioRef.current) {
        audioRef.current.pause();
      }
      if (audioUrlRef.current) {
        URL.revokeObjectURL(audioUrlRef.current);
      }
    };
  }, []);

  const stopRecording = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state === 'recording') {
      recorderRef.current.stop();
    }
    setIsRecording(false);
  };

  const startRecording = async () => {
    setErrorKey(null);

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setErrorKey('voice.micErrorUnsupported');
      setShowTyping(true);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const mimeType = getSupportedMimeType();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      recorderRef.current = recorder;

      recorder.ondataavailable = (event: BlobEvent) => {
        if (event.data && event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        cleanupStream();
        const blob = new Blob(chunksRef.current, {
          type: mimeType || recorder.mimeType || 'audio/webm',
        });
        if (audioUrlRef.current) {
          URL.revokeObjectURL(audioUrlRef.current);
        }
        const nextUrl = URL.createObjectURL(blob);
        audioUrlRef.current = nextUrl;
        setAudioUrl(nextUrl);
        setRecordedDuration(Math.max(1, secondsRef.current));
        setIsPlaying(false);
        onAudioBlobChange?.(blob);

        // Transcribe & translate using local Whisper backend if reachable
        setIsTranscribing(true);
        setTranslatedEnglish(null);
        const fd = new FormData();
        fd.append('audio', blob, 'voice.webm');
        const currentLang = (i18n.language || 'mr').slice(0, 2);
        fd.append('language', currentLang);
        fd.append('translate', 'true');
        void fetch(`${API_BASE_URL}/v1/voice/transcribe`, {
          method: 'POST',
          body: fd,
        })
          .then((res) => (res.ok ? res.json() : null))
          .then(
            (data: {
              transcript?: string;
              translated_english?: string | null;
            } | null) => {
              if (data?.transcript) {
                onVoiceChange(data.transcript);
              }
              if (data?.translated_english) {
                setTranslatedEnglish(data.translated_english);
              }
            },
          )
          .catch(() => {
            // Offline or backend unavailable — audio clip is still kept locally
          })
          .finally(() => setIsTranscribing(false));
      };

      // Stop any previous playback before recording
      if (audioRef.current) {
        audioRef.current.pause();
        setIsPlaying(false);
      }

      secondsRef.current = 0;
      setSeconds(0);
      setIsRecording(true);
      recorder.start();

      timerRef.current = window.setInterval(() => {
        secondsRef.current += 1;
        setSeconds(secondsRef.current);
        if (secondsRef.current >= MAX_RECORDING_SECONDS) {
          stopRecording();
        }
      }, 1000);
    } catch {
      cleanupStream();
      setIsRecording(false);
      setErrorKey('voice.micErrorDenied');
      setShowTyping(true);
    }
  };

  const handleMicToggle = () => {
    if (isRecording) {
      stopRecording();
    } else {
      void startRecording();
    }
  };

  const handlePlaybackToggle = () => {
    if (!audioRef.current) return;
    if (isPlaying) {
      audioRef.current.pause();
      setIsPlaying(false);
    } else {
      void audioRef.current.play().then(
        () => setIsPlaying(true),
        () => setIsPlaying(false),
      );
    }
  };

  const handleDeleteRecording = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    setAudioUrl(null);
    setRecordedDuration(0);
    setIsPlaying(false);
    setTranslatedEnglish(null);
    onVoiceChange(null);
    onAudioBlobChange?.(null);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-col items-center gap-3 py-1">
        <div className="relative">
          {isRecording && (
            <span
              className="animate-pulse-ring absolute inset-0 rounded-full bg-red-600/40"
              aria-hidden="true"
            />
          )}
          <button
            type="button"
            onClick={handleMicToggle}
            aria-pressed={isRecording}
            aria-label={isRecording ? t('voice.listening') : t('voice.holdOrTap')}
            className={`relative flex h-20 w-20 flex-col items-center justify-center rounded-full border-2 text-white shadow-md transition-colors active:scale-95 ${
              isRecording
                ? 'border-red-300 bg-red-700'
                : 'border-white/30 bg-[#163F28] hover:bg-[#0F2D1C]'
            }`}
          >
            {isRecording ? (
              <Square className="h-8 w-8 fill-current" aria-hidden="true" />
            ) : (
              <Mic className="h-8 w-8" aria-hidden="true" />
            )}
          </button>
        </div>

        <div className="text-center">
          <div className="text-base font-extrabold text-white">
            {isRecording
              ? `${t('voice.listening')} (${formatDuration(seconds)} / 1:00)`
              : audioUrl
                ? `${t('voice.recorded')} (${formatDuration(recordedDuration)})`
                : t('voice.holdOrTap')}
          </div>
          <div className="mt-0.5 text-xs font-semibold text-white/75">
            {t('voice.maxLimit')}
          </div>
        </div>
      </div>

      {errorKey && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-red-400/50 bg-red-950/80 p-3 text-xs font-bold text-red-100"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>{t(errorKey)}</p>
        </div>
      )}

      {audioUrl && !isRecording && (
        <div className="rounded-xl border border-white/40 bg-[#F7F5EE] p-3 text-[#1C241E] space-y-2.5">
          <div className="flex items-center gap-2 text-sm font-extrabold text-leaf-800">
            <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>
              {t('voice.recorded')} ({formatDuration(recordedDuration)})
            </span>
          </div>

          <audio
            ref={audioRef}
            src={audioUrl}
            onEnded={() => setIsPlaying(false)}
            onPause={() => setIsPlaying(false)}
            className="w-full"
            controls
          />

          {isTranscribing && (
            <div className="flex items-center gap-2 rounded-lg bg-white px-3 py-2 text-xs font-bold text-leaf-800">
              <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" />
              <span>{t('voice.transcribing')}</span>
            </div>
          )}

          {!isTranscribing && recordedText && (
            <div className="space-y-1.5 rounded-lg border border-leaf-600/30 bg-white p-2.5 text-xs">
              <div className="font-extrabold text-leaf-800">
                {t('voice.transcriptLabel')}
              </div>
              <p className="font-semibold text-soil-900">“{recordedText}”</p>
              {translatedEnglish && (
                <div className="mt-1.5 border-t border-soil-200 pt-1.5">
                  <div className="flex items-center gap-1 font-extrabold text-soil-900/75">
                    <Languages className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t('voice.translationLabel')}</span>
                  </div>
                  <p className="mt-0.5 font-medium text-soil-900/85">
                    {translatedEnglish}
                  </p>
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={handlePlaybackToggle}
              className="touch-target flex items-center justify-center gap-1.5 rounded-xl border-2 border-leaf-700 bg-white px-3 py-2 text-xs font-extrabold text-leaf-800 hover:bg-leaf-100"
            >
              {isPlaying ? (
                <>
                  <Pause className="h-4 w-4" aria-hidden="true" />
                  <span>{t('voice.pauseRecording')}</span>
                </>
              ) : (
                <>
                  <Play className="h-4 w-4" aria-hidden="true" />
                  <span>{t('voice.playRecording')}</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleDeleteRecording}
              className="touch-target flex items-center justify-center gap-1.5 rounded-xl border-2 border-soil-200 bg-white px-3 py-2 text-xs font-extrabold text-soil-900 hover:bg-soil-50"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              <span>{t('voice.deleteRecording')}</span>
            </button>
          </div>
        </div>
      )}

      <div className="flex justify-center">
        <button
          type="button"
          onClick={() => setShowTyping((v) => !v)}
          className="touch-target inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-3.5 py-2 text-xs font-bold text-white transition-colors hover:bg-white/20"
        >
          <Keyboard className="h-4 w-4" aria-hidden="true" />
          <span>{showTyping ? t('voice.hideType') : t('voice.typeToggle')}</span>
        </button>
      </div>

      {showTyping && (
        <textarea
          rows={2}
          value={recordedText ?? ''}
          onChange={(e) => onVoiceChange(e.target.value || null)}
          placeholder={t('voice.typePlaceholder')}
          className="w-full rounded-xl border border-white/40 bg-[#F7F5EE] p-3 text-sm font-medium text-[#1C241E] placeholder:text-[#536055] focus:border-white focus:outline-none"
        />
      )}
    </div>
  );
}
