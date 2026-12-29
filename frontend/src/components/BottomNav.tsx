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
      className="fixed bottom-0 left-0 right-0 z-30 border-t-2 border-soil-200 bg-white shadow-[0_-2px_10px_rgba(0,0,0,0.06)]"
    >
      <div className="mx-auto grid max-w-md grid-cols-4 px-1 py-1">
        {TABS.map(({ id, labelKey, Icon }) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              aria-current={isActive ? 'page' : undefined}
              className={`flex min-h-[56px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1.5 text-xs font-bold transition-colors ${
                isActive
                  ? 'bg-leaf-50 text-leaf-800'
                  : 'text-soil-900/75 hover:bg-soil-50'
              }`}
            >
              <Icon
                className={`h-5 w-5 ${isActive ? 'text-leaf-700' : 'text-soil-900/70'}`}
                strokeWidth={isActive ? 2.5 : 2}
                aria-hidden="true"
              />
              <span className="truncate">{t(labelKey)}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
