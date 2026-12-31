import assert from 'node:assert/strict';
import test from 'node:test';
import {
  compareCropProgress,
  formatProgressDate,
  getProgressStatusMeta,
  isUsableProgressPhoto,
  parseProgressApiResponse,
} from './progressCheck.ts';

test('isUsableProgressPhoto accepts real photos and rejects missing or drawn SVGs', () => {
  assert.equal(isUsableProgressPhoto(undefined), false);
  assert.equal(isUsableProgressPhoto(''), false);
  assert.equal(isUsableProgressPhoto('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='), false);
  assert.equal(isUsableProgressPhoto('data:image/jpeg;base64,/9j/4AAQSkZJRg=='), true);
  assert.equal(isUsableProgressPhoto('https://example.com/leaf.jpg'), true);
});

test('parseProgressApiResponse enforces KVK advice on looks_worse and cannot_tell', () => {
  const better = parseProgressApiResponse({
    status: 'looks_better',
    reason: 'Fewer dark spots visible.',
    advise_kvk: false,
    too_different_to_compare: false,
    language: 'en',
  });
  assert.equal(better.status, 'looks_better');
  assert.equal(better.adviseKvk, false);

  const worse = parseProgressApiResponse({
    status: 'looks_worse',
    reason: 'Spots spread to upper leaves.',
    advise_kvk: false,
    too_different_to_compare: false,
    language: 'en',
  });
  assert.equal(worse.status, 'looks_worse');
  assert.equal(worse.adviseKvk, true);

  const cannotTell = parseProgressApiResponse({
    status: 'cannot_tell',
    reason: 'Lighting and angle differ too much.',
    advise_kvk: true,
    too_different_to_compare: true,
    retake_tip: 'Take a photo from the same distance.',
    language: 'en',
  });
  assert.equal(cannotTell.status, 'cannot_tell');
  assert.equal(cannotTell.tooDifferentToCompare, true);
  assert.equal(cannotTell.retakeTip, 'Take a photo from the same distance.');
});

test('getProgressStatusMeta returns distinct translation keys for all 4 outcomes', () => {
  assert.equal(getProgressStatusMeta('looks_better').labelKey, 'progress.statusBetter');
  assert.equal(getProgressStatusMeta('looks_same').labelKey, 'progress.statusSame');
  assert.equal(getProgressStatusMeta('looks_worse').labelKey, 'progress.statusWorse');
  assert.equal(getProgressStatusMeta('cannot_tell').labelKey, 'progress.statusCannotTell');
});

test('formatProgressDate formats ISO dates in selected locale', () => {
  const formatted = formatProgressDate('2026-12-31T10:00:00.000Z', 'en');
  assert.ok(formatted.includes('2026'));
});

test('compareCropProgress rejects missing photos and throws on backend failure (never fakes results)', async () => {
  await assert.rejects(
    () =>
      compareCropProgress({
        apiBaseUrl: 'http://127.0.0.1:8000',
        crop: 'onion',
        language: 'mr',
        photoConsented: true,
        oldPhotoBase64: '',
        newPhotoBase64: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
        oldDate: '2026-12-28',
        newDate: '2026-12-31',
      }),
    /Original photo is missing/,
  );

  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ detail: 'AI service unavailable' }), {
        status: 502,
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch;

    await assert.rejects(
      () =>
        compareCropProgress({
          apiBaseUrl: 'http://127.0.0.1:8000',
          crop: 'tomato',
          language: 'en',
          photoConsented: true,
          oldPhotoBase64: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
          newPhotoBase64: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
          oldDate: '2026-12-28',
          newDate: '2026-12-31',
        }),
      /AI service unavailable/,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
