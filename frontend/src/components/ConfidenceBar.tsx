import { useTranslation } from 'react-i18next';

interface ConfidenceBarProps {
  confidence: number;
  level: 'high' | 'medium' | 'low';
}

export function ConfidenceBar({ confidence, level }: ConfidenceBarProps) {
  const { t } = useTranslation();

  const labelKey =
    level === 'high'
      ? 'results.confidenceHigh'
      : level === 'medium'
        ? 'results.confidenceMedium'
        : 'results.confidenceLow';

  const barColor =
    level === 'high'
      ? 'bg-leaf-600'
      : level === 'medium'
        ? 'bg-sun-600'
        : 'bg-red-700';

  const textColor =
    level === 'high'
      ? 'text-leaf-800'
      : level === 'medium'
        ? 'text-sun-700'
        : 'text-red-800';

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-sm font-bold">
        <span className="text-soil-900/80">{t('results.confidenceLabel')}</span>
        <span className={textColor}>
          {t(labelKey)} ({confidence}%)
        </span>
      </div>
      <div
        className="h-3 w-full overflow-hidden rounded-full bg-soil-100"
        role="progressbar"
        aria-valuenow={confidence}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className={`h-full rounded-full transition-all ${barColor}`}
          style={{ width: `${Math.min(100, Math.max(0, confidence))}%` }}
        />
      </div>
    </div>
  );
}
