import { useRef, useState } from 'react';
import {
  Camera,
  Check,
  CloudHail,
  CloudLightning,
  CloudRain,
  CloudRainWind,
  Loader2,
  MapPin,
  RefreshCw,
  Upload,
  Waves,
  Wind,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAppStore } from '../../store/useAppStore';
import { fetchDamageWeatherHistory } from '../../lib/api';
import type {
  DamageReport,
  DamageWeatherSnapshot,
  WeatherDamageType,
} from '../../types/mandimind';

const EVENTS: {
  id: WeatherDamageType;
  labelKey: string;
  Icon: typeof CloudHail;
}[] = [
  { id: 'hail', labelKey: 'damage.eventHail', Icon: CloudHail },
  { id: 'cloudburst', labelKey: 'damage.eventCloudburst', Icon: CloudLightning },
  { id: 'flooding', labelKey: 'damage.eventFlooding', Icon: Waves },
];

function localDateTimeNowValue(): string {
  const now = new Date();
  const offset = now.getTimezoneOffset();
  const local = new Date(now.getTime() - offset * 60_000);
  return local.toISOString().slice(0, 16);
}

function getBrowserGps(): Promise<{ lat: number; lon: number } | null> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        resolve({
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
        }),
      () => resolve(null),
      { enableHighAccuracy: false, timeout: 4000, maximumAge: 60_000 },
    );
  });
}

export function WeatherDamageModal() {
  const { t } = useTranslation();
  const isOpen = useAppStore((s) => s.damageModalOpen);
  const closeDamageModal = useAppStore((s) => s.closeDamageModal);
  const addDamageReport = useAppStore((s) => s.addDamageReport);
  const setActiveTab = useAppStore((s) => s.setActiveTab);

  const profile = useAppStore((s) => s.profile);
  const consent = useAppStore((s) => s.consent);
  const selectedCrop = useAppStore((s) => s.selectedCrop);
  const quantityQuintals = useAppStore((s) => s.quantityQuintals);

  const [weatherEvent, setWeatherEvent] = useState<WeatherDamageType>('hail');
  const [insured, setInsured] = useState(true);
  const [incidentDateTime, setIncidentDateTime] = useState<string>(() =>
    localDateTimeNowValue(),
  );
  const [photoDataUrl, setPhotoDataUrl] = useState<string | null>(null);
  const [weatherSnapshot, setWeatherSnapshot] =
    useState<DamageWeatherSnapshot | null>(null);
  const [weatherLoading, setWeatherLoading] = useState(false);

  const cameraRef = useRef<HTMLInputElement | null>(null);
  const uploadRef = useRef<HTMLInputElement | null>(null);

  if (!isOpen) return null;

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setPhotoDataUrl(reader.result);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleCheckWeather = async (): Promise<DamageWeatherSnapshot> => {
    setWeatherLoading(true);
    try {
      const isoString = new Date(incidentDateTime).toISOString();
      const gps = consent.location ? await getBrowserGps() : null;
      const snap = await fetchDamageWeatherHistory({
        incidentDateTimeIso: isoString,
        locationConsented: Boolean(consent.location && gps),
        lat: gps?.lat ?? null,
        lon: gps?.lon ?? null,
        village: profile.village,
        district: profile.district,
      });
      setWeatherSnapshot(snap);
      return snap;
    } finally {
      setWeatherLoading(false);
    }
  };

  const handlePrepare = async () => {
    if (!insured) return;
    const snap = weatherSnapshot ?? (await handleCheckWeather());
    const dateOnly = incidentDateTime.slice(0, 10) || new Date().toISOString().slice(0, 10);
    const report: DamageReport = {
      id: `dmg-${Date.now()}`,
      weatherEvent,
      crop: selectedCrop,
      quantityQuintals,
      village: profile.village,
      district: profile.district,
      landAreaAcres: profile.landAreaAcres,
      policyInsured: true,
      incidentDate: dateOnly,
      incidentDateTime: new Date(incidentDateTime).toISOString(),
      photoDataUrl: photoDataUrl ?? undefined,
      weatherSnapshot: snap,
      status: 'draft',
      preparedAt: new Date().toISOString(),
      referenceHash: `MM-${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
    };
    addDamageReport(report);
    setActiveTab('history');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-2 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="damage-modal-title"
    >
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-soil-200 bg-white p-5 sm:p-6 shadow-xl space-y-4">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-start gap-2">
            <CloudRainWind
              className="mt-0.5 h-6 w-6 shrink-0 text-sun-700"
              aria-hidden="true"
            />
            <div>
              <h2
                id="damage-modal-title"
                className="text-lg font-extrabold text-soil-900"
              >
                {t('damage.modalTitle')}
              </h2>
              <p className="mt-0.5 text-xs font-semibold text-soil-900/75">
                {t('damage.modalSubtitle')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeDamageModal}
            aria-label={t('approval.close')}
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-soil-200 bg-soil-50 text-soil-900"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <p className="rounded-xl bg-soil-50 px-3 py-2 text-xs font-bold text-soil-900 border border-soil-200">
          {t('damage.notForDiseaseNote')}
        </p>

        {/* Farmer chooses weather event type */}
        <div className="space-y-2">
          <div className="text-xs font-extrabold uppercase tracking-wide text-soil-900/75">
            {t('damage.eventLabel')}
          </div>
          <div className="grid grid-cols-3 gap-2">
            {EVENTS.map(({ id, labelKey, Icon }) => {
              const active = weatherEvent === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setWeatherEvent(id)}
                  aria-pressed={active}
                  className={`flex min-h-[68px] flex-col items-center justify-center gap-1 rounded-xl border-2 p-2 text-center text-xs font-extrabold transition-colors ${
                    active
                      ? 'border-sun-700 bg-sun-600 text-white'
                      : 'border-soil-200 bg-soil-50 text-soil-900 hover:bg-soil-100'
                  }`}
                >
                  <Icon className="h-5 w-5" aria-hidden="true" />
                  <span>{t(labelKey)}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Damage date & time + Supporting Google Weather lookup */}
        <div className="space-y-2.5 rounded-xl border border-soil-200 bg-soil-50 p-3">
          <label className="block space-y-1">
            <span className="text-xs font-extrabold text-soil-900">
              {t('damage.dateTimeLabel')}
            </span>
            <input
              type="datetime-local"
              value={incidentDateTime}
              onChange={(e) => {
                setIncidentDateTime(e.target.value);
                setWeatherSnapshot(null);
              }}
              className="min-h-[48px] w-full rounded-xl border-2 border-soil-200 bg-white px-3 py-2 text-sm font-bold text-soil-900 focus:border-leaf-700 focus:outline-none"
            />
          </label>

          <button
            type="button"
            disabled={weatherLoading}
            onClick={() => void handleCheckWeather()}
            className="touch-target flex w-full items-center justify-center gap-2 rounded-xl border-2 border-leaf-700 bg-white px-3 py-2 text-xs font-extrabold text-leaf-800 hover:bg-leaf-50 disabled:opacity-60"
          >
            {weatherLoading ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <CloudRain className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{t('damage.checkWeatherButton')}</span>
          </button>

          {weatherSnapshot && (
            <div className="rounded-xl border border-soil-200 bg-white p-2.5 text-xs space-y-1.5">
              {weatherSnapshot.available ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-1 font-extrabold text-leaf-800">
                    <span>{weatherSnapshot.source}</span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-soil-100 px-2 py-0.5 text-[10px] text-soil-900">
                      <MapPin className="h-3 w-3" aria-hidden="true" />
                      {weatherSnapshot.locationPrecision === 'gps'
                        ? t('damage.locationGps')
                        : t('damage.locationApproximate')}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 font-bold text-soil-900">
                    <div>
                      {t('damage.rainfallLabel')}:{' '}
                      {weatherSnapshot.rainfallMm !== null &&
                      weatherSnapshot.rainfallMm !== undefined
                        ? `${weatherSnapshot.rainfallMm} mm`
                        : '—'}
                    </div>
                    <div className="flex items-center gap-1">
                      <Wind className="h-3.5 w-3.5 text-leaf-700" aria-hidden="true" />
                      <span>
                        {weatherSnapshot.windKmh !== null &&
                        weatherSnapshot.windKmh !== undefined
                          ? `${weatherSnapshot.windKmh} km/h`
                          : '—'}
                      </span>
                    </div>
                  </div>
                  {weatherSnapshot.conditionText && (
                    <div className="font-semibold text-soil-900">
                      {t('damage.conditionLabel')}: {weatherSnapshot.conditionText}
                    </div>
                  )}
                  <div className="text-[10px] text-soil-900/70">
                    {t('damage.fetchedAtLabel')}:{' '}
                    {new Date(weatherSnapshot.fetchedAt).toLocaleString()}
                  </div>
                </>
              ) : (
                <div className="space-y-1">
                  <div className="font-extrabold text-soil-900">
                    {t('damage.weatherUnavailable')}
                  </div>
                  <div className="text-[11px] font-semibold text-sun-700">
                    {weatherSnapshot.reason === 'key_not_configured'
                      ? t('damage.reasonKeyMissing')
                      : weatherSnapshot.reason === 'location_unavailable'
                        ? t('damage.reasonNoLocation')
                        : weatherSnapshot.reason === 'older_than_24h' ||
                            weatherSnapshot.reason === 'invalid_datetime'
                          ? t('damage.reasonOlderThan24h')
                          : t('damage.reasonApiError')}
                  </div>
                </div>
              )}
              <p className="border-t border-soil-200 pt-1 text-[10px] font-medium text-soil-900/70">
                {weatherSnapshot.available && weatherSnapshot.attribution
                  ? weatherSnapshot.attribution
                  : t('damage.weatherSupportingNote')}
              </p>
            </div>
          )}
        </div>

        {/* Insured confirmation checkbox */}
        <button
          type="button"
          role="checkbox"
          aria-checked={insured}
          onClick={() => setInsured((v) => !v)}
          className={`flex min-h-[56px] w-full items-center gap-3 rounded-xl border-2 p-3 text-left ${
            insured
              ? 'border-leaf-700 bg-leaf-50'
              : 'border-soil-200 bg-white'
          }`}
        >
          <div
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border-2 ${
              insured
                ? 'border-leaf-700 bg-leaf-700 text-white'
                : 'border-soil-900/40 bg-white'
            }`}
          >
            {insured && <Check className="h-5 w-5" strokeWidth={3} aria-hidden="true" />}
          </div>
          <span className="text-sm font-extrabold text-soil-900">
            {t('damage.insuredLabel')}
          </span>
        </button>

        {/* Real field damage photo (camera or upload, with preview and retake — never generated) */}
        <div className="space-y-2">
          <div className="text-xs font-extrabold uppercase tracking-wide text-soil-900/75">
            {t('damage.photoLabel')}
          </div>
          <input
            ref={cameraRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handleFile}
            className="sr-only"
          />
          <input
            ref={uploadRef}
            type="file"
            accept="image/*"
            onChange={handleFile}
            className="sr-only"
          />

          {photoDataUrl ? (
            <div className="space-y-2">
              <img
                src={photoDataUrl}
                alt={t('damage.photoLabel')}
                className="h-40 w-full rounded-xl border-2 border-sun-600 object-cover"
              />
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => cameraRef.current?.click()}
                  className="touch-target flex items-center justify-center gap-1.5 rounded-xl border-2 border-soil-200 bg-white px-3 py-2 text-xs font-extrabold text-soil-900"
                >
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  <span>{t('camera.retake')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => uploadRef.current?.click()}
                  className="touch-target flex items-center justify-center gap-1.5 rounded-xl border-2 border-soil-200 bg-soil-50 px-3 py-2 text-xs font-extrabold text-soil-900"
                >
                  <Upload className="h-4 w-4" aria-hidden="true" />
                  <span>{t('damage.uploadPhotoButton')}</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => cameraRef.current?.click()}
                className="touch-target flex items-center justify-center gap-1.5 rounded-xl border-2 border-leaf-700 bg-leaf-700 px-3 py-2.5 text-xs font-extrabold text-white hover:bg-leaf-800"
              >
                <Camera className="h-4 w-4" aria-hidden="true" />
                <span>{t('camera.takePhoto')}</span>
              </button>
              <button
                type="button"
                onClick={() => uploadRef.current?.click()}
                className="touch-target flex items-center justify-center gap-1.5 rounded-xl border-2 border-leaf-700 bg-leaf-50 px-3 py-2.5 text-xs font-extrabold text-leaf-800 hover:bg-leaf-100"
              >
                <Upload className="h-4 w-4" aria-hidden="true" />
                <span>{t('damage.uploadPhotoButton')}</span>
              </button>
            </div>
          )}
        </div>

        {/* 72-hour reminder */}
        <p className="rounded-xl border border-sun-600/40 bg-sun-50 p-3 text-xs font-bold leading-relaxed text-sun-700">
          {t('damage.deadlineBody')}
        </p>

        <button
          type="button"
          disabled={!insured || weatherLoading}
          onClick={() => void handlePrepare()}
          className="flex min-h-[56px] w-full items-center justify-center gap-2 rounded-xl bg-sun-600 px-4 py-3 text-base font-extrabold text-white hover:bg-sun-700 disabled:bg-soil-200 disabled:text-soil-900/50"
        >
          {weatherLoading && (
            <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
          )}
          <span>{t('damage.prepareButton')}</span>
        </button>
      </div>
    </div>
  );
}
