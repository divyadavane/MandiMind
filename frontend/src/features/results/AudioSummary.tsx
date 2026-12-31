import { useEffect, useState } from 'react';
import { Share2, Volume2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ListenButton } from '../../components/ListenButton';
import type { Language } from '../../types/mandimind';

interface AudioSummaryProps {
  summaryText: string;
  audioUrl?: string;
  audioLanguage?: Language;
  fallbackAudioUrl?: string;
  fallbackAudioLanguage?: Language;
  onShareWhatsApp?: () => void;
  shareNotice?: string | null;
}

export function AudioSummary({
  summaryText,
  audioUrl,
  audioLanguage,
  fallbackAudioUrl,
  fallbackAudioLanguage,
  onShareWhatsApp,
  shareNotice,
}: AudioSummaryProps) {
  const { t, i18n } = useTranslation();
  const [audioFailed, setAudioFailed] = useState(false);

  const rawLang = (i18n.language || 'mr').slice(0, 2);
  const activeLang: Language =
    rawLang === 'hi' ? 'hi' : rawLang === 'en' ? 'en' : 'mr';

  // Only show/play pre-rendered audio when its language matches the selected language
  const matchingAudioUrl =
    audioUrl && audioLanguage === activeLang && !audioFailed
      ? audioUrl
      : undefined;

  const matchingFallbackUrl =
    matchingAudioUrl ??
    (fallbackAudioUrl && fallbackAudioLanguage === activeLang
      ? fallbackAudioUrl
      : undefined);

  useEffect(() => {
    setAudioFailed(false);
  }, [activeLang, audioUrl]);

  return (
    <section className="rounded-2xl border-2 border-leaf-700 bg-leaf-700 p-4 text-white shadow-sm space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Volume2 className="h-5 w-5 shrink-0 text-sun-100" aria-hidden="true" />
          <h2 className="text-base font-extrabold">{t('results.audioTitle')}</h2>
        </div>
        <ListenButton
          text={summaryText}
          fallbackAudioUrl={matchingFallbackUrl}
          fallbackAudioLanguage={activeLang}
          className="border-white bg-white text-leaf-800 hover:bg-leaf-50"
        />
      </div>
      {matchingAudioUrl && (
        <audio
          key={`${activeLang}-${matchingAudioUrl}`}
          src={matchingAudioUrl}
          controls
          onError={() => setAudioFailed(true)}
          className="w-full rounded-lg bg-white/95"
          preload="metadata"
        />
      )}
      <p className="rounded-xl bg-leaf-800/80 p-3 text-sm leading-relaxed text-white/95">
        {summaryText}
      </p>
      {onShareWhatsApp && (
        <div className="space-y-1.5">
          <button
            type="button"
            onClick={onShareWhatsApp}
            className="touch-target flex w-full items-center justify-center gap-2 rounded-xl border-2 border-white bg-white px-4 py-2.5 text-sm font-extrabold text-leaf-800 shadow-sm hover:bg-leaf-50"
          >
            <Share2 className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{t('share.whatsappButton')}</span>
          </button>
          {shareNotice && (
            <p className="rounded-lg bg-leaf-800/90 px-3 py-1.5 text-xs font-semibold text-sun-100">
              {shareNotice}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
