import { Volume2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ListenButton } from '../../components/ListenButton';

interface AudioSummaryProps {
  summaryText: string;
  audioUrl?: string;
  fallbackAudioUrl?: string;
}

export function AudioSummary({
  summaryText,
  audioUrl,
  fallbackAudioUrl,
}: AudioSummaryProps) {
  const { t } = useTranslation();

  return (
    <section className="rounded-2xl border-2 border-leaf-700 bg-leaf-700 p-4 text-white shadow-sm space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Volume2 className="h-5 w-5 shrink-0 text-sun-100" aria-hidden="true" />
          <h2 className="text-base font-extrabold">{t('results.audioTitle')}</h2>
        </div>
        <ListenButton
          text={summaryText}
          fallbackAudioUrl={audioUrl ?? fallbackAudioUrl}
          className="border-white bg-white text-leaf-800 hover:bg-leaf-50"
        />
      </div>
      {audioUrl && (
        <audio
          src={audioUrl}
          controls
          className="w-full rounded-lg bg-white/95"
          preload="metadata"
        />
      )}
      <p className="rounded-xl bg-leaf-800/80 p-3 text-sm leading-relaxed text-white/95">
        {summaryText}
      </p>
    </section>
  );
}
