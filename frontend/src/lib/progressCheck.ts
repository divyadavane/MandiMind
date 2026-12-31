import type { CropType, Language } from '../types/mandimind';

export type ProgressStatus =
  | 'looks_better'
  | 'looks_same'
  | 'looks_worse'
  | 'cannot_tell';

export interface ProgressCompareResult {
  status: ProgressStatus;
  reason: string;
  adviseKvk: boolean;
  tooDifferentToCompare: boolean;
  retakeTip: string | null;
  modelUsed: string;
  language: Language;
  oldDate: string;
  newDate: string;
  comparedAt: string;
}

/** True only when a real camera/uploaded image exists (never empty or drawn SVG). */
export function isUsableProgressPhoto(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.toLowerCase().startsWith('data:image/svg+xml')) return false;
  return trimmed.startsWith('data:image/') || trimmed.startsWith('http');
}

export function formatProgressDate(isoDate: string, language: string): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  const locale = language.startsWith('hi')
    ? 'hi-IN'
    : language.startsWith('en')
      ? 'en-IN'
      : 'mr-IN';
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(parsed);
}

export function getProgressStatusMeta(status: ProgressStatus): {
  labelKey: string;
  badgeClass: string;
  borderClass: string;
} {
  switch (status) {
    case 'looks_better':
      return {
        labelKey: 'progress.statusBetter',
        badgeClass: 'bg-leaf-100 text-leaf-800 border-leaf-700/40',
        borderClass: 'border-leaf-700 bg-leaf-50',
      };
    case 'looks_same':
      return {
        labelKey: 'progress.statusSame',
        badgeClass: 'bg-sun-100 text-sun-700 border-sun-600/40',
        borderClass: 'border-sun-600 bg-sun-50',
      };
    case 'looks_worse':
      return {
        labelKey: 'progress.statusWorse',
        badgeClass: 'bg-red-100 text-red-900 border-red-700/40',
        borderClass: 'border-red-700 bg-red-50',
      };
    default:
      return {
        labelKey: 'progress.statusCannotTell',
        badgeClass: 'bg-soil-100 text-soil-900 border-soil-900/30',
        borderClass: 'border-sun-600 bg-soil-50',
      };
  }
}

export function parseProgressApiResponse(
  raw: Record<string, unknown>,
): ProgressCompareResult {
  const validStatuses: ProgressStatus[] = [
    'looks_better',
    'looks_same',
    'looks_worse',
    'cannot_tell',
  ];
  const rawStatus = String(raw.status ?? 'cannot_tell') as ProgressStatus;
  const status: ProgressStatus = validStatuses.includes(rawStatus)
    ? rawStatus
    : 'cannot_tell';
  const tooDifferent = Boolean(raw.too_different_to_compare);
  const adviseKvk =
    Boolean(raw.advise_kvk) ||
    status === 'looks_worse' ||
    status === 'cannot_tell';

  return {
    status,
    reason: String(raw.reason ?? ''),
    adviseKvk,
    tooDifferentToCompare: tooDifferent,
    retakeTip: raw.retake_tip ? String(raw.retake_tip) : null,
    modelUsed: String(raw.model_used ?? ''),
    language: (String(raw.language ?? 'mr').slice(0, 2) as Language) || 'mr',
    oldDate: String(raw.old_date ?? ''),
    newDate: String(raw.new_date ?? ''),
    comparedAt: String(raw.compared_at ?? new Date().toISOString()),
  };
}

export async function compareCropProgress(params: {
  apiBaseUrl: string;
  crop: CropType;
  language: Language;
  photoConsented: boolean;
  oldPhotoBase64: string;
  newPhotoBase64: string;
  oldDate: string;
  newDate: string;
  previousDisease?: string;
  authHeaders?: Record<string, string>;
}): Promise<ProgressCompareResult> {
  if (!isUsableProgressPhoto(params.oldPhotoBase64)) {
    throw new Error('Original photo is missing.');
  }
  if (!isUsableProgressPhoto(params.newPhotoBase64)) {
    throw new Error('New photo is missing.');
  }

  const resp = await fetch(`${params.apiBaseUrl}/v1/progress/compare`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(params.authHeaders ?? {}),
    },
    body: JSON.stringify({
      crop: params.crop,
      language: params.language,
      photo_consented: params.photoConsented,
      old_photo_base64: params.oldPhotoBase64,
      new_photo_base64: params.newPhotoBase64,
      old_date: params.oldDate,
      new_date: params.newDate,
      previous_disease: params.previousDisease,
    }),
  });

  if (!resp.ok) {
    let detail = `Progress check failed (HTTP ${resp.status})`;
    try {
      const errBody = (await resp.json()) as { detail?: string };
      if (errBody.detail) detail = errBody.detail;
    } catch {
      // ignore non-JSON body
    }
    throw new Error(detail);
  }

  const data = (await resp.json()) as Record<string, unknown>;
  return parseProgressApiResponse(data);
}
