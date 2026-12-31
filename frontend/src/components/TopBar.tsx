import { useState } from 'react';
import { Bell, Sprout, Wifi, WifiOff } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAppStore } from '../store/useAppStore';
import { FarmWatchModal } from '../features/farmwatch/FarmWatchModal';
import type { Language } from '../types/mandimind';

const LANGS: { code: Language; label: string }[] = [
  { code: 'mr', label: 'मराठी' },
  { code: 'hi', label: 'हिन्दी' },
  { code: 'en', label: 'EN' },
];

export function TopBar() {
  const { t, i18n } = useTranslation();
  const offlineMode = useAppStore((s) => s.offlineMode);
  const useMockMode = useAppStore((s) => s.useMockMode);
  const queuedCount = useAppStore(
    (s) => s.sessions.filter((item) => item.status === 'queued').length,
  );
  const currentLang = (i18n.language || 'mr').slice(0, 2);
  const [farmWatchOpen, setFarmWatchOpen] = useState(false);
  const [inboxCount, setInboxCount] = useState(0);

  return (
    <header className="sticky top-0 z-30 border-b-2 border-leaf-800 bg-leaf-700 text-white shadow-sm">
      <div className="mx-auto flex max-w-md items-center justify-between gap-2 px-3 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/15">
            <Sprout className="h-6 w-6 text-sun-100" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h1 className="truncate text-base font-extrabold leading-tight tracking-tight">
              {t('app.name')}
            </h1>
            <div className="mt-0.5 flex items-center gap-1.5 text-xs font-semibold">
              {offlineMode ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-sun-600 px-2 py-0.5 text-white">
                  <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
                  {t('app.offline')}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-leaf-100">
                  <Wifi className="h-3.5 w-3.5" aria-hidden="true" />
                  {t('app.online')}
                </span>
              )}
              {!offlineMode && (
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-extrabold ${
                    useMockMode
                      ? 'bg-sun-600/90 text-white'
                      : 'bg-emerald-400/25 text-emerald-100 border border-emerald-300/40'
                  }`}
                >
                  {useMockMode ? t('app.modeMock') : t('app.modeLive')}
                </span>
              )}
              {queuedCount > 0 && (
                <span className="rounded-full bg-white/20 px-2 py-0.5 text-white">
                  {t('app.queuedCount', { count: queuedCount })}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => setFarmWatchOpen(true)}
            aria-label={t('farmWatch.title')}
            className="relative flex h-11 w-11 items-center justify-center rounded-xl bg-leaf-800 text-sun-100 hover:bg-leaf-900"
          >
            <Bell className="h-5 w-5" aria-hidden="true" />
            {inboxCount > 0 && (
              <span className="absolute -right-1 -top-1 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-sun-600 px-1 text-[10px] font-extrabold text-white">
                {inboxCount}
              </span>
            )}
          </button>

          <nav
            aria-label={t('lang.selectLabel')}
            className="flex shrink-0 items-center rounded-xl bg-leaf-800 p-1"
          >
            {LANGS.map((l) => {
              const active = currentLang === l.code;
              return (
                <button
                  key={l.code}
                  type="button"
                  onClick={() => void i18n.changeLanguage(l.code)}
                  className={`min-h-[40px] min-w-[36px] rounded-lg px-1.5 text-xs font-bold transition-colors ${
                    active
                      ? 'bg-white text-leaf-800 shadow-sm'
                      : 'text-leaf-100 hover:bg-leaf-700'
                  }`}
                  aria-pressed={active}
                >
                  {l.label}
                </button>
              );
            })}
          </nav>
        </div>
      </div>

      <FarmWatchModal
        isOpen={farmWatchOpen}
        onClose={() => setFarmWatchOpen(false)}
        onInboxCountChange={setInboxCount}
      />
    </header>
  );
}
