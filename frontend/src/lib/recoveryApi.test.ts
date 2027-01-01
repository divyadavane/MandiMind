import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createRecoveryCase,
  getRecoveryStatusMeta,
  runRecoveryFollowup,
} from './recoveryApi.ts';

test('getRecoveryStatusMeta covers all 5 recovery statuses', () => {
  assert.equal(getRecoveryStatusMeta('monitoring').labelKey, 'recovery.statusMonitoring');
  assert.equal(getRecoveryStatusMeta('improving').labelKey, 'recovery.statusImproving');
  assert.equal(getRecoveryStatusMeta('worsening').labelKey, 'recovery.statusWorsening');
  assert.equal(getRecoveryStatusMeta('escalated').labelKey, 'recovery.statusEscalated');
  assert.equal(getRecoveryStatusMeta('recovered').labelKey, 'recovery.statusRecovered');
});

test('createRecoveryCase never sends uid in payload and surfaces 503 storage errors', async () => {
  let sentBody = '';
  const origFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      sentBody = String(init?.body ?? '');
      return new Response(JSON.stringify({ detail: 'Recovery Firestore unavailable' }), {
        status: 503,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    await assert.rejects(
      () =>
        createRecoveryCase(
          'http://127.0.0.1:8000',
          {
            session_id: 'sess-1',
            crop: 'tomato',
            disease_text: 'Early Blight',
            confidence: 88,
            language: 'mr',
            village: 'Ozar',
            district: 'Nashik',
            location_consented: false,
          },
          { Authorization: 'Bearer test-token' },
        ),
      /Recovery Firestore unavailable/,
    );
    const parsed = JSON.parse(sentBody) as Record<string, unknown>;
    assert.equal('uid' in parsed, false);
    assert.equal('user_id' in parsed, false);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('runRecoveryFollowup surfaces 403 when backend rejects simulation', async () => {
  const origFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ detail: 'Date simulation is disabled' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch;

    await assert.rejects(
      () =>
        runRecoveryFollowup(
          'http://127.0.0.1:8000',
          'rc-1',
          { language: 'en', photo_consented: true, simulate_days_ahead: 3 },
          { Authorization: 'Bearer test-token' },
        ),
      /Date simulation is disabled/,
    );
  } finally {
    globalThis.fetch = origFetch;
  }
});
