import type { CropType, Language } from '../types/mandimind';

export interface FarmWatchToolLog {
  tool: string;
  status: 'ok' | 'skipped' | 'error';
  latency_ms: number;
  skipped_reason?: string | null;
  summary: string;
}

export interface FarmWatchInboxMessage {
  id: string;
  kind: 'rain_warning' | 'price_alert' | 'followup_due';
  title: string;
  body: string;
  reason: string;
  data_source: string;
  created_at: string;
  dedup_key: string;
  language: Language;
  is_demo_data: boolean;
  draft_message?: string | null;
  approval_required: boolean;
  read: boolean;
}

export interface FarmWatchRunLog {
  run_id: string;
  triggered_by: 'scheduled' | 'manual' | 'cron';
  started_at: string;
  finished_at: string;
  decision: 'alerted' | 'no_action' | 'could_not_check';
  decision_maker: 'gemini' | 'fallback_rule' | 'none';
  decision_reason: string;
  messages_created: number;
  tool_calls: FarmWatchToolLog[];
}

export interface FarmWatchSettings {
  enabled: boolean;
  language: Language;
  crop: CropType;
  village: string;
  district: string;
  location_consented: boolean;
  lat?: number | null;
  lon?: number | null;
  updated_at?: string | null;
}

export interface FarmWatchState {
  settings: FarmWatchSettings;
  inbox: FarmWatchInboxMessage[];
  run_logs: FarmWatchRunLog[];
  has_demo_followup: boolean;
  rain_warning_rule: string;
  scheduler_mode: 'cloud_scheduler' | 'local_timer';
}

export function getDecisionLabelKey(
  decision: FarmWatchRunLog['decision'],
): string {
  switch (decision) {
    case 'alerted':
      return 'farmWatch.decisionAlerted';
    case 'could_not_check':
      return 'farmWatch.decisionCouldNotCheck';
    default:
      return 'farmWatch.decisionNoAction';
  }
}

export function getDecisionMakerLabelKey(
  maker: FarmWatchRunLog['decision_maker'],
): string {
  switch (maker) {
    case 'gemini':
      return 'farmWatch.makerGemini';
    case 'fallback_rule':
      return 'farmWatch.makerFallback';
    default:
      return 'farmWatch.makerNone';
  }
}

function getAuthHeaders(custom?: Record<string, string>): Record<string, string> {
  if (custom) return custom;
  const token =
    typeof window !== 'undefined'
      ? window.localStorage.getItem('mandimind_jwt') || 'demo-token'
      : 'demo-token';
  return { Authorization: `Bearer ${token}` };
}

async function handleJsonResp<T>(resp: Response): Promise<T> {
  if (!resp.ok) {
    let detail = `Farm Watch request failed (HTTP ${resp.status})`;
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

export async function fetchFarmWatchState(
  apiBaseUrl: string,
  authHeaders?: Record<string, string>,
): Promise<FarmWatchState> {
  const resp = await fetch(`${apiBaseUrl}/v1/farm-watch/state`, {
    headers: getAuthHeaders(authHeaders),
  });
  return handleJsonResp<FarmWatchState>(resp);
}

export async function saveFarmWatchSettings(
  apiBaseUrl: string,
  payload: Omit<FarmWatchSettings, 'updated_at'>,
  authHeaders?: Record<string, string>,
): Promise<FarmWatchState> {
  const resp = await fetch(`${apiBaseUrl}/v1/farm-watch/settings`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(authHeaders),
    },
    body: JSON.stringify(payload),
  });
  return handleJsonResp<FarmWatchState>(resp);
}

export async function runFarmWatchNow(
  apiBaseUrl: string,
  authHeaders?: Record<string, string>,
): Promise<FarmWatchState> {
  const resp = await fetch(`${apiBaseUrl}/v1/farm-watch/run-now`, {
    method: 'POST',
    headers: getAuthHeaders(authHeaders),
  });
  return handleJsonResp<FarmWatchState>(resp);
}

export async function addFarmWatchDemoFollowup(
  apiBaseUrl: string,
  authHeaders?: Record<string, string>,
): Promise<FarmWatchState> {
  const resp = await fetch(`${apiBaseUrl}/v1/farm-watch/demo-followup`, {
    method: 'POST',
    headers: getAuthHeaders(authHeaders),
  });
  return handleJsonResp<FarmWatchState>(resp);
}

export async function deleteFarmWatchDemoFollowup(
  apiBaseUrl: string,
  authHeaders?: Record<string, string>,
): Promise<FarmWatchState> {
  const resp = await fetch(`${apiBaseUrl}/v1/farm-watch/demo-followup`, {
    method: 'DELETE',
    headers: getAuthHeaders(authHeaders),
  });
  return handleJsonResp<FarmWatchState>(resp);
}

export async function deleteAllFarmWatchData(
  apiBaseUrl: string,
  authHeaders?: Record<string, string>,
): Promise<void> {
  const resp = await fetch(`${apiBaseUrl}/v1/farm-watch/data`, {
    method: 'DELETE',
    headers: getAuthHeaders(authHeaders),
  });
  await handleJsonResp<{ deleted: boolean }>(resp);
}
