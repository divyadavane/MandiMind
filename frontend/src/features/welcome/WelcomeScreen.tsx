import { useState } from 'react';
import {
  Camera,
  Check,
  MapPin,
  Mic,
  ShieldCheck,
  Sprout,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAppStore } from '../../store/useAppStore';
import { ListenButton } from '../../components/ListenButton';
import type { Language } from '../../types/mandimind';

const LANG_OPTIONS: { code: Language; label: string }[] = [
  { code: 'mr', label: 'मराठी' },
  { code: 'hi', label: 'हिन्दी' },
  { code: 'en', label: 'English' },
];

export function WelcomeScreen() {
  const { t, i18n } = useTranslation();
  const consent = useAppStore((s) => s.consent);
  const setConsent = useAppStore((s) => s.setConsent);

  const [photo, setPhoto] = useState(consent.photo);
  const [voice, setVoice] = useState(consent.voice);
  const [location, setLocation] = useState(consent.location);

  const currentLang = (i18n.language || 'mr').slice(0, 2);
  const canContinue = photo && voice;

  const handleStart = () => {
    if (!canContinue) return;
    setConsent({
      accepted: true,
      photo,
      voice,
      location,
      acceptedAt: new Date().toISOString(),
    });
  };

  return (
    <div className="min-h-screen bg-transparent px-5 sm:px-8 py-6">
      <div className="mx-auto max-w-3xl space-y-5">
        <header className="rounded-2xl bg-leaf-700 p-5 text-white shadow-sm">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/15">
                <Sprout className="h-7 w-7 text-sun-100" aria-hidden="true" />
              </div>
              <div>
                <h1 className="text-xl font-extrabold leading-tight">
                  {t('welcome.title')}
                </h1>
                <p className="mt-1 text-sm font-medium text-leaf-100">
                  {t('welcome.noLoginNote')}
                </p>
              </div>
            </div>
          </div>
          <p className="mt-3 text-sm leading-relaxed text-white/95">
            {t('welcome.subtitle')}
          </p>
          <div className="mt-4">
            <ListenButton
              text={`${t('welcome.title')}. ${t('welcome.subtitle')}`}
              className="bg-white text-leaf-800 border-white"
            />
          </div>
        </header>

        {/* Step 1: Language selection */}
        <section className="card-sunlight p-4">
          <h2 className="text-base font-extrabold text-soil-900">
            {t('welcome.stepLanguage')}
          </h2>
          <div className="mt-3 grid grid-cols-3 gap-2">
            {LANG_OPTIONS.map((opt) => {
              const selected = currentLang === opt.code;
              return (
                <button
                  key={opt.code}
                  type="button"
                  onClick={() => void i18n.changeLanguage(opt.code)}
                  aria-pressed={selected}
                  className={`touch-target flex items-center justify-center rounded-xl border-2 px-2 py-3 text-base font-extrabold transition-colors ${
                    selected
                      ? 'border-leaf-700 bg-leaf-700 text-white shadow-sm'
                      : 'border-soil-200 bg-soil-50 text-soil-900 hover:bg-soil-100'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </section>

        {/* Step 2: Purpose-specific Consent */}
        <section className="card-sunlight p-4 space-y-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-leaf-700 shrink-0" aria-hidden="true" />
            <h2 className="text-base font-extrabold text-soil-900">
              {t('welcome.stepConsent')}
            </h2>
          </div>
          <p className="text-sm text-soil-900/80">{t('welcome.consentHint')}</p>

          <div className="space-y-2.5">
            <ConsentRow
              checked={photo}
              onToggle={() => setPhoto((v) => !v)}
              icon={<Camera className="h-5 w-5 text-leaf-700" aria-hidden="true" />}
              title={t('welcome.consentPhotoTitle')}
              desc={t('welcome.consentPhotoDesc')}
            />
            <ConsentRow
              checked={voice}
              onToggle={() => setVoice((v) => !v)}
              icon={<Mic className="h-5 w-5 text-leaf-700" aria-hidden="true" />}
              title={t('welcome.consentVoiceTitle')}
              desc={t('welcome.consentVoiceDesc')}
            />
            <ConsentRow
              checked={location}
              onToggle={() => setLocation((v) => !v)}
              icon={<MapPin className="h-5 w-5 text-leaf-700" aria-hidden="true" />}
              title={t('welcome.consentLocationTitle')}
              desc={t('welcome.consentLocationDesc')}
            />
          </div>

          {!canContinue && (
            <p className="rounded-xl bg-sun-50 px-3 py-2 text-xs font-bold text-sun-700">
              {t('welcome.consentRequiredHint')}
            </p>
          )}

          <button
            type="button"
            onClick={handleStart}
            disabled={!canContinue}
            className="touch-target mt-2 flex w-full items-center justify-center rounded-2xl bg-leaf-700 px-5 py-3.5 text-lg font-extrabold text-white shadow-sm transition-colors hover:bg-leaf-800 disabled:cursor-not-allowed disabled:bg-soil-200 disabled:text-soil-900/50"
          >
            {t('welcome.startButton')}
          </button>
        </section>
      </div>
    </div>
  );
}

interface ConsentRowProps {
  checked: boolean;
  onToggle: () => void;
  icon: React.ReactNode;
  title: string;
  desc: string;
}

function ConsentRow({ checked, onToggle, icon, title, desc }: ConsentRowProps) {
  return (
    <button
      type="button"
      onClick={onToggle}
      role="checkbox"
      aria-checked={checked}
      className={`flex min-h-[60px] w-full items-center gap-3 rounded-xl border-2 p-3 text-left transition-colors ${
        checked
          ? 'border-leaf-600 bg-leaf-50'
          : 'border-soil-200 bg-white hover:bg-soil-50'
      }`}
    >
      <div
        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border-2 ${
          checked
            ? 'border-leaf-700 bg-leaf-700 text-white'
            : 'border-soil-900/40 bg-white'
        }`}
      >
        {checked && <Check className="h-5 w-5" strokeWidth={3} aria-hidden="true" />}
      </div>
      <div className="shrink-0">{icon}</div>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-extrabold text-soil-900">{title}</div>
        <div className="text-xs font-medium text-soil-900/75">{desc}</div>
      </div>
    </button>
  );
}
