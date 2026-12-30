import { useEffect, useState } from 'react';
import { Download, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export function PwaInstallBanner() {
  const { t } = useTranslation();
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  if (!deferredPrompt || dismissed) return null;

  const handleInstall = async () => {
    await deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice;
    if (choice.outcome === 'accepted') {
      setDeferredPrompt(null);
    }
  };

  return (
    <div
      role="region"
      aria-label={t('pwa.installTitle')}
      className="mx-auto mb-3 flex max-w-md items-center justify-between gap-2 rounded-2xl border-2 border-leaf-700 bg-leaf-50 px-3.5 py-2.5 text-xs shadow-sm"
    >
      <div className="min-w-0">
        <div className="font-extrabold text-leaf-900">{t('pwa.installTitle')}</div>
        <div className="font-semibold text-leaf-800/85">{t('pwa.installDesc')}</div>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          onClick={() => void handleInstall()}
          className="inline-flex min-h-[40px] items-center gap-1 rounded-xl bg-leaf-700 px-3 py-1.5 font-extrabold text-white hover:bg-leaf-800"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{t('pwa.installButton')}</span>
        </button>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label={t('approval.close')}
          className="flex h-9 w-9 items-center justify-center rounded-xl text-soil-900/70 hover:bg-leaf-100"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
