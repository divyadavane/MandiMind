import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BackendTraceEventSchema,
  mapBackendEventToTrace,
} from './sse.ts';

test('BackendTraceEventSchema validates all ADK SSE event types including guardrail_blocked and approval_required', () => {
  for (const type of [
    'agent_started',
    'tool_called',
    'tool_result',
    'fallback_used',
    'guardrail_blocked',
    'approval_required',
    'validation_failed',
    'completed',
  ] as const) {
    const parsed = BackendTraceEventSchema.parse({
      id: `evt-${type}`,
      seq: 1,
      type,
      agent: type === 'approval_required' ? 'subsidy' : 'agronomy',
      tool: 'test_tool',
      message_key: `trace.${type}`,
      latency_ms: 42,
      status: type === 'guardrail_blocked' ? 'error' : 'ok',
      timestamp: '2027-01-01T00:00:00Z',
      data: { ok: true },
    });
    const trace = mapBackendEventToTrace(parsed);
    assert.equal(trace.type, type);
    assert.equal(trace.latencyMs, 42);
  }
});

test('BackendTraceEventSchema rejects malformed events', () => {
  const res = BackendTraceEventSchema.safeParse({
    id: 'bad',
    type: 'unknown_event',
    agent: 'agronomy',
  });
  assert.equal(res.success, false);
});
