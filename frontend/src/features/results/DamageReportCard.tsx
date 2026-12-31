import { useRef, useState } from 'react';
import {
  AlertTriangle,
  RefreshCw,
  Camera,
  CheckCircle2,
  CloudRain,
  CloudRainWind,
  FileWarning,
  MapPin,
  PhoneCall,
  Wind,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { DamageReport } from '../../types/mandimind';
import { ListenButton } from '../../components/ListenButton';
import { StatusPill } from '../../components/StatusPill';
import { useAppStore } from '../../store/useAppStore';
import { fetchDamageWeatherHistory } from '../../lib/api';

function getBrowserGps(): Promise<{ lat: number; lon: number } | null> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lon: pos.coords.longitude }),
      () => resolve(null),
      { enableHighAccuracy: false, timeout: 4000, maximumAge: 60_000 },
    );
  });
}

interface DamageReportCardProps {
  report: DamageReport;
  onReview: (report: DamageReport) => void;
  onAttachPhoto?: (reportId: string, dataUrl: string) => void;
}

const EVENT_LABEL_KEY: Record<DamageReport['weatherEvent'], string> = {
  hail: 'damage.eventHail',
  cloudburst: 'damage.eventCloudburst',
  flooding: 'damage.eventFlooding',
};

function getUnavailableReasonKey(reason?: string | null): string {
  switch (reason) {
    case 'key_not_configured':
      return 'damage.reasonKeyMissing';
    case 'location_unavailable':
      return 'damage.reasonNoLocation';
    case 'older_than_24h':
    case 'invalid_datetime':
      return 'damage.reasonOlderThan24h';
    default:
      return 'damage.reasonApiError';
  }
}

export function DamageReportCard({
  report,
  onReview,
  onAttachPhoto,
}: DamageReportCardProps) {
  const { t } = useTranslation();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const consent = useAppStore((s) => s.consent);
  const updateDamageReport = useAppStore((s) => s.updateDamageReport);
  const [rechecking, setRechecking] = useState(false);

  // Re-fetch real Google Weather for a draft (e.g. saved before the key was configured).
  const handleRecheckWeather = async () => {
    setRechecking(true);
    try {
      const gps = consent.location ? await getBrowserGps() : null;
      const snap = await fetchDamageWeatherHistory({
        incidentDateTimeIso:
          report.incidentDateTime || new Date(report.incidentDate).toISOString(),
        locationConsented: Boolean(consent.location && gps),
        lat: gps?.lat ?? null,
        lon: gps?.lon ?? null,
        village: report.village,
        district: report.district,
      });
      updateDamageReport(report.id, { weatherSnapshot: snap });
    } finally {
      setRechecking(false);
    }
  };

  const eventLabel = t(EVENT_LABEL_KEY[report.weatherEvent]);
  const spokenText = `${t('damage.cardTitle')}. ${eventLabel}. ${t('damage.deadlineTitle')}. ${t('damage.deadlineBody')}`;

  // Never render legacy drawn SVG illustrations
  const realPhotoUrl =
    report.photoDataUrl && !report.photoDataUrl.startsWith('data:image/svg+xml')
      ? report.photoDataUrl
      : undefined;

  const handlePhotoFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !file.type.startsWith('image/') || !onAttachPhoto) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onAttachPhoto(report.id, reader.result);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const snap = report.weatherSnapshot;
  const hasGoogleWeather = Boolean(snap?.available);

  return (
    <section className="rounded-2xl border-2 border-sun-700 bg-white p-4 shadow-sm space-y-3.5">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2">
          <CloudRainWind
            className="mt-0.5 h-6 w-6 shrink-0 text-sun-700"
            aria-hidden="true"
          />
          <div>
            <h2 className="text-base font-extrabold text-soil-900">
              {t('damage.cardTitle')}
            </h2>
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-extrabold text-red-900">
                <FileWarning className="h-3.5 w-3.5" aria-hidden="true" />
                {t('damage.notSubmittedBadge')}
              </span>
              <StatusPill status={report.status} />
            </div>
          </div>
        </div>
        <ListenButton text={spokenText} compact />
      </div>

      {/* Mandatory 72-hour & 14447 helpline notice */}
      <div
        role="note"
        className="rounded-xl border-2 border-sun-600 bg-sun-50 p-3 space-y-1"
      >
        <div className="flex items-center gap-1.5 text-sm font-extrabold text-sun-700">
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{t('damage.deadlineTitle')}</span>
        </div>
        <p className="text-xs font-semibold leading-relaxed text-soil-900">
          {t('damage.deadlineBody')}
        </p>
      </div>

      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handlePhotoFile}
        className="sr-only"
      />

      {realPhotoUrl ? (
        <img
          src={realPhotoUrl}
          alt={eventLabel}
          className="h-36 w-full rounded-xl border border-soil-200 object-cover"
        />
      ) : (
        onAttachPhoto && (
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="touch-target flex w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-leaf-700 bg-leaf-50 px-4 py-3 text-sm font-extrabold text-leaf-800 hover:bg-leaf-100"
          >
            <Camera className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{t('damage.addPhotoButton')}</span>
          </button>
        )
      )}

      <dl className="grid grid-cols-2 gap-2.5 rounded-xl bg-soil-50 p-3 text-xs">
        <div>
          <dt className="font-bold text-soil-900/70">{t('damage.fieldEvent')}</dt>
          <dd className="mt-0.5 text-sm font-extrabold text-soil-900">
            {eventLabel}
          </dd>
        </div>
        <div>
          <dt className="font-bold text-soil-900/70">{t('damage.fieldCrop')}</dt>
          <dd className="mt-0.5 text-sm font-extrabold text-soil-900">
            {t(`cropPicker.${report.crop}`)} · {report.quantityQuintals}{' '}
            {t('cropPicker.quintalsUnit')}
          </dd>
        </div>
        <div>
          <dt className="font-bold text-soil-900/70">{t('damage.fieldVillage')}</dt>
          <dd className="mt-0.5 text-sm font-extrabold text-soil-900">
            {report.village}, {report.district}
          </dd>
        </div>
        <div>
          <dt className="font-bold text-soil-900/70">{t('damage.fieldArea')}</dt>
          <dd className="mt-0.5 text-sm font-extrabold text-soil-900">
            {report.landAreaAcres}
          </dd>
        </div>
        <div>
          <dt className="font-bold text-soil-900/70">{t('damage.fieldDate')}</dt>
          <dd className="mt-0.5 font-extrabold text-soil-900">
            {report.incidentDate}
          </dd>
        </div>
        <div>
          <dt className="font-bold text-soil-900/70">{t('damage.fieldRef')}</dt>
          <dd className="mt-0.5 font-mono font-bold text-soil-900">
            {report.referenceHash}
          </dd>
        </div>
      </dl>

      {/* Show "Source: Google Weather" ONLY when real Google Weather data was actually received */}
      <div className="rounded-xl border border-soil-200 bg-soil-50 p-3 text-xs space-y-1.5">
        {hasGoogleWeather && snap ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-1">
              <span className="inline-flex items-center gap-1 font-extrabold text-leaf-800">
                <CloudRain className="h-4 w-4 shrink-0" aria-hidden="true" />
                {snap.source || 'Source: Google Weather'}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-soil-900 border border-soil-200">
                <MapPin className="h-3 w-3" aria-hidden="true" />
                {snap.locationPrecision === 'gps'
                  ? t('damage.locationGps')
                  : t('damage.locationApproximate')}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 font-bold text-soil-900">
              <div>
                {t('damage.rainfallLabel')}:{' '}
                {snap.rainfallMm !== null && snap.rainfallMm !== undefined
                  ? `${snap.rainfallMm} mm`
                  : '—'}
              </div>
              <div className="flex items-center gap-1">
                <Wind className="h-3.5 w-3.5 text-leaf-700" aria-hidden="true" />
                <span>
                  {snap.windKmh !== null && snap.windKmh !== undefined
                    ? `${snap.windKmh} km/h`
                    : '—'}
                </span>
              </div>
            </div>
            {snap.conditionText && (
              <div className="font-semibold text-soil-900">
                {t('damage.conditionLabel')}: {snap.conditionText}
              </div>
            )}
            <div className="text-[10px] text-soil-900/70">
              {t('damage.fetchedAtLabel')}:{' '}
              {new Date(snap.fetchedAt).toLocaleString()}
            </div>
            <p className="border-t border-soil-200 pt-1 text-[10px] font-medium text-soil-900/70">
              {snap.attribution || t('damage.weatherSupportingNote')}
            </p>
          </>
        ) : (
          <div className="space-y-1">
            <div className="font-extrabold text-soil-900">
              {t('damage.weatherUnavailable')}
            </div>
            <div className="text-[11px] font-semibold text-sun-700">
              {t(getUnavailableReasonKey(snap?.reason))}
            </div>
            {report.status === 'draft' && snap?.reason !== 'older_than_24h' && (
              <button
                type="button"
                onClick={handleRecheckWeather}
                disabled={rechecking}
                className="touch-target mt-1 flex w-full items-center justify-center gap-2 rounded-xl border-2 border-leaf-700 bg-white px-3 py-2 text-sm font-extrabold text-leaf-800 hover:bg-leaf-50 disabled:opacity-60"
              >
                <RefreshCw
                  className={`h-4 w-4 shrink-0 ${rechecking ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>{rechecking ? t('damage.recheckingWeather') : t('damage.recheckWeather')}</span>
              </button>
            )}
            <p className="border-t border-soil-200 pt-1 text-[10px] font-medium text-soil-900/70">
              {t('damage.weatherSupportingNote')}
            </p>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-2">
        <button
          type="button"
          onClick={() => onReview(report)}
          className="touch-target flex w-full items-center justify-center gap-2 rounded-xl bg-leaf-700 px-4 py-3 text-sm font-extrabold text-white hover:bg-leaf-800"
        >
          <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
          <span>{t('damage.reviewButton')}</span>
        </button>

        <a
          href="tel:14447"
          className="touch-target flex w-full items-center justify-center gap-2 rounded-xl border-2 border-sun-700 bg-sun-50 px-4 py-3 text-sm font-extrabold text-sun-700 hover:bg-sun-100"
        >
          <PhoneCall className="h-5 w-5" aria-hidden="true" />
          <span>{t('damage.callHelpline')}</span>
        </a>
      </div>
    </section>
  );
}
