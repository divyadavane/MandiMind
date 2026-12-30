/**
 * FE-02: SSE client using @microsoft/fetch-event-source with Bearer JWT,
 * X-Firebase-AppCheck, Zod schema validation, and Last-Event-ID reconnect.
 */

import { fetchEventSource } from '@microsoft/fetch-event-source';
import { z } from 'zod';
import type { TraceEvent } from '../types/mandimind';

export const BackendTraceEventSchema = z.object({
  id: z.string(),
  seq: z.number().optional(),
  type: z.enum([
    'agent_started',
    'tool_called',
    'tool_result',
    'fallback_used',
    'guardrail_blocked',
    'approval_required',
    'validation_failed',
    'completed',
  ]),
  agent: z.enum(['supervisor', 'validator', 'agronomy', 'mandi', 'subsidy']),
  tool: z.string().nullable().optional(),
  message_key: z.string(),
  message_params: z.record(z.string(), z.union([z.string(), z.number()])).nullable().optional(),
  latency_ms: z.number().default(0),
  status: z.enum(['ok', 'warning', 'error']).default('ok'),
  timestamp: z.string(),
  data: z.record(z.string(), z.unknown()).nullable().optional(),
});

export type BackendTraceEvent = z.infer<typeof BackendTraceEventSchema>;

export interface SseAuthHeaders {
  jwtToken?: string;
  appCheckToken?: string;
}

export interface StreamCallbacks {
  onTraceEvent: (event: TraceEvent, raw: BackendTraceEvent) => void;
  onCompleted?: (data: Record<string, unknown>) => void;
  onApprovalRequired?: (data: Record<string, unknown>) => void;
  onError?: (err: Error) => void;
}

export function mapBackendEventToTrace(raw: BackendTraceEvent): TraceEvent {
  return {
    id: raw.id,
    seq: raw.seq,
    type: raw.type,
    agent: raw.agent,
    tool: raw.tool ?? undefined,
    messageKey: raw.message_key,
    messageParams: raw.message_params ?? undefined,
    latencyMs: raw.latency_ms,
    status: raw.status,
    timestamp: raw.timestamp,
    data: raw.data ?? undefined,
  };
}

export async function subscribeSessionSse(
  streamUrl: string,
  auth: SseAuthHeaders,
  callbacks: StreamCallbacks,
  signal: AbortSignal,
): Promise<void> {
  let lastEventId: string | undefined;

  await fetchEventSource(streamUrl, {
    method: 'GET',
    signal,
    openWhenHidden: true,
    headers: {
      ...(auth.jwtToken ? { Authorization: `Bearer ${auth.jwtToken}` } : {}),
      ...(auth.appCheckToken ? { 'X-Firebase-AppCheck': auth.appCheckToken } : {}),
      ...(lastEventId ? { 'Last-Event-ID': lastEventId } : {}),
    },
    async onopen(response) {
      if (!response.ok) {
        throw new Error(`SSE connection failed with HTTP ${response.status}`);
      }
    },
    onmessage(msg) {
      if (msg.id) {
        lastEventId = msg.id;
      }
      if (!msg.data) return;
      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(msg.data);
      } catch {
        return;
      }
      const validated = BackendTraceEventSchema.safeParse(parsedJson);
      if (!validated.success) {
        return;
      }
      const raw = validated.data;
      const trace = mapBackendEventToTrace(raw);
      callbacks.onTraceEvent(trace, raw);

      if (raw.type === 'approval_required' && raw.data) {
        callbacks.onApprovalRequired?.(raw.data);
      }
      if (raw.type === 'completed' && raw.data) {
        callbacks.onCompleted?.(raw.data);
      }
    },
    onerror(err) {
      if (signal.aborted) return;
      const errorObj = err instanceof Error ? err : new Error('SSE stream error');
      callbacks.onError?.(errorObj);
      throw errorObj;
    },
  });
}
