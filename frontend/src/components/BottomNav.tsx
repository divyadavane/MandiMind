import { ClipboardList, History, Home, Settings } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAppStore } from '../store/useAppStore';
import type { AppTab } from '../types/mandimind';

const TABS: { id: AppTab; labelKey: string; Icon: typeof Home }[] = [
  { id: 'home', labelKey: 'nav.home', Icon: Home },
  { id: 'results', labelKey: 'nav.results', Icon: ClipboardList },
  { id: 'history', labelKey: 'nav.history', Icon: History },
  { id: 'settings', labelKey: 'nav.settings', Icon: Settings },
];

export function BottomNav() {
  const { t } = useTranslation();
  const activeTab = useAppStore((s) => s.activeTab);
  const setActiveTab = useAppStore((s) => s.setActiveTab);

  return (
    <nav
      aria-label="Primary navigation"
      className="fixed bottom-4 left-1/2 -translate-x-1/2 z-30 w-[calc(100%-2rem)] max-w-2xl"
    >
      <div className="grid grid-cols-4 gap-1 rounded-2xl border border-white/40 bg-[#DCE8DF]/90 p-1.5 shadow-lg backdrop-blur-md">
        {TABS.map(({ id, labelKey, Icon }) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              aria-current={isActive ? 'page' : undefined}
              className={`flex min-h-[52px] flex-col items-center justify-center gap-0.5 rounded-xl px-1.5 py-1.5 text-xs font-bold transition-all ${
                isActive
                  ? 'bg-[#163F28] text-white shadow-sm'
                  : 'text-[#1C241E]/85 hover:bg-white/50 hover:text-[#163F28]'
              }`}
            >
              <Icon
                className={`h-5 w-5 ${isActive ? 'text-white' : 'text-[#1C241E]/80'}`}
                strokeWidth={isActive ? 2.4 : 2}
                aria-hidden="true"
              />
              <span className="truncate whitespace-nowrap">{t(labelKey)}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
