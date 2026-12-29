import { useTranslation } from 'react-i18next';

type PillVariant = 'completed' | 'retake_needed' | 'queued' | 'draft' | 'saved_for_farmer';

interface StatusPillProps {
  status: PillVariant;
}

const STYLES: Record<PillVariant, string> = {
  completed: 'bg-leaf-100 text-leaf-800 border-leaf-600/30',
  retake_needed: 'bg-red-100 text-red-900 border-red-700/30',
  queued: 'bg-sun-100 text-sun-700 border-sun-600/40',
  draft: 'bg-sun-100 text-sun-700 border-sun-600/40',
  saved_for_farmer: 'bg-leaf-100 text-leaf-800 border-leaf-600/30',
};

const KEYS: Record<PillVariant, string> = {
  completed: 'history.statusCompleted',
  retake_needed: 'history.statusRetake',
  queued: 'history.statusQueued',
  draft: 'history.statusDraft',
  saved_for_farmer: 'history.statusSaved',
};

export function StatusPill({ status }: StatusPillProps) {
  const { t } = useTranslation();
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-bold ${STYLES[status]}`}
    >
      {t(KEYS[status])}
    </span>
  );
}
