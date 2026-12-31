import {
  AlertTriangle,
  Camera,
  CloudRain,
  ExternalLink,
  Leaf,
  PhoneCall,
  ShieldAlert,
  Sun,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { DiagnosisResult } from '../../types/mandimind';
import { ListenButton } from '../../components/ListenButton';
import { isDrawnPicture } from '../../store/useAppStore';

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
  // Only a backend-verified ICAR/KVK document (with a link) may be shown as the source.
  const verifiedCitation = (diagnosis.citations ?? []).find(
    (c) => c.verified_document === true && Boolean(c.source_url),
  );
  // Show the farmer's own uploaded photo only — never a drawn/sample picture.
  const realPhotoUrl =
    photoDataUrl && !isDrawnPicture(photoDataUrl) ? photoDataUrl : undefined;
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

      {realPhotoUrl && (
        <img
          src={realPhotoUrl}
          alt={t('results.farmerPhotoAlt')}
          className="h-44 w-full rounded-xl border-2 border-soil-200 object-cover"
        />
      )}

      <div className="min-w-0">
        <div className="text-xs font-extrabold uppercase tracking-wide text-leaf-800">
          {t('results.possibleDiagnosis')}
        </div>
        <div className="mt-0.5 text-lg font-extrabold leading-snug text-soil-900">
          {diseaseName}
        </div>
        {verifiedCitation ? (
          <a
            href={verifiedCitation.source_url}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-1 inline-flex items-center gap-1 text-xs font-bold text-leaf-800 underline"
          >
            <span>
              {t('results.sourcePrefix')}: {t('results.sourceIcarKvk')}
            </span>
            <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          </a>
        ) : (
          <div className="mt-1 inline-flex rounded-full border border-sun-600/50 bg-sun-50 px-2.5 py-0.5 text-xs font-bold text-sun-700">
            {t('results.aiEstimateConfirmKvk')}
          </div>
        )}
      </div>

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
              <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold uppercase tracking-wide opacity-80">
                <span>{t('results.sprayWindowTitle')}</span>
                {diagnosis.sprayWindow.isSampleData && (
                  <span className="rounded-full bg-white/80 px-2 py-0.5 text-[10px] font-extrabold text-sun-700 border border-sun-600/40">
                    {t('results.sampleWeatherBadge')}
                  </span>
                )}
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
                className="text-xs font-bold text-soil-900"
              >
                • {cand.nameText ?? (cand.nameKey ? t(cand.nameKey) : '')}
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
