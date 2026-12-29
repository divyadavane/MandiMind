import { useRef, useState } from 'react';
import {
  Camera,
  Check,
  CloudHail,
  CloudLightning,
  CloudRainWind,
  Image as ImageIcon,
  Waves,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAppStore } from '../../store/useAppStore';
import { SAMPLE_WEATHER_DAMAGE_SVG } from '../../mocks/sampleLeaf';
import type { DamageReport, WeatherDamageType } from '../../types/mandimind';

const EVENTS: {
  id: WeatherDamageType;
  labelKey: string;
  Icon: typeof CloudHail;
}[] = [
  { id: 'hail', labelKey: 'damage.eventHail', Icon: CloudHail },
  { id: 'cloudburst', labelKey: 'damage.eventCloudburst', Icon: CloudLightning },
  { id: 'flooding', labelKey: 'damage.eventFlooding', Icon: Waves },
];

export function WeatherDamageModal() {
  const { t } = useTranslation();
  const isOpen = useAppStore((s) => s.damageModalOpen);
  const closeDamageModal = useAppStore((s) => s.closeDamageModal);
  const addDamageReport = useAppStore((s) => s.addDamageReport);
  const setActiveTab = useAppStore((s) => s.setActiveTab);

  const profile = useAppStore((s) => s.profile);
  const selectedCrop = useAppStore((s) => s.selectedCrop);
  const quantityQuintals = useAppStore((s) => s.quantityQuintals);

  const [weatherEvent, setWeatherEvent] = useState<WeatherDamageType>('hail');
  const [insured, setInsured] = useState(true);
  const [photoDataUrl, setPhotoDataUrl] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  if (!isOpen) return null;

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setPhotoDataUrl(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handlePrepare = () => {
    if (!insured) return;
    const today = new Date().toISOString().slice(0, 10);
    const report: DamageReport = {
      id: `dmg-${Date.now()}`,
      weatherEvent,
      crop: selectedCrop,
      quantityQuintals,
      village: profile.village,
      district: profile.district,
      landAreaAcres: profile.landAreaAcres,
      policyInsured: true,
      incidentDate: today,
      photoDataUrl: photoDataUrl ?? SAMPLE_WEATHER_DAMAGE_SVG,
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
      <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border-2 border-sun-700 bg-white p-4 shadow-xl space-y-4">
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

        {/* Weather event picker */}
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

        {/* Field damage photo */}
        <div className="space-y-2">
          <div className="text-xs font-extrabold uppercase tracking-wide text-soil-900/75">
            {t('damage.photoLabel')}
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handleFile}
            className="sr-only"
          />
          {photoDataUrl ? (
            <img
              src={photoDataUrl}
              alt={t('damage.photoLabel')}
              className="h-32 w-full rounded-xl border-2 border-sun-600 object-cover"
            />
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="touch-target flex items-center justify-center gap-1.5 rounded-xl border-2 border-soil-200 bg-white px-3 py-2.5 text-xs font-extrabold text-soil-900"
              >
                <Camera className="h-4 w-4" aria-hidden="true" />
                <span>{t('camera.takePhoto')}</span>
              </button>
              <button
                type="button"
                onClick={() => setPhotoDataUrl(SAMPLE_WEATHER_DAMAGE_SVG)}
                className="touch-target flex items-center justify-center gap-1.5 rounded-xl border-2 border-sun-600 bg-sun-50 px-3 py-2.5 text-xs font-extrabold text-sun-700"
              >
                <ImageIcon className="h-4 w-4" aria-hidden="true" />
                <span>{t('damage.useSampleDamagePhoto')}</span>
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
          disabled={!insured}
          onClick={handlePrepare}
          className="flex min-h-[56px] w-full items-center justify-center rounded-xl bg-sun-600 px-4 py-3 text-base font-extrabold text-white hover:bg-sun-700 disabled:bg-soil-200 disabled:text-soil-900/50"
        >
          {t('damage.prepareButton')}
        </button>
      </div>
    </div>
  );
}
