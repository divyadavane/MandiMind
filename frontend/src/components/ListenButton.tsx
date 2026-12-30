import { useEffect, useRef, useState } from 'react';
import { Loader2, Square, Volume2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { API_BASE_URL } from '../lib/api';

interface ListenButtonProps {
  text: string;
  fallbackAudioUrl?: string;
  compact?: boolean;
  className?: string;
}

export function ListenButton({
  text,
  fallbackAudioUrl,
  compact = false,
  className = '',
}: ListenButtonProps) {
  const { t, i18n } = useTranslation();
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [usedFallbackFile, setUsedFallbackFile] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const lang = (i18n.language || 'mr').slice(0, 2);
  const normalizedLang = lang === 'hi' ? 'hi' : lang === 'en' ? 'en' : 'mr';

  const stopPlayback = () => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    if (audioRef.current) {
      audioRef.current.onplaying = null;
      audioRef.current.onended = null;
      audioRef.current.onerror = null;
      audioRef.current.pause();
      audioRef.current.removeAttribute('src');
      audioRef.current.load();
    }
    setIsLoading(false);
    setIsPlaying(false);
  };

  // Stop playback when language or text changes so switching Marathi <-> Hindi <-> English stays in sync
  useEffect(() => {
    stopPlayback();
  }, [normalizedLang, text]);

  useEffect(() => {
    return () => {
      stopPlayback();
    };
  }, []);

  const fallbackToBrowserOrBundled = () => {
    const isMarathi = normalizedLang === 'mr';
    const hasSpeechApi =
      typeof window !== 'undefined' && 'speechSynthesis' in window;
    const voices = hasSpeechApi ? window.speechSynthesis.getVoices() : [];
    const matchedVoice = voices.find((v) =>
      v.lang.toLowerCase().startsWith(normalizedLang),
    );

    if (hasSpeechApi && (!isMarathi || matchedVoice)) {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = isMarathi
        ? 'mr-IN'
        : normalizedLang === 'hi'
          ? 'hi-IN'
          : 'en-IN';
      if (matchedVoice) utterance.voice = matchedVoice;
      utterance.rate = 0.95;
      utterance.onend = () => setIsPlaying(false);
      utterance.onerror = () => setIsPlaying(false);
      setUsedFallbackFile(false);
      setIsLoading(false);
      setIsPlaying(true);
      window.speechSynthesis.speak(utterance);
      return;
    }

    if (fallbackAudioUrl && audioRef.current) {
      const audio = audioRef.current;
      setUsedFallbackFile(true);
      audio.src = fallbackAudioUrl;
      audio.onplaying = () => {
        setIsLoading(false);
        setIsPlaying(true);
      };
      audio.onended = () => setIsPlaying(false);
      audio.onerror = () => {
        setIsLoading(false);
        setIsPlaying(false);
      };
      void audio.play().catch(() => {
        setIsLoading(false);
        setIsPlaying(false);
      });
    } else {
      setIsLoading(false);
      setIsPlaying(false);
    }
  };

  const handleToggle = () => {
    if (isPlaying || isLoading) {
      stopPlayback();
      return;
    }

    const audio = audioRef.current;
    if (!audio) {
      fallbackToBrowserOrBundled();
      return;
    }

    // Play synchronously inside the click handler so Chrome/Android never blocks autoplay
    const useDirectBackendUrl =
      fallbackAudioUrl &&
      (fallbackAudioUrl.startsWith('http') ||
        fallbackAudioUrl.includes('/v1/media/tts'));

    const streamUrl = useDirectBackendUrl
      ? fallbackAudioUrl
      : `${API_BASE_URL}/v1/voice/tts?language=${encodeURIComponent(normalizedLang)}&text=${encodeURIComponent(text.slice(0, 1200))}`;

    setIsLoading(true);
    setUsedFallbackFile(false);

    audio.src = streamUrl;
    audio.onplaying = () => {
      setIsLoading(false);
      setIsPlaying(true);
    };
    audio.onended = () => {
      setIsLoading(false);
      setIsPlaying(false);
    };
    audio.onerror = () => {
      fallbackToBrowserOrBundled();
    };

    void audio.play().catch(() => {
      fallbackToBrowserOrBundled();
    });
  };

  return (
    <div className="inline-flex flex-col items-start gap-1">
      <audio ref={audioRef} preload="none" className="hidden" />
      <button
        type="button"
        onClick={handleToggle}
        aria-pressed={isPlaying}
        className={`touch-target inline-flex items-center justify-center gap-2 rounded-xl border-2 px-4 py-2.5 text-sm font-bold transition-colors focus:outline-none focus:ring-2 focus:ring-leaf-600 focus:ring-offset-2 ${
          isPlaying
            ? 'border-sun-700 bg-sun-600 text-white'
            : 'border-leaf-700 bg-leaf-50 text-leaf-800 hover:bg-leaf-100'
        } ${compact ? 'px-3 py-2 text-xs' : ''} ${className}`}
      >
        {isLoading ? (
          <>
            <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
            <span>{t('listen.loading')}</span>
          </>
        ) : isPlaying ? (
          <>
            <Square className="h-4 w-4 shrink-0 fill-current" aria-hidden="true" />
            <span>{t('listen.stop')}</span>
          </>
        ) : (
          <>
            <Volume2 className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{t('listen.play')}</span>
          </>
        )}
      </button>
      {isPlaying && usedFallbackFile && (
        <span className="text-xs font-medium text-sun-700">
          {t('listen.usingFallbackAudio')}
        </span>
      )}
    </div>
  );
}
