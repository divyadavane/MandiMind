import { useState } from 'react';
import {
  Camera,
  Check,
  Eye,
  FlaskConical,
  Globe,
  LogOut,
  MapPin,
  Mic,
  ShieldCheck,
  Trash2,
  User,
  WifiOff,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAppStore } from '../../store/useAppStore';
import { signOutFirebaseAuth } from '../../lib/firebase';
import { API_BASE_URL, deleteOwnFeedback } from '../../lib/api';
import { deleteAllFarmWatchData } from '../../lib/farmWatchApi';
import { deleteAllRecoveryCases } from '../../lib/recoveryApi';
import type { DemoScenarioId, Language } from '../../types/mandimind';

const LANGS: { code: Language; label: string }[] = [
  { code: 'mr', label: 'मराठी' },
  { code: 'hi', label: 'हिन्दी' },
  { code: 'en', label: 'English' },
];

const SCENARIOS: { id: DemoScenarioId; labelKey: string }[] = [
  { id: 'happy_path', labelKey: 'settings.scenarioHappy' },
  { id: 'low_confidence', labelKey: 'settings.scenarioLowConf' },
  { id: 'price_fallback', labelKey: 'settings.scenarioFallback' },
  { id: 'blurry_photo', labelKey: 'settings.scenarioBlurry' },
];

export function SettingsScreen() {
  const { t, i18n } = useTranslation();
  const largeText = useAppStore((s) => s.largeText);
  const offlineMode = useAppStore((s) => s.offlineMode);
  const useMockMode = useAppStore((s) => s.useMockMode);
  const demoScenario = useAppStore((s) => s.demoScenario);
  const profile = useAppStore((s) => s.profile);
  const consent = useAppStore((s) => s.consent);
  const authUser = useAppStore((s) => s.authUser);

  const setLargeText = useAppStore((s) => s.setLargeText);
  const setOfflineMode = useAppStore((s) => s.setOfflineMode);
  const setUseMockMode = useAppStore((s) => s.setUseMockMode);
  const setDemoScenario = useAppStore((s) => s.setDemoScenario);
  const updateProfile = useAppStore((s) => s.updateProfile);
  const updateConsentField = useAppStore((s) => s.updateConsentField);
  const withdrawConsent = useAppStore((s) => s.withdrawConsent);
  const deleteAllSavedData = useAppStore((s) => s.deleteAllSavedData);
  const logout = useAppStore((s) => s.logout);

  const handleLogout = async () => {
    await signOutFirebaseAuth();
    logout();
  };

  const [confirmDelete, setConfirmDelete] = useState(false);
  const [cleared, setCleared] = useState(false);
  const currentLang = (i18n.language || 'mr').slice(0, 2);

  const handleConfirmDelete = () => {
    deleteAllSavedData();
    void deleteOwnFeedback().catch(() => {
      // Offline or unauthenticated — local feedback is already wiped
    });
    void deleteAllFarmWatchData(API_BASE_URL).catch(() => {
      // Offline or unauthenticated — ignore
    });
    void deleteAllRecoveryCases(API_BASE_URL).catch(() => {
      // Offline or unauthenticated — ignore
    });
    setConfirmDelete(false);
    setCleared(true);
    window.setTimeout(() => setCleared(false), 3000);
  };

  return (
    <div className="space-y-4">
      <h2 className="text-xl font-extrabold text-white drop-shadow-sm">
        {t('settings.title')}
      </h2>

      {/* Account & Quick Logout */}
      {authUser && (
        <section className="card-sunlight p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-bold text-soil-900/70">
                {t('auth.signedInAs')}
              </div>
              <div className="truncate text-base font-extrabold text-soil-900">
                {authUser.name}
              </div>
              {(authUser.email || authUser.phone) && (
                <div className="truncate text-xs font-semibold text-soil-900/75">
                  {authUser.email || authUser.phone}
                </div>
              )}
            </div>
            {authUser.photoUrl && (
              <img
                src={authUser.photoUrl}
                alt={authUser.name}
                className="h-11 w-11 shrink-0 rounded-full border-2 border-leaf-700 object-cover"
              />
            )}
          </div>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="touch-target flex w-full items-center justify-center gap-2 rounded-xl border-2 border-red-700/50 bg-red-50 px-4 py-3 text-sm font-extrabold text-red-900 hover:bg-red-100"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            <span>{t('auth.logoutButton')}</span>
          </button>
        </section>
      )}

      {/* Language */}
      <section className="card-sunlight p-4 space-y-3">
        <div className="flex items-center gap-2 text-sm font-extrabold text-soil-900">
          <Globe className="h-5 w-5 text-leaf-700" aria-hidden="true" />
          <span>{t('settings.languageSection')}</span>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {LANGS.map((l) => {
            const active = currentLang === l.code;
            return (
              <button
                key={l.code}
                type="button"
                onClick={() => void i18n.changeLanguage(l.code)}
                aria-pressed={active}
                className={`touch-target rounded-xl border-2 px-2 py-2.5 text-sm font-extrabold ${
                  active
                    ? 'border-leaf-700 bg-leaf-700 text-white'
                    : 'border-soil-200 bg-soil-50 text-soil-900'
                }`}
              >
                {l.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* Readability & Offline */}
      <section className="card-sunlight p-4 space-y-3">
        <div className="flex items-center gap-2 text-sm font-extrabold text-soil-900">
          <Eye className="h-5 w-5 text-leaf-700" aria-hidden="true" />
          <span>{t('settings.accessibilitySection')}</span>
        </div>

        <ToggleRow
          checked={largeText}
          onToggle={() => setLargeText(!largeText)}
          title={t('settings.largeTextLabel')}
          desc={t('settings.largeTextDesc')}
        />

        <ToggleRow
          checked={offlineMode}
          onToggle={() => setOfflineMode(!offlineMode)}
          title={t('settings.offlineModeLabel')}
          desc={t('settings.offlineModeDesc')}
          icon={<WifiOff className="h-5 w-5 text-sun-700 shrink-0" aria-hidden="true" />}
        />
      </section>

      {/* Demo vs Live Backend Mode */}
      <section className="card-sunlight p-4 space-y-2.5">
        <div className="flex items-center gap-2 text-sm font-extrabold text-soil-900">
          <FlaskConical className="h-5 w-5 text-leaf-700" aria-hidden="true" />
          <span>{t('settings.demoSection')}</span>
        </div>

        <ToggleRow
          checked={useMockMode}
          onToggle={() => setUseMockMode(!useMockMode)}
          title={t('settings.mockModeLabel')}
          desc={t('settings.mockModeDesc')}
        />

        {useMockMode && (
          <div className="space-y-2 pt-1">
            {SCENARIOS.map((sc) => {
              const active = demoScenario === sc.id;
              return (
                <button
                  key={sc.id}
                  type="button"
                  onClick={() => setDemoScenario(sc.id)}
                  aria-pressed={active}
                  className={`flex min-h-[52px] w-full items-center justify-between gap-2 rounded-xl border-2 px-3 py-2.5 text-left text-sm font-bold ${
                    active
                      ? 'border-leaf-700 bg-leaf-50 text-leaf-800'
                      : 'border-soil-200 bg-white text-soil-900'
                  }`}
                >
                  <span>{t(sc.labelKey)}</span>
                  {active && (
                    <Check className="h-5 w-5 shrink-0 text-leaf-700" aria-hidden="true" />
                  )}
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Mock Farmer Profile */}
      <section className="card-sunlight p-4 space-y-3">
        <div className="flex items-center gap-2 text-sm font-extrabold text-soil-900">
          <User className="h-5 w-5 text-leaf-700" aria-hidden="true" />
          <span>{t('settings.profileSection')}</span>
        </div>

        <div className="grid grid-cols-1 gap-2.5">
          <label className="block space-y-1">
            <span className="text-xs font-bold text-soil-900/80">
              {t('settings.farmerName')}
            </span>
            <input
              type="text"
              value={profile.name}
              onChange={(e) => updateProfile({ name: e.target.value })}
              className="min-h-[48px] w-full rounded-xl border-2 border-soil-200 px-3 py-2 text-sm font-bold text-soil-900 focus:border-leaf-700 focus:outline-none"
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block space-y-1">
              <span className="text-xs font-bold text-soil-900/80">
                {t('settings.village')}
              </span>
              <input
                type="text"
                value={profile.village}
                onChange={(e) => updateProfile({ village: e.target.value })}
                className="min-h-[48px] w-full rounded-xl border-2 border-soil-200 px-3 py-2 text-sm font-bold text-soil-900 focus:border-leaf-700 focus:outline-none"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-bold text-soil-900/80">
                {t('settings.district')}
              </span>
              <input
                type="text"
                value={profile.district}
                onChange={(e) => updateProfile({ district: e.target.value })}
                className="min-h-[48px] w-full rounded-xl border-2 border-soil-200 px-3 py-2 text-sm font-bold text-soil-900 focus:border-leaf-700 focus:outline-none"
              />
            </label>
          </div>
          <label className="block space-y-1">
            <span className="text-xs font-bold text-soil-900/80">
              {t('settings.landArea')}
            </span>
            <input
              type="number"
              step="0.5"
              min="0.5"
              value={profile.landAreaAcres}
              onChange={(e) => {
                const parsed = Number.parseFloat(e.target.value);
                if (Number.isFinite(parsed) && parsed > 0) {
                  updateProfile({ landAreaAcres: parsed });
                }
              }}
              className="min-h-[48px] w-full rounded-xl border-2 border-soil-200 px-3 py-2 text-sm font-bold text-soil-900 focus:border-leaf-700 focus:outline-none"
            />
          </label>
        </div>
      </section>

      {/* Consent & Privacy */}
      <section className="card-sunlight p-4 space-y-3">
        <div className="flex items-center gap-2 text-sm font-extrabold text-soil-900">
          <ShieldCheck className="h-5 w-5 text-leaf-700" aria-hidden="true" />
          <span>{t('settings.consentSection')}</span>
        </div>

        <div className="space-y-2">
          <ToggleRow
            checked={consent.photo}
            onToggle={() => updateConsentField('photo', !consent.photo)}
            title={t('welcome.consentPhotoTitle')}
            desc={t('welcome.consentPhotoDesc')}
            icon={<Camera className="h-5 w-5 text-leaf-700 shrink-0" aria-hidden="true" />}
          />
          <ToggleRow
            checked={consent.voice}
            onToggle={() => updateConsentField('voice', !consent.voice)}
            title={t('welcome.consentVoiceTitle')}
            desc={t('welcome.consentVoiceDesc')}
            icon={<Mic className="h-5 w-5 text-leaf-700 shrink-0" aria-hidden="true" />}
          />
          <ToggleRow
            checked={consent.location}
            onToggle={() => updateConsentField('location', !consent.location)}
            title={t('welcome.consentLocationTitle')}
            desc={t('welcome.consentLocationDesc')}
            icon={<MapPin className="h-5 w-5 text-leaf-700 shrink-0" aria-hidden="true" />}
          />
        </div>

        <button
          type="button"
          onClick={withdrawConsent}
          className="touch-target flex w-full items-center justify-center gap-2 rounded-xl border-2 border-sun-700/50 bg-sun-50 px-4 py-3 text-sm font-extrabold text-sun-700 hover:bg-sun-100"
        >
          <LogOut className="h-4 w-4" aria-hidden="true" />
          <span>{t('settings.withdrawConsent')}</span>
        </button>

        {confirmDelete ? (
          <div className="rounded-xl border-2 border-red-700 bg-red-50 p-3 space-y-2.5">
            <p className="text-xs font-bold leading-relaxed text-red-900">
              {t('settings.deleteConfirmPrompt')}
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="touch-target rounded-xl bg-red-700 px-3 py-2.5 text-xs font-extrabold text-white hover:bg-red-800"
              >
                {t('settings.deleteConfirmYes')}
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="touch-target rounded-xl border-2 border-soil-200 bg-white px-3 py-2.5 text-xs font-extrabold text-soil-900"
              >
                {t('settings.deleteConfirmNo')}
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            className="touch-target flex w-full items-center justify-center gap-2 rounded-xl border-2 border-red-700/40 bg-red-50 px-4 py-3 text-sm font-extrabold text-red-900 hover:bg-red-100"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            <span>{t('settings.clearData')}</span>
          </button>
        )}

        {cleared && (
          <p className="text-center text-xs font-extrabold text-leaf-800">
            {t('settings.clearedNotice')}
          </p>
        )}
      </section>
    </div>
  );
}

interface ToggleRowProps {
  checked: boolean;
  onToggle: () => void;
  title: string;
  desc: string;
  icon?: React.ReactNode;
}

function ToggleRow({ checked, onToggle, title, desc, icon }: ToggleRowProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={onToggle}
      className={`flex min-h-[56px] w-full items-center justify-between gap-3 rounded-xl border-2 p-3 text-left ${
        checked ? 'border-leaf-700 bg-leaf-50' : 'border-soil-200 bg-white'
      }`}
    >
      <div className="flex min-w-0 items-center gap-2.5">
        {icon}
        <div className="min-w-0">
          <div className="text-sm font-extrabold text-soil-900">{title}</div>
          <div className="text-xs font-medium text-soil-900/75">{desc}</div>
        </div>
      </div>
      <span
        className={`flex h-7 w-12 shrink-0 items-center rounded-full p-1 transition-colors ${
          checked ? 'bg-leaf-700 justify-end' : 'bg-soil-200 justify-start'
        }`}
      >
        <span className="h-5 w-5 rounded-full bg-white shadow" />
      </span>
    </button>
  );
}
