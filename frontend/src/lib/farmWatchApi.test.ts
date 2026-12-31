import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getDecisionLabelKey,
  getDecisionMakerLabelKey,
  saveFarmWatchSettings,
} from './farmWatchApi.ts';

test('getDecisionLabelKey maps could_not_check distinctly from no_action', () => {
  assert.equal(getDecisionLabelKey('alerted'), 'farmWatch.decisionAlerted');
  assert.equal(getDecisionLabelKey('no_action'), 'farmWatch.decisionNoAction');
  assert.equal(
    getDecisionLabelKey('could_not_check'),
    'farmWatch.decisionCouldNotCheck',
  );
});

test('getDecisionMakerLabelKey maps gemini, fallback_rule and none', () => {
  assert.equal(getDecisionMakerLabelKey('gemini'), 'farmWatch.makerGemini');
  assert.equal(
    getDecisionMakerLabelKey('fallback_rule'),
    'farmWatch.makerFallback',
  );
  assert.equal(getDecisionMakerLabelKey('none'), 'farmWatch.makerNone');
});

test('saveFarmWatchSettings never sends uid in payload and surfaces backend errors', async () => {
  let capturedBody = '';
  const origFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      capturedBody = String(init?.body ?? '');
      return new Response(JSON.stringify({ detail: 'Unauthorized' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    await assert.rejects(
      () =>
        saveFarmWatchSettings(
          'http://127.0.0.1:8000',
          {
            enabled: true,
            language: 'mr',
            crop: 'onion',
            village: 'Ozar',
            district: 'Nashik',
            location_consented: false,
          },
          { Authorization: 'Bearer demo-token' },
        ),
      /Unauthorized/,
    );
    const parsed = JSON.parse(capturedBody) as Record<string, unknown>;
    assert.equal('uid' in parsed, false);
    assert.equal('user_id' in parsed, false);
  } finally {
    globalThis.fetch = origFetch;
  }
});
