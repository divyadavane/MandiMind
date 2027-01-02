import { useState } from 'react';
import { Bell, Sprout } from 'lucide-react';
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

  const statusDotClass = offlineMode
    ? 'bg-[#E08A3C]'
    : useMockMode
      ? 'bg-amber-400'
      : 'bg-emerald-400';

  const statusLabel = offlineMode
    ? t('app.offline')
    : `${t('app.online')} · ${useMockMode ? t('app.modeMock') : t('app.modeLive')}`;

  return (
    <header className="sticky top-0 z-30 border-b border-white/15 bg-[#163F28]/95 text-white shadow-md backdrop-blur-md">
      <div className="mx-auto flex w-full max-w-3xl items-center justify-between gap-2.5 px-5 sm:px-8 py-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/20 bg-white/10">
            <Sprout className="h-5 w-5 text-[#F6D399]" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h1
              translate="no"
              className="notranslate truncate text-base font-extrabold leading-tight tracking-tight text-white"
            >
              {t('app.name')}
            </h1>
            <div className="mt-0.5 flex items-center gap-1.5 text-[11px] font-semibold text-white/85">
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${statusDotClass}`}
                aria-hidden="true"
              />
              <span className="truncate">{statusLabel}</span>
              {queuedCount > 0 && (
                <span className="rounded-md bg-white/15 px-1.5 py-0.5 text-[10px] font-bold text-white">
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
            className="relative flex h-10 w-10 items-center justify-center rounded-xl border border-white/15 bg-[#0F2D1C]/80 text-white transition-colors hover:bg-[#0F2D1C]"
          >
            <Bell className="h-[18px] w-[18px]" aria-hidden="true" />
            {inboxCount > 0 && (
              <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#C86D2D] px-1 text-[10px] font-extrabold text-white">
                {inboxCount}
              </span>
            )}
          </button>

          <nav
            aria-label={t('lang.selectLabel')}
            className="flex shrink-0 items-center rounded-xl border border-white/15 bg-[#0F2D1C]/90 p-0.5"
          >
            {LANGS.map((l) => {
              const active = currentLang === l.code;
              return (
                <button
                  key={l.code}
                  type="button"
                  onClick={() => void i18n.changeLanguage(l.code)}
                  className={`min-h-[36px] min-w-[34px] rounded-lg px-2 text-xs font-bold transition-colors ${
                    active
                      ? 'bg-white text-[#163F28] shadow-sm'
                      : 'text-white/85 hover:bg-white/10 hover:text-white'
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
