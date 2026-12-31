import { AlertTriangle, CheckCircle2, Clock, XCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAppStore } from '../../store/useAppStore';
import type { TraceEvent } from '../../types/mandimind';

interface TraceTimelineProps {
  events: TraceEvent[];
}

const AGENT_KEY_MAP: Record<TraceEvent['agent'], string> = {
  supervisor: 'analysis.agentSupervisor',
  validator: 'analysis.agentValidator',
  agronomy: 'analysis.agentAgronomy',
  mandi: 'analysis.agentMandi',
  subsidy: 'analysis.agentSubsidy',
};

function formatElapsed(ms: number): string {
  if (ms >= 1000) {
    return `${(ms / 1000).toFixed(1)} s`;
  }
  return `${ms} ms`;
}

export function TraceTimeline({ events }: TraceTimelineProps) {
  const { t } = useTranslation();
  const useMockMode = useAppStore((s) => s.useMockMode);

  // Only show completed/timed events or meaningful milestones; never display misleading "0 ms"
  const visibleEvents = events.filter(
    (evt) =>
      evt.latencyMs > 0 ||
      evt.type === 'guardrail_blocked' ||
      evt.type === 'approval_required' ||
      evt.type === 'fallback_used',
  );
  const displayEvents = visibleEvents.length > 0 ? visibleEvents : events;

  return (
    <div className="rounded-xl border-2 border-soil-200 bg-soil-50 p-3 space-y-2.5">
      <div className="text-xs font-extrabold uppercase tracking-wide text-soil-900/75">
        {useMockMode ? t('analysis.traceTitleMock') : t('analysis.traceTitle')}
      </div>

      <ol className="space-y-2">
        {displayEvents.map((evt) => (
          <li
            key={evt.id}
            className="flex items-start gap-2.5 rounded-xl border border-soil-200 bg-white p-2.5 text-xs"
          >
            <div className="mt-0.5 shrink-0">
              {evt.status === 'error' || evt.type === 'guardrail_blocked' ? (
                <XCircle className="h-4 w-4 text-red-700" aria-hidden="true" />
              ) : evt.status === 'warning' || evt.type === 'approval_required' ? (
                <AlertTriangle className="h-4 w-4 text-sun-600" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="h-4 w-4 text-leaf-700" aria-hidden="true" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center justify-between gap-1">
                <span className="rounded bg-leaf-50 px-1.5 py-0.5 font-extrabold text-leaf-800">
                  {t(AGENT_KEY_MAP[evt.agent])}
                </span>
                {evt.latencyMs > 0 && (
                  <span className="inline-flex items-center gap-1 font-semibold text-soil-900/60">
                    <Clock className="h-3 w-3" aria-hidden="true" />
                    {formatElapsed(evt.latencyMs)}
                  </span>
                )}
              </div>
              <p className="mt-1 font-semibold text-soil-900">
                {t(evt.messageKey, {
                  defaultValue: evt.messageKey,
                  ...evt.messageParams,
                })}
              </p>
              {evt.tool && (
                <p className="mt-0.5 font-mono text-[11px] text-soil-900/60">
                  {evt.tool}
                </p>
              )}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
