import { useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { AnalysisSession } from '../../types/mandimind';
import { TraceTimeline } from './TraceTimeline';
import { ListenButton } from '../../components/ListenButton';
import { SCENARIO_MARATHI_AUDIO_URLS } from '../../mocks/scenarios';

interface LiveAnalysisScreenProps {
  session: AnalysisSession;
  onRetake: () => void;
  onRetry?: () => void;
}

export function LiveAnalysisScreen({
  session,
  onRetake,
  onRetry,
}: LiveAnalysisScreenProps) {
  const { t } = useTranslation();
  const [showTrace, setShowTrace] = useState(true);

  const isRetake = session.status === 'retake_needed';
  const isError = session.status === 'error';
  const eventCount = session.traceEvents.length;

  const progressSteps = [
    { key: 'analysis.stepValidate', done: eventCount >= 3 },
    { key: 'analysis.stepAgronomy', done: eventCount >= 5 },
    { key: 'analysis.stepMandi', done: eventCount >= 6 },
    { key: 'analysis.stepDone', done: eventCount >= 7 },
  ];

  if (isError) {
    return (
      <section
        role="alert"
        className="rounded-2xl border-2 border-red-700 bg-red-50 p-4 space-y-3"
      >
        <div className="flex items-start gap-2.5">
          <AlertCircle
            className="mt-0.5 h-6 w-6 shrink-0 text-red-700"
            aria-hidden="true"
          />
          <div>
            <h2 className="text-lg font-extrabold text-red-900">
              {t('analysis.errorTitle')}
            </h2>
            <p className="mt-1 text-sm font-semibold text-red-900/90">
              {t('analysis.errorSubtitle')}
            </p>
          </div>
        </div>

        {session.errorMessage && (
          <div className="rounded-xl border border-red-200 bg-white p-3 font-mono text-xs font-bold text-red-900">
            {session.errorMessage}
          </div>
        )}

        <div className="grid grid-cols-1 gap-2">
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="flex min-h-[56px] w-full items-center justify-center gap-2 rounded-xl bg-leaf-700 px-4 py-3 text-base font-extrabold text-white hover:bg-leaf-800"
            >
              <RefreshCw className="h-5 w-5" aria-hidden="true" />
              <span>{t('analysis.retryButton')}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onRetake}
            className="touch-target w-full rounded-xl border-2 border-soil-200 bg-white px-4 py-3 text-sm font-extrabold text-soil-900"
          >
            {t('analysis.retakeBackHome')}
          </button>
        </div>
      </section>
    );
  }

  if (isRetake) {
    const retakeTitleKey =
      session.retakeKind === 'wrong_crop'
        ? 'analysis.wrongCropTitle'
        : session.retakeKind === 'not_a_leaf'
          ? 'analysis.notALeafTitle'
          : session.retakeKind === 'unsure'
            ? 'analysis.unsureTitle'
            : 'analysis.retakeTitle';
    const retakeTitle = t(retakeTitleKey);

    const reasonText =
      session.retakeReasonText ??
      (session.retakeReasonKey
        ? t(session.retakeReasonKey)
        : t('mock.retake.blurryReason'));
    const tipText =
      session.retakeTipText ??
      (session.retakeTipKey
        ? t(session.retakeTipKey)
        : t('mock.retake.blurryTip'));

    const fallbackAudioUrl =
      !session.isLive && (!session.retakeKind || session.retakeKind === 'blurry')
        ? SCENARIO_MARATHI_AUDIO_URLS.blurry_photo
        : undefined;

    return (
      <div className="space-y-4">
        <section
          role="alert"
          className="rounded-2xl border-2 border-red-700 bg-red-50 p-4 space-y-3"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle
              className="mt-0.5 h-6 w-6 shrink-0 text-red-700"
              aria-hidden="true"
            />
            <div>
              <h2 className="text-lg font-extrabold text-red-900">
                {retakeTitle}
              </h2>
              <p className="mt-1 text-sm font-semibold text-red-900/90">
                {reasonText}
              </p>
            </div>
          </div>

          {session.photoDataUrl && (
            <img
              src={session.photoDataUrl}
              alt={retakeTitle}
              className="h-40 w-full rounded-xl border-2 border-red-300 object-cover"
            />
          )}

          <div className="rounded-xl bg-white p-3 text-sm font-bold text-soil-900 border border-red-200">
            {tipText}
          </div>

          <ListenButton
            text={`${retakeTitle}. ${reasonText} ${tipText}`}
            fallbackAudioUrl={fallbackAudioUrl}
            fallbackAudioLanguage={fallbackAudioUrl ? 'mr' : undefined}
          />

          <button
            type="button"
            onClick={onRetake}
            className="flex min-h-[56px] w-full items-center justify-center gap-2 rounded-xl bg-leaf-700 px-4 py-3 text-base font-extrabold text-white hover:bg-leaf-800"
          >
            <Camera className="h-5 w-5" aria-hidden="true" />
            <span>{t('analysis.retakeButton')}</span>
          </button>
        </section>

        {session.traceEvents.length > 0 && (
          <TraceTimeline events={session.traceEvents} />
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <section className="card-sunlight p-5 space-y-4">
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-leaf-100 text-leaf-700">
            <Loader2 className="h-7 w-7 animate-spin" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-lg font-extrabold text-soil-900">
              {t('analysis.title')}
            </h2>
            <p className="text-sm font-medium text-soil-900/75">
              {t('analysis.subtitle')}
            </p>
          </div>
        </div>

        <ul className="space-y-2.5">
          {progressSteps.map((step, idx) => (
            <li
              key={step.key}
              className={`flex items-center gap-3 rounded-xl border-2 px-3 py-2.5 text-sm font-bold ${
                step.done
                  ? 'border-leaf-600/40 bg-leaf-50 text-leaf-800'
                  : 'border-soil-200 bg-white text-soil-900/70'
              }`}
            >
              {step.done ? (
                <CheckCircle2 className="h-5 w-5 shrink-0 text-leaf-700" aria-hidden="true" />
              ) : (
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 border-soil-900/30 text-xs">
                  {idx + 1}
                </span>
              )}
              <span>{t(step.key)}</span>
            </li>
          ))}
        </ul>

        <button
          type="button"
          onClick={() => setShowTrace((v) => !v)}
          className="touch-target flex w-full items-center justify-between rounded-xl border-2 border-soil-200 bg-soil-50 px-3.5 py-2.5 text-sm font-extrabold text-soil-900"
        >
          <span>
            {showTrace
              ? t('analysis.traceToggleHide')
              : t('analysis.traceToggleShow')}
          </span>
          {showTrace ? (
            <ChevronUp className="h-5 w-5" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-5 w-5" aria-hidden="true" />
          )}
        </button>

        {showTrace && session.traceEvents.length > 0 && (
          <TraceTimeline events={session.traceEvents} />
        )}
      </section>
    </div>
  );
}
