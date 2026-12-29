import type {
  AnalysisSession,
  CropType,
  DemoScenarioId,
  TraceEvent,
} from '../types/mandimind';
import { buildDiagnosis, buildMandiComparison } from './scenarios';

interface PipelineCallbacks {
  onTraceEvent: (event: TraceEvent) => void;
  onComplete: (completedSession: AnalysisSession) => void;
}

function nowTime(): string {
  return new Date().toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function runMockAnalysisPipeline(
  baseSession: AnalysisSession,
  callbacks: PipelineCallbacks,
): () => void {
  let cancelled = false;
  const timers: number[] = [];
  const emitted: TraceEvent[] = [];

  const schedule = (delayMs: number, fn: () => void) => {
    const id = window.setTimeout(() => {
      if (!cancelled) fn();
    }, delayMs);
    timers.push(id);
  };

  const pushEvent = (event: Omit<TraceEvent, 'id' | 'timestamp'>) => {
    const full: TraceEvent = {
      ...event,
      id: `evt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: nowTime(),
    };
    emitted.push(full);
    callbacks.onTraceEvent(full);
  };

  const scenario: DemoScenarioId = baseSession.scenarioId;
  const crop: CropType = baseSession.crop;

  schedule(200, () => {
    pushEvent({
      type: 'agent_started',
      agent: 'supervisor',
      messageKey: 'mock.trace.supervisorStart',
      latencyMs: 180,
      status: 'ok',
    });
  });

  schedule(650, () => {
    pushEvent({
      type: 'tool_called',
      agent: 'validator',
      tool: 'image_quality_check',
      messageKey: 'mock.trace.validateStart',
      latencyMs: 420,
      status: 'ok',
    });
  });

  if (scenario === 'blurry_photo') {
    schedule(1250, () => {
      pushEvent({
        type: 'validation_failed',
        agent: 'validator',
        tool: 'image_quality_check',
        messageKey: 'mock.trace.validateBlurry',
        latencyMs: 580,
        status: 'error',
      });
    });

    schedule(1600, () => {
      callbacks.onComplete({
        ...baseSession,
        status: 'retake_needed',
        traceEvents: emitted,
        retakeReasonKey: 'mock.retake.blurryReason',
        retakeTipKey: 'mock.retake.blurryTip',
      });
    });

    return () => {
      cancelled = true;
      timers.forEach((t) => window.clearTimeout(t));
    };
  }

  schedule(1150, () => {
    pushEvent({
      type: 'tool_result',
      agent: 'validator',
      tool: 'stt_and_quality',
      messageKey: 'mock.trace.validateOk',
      latencyMs: 490,
      status: 'ok',
    });
  });

  const diagnosis = buildDiagnosis(scenario, crop);
  const isFallback = scenario === 'price_fallback';
  const mandiComparison = buildMandiComparison(
    crop,
    baseSession.quantityQuintals,
    isFallback,
  );

  // Parallel specialist agents (Agronomy + Mandi)
  schedule(1750, () => {
    pushEvent({
      type: 'tool_result',
      agent: 'agronomy',
      tool: 'diagnose_leaf',
      messageKey: 'mock.trace.agronomyVision',
      messageParams: { conf: diagnosis.confidence },
      latencyMs: 1120,
      status: diagnosis.confidence < 80 ? 'warning' : 'ok',
    });
  });

  schedule(2150, () => {
    pushEvent({
      type: 'tool_result',
      agent: 'agronomy',
      tool: 'get_weather',
      messageKey: 'mock.trace.agronomyWeather',
      latencyMs: 540,
      status: 'ok',
    });
  });

  schedule(2500, () => {
    if (isFallback) {
      pushEvent({
        type: 'fallback_used',
        agent: 'mandi',
        tool: 'price_cache_lookup',
        messageKey: 'mock.trace.mandiTimeout',
        latencyMs: 3010,
        status: 'warning',
      });
    } else {
      pushEvent({
        type: 'tool_result',
        agent: 'mandi',
        tool: 'get_mandi_prices + net_margin',
        messageKey: 'mock.trace.mandiLiveOk',
        latencyMs: 890,
        status: 'ok',
      });
    }
  });

  schedule(3050, () => {
    pushEvent({
      type: 'completed',
      agent: 'supervisor',
      tool: 'synthesize_marathi_audio',
      messageKey: 'mock.trace.done',
      latencyMs: 620,
      status: 'ok',
    });
  });

  const audioSummaryKey =
    scenario === 'low_confidence'
      ? 'mock.audio.lowConfSummary'
      : scenario === 'price_fallback'
        ? 'mock.audio.fallbackSummary'
        : 'mock.audio.happySummary';

  schedule(3450, () => {
    callbacks.onComplete({
      ...baseSession,
      status: 'completed',
      traceEvents: emitted,
      diagnosis,
      mandiComparison,
      audioSummaryKey,
    });
  });

  return () => {
    cancelled = true;
    timers.forEach((t) => window.clearTimeout(t));
  };
}
