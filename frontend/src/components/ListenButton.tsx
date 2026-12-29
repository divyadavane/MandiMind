import { useEffect, useRef, useState } from 'react';
import { Square, Volume2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';

interface ListenButtonProps {
  text: string;
  fallbackAudioUrl?: string;
  compact?: boolean;
  className?: string;
}

function hasMarathiSpeechVoice(): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return false;
  }
  return window.speechSynthesis
    .getVoices()
    .some((v) => v.lang.toLowerCase().startsWith('mr'));
}

export function ListenButton({
  text,
  fallbackAudioUrl,
  compact = false,
  className = '',
}: ListenButtonProps) {
  const { t, i18n } = useTranslation();
  const [isPlaying, setIsPlaying] = useState(false);
  const [usedFallbackFile, setUsedFallbackFile] = useState(false);
  const [fallbackAvailable, setFallbackAvailable] = useState<boolean>(
    Boolean(fallbackAudioUrl),
  );
  const [marathiVoicePresent, setMarathiVoicePresent] = useState<boolean>(() =>
    hasMarathiSpeechVoice(),
  );
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const lang = i18n.language || 'mr';
  const isMarathi = lang.startsWith('mr');

  const stopPlayback = () => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    setIsPlaying(false);
  };

  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const syncVoices = () => setMarathiVoicePresent(hasMarathiSpeechVoice());
    syncVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', syncVoices);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', syncVoices);
    };
  }, []);

  // Verify the scenario's bundled Marathi audio file exists; if missing, show text only
  useEffect(() => {
    if (!fallbackAudioUrl) {
      setFallbackAvailable(false);
      return;
    }
    let cancelled = false;
    setFallbackAvailable(true);

    void fetch(fallbackAudioUrl, { method: 'HEAD' })
      .then((res) => {
        if (cancelled) return;
        const ct = res.headers.get('content-type') || '';
        const isValidAudio =
          res.ok && (ct.startsWith('audio/') || ct === 'application/octet-stream');
        setFallbackAvailable(isValidAudio);
      })
      .catch(() => {
        if (!cancelled) setFallbackAvailable(false);
      });

    return () => {
      cancelled = true;
    };
  }, [fallbackAudioUrl]);

  useEffect(() => {
    return () => {
      stopPlayback();
    };
  }, []);

  // If Marathi has no system voice and the scenario's fallback audio file is missing,
  // render nothing so the surrounding UI shows the text only.
  if (isMarathi && !marathiVoicePresent && !fallbackAvailable) {
    return null;
  }

  const handleToggle = () => {
    if (isPlaying) {
      stopPlayback();
      return;
    }

    const hasSpeechApi =
      typeof window !== 'undefined' && 'speechSynthesis' in window;
    const voices = hasSpeechApi ? window.speechSynthesis.getVoices() : [];
    const marathiVoice = voices.find((v) =>
      v.lang.toLowerCase().startsWith('mr'),
    );

    // Use scenario-specific bundled Marathi audio file when no Marathi voice exists
    if (isMarathi && !marathiVoice) {
      if (!fallbackAudioUrl || !fallbackAvailable) {
        setFallbackAvailable(false);
        return;
      }
      setUsedFallbackFile(true);
      const audio = new Audio(fallbackAudioUrl);
      audioRef.current = audio;
      audio.onended = () => setIsPlaying(false);
      audio.onerror = () => {
        setIsPlaying(false);
        setFallbackAvailable(false);
      };
      setIsPlaying(true);
      void audio.play().catch(() => {
        setIsPlaying(false);
        setFallbackAvailable(false);
      });
      return;
    }

    setUsedFallbackFile(false);

    if (hasSpeechApi) {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = isMarathi
        ? 'mr-IN'
        : lang.startsWith('hi')
          ? 'hi-IN'
          : 'en-IN';
      if (isMarathi && marathiVoice) {
        utterance.voice = marathiVoice;
      } else {
        const targetPrefix = lang.slice(0, 2).toLowerCase();
        const matched = voices.find((v) =>
          v.lang.toLowerCase().startsWith(targetPrefix),
        );
        if (matched) utterance.voice = matched;
      }
      utterance.rate = 0.95;
      utterance.onend = () => setIsPlaying(false);
      utterance.onerror = () => setIsPlaying(false);
      setIsPlaying(true);
      window.speechSynthesis.speak(utterance);
    }
  };

  return (
    <div className="inline-flex flex-col items-start gap-1">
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
        {isPlaying ? (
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
