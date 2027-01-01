import type { CropType, Language } from '../types/mandimind';

export type RecoveryStatus =
  | 'monitoring'
  | 'improving'
  | 'worsening'
  | 'escalated'
  | 'recovered';

export interface RecoveryCheckRecord {
  check_id: string;
  checked_at: string;
  verdict?: string | null;
  summary: string;
  is_simulated: boolean;
}

export interface RecoveryActionLogEntry {
  step: number;
  tool: string;
  status: 'ok' | 'error' | 'blocked';
  reason: string;
  summary: string;
  created_at: string;
}

export interface RecoveryPendingApproval {
  approval_id: string;
  kind: 'followup_reminder';
  next_check_date: string;
  note: string;
  status: 'pending' | 'approved' | 'declined';
}

export interface RecoveryCase {
  case_id: string;
  uid: string;
  session_id: string;
  crop: CropType;
  disease_text: string;
  confidence: number;
  language: Language;
  village: string;
  district: string;
  location_consented: boolean;
  lat?: number | null;
  lon?: number | null;
  status: RecoveryStatus;
  current_plan: string;
  next_check_date?: string | null;
  escalation_reason?: string | null;
  pending_approval?: RecoveryPendingApproval | null;
  checks: RecoveryCheckRecord[];
  action_log: RecoveryActionLogEntry[];
  created_at: string;
  updated_at: string;
  storage: 'firestore' | 'local';
}

export interface RecoveryCaseRunResponse {
  case: RecoveryCase;
  warning?: string | null;
  demo_simulation_enabled: boolean;
}

export interface RecoveryCaseListResponse {
  cases: RecoveryCase[];
  storage: 'firestore' | 'local';
  demo_simulation_enabled: boolean;
}

export function getRecoveryStatusMeta(status: RecoveryStatus): {
  labelKey: string;
  badgeClass: string;
} {
  switch (status) {
    case 'improving':
      return {
        labelKey: 'recovery.statusImproving',
        badgeClass: 'bg-leaf-100 text-leaf-800 border-leaf-700/40',
      };
    case 'recovered':
      return {
        labelKey: 'recovery.statusRecovered',
        badgeClass: 'bg-emerald-100 text-emerald-900 border-emerald-700/40',
      };
    case 'worsening':
      return {
        labelKey: 'recovery.statusWorsening',
        badgeClass: 'bg-red-100 text-red-900 border-red-700/40',
      };
    case 'escalated':
      return {
        labelKey: 'recovery.statusEscalated',
        badgeClass: 'bg-red-700 text-white border-red-800',
      };
    default:
      return {
        labelKey: 'recovery.statusMonitoring',
        badgeClass: 'bg-sun-100 text-sun-700 border-sun-600/40',
      };
  }
}

// ---------------------------------------------------------------------------
// Device-only photo storage (IndexedDB -> localStorage fallback; never sent to Firestore)
// ---------------------------------------------------------------------------

const PHOTO_DB_NAME = 'mandimind_recovery_photos_v1';
const PHOTO_STORE_NAME = 'case_photos';

function openPhotoDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(PHOTO_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(PHOTO_STORE_NAME)) {
          db.createObjectStore(PHOTO_STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveCasePhotoLocally(
  caseId: string,
  photoDataUrl: string,
  photoDate: string,
): Promise<void> {
  if (!photoDataUrl || photoDataUrl.startsWith('data:image/svg+xml')) return;
  const db = await openPhotoDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(PHOTO_STORE_NAME, 'readwrite');
      tx.objectStore(PHOTO_STORE_NAME).put({ photoDataUrl, photoDate }, caseId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function loadCasePhotoLocally(
  caseId: string,
): Promise<{ photoDataUrl: string; photoDate: string } | null> {
  const db = await openPhotoDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(PHOTO_STORE_NAME, 'readonly');
      const req = tx.objectStore(PHOTO_STORE_NAME).get(caseId);
      req.onsuccess = () =>
        resolve(
          (req.result as { photoDataUrl: string; photoDate: string } | undefined) ??
            null,
        );
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function deleteCasePhotoLocally(caseId: string): Promise<void> {
  const db = await openPhotoDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(PHOTO_STORE_NAME, 'readwrite');
      tx.objectStore(PHOTO_STORE_NAME).delete(caseId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function clearAllCasePhotosLocally(): Promise<void> {
  const db = await openPhotoDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(PHOTO_STORE_NAME, 'readwrite');
      tx.objectStore(PHOTO_STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

// ---------------------------------------------------------------------------
// Authenticated REST API calls
// ---------------------------------------------------------------------------

async function getAuthHeaders(
  custom?: Record<string, string>,
): Promise<Record<string, string>> {
  if (custom) return custom;
  let jwtToken =
    typeof window !== 'undefined'
      ? window.localStorage.getItem('mandimind_jwt') || 'demo-token'
      : 'demo-token';
  const headers: Record<string, string> = {};

  if (typeof window !== 'undefined') {
    try {
      const { getFreshAuthTokens } = await import('./firebase');
      const fresh = await getFreshAuthTokens();
      if (fresh.jwtToken) jwtToken = fresh.jwtToken;
      if (fresh.appCheckToken) {
        headers['X-Firebase-AppCheck'] = fresh.appCheckToken;
      }
    } catch {
      // Keep stored JWT if Firebase SDK is unavailable
    }
  }
  headers.Authorization = `Bearer ${jwtToken}`;
  return headers;
}

async function parseJsonOrThrow<T>(resp: Response): Promise<T> {
  if (!resp.ok) {
    let detail = `Recovery request failed (HTTP ${resp.status})`;
    try {
      const err = (await resp.json()) as { detail?: string };
      if (err.detail) detail = err.detail;
    } catch {
      // ignore non-JSON
    }
    throw new Error(detail);
  }
  return (await resp.json()) as T;
}

export async function createRecoveryCase(
  apiBaseUrl: string,
  payload: {
    session_id: string;
    crop: CropType;
    disease_text: string;
    confidence: number;
    language: Language;
    village: string;
    district: string;
    location_consented: boolean;
    lat?: number | null;
    lon?: number | null;
  },
  authHeaders?: Record<string, string>,
): Promise<RecoveryCaseRunResponse> {
  const resp = await fetch(`${apiBaseUrl}/v1/recovery/cases`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(await getAuthHeaders(authHeaders)),
    },
    body: JSON.stringify(payload),
  });
  return parseJsonOrThrow<RecoveryCaseRunResponse>(resp);
}

export async function listRecoveryCases(
  apiBaseUrl: string,
  authHeaders?: Record<string, string>,
): Promise<RecoveryCaseListResponse> {
  const resp = await fetch(`${apiBaseUrl}/v1/recovery/cases`, {
    headers: await getAuthHeaders(authHeaders),
  });
  return parseJsonOrThrow<RecoveryCaseListResponse>(resp);
}

export async function runRecoveryFollowup(
  apiBaseUrl: string,
  caseId: string,
  payload: {
    language: Language;
    photo_consented: boolean;
    old_photo_base64?: string | null;
    new_photo_base64?: string | null;
    old_date?: string;
    new_date?: string;
    simulate_days_ahead?: number | null;
  },
  authHeaders?: Record<string, string>,
): Promise<RecoveryCaseRunResponse> {
  const resp = await fetch(
    `${apiBaseUrl}/v1/recovery/cases/${encodeURIComponent(caseId)}/followup`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(await getAuthHeaders(authHeaders)),
      },
      body: JSON.stringify(payload),
    },
  );
  return parseJsonOrThrow<RecoveryCaseRunResponse>(resp);
}

export async function approveRecoveryAction(
  apiBaseUrl: string,
  caseId: string,
  approvalId: string,
  decision: 'approved' | 'declined',
  authHeaders?: Record<string, string>,
): Promise<RecoveryCaseRunResponse> {
  const resp = await fetch(
    `${apiBaseUrl}/v1/recovery/cases/${encodeURIComponent(caseId)}/approve`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(await getAuthHeaders(authHeaders)),
      },
      body: JSON.stringify({ approval_id: approvalId, decision }),
    },
  );
  return parseJsonOrThrow<RecoveryCaseRunResponse>(resp);
}

export async function deleteRecoveryCase(
  apiBaseUrl: string,
  caseId: string,
  authHeaders?: Record<string, string>,
): Promise<void> {
  const resp = await fetch(
    `${apiBaseUrl}/v1/recovery/cases/${encodeURIComponent(caseId)}`,
    {
      method: 'DELETE',
      headers: await getAuthHeaders(authHeaders),
    },
  );
  await parseJsonOrThrow<{ deleted: boolean }>(resp);
  await deleteCasePhotoLocally(caseId);
}

export async function deleteAllRecoveryCases(
  apiBaseUrl: string,
  authHeaders?: Record<string, string>,
): Promise<void> {
  const resp = await fetch(`${apiBaseUrl}/v1/recovery/cases`, {
    method: 'DELETE',
    headers: await getAuthHeaders(authHeaders),
  });
  await parseJsonOrThrow<{ deleted_count: number }>(resp);
  await clearAllCasePhotosLocally();
}
