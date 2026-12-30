import {
  AlertTriangle,
  Camera,
  CloudRain,
  Leaf,
  PhoneCall,
  ShieldAlert,
  Sun,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { DiagnosisResult } from '../../types/mandimind';
import { ConfidenceBar } from '../../components/ConfidenceBar';
import { ListenButton } from '../../components/ListenButton';

interface TreatmentCardProps {
  diagnosis: DiagnosisResult;
  photoDataUrl?: string;
  onRetake?: () => void;
}

export function TreatmentCard({
  diagnosis,
  photoDataUrl,
  onRetake,
}: TreatmentCardProps) {
  const { t } = useTranslation();

  const diseaseName =
    diagnosis.diseaseText ??
    (diagnosis.diseaseKey ? t(diagnosis.diseaseKey) : '');
  const sourceLabel =
    diagnosis.sourceLabelText ??
    (diagnosis.sourceLabelKey ? t(diagnosis.sourceLabelKey) : '');
  const sprayHeadline = diagnosis.sprayWindow
    ? diagnosis.sprayWindow.headlineText ??
      (diagnosis.sprayWindow.headlineKey ? t(diagnosis.sprayWindow.headlineKey) : '')
    : '';
  const sprayDetail = diagnosis.sprayWindow
    ? diagnosis.sprayWindow.detailText ??
      (diagnosis.sprayWindow.detailKey ? t(diagnosis.sprayWindow.detailKey) : '')
    : '';
  const careSteps =
    diagnosis.careStepsText ??
    (diagnosis.careStepKeys ? diagnosis.careStepKeys.map((k) => t(k)) : []);
  const kvkAdvice =
    diagnosis.kvkAdviceText ??
    (diagnosis.kvkAdviceKey ? t(diagnosis.kvkAdviceKey) : '');

  const spokenCardText = [
    diseaseName,
    sprayHeadline,
    ...careSteps,
    kvkAdvice,
  ]
    .filter(Boolean)
    .join('. ');

  const isRainAvoid = diagnosis.sprayWindow?.status === 'avoid';

  return (
    <section className="card-sunlight p-4 space-y-4">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <Leaf className="h-5 w-5 shrink-0 text-leaf-700" aria-hidden="true" />
          <h2 className="text-base font-extrabold text-soil-900">
            {t('results.diagnosisTitle')}
          </h2>
        </div>
        <ListenButton text={spokenCardText} compact />
      </div>

      <div className="flex items-center gap-3">
        {photoDataUrl && (
          <img
            src={photoDataUrl}
            alt={diseaseName}
            className="h-16 w-16 shrink-0 rounded-xl border-2 border-soil-200 object-cover"
          />
        )}
        <div className="min-w-0 flex-1">
          <div className="text-lg font-extrabold leading-snug text-soil-900">
            {diseaseName}
          </div>
          <div className="mt-0.5 text-xs font-semibold text-soil-900/70">
            {t('results.sourcePrefix')}: {sourceLabel}
          </div>
        </div>
      </div>

      <ConfidenceBar
        confidence={diagnosis.confidence}
        level={diagnosis.confidenceLevel}
      />

      {/* Spray window / weather banner (only shown when weather data is present; omitted in live agronomy-only mode) */}
      {diagnosis.sprayWindow && (
        <div
          className={`rounded-xl border-2 p-3 ${
            isRainAvoid
              ? 'border-sun-600 bg-sun-50 text-sun-700'
              : 'border-leaf-600/40 bg-leaf-50 text-leaf-800'
          }`}
        >
          <div className="flex items-start gap-2">
            {isRainAvoid ? (
              <CloudRain className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            ) : (
              <Sun className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            )}
            <div>
              <div className="text-xs font-bold uppercase tracking-wide opacity-80">
                {t('results.sprayWindowTitle')}
              </div>
              <div className="mt-0.5 text-sm font-extrabold">{sprayHeadline}</div>
              <p className="mt-1 text-xs font-medium leading-relaxed">
                {sprayDetail}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Low-confidence escalation (< 80%) */}
      {diagnosis.kvkEscalationRequired && (
        <div className="rounded-xl border-2 border-red-700 bg-red-50 p-3.5 space-y-2.5">
          <div className="flex items-start gap-2 text-red-900">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <div>
              <div className="text-sm font-extrabold">
                {t('results.kvkEscalationTitle')}
              </div>
              <p className="mt-0.5 text-xs font-semibold leading-relaxed">
                {t('results.kvkEscalationDesc')}
              </p>
            </div>
          </div>

          <div className="space-y-1.5 rounded-lg bg-white p-2.5 border border-red-200">
            <div className="text-xs font-extrabold text-soil-900/80">
              {t('results.topCandidatesTitle')}
            </div>
            {diagnosis.topCandidates.map((cand, idx) => (
              <div
                key={cand.nameKey ?? cand.nameText ?? idx}
                className="flex items-center justify-between text-xs font-bold text-soil-900"
              >
                <span>
                  {cand.nameText ?? (cand.nameKey ? t(cand.nameKey) : '')}
                </span>
                <span className="rounded bg-soil-100 px-2 py-0.5">
                  {cand.confidence}%
                </span>
              </div>
            ))}
          </div>

          <a
            href="tel:18001801551"
            className="touch-target flex w-full items-center justify-center gap-2 rounded-xl bg-red-700 px-4 py-3 text-sm font-extrabold text-white hover:bg-red-800"
          >
            <PhoneCall className="h-4 w-4" aria-hidden="true" />
            <span>{t('results.callKvkButton')}</span>
          </a>

          {onRetake && (
            <button
              type="button"
              onClick={onRetake}
              className="touch-target flex w-full items-center justify-center gap-2 rounded-xl border-2 border-red-700 bg-white px-4 py-2.5 text-sm font-extrabold text-red-900 hover:bg-red-100"
            >
              <Camera className="h-4 w-4" aria-hidden="true" />
              <span>{t('analysis.retakeButton')}</span>
            </button>
          )}
        </div>
      )}

      {/* Safe non-chemical first-step care */}
      <div className="space-y-2">
        <h3 className="text-sm font-extrabold text-soil-900">
          {t('results.careStepsTitle')}
        </h3>
        <ul className="space-y-1.5">
          {careSteps.map((step, i) => (
            <li
              key={i}
              className="flex items-start gap-2 rounded-xl bg-soil-50 px-3 py-2 text-sm font-semibold text-soil-900"
            >
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-leaf-700 text-xs font-extrabold text-white">
                {i + 1}
              </span>
              <span>{step}</span>
            </li>
          ))}
        </ul>
      </div>

      {/* Explicit safety notice: no invented pesticide names or doses */}
      <div className="flex items-start gap-2 rounded-xl border border-soil-200 bg-soil-50 p-3 text-xs font-semibold text-soil-900/85">
        <ShieldAlert
          className="mt-0.5 h-4 w-4 shrink-0 text-leaf-700"
          aria-hidden="true"
        />
        <p>{t('results.noChemicalNotice')}</p>
      </div>
    </section>
  );
}
