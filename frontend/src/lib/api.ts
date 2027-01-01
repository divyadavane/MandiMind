import type {
  AnalysisSession,
  CropType,
  DamageWeatherSnapshot,
  FarmerProfile,
  FeedbackReason,
  Language,
  MandiComparison,
  SubsidyPacket,
  TraceEvent,
} from '../types/mandimind';
import { buildMandiComparison } from '../mocks/scenarios';
import { getFreshAuthTokens } from './firebase';
import { subscribeSessionSse, type SseAuthHeaders } from './sse';

export const API_BASE_URL =
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/+$/, '') ||
  'http://localhost:8000';

export function getAuthHeaders(): SseAuthHeaders {
  const jwt =
    (typeof window !== 'undefined' && window.localStorage.getItem('mandimind_jwt')) ||
    (import.meta.env.VITE_DEMO_JWT as string | undefined) ||
    'demo-token';
  const appCheck =
    (typeof window !== 'undefined' && window.localStorage.getItem('mandimind_appcheck')) ||
    (import.meta.env.VITE_FIREBASE_APPCHECK_TOKEN as string | undefined);
  return {
    jwtToken: jwt,
    appCheckToken: appCheck,
  };
}

export async function getFreshAuthHeaders(): Promise<SseAuthHeaders> {
  try {
    return await getFreshAuthTokens();
  } catch {
    return getAuthHeaders();
  }
}

export async function signAndUploadBlob(
  kind: 'photo' | 'audio',
  blob: Blob,
  filename: string,
  locationConsented: boolean,
  signal?: AbortSignal,
  photoConsented = true,
  voiceConsented = true,
): Promise<string> {
  const auth = await getFreshAuthHeaders();
  const signResp = await fetch(`${API_BASE_URL}/v1/uploads/sign`, {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': 'application/json',
      ...(auth.jwtToken ? { Authorization: `Bearer ${auth.jwtToken}` } : {}),
      ...(auth.appCheckToken ? { 'X-Firebase-AppCheck': auth.appCheckToken } : {}),
    },
    body: JSON.stringify({
      kind,
      content_type: blob.type || (kind === 'photo' ? 'image/jpeg' : 'audio/webm'),
      filename,
      location_consented: locationConsented,
      photo_consented: photoConsented,
      voice_consented: voiceConsented,
    }),
  });

  if (!signResp.ok) {
    throw new Error(`Upload sign failed (HTTP ${signResp.status})`);
  }

  const signed = (await signResp.json()) as {
    object_key: string;
    upload_url: string;
    headers?: Record<string, string>;
  };

  const putResp = await fetch(signed.upload_url, {
    method: 'PUT',
    signal,
    headers: signed.headers ?? {
      'Content-Type': blob.type || (kind === 'photo' ? 'image/jpeg' : 'audio/webm'),
    },
    body: blob,
  });

  if (!putResp.ok) {
    throw new Error(`Signed upload PUT failed (HTTP ${putResp.status})`);
  }

  return signed.object_key;
}

export interface LiveSessionV1Input {
  session: AnalysisSession;
  photoFile?: File | null;
  audioBlob?: Blob | null;
  language: Language;
  profile: FarmerProfile;
  photoConsented: boolean;
  voiceConsented: boolean;
  locationConsented: boolean;
  signal: AbortSignal;
  onTraceEvent: (evt: TraceEvent) => void;
  onApprovalRequired: (packet: SubsidyPacket) => void;
}

function mapSubsidyPacket(raw: Record<string, unknown>): SubsidyPacket {
  return {
    approvalId: String(raw.approval_id ?? ''),
    documentType:
      raw.document_type === 'weather_damage' ? 'weather_damage' : 'crop_advice',
    schemeName: String(raw.scheme_name ?? ''),
    pdfUrl: String(raw.pdf_url ?? ''),
    pdfSha256: String(raw.pdf_sha256 ?? ''),
    expiresAt: String(raw.expires_at ?? ''),
    status: (raw.status as SubsidyPacket['status']) ?? 'pending',
    fields: (raw.fields as Record<string, unknown>) ?? {},
  };
}

export async function runLiveSessionV1({
  session,
  photoFile,
  audioBlob,
  language,
  profile,
  photoConsented,
  voiceConsented,
  locationConsented,
  signal,
  onTraceEvent,
  onApprovalRequired,
}: LiveSessionV1Input): Promise<AnalysisSession> {
  let photoObjectKey: string | undefined;
  let audioObjectKey: string | undefined;

  if (photoFile) {
    photoObjectKey = await signAndUploadBlob(
      'photo',
      photoFile,
      photoFile.name || 'leaf.jpg',
      locationConsented,
      signal,
      photoConsented,
      voiceConsented,
    );
  }
  if (audioBlob && audioBlob.size > 0) {
    const ext = audioBlob.type.includes('mp4')
      ? 'm4a'
      : audioBlob.type.includes('ogg')
        ? 'ogg'
        : 'webm';
    audioObjectKey = await signAndUploadBlob(
      'audio',
      audioBlob,
      `voice.${ext}`,
      locationConsented,
      signal,
      photoConsented,
      voiceConsented,
    );
  }

  const auth = await getFreshAuthHeaders();
  const createResp = await fetch(`${API_BASE_URL}/v1/sessions`, {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': 'application/json',
      ...(auth.jwtToken ? { Authorization: `Bearer ${auth.jwtToken}` } : {}),
      ...(auth.appCheckToken ? { 'X-Firebase-AppCheck': auth.appCheckToken } : {}),
    },
    body: JSON.stringify({
      crop: session.crop,
      quantity_quintals: session.quantityQuintals,
      language,
      photo_object_key: photoObjectKey,
      photo_base64: !photoObjectKey ? session.photoDataUrl : undefined,
      audio_object_key: audioObjectKey,
      voice_text: session.customVoiceText?.trim() || undefined,
      farmer_name: profile.name,
      village: profile.village,
      district: profile.district,
      land_area_acres: profile.landAreaAcres,
      photo_consented: photoConsented,
      voice_consented: voiceConsented,
      location_consented: locationConsented,
      include_subsidy: true,
    }),
  });

  if (!createResp.ok) {
    let detail = `Session start failed (HTTP ${createResp.status})`;
    try {
      const errJson = (await createResp.json()) as { detail?: string };
      if (errJson.detail) detail = errJson.detail;
    } catch {
      // ignore non-JSON body
    }
    throw new Error(detail);
  }

  const created = (await createResp.json()) as {
    session_id: string;
    stream_url: string;
  };
  const streamUrl = created.stream_url.startsWith('http')
    ? created.stream_url
    : `${API_BASE_URL}${created.stream_url}`;

  let completedPayload: Record<string, unknown> | null = null;

  await subscribeSessionSse(
    streamUrl,
    auth,
    {
      onTraceEvent,
      onApprovalRequired: (raw) => {
        onApprovalRequired(mapSubsidyPacket(raw));
      },
      onCompleted: (data) => {
        completedPayload = data;
      },
    },
    signal,
  );

  if (!completedPayload) {
    throw new Error('SSE stream ended before completion');
  }

  const payload = completedPayload as Record<string, unknown>;
  const status = String(payload.status ?? 'error');

  if (status === 'retake_needed') {
    const rawKind = String(payload.retake_kind ?? '');
    const retakeKind: AnalysisSession['retakeKind'] =
      rawKind === 'wrong_crop' ||
      rawKind === 'not_a_leaf' ||
      rawKind === 'unsure' ||
      rawKind === 'blurry'
        ? rawKind
        : 'blurry';
    return {
      ...session,
      status: 'retake_needed',
      isLive: true,
      retakeKind,
      retakeReasonText: String(payload.retake_reason_text ?? ''),
      retakeTipText: String(payload.retake_tip_text ?? ''),
    };
  }

  if (status === 'blocked' || status === 'error') {
    return {
      ...session,
      status: 'error',
      isLive: true,
      errorMessage: String(payload.reason ?? payload.error ?? 'Blocked by safety guardrail'),
    };
  }

  const rawDiag = payload.diagnosis as Record<string, unknown> | undefined;
  const rawMandi = payload.mandi_comparison as Record<string, unknown> | undefined;
  const rawSubsidy = payload.subsidy_packet as Record<string, unknown> | undefined;

  const rawSpray = rawDiag?.spray_window as Record<string, unknown> | undefined;
  const mandiComparison: MandiComparison | undefined = rawMandi
    ? {
        crop: session.crop,
        quantityQuintals: Number(rawMandi.quantity_quintals ?? session.quantityQuintals),
        isFallbackData: Boolean(rawMandi.is_fallback_data),
        isSampleData: rawMandi.is_sample_data !== false,
        asOfTimestamp: String(rawMandi.as_of_timestamp ?? new Date().toISOString()),
        rows: ((rawMandi.rows as Record<string, unknown>[]) ?? []).map((r) => ({
          id: String(r.id ?? ''),
          mandiNameKey: '',
          mandiNameText: String(r.mandi_name ?? ''),
          districtKey: '',
          districtText: String(r.district ?? ''),
          distanceKm: Number(r.distance_km ?? 0),
          distanceIsFallback: Boolean(r.distance_is_fallback),
          modalPricePerQuintal: Number(r.modal_price_per_quintal ?? 0),
          transportPerQuintal: Number(r.transport_per_quintal ?? 0),
          handlingPerQuintal: Number(r.handling_per_quintal ?? 0),
          recommendedDayKey: '',
          recommendedDayText: String(r.recommended_day ?? ''),
        })),
      }
    : undefined;

  const modelUsed = String(payload.model_used ?? '');
  const resultLanguage = (payload.result_language as Language | undefined) ?? language;
  const rawSummaryByLang = payload.audio_summary_by_lang as
    | Partial<Record<Language, string>>
    | undefined;
  const audioSummaryLanguage = (payload.audio_summary_language as Language | undefined) ??
    (payload.audio_summary_url ? resultLanguage : undefined);

  const rawTranslations = rawDiag?.translations as
    | Record<string, { disease_text?: string; care_steps_text?: string[]; kvk_advice_text?: string }>
    | undefined;
  const mappedTranslations: Partial<
    Record<Language, { diseaseText: string; careStepsText: string[]; kvkAdviceText?: string }>
  > = {};
  if (rawTranslations && typeof rawTranslations === 'object') {
    for (const lcode of ['mr', 'hi', 'en'] as Language[]) {
      const entry = rawTranslations[lcode];
      if (entry?.disease_text) {
        mappedTranslations[lcode] = {
          diseaseText: String(entry.disease_text),
          careStepsText: Array.isArray(entry.care_steps_text)
            ? entry.care_steps_text.map(String)
            : [],
          kvkAdviceText: entry.kvk_advice_text ? String(entry.kvk_advice_text) : '',
        };
      }
    }
  }

  return {
    ...session,
    status: 'completed',
    isLive: true,
    modelUsed: modelUsed || undefined,
    resultLanguage,
    audioSummaryText: payload.audio_summary_text
      ? String(payload.audio_summary_text)
      : undefined,
    audioSummaryByLang: rawSummaryByLang,
    audioSummaryUrl: payload.audio_summary_url
      ? String(payload.audio_summary_url)
      : undefined,
    audioSummaryLanguage,
    subsidyPacket: rawSubsidy ? mapSubsidyPacket(rawSubsidy) : undefined,
    diagnosis: rawDiag
      ? {
          diseaseText: String(rawDiag.disease_text ?? ''),
          confidence: Number(rawDiag.confidence ?? 0),
          confidenceLevel: (rawDiag.confidence_level as 'high' | 'medium' | 'low') ?? 'medium',
          topCandidates: ((rawDiag.top_candidates as { name: string; confidence: number }[]) ?? []).map(
            (c) => ({ nameText: c.name, confidence: c.confidence }),
          ),
          sourceLabelText: modelUsed ? `Gemini ADK (${modelUsed})` : 'Gemini ADK',
          careStepsText: (rawDiag.care_steps_text as string[]) ?? [],
          kvkEscalationRequired: Boolean(rawDiag.kvk_escalation_required),
          kvkAdviceText: String(rawDiag.kvk_advice_text ?? ''),
          isHealthy: Boolean(rawDiag.is_healthy),
          dosageWithheld: Boolean(rawDiag.dosage_withheld),
          citations: (rawDiag.citations as AnalysisSession['diagnosis'] extends infer D
            ? D extends { citations?: infer C }
              ? C
              : never
            : never) ?? [],
          translations:
            Object.keys(mappedTranslations).length > 0 ? mappedTranslations : undefined,
          sprayWindow: rawSpray
            ? {
                status: (rawSpray.status as 'avoid' | 'caution' | 'favorable') ?? 'caution',
                headlineText: String(rawSpray.headline ?? ''),
                detailText: String(rawSpray.detail ?? ''),
                isSampleData: rawSpray.is_sample_data !== false,
              }
            : undefined,
        }
      : undefined,
    mandiComparison,
  };
}

export async function submitApprovalDecision(params: {
  approvalId: string;
  action: 'approve' | 'edit' | 'reject';
  pdfSha256: string;
  idempotencyKey: string;
  editedFields?: Record<string, unknown>;
  reason?: string;
}): Promise<{
  approval_id: string;
  status: 'approved' | 'edited_approved' | 'rejected';
  audit_id: string;
  pdf_sha256: string;
  resumed_at: string;
  idempotent_replay: boolean;
}> {
  const auth = await getFreshAuthHeaders();
  const resp = await fetch(`${API_BASE_URL}/v1/approvals/${params.approvalId}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': params.idempotencyKey,
      ...(auth.jwtToken ? { Authorization: `Bearer ${auth.jwtToken}` } : {}),
      ...(auth.appCheckToken ? { 'X-Firebase-AppCheck': auth.appCheckToken } : {}),
    },
    body: JSON.stringify({
      action: params.action,
      pdf_sha256: params.pdfSha256,
      edited_fields: params.editedFields,
      reason: params.reason,
    }),
  });

  if (!resp.ok) {
    let detail = `HTTP ${resp.status}`;
    try {
      const errJson = (await resp.json()) as { detail?: string };
      if (errJson.detail) detail = errJson.detail;
    } catch {
      // ignore
    }
    throw new Error(detail);
  }
  return resp.json();
}

export async function submitSessionFeedback(params: {
  sessionId: string;
  crop: CropType;
  helpful: boolean;
  reason?: FeedbackReason;
  comment?: string;
}): Promise<{
  feedback_id: string;
  session_id: string;
  saved_at: string;
}> {
  const auth = await getFreshAuthHeaders();
  const payload: Record<string, unknown> = {
    session_id: params.sessionId,
    crop: params.crop,
    helpful: params.helpful,
  };
  if (params.reason) payload.reason = params.reason;
  if (params.comment && params.comment.trim()) {
    payload.comment = params.comment.trim().slice(0, 300);
  }

  const resp = await fetch(`${API_BASE_URL}/v1/feedback`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(auth.jwtToken ? { Authorization: `Bearer ${auth.jwtToken}` } : {}),
      ...(auth.appCheckToken ? { 'X-Firebase-AppCheck': auth.appCheckToken } : {}),
    },
    body: JSON.stringify(payload),
  });

  if (!resp.ok) {
    let detail = `HTTP ${resp.status}`;
    try {
      const errJson = (await resp.json()) as { detail?: string };
      if (errJson.detail) detail = errJson.detail;
    } catch {
      // ignore non-JSON body
    }
    throw new Error(detail);
  }
  return resp.json();
}

export async function deleteOwnFeedback(): Promise<void> {
  const auth = await getFreshAuthHeaders();
  await fetch(`${API_BASE_URL}/v1/feedback/me`, {
    method: 'DELETE',
    headers: {
      ...(auth.jwtToken ? { Authorization: `Bearer ${auth.jwtToken}` } : {}),
      ...(auth.appCheckToken ? { 'X-Firebase-AppCheck': auth.appCheckToken } : {}),
    },
  });
}

export async function localizeSessionResult(params: {
  crop: CropType;
  targetLanguage: Language;
  diseaseText: string;
  careStepsText: string[];
  kvkAdviceText?: string;
  topMandiName?: string;
  netProfit?: number;
  kvkEscalation?: boolean;
  signal?: AbortSignal;
}): Promise<{
  language: Language;
  diseaseText: string;
  careStepsText: string[];
  kvkAdviceText: string;
  audioSummaryText: string;
} | null> {
  try {
    const resp = await fetch(`${API_BASE_URL}/v1/results/localize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        crop: params.crop,
        target_language: params.targetLanguage,
        disease_text: params.diseaseText,
        care_steps_text: params.careStepsText,
        kvk_advice_text: params.kvkAdviceText ?? '',
        top_mandi_name: params.topMandiName ?? '',
        net_profit: params.netProfit ?? 0,
        kvk_escalation: Boolean(params.kvkEscalation),
      }),
      signal: params.signal,
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      language: Language;
      disease_text: string;
      care_steps_text?: string[];
      kvk_advice_text?: string;
      audio_summary_text?: string;
    };
    return {
      language: data.language,
      diseaseText: data.disease_text,
      careStepsText: data.care_steps_text ?? [],
      kvkAdviceText: data.kvk_advice_text ?? '',
      audioSummaryText: data.audio_summary_text ?? '',
    };
  } catch {
    return null;
  }
}

export async function fetchDamageWeatherHistory(params: {
  incidentDateTimeIso: string;
  locationConsented: boolean;
  lat?: number | null;
  lon?: number | null;
  village: string;
  district: string;
}): Promise<DamageWeatherSnapshot> {
  const auth = await getFreshAuthHeaders();
  const fallbackUnavailable = (): DamageWeatherSnapshot => ({
    available: false,
    reason: 'api_unavailable',
    message: 'Weather data not available',
    source: null,
    attribution: null,
    fetchedAt: new Date().toISOString(),
    locationPrecision: 'unavailable',
  });

  try {
    const resp = await fetch(`${API_BASE_URL}/v1/weather/damage-history`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(auth.jwtToken ? { Authorization: `Bearer ${auth.jwtToken}` } : {}),
        ...(auth.appCheckToken ? { 'X-Firebase-AppCheck': auth.appCheckToken } : {}),
      },
      body: JSON.stringify({
        incident_datetime: params.incidentDateTimeIso,
        location_consented: params.locationConsented,
        lat: params.lat ?? null,
        lon: params.lon ?? null,
        village: params.village,
        district: params.district,
      }),
    });

    if (!resp.ok) {
      return fallbackUnavailable();
    }

    const raw = (await resp.json()) as Record<string, unknown>;
    const available = Boolean(raw.available);
    return {
      available,
      reason: raw.reason ? String(raw.reason) : null,
      message: raw.message ? String(raw.message) : null,
      source: available && raw.source ? String(raw.source) : null,
      attribution: available && raw.attribution ? String(raw.attribution) : null,
      fetchedAt: String(raw.fetched_at ?? new Date().toISOString()),
      locationPrecision:
        raw.location_precision === 'gps'
          ? 'gps'
          : raw.location_precision === 'approximate'
            ? 'approximate'
            : 'unavailable',
      locationLabel: raw.location_label ? String(raw.location_label) : null,
      observedAt: raw.observed_at ? String(raw.observed_at) : null,
      rainfallMm:
        typeof raw.rainfall_mm === 'number' ? raw.rainfall_mm : null,
      windKmh: typeof raw.wind_kmh === 'number' ? raw.wind_kmh : null,
      windGustKmh:
        typeof raw.wind_gust_kmh === 'number' ? raw.wind_gust_kmh : null,
      conditionText: raw.condition_text ? String(raw.condition_text) : null,
    };
  } catch {
    return fallbackUnavailable();
  }
}

interface BackendAnalyzeResponse {
  status: 'completed' | 'retake_needed';
  crop: CropType;
  quantity_quintals: number;
  model_used: string;
  image_status: 'ok' | 'blurry' | 'not_a_leaf' | 'wrong_crop';
  retake_reason_text?: string | null;
  retake_tip_text?: string | null;
  audio_summary_text?: string | null;
  diagnosis?: {
    disease_text: string;
    confidence: number;
    confidence_level: 'high' | 'medium' | 'low';
    top_candidates: { name: string; confidence: number }[];
    care_steps_text: string[];
    kvk_escalation_required: boolean;
    kvk_advice_text: string;
    is_healthy: boolean;
    safety_triggered: boolean;
  } | null;
}

async function dataUrlToPngBlob(dataUrl: string): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth || 320;
      canvas.height = img.naturalHeight || 220;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas not supported'));
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Failed to encode photo'));
      }, 'image/png');
    };
    img.onerror = () => reject(new Error('Failed to load sample photo'));
    img.src = dataUrl;
  });
}

export interface LiveAnalyzeInput {
  session: AnalysisSession;
  photoFile?: File | null;
  audioBlob?: Blob | null;
  language: Language;
  signal?: AbortSignal;
}

export async function analyzeCropLive({
  session,
  photoFile,
  audioBlob,
  language,
  signal,
}: LiveAnalyzeInput): Promise<AnalysisSession> {
  let uploadPhoto: Blob;
  let uploadPhotoName = 'leaf.png';

  if (photoFile) {
    uploadPhoto = photoFile;
    uploadPhotoName = photoFile.name || 'leaf.jpg';
  } else if (session.photoDataUrl) {
    uploadPhoto = await dataUrlToPngBlob(session.photoDataUrl);
  } else {
    throw new Error('No leaf photo selected');
  }

  const formData = new FormData();
  formData.append('photo', uploadPhoto, uploadPhotoName);
  if (audioBlob && audioBlob.size > 0) {
    const ext = audioBlob.type.includes('mp4')
      ? 'm4a'
      : audioBlob.type.includes('ogg')
        ? 'ogg'
        : 'webm';
    formData.append('audio', audioBlob, `voice.${ext}`);
  }
  formData.append('crop', session.crop);
  formData.append('quantity_quintals', String(session.quantityQuintals));
  formData.append('language', language);
  if (session.customVoiceText) {
    formData.append('voice_text', session.customVoiceText);
  }

  const response = await fetch(`${API_BASE_URL}/analyze`, {
    method: 'POST',
    body: formData,
    signal,
  });

  if (!response.ok) {
    let detail = `HTTP ${response.status}`;
    try {
      const errJson = (await response.json()) as { detail?: string };
      if (errJson.detail) detail = errJson.detail;
    } catch {
      // ignore non-JSON error body
    }
    throw new Error(detail);
  }

  const data = (await response.json()) as BackendAnalyzeResponse;

  if (data.status === 'retake_needed') {
    return {
      ...session,
      status: 'retake_needed',
      isLive: true,
      modelUsed: data.model_used,
      retakeReasonText: data.retake_reason_text ?? undefined,
      retakeTipText: data.retake_tip_text ?? undefined,
      audioSummaryText: data.audio_summary_text ?? undefined,
    };
  }

  const diag = data.diagnosis;
  if (!diag) {
    throw new Error('Backend returned an incomplete diagnosis');
  }

  // Clearly mark mandi rows as sample data in live mode (single agronomy agent step)
  const sampleMandi = {
    ...buildMandiComparison(session.crop, session.quantityQuintals, false),
    isSampleData: true,
  };

  return {
    ...session,
    status: 'completed',
    isLive: true,
    modelUsed: data.model_used,
    audioSummaryText: data.audio_summary_text ?? undefined,
    diagnosis: {
      diseaseText: diag.disease_text,
      confidence: diag.confidence,
      confidenceLevel: diag.confidence_level,
      topCandidates: diag.top_candidates.map((c) => ({
        nameText: c.name,
        confidence: c.confidence,
      })),
      sourceLabelText: `Gemini (${data.model_used})`,
      careStepsText: diag.care_steps_text,
      kvkEscalationRequired: diag.kvk_escalation_required,
      kvkAdviceText: diag.kvk_advice_text,
      isHealthy: diag.is_healthy,
      // Omit mock spray-window weather in live mode so we never show mock weather as real
      sprayWindow: undefined,
    },
    mandiComparison: sampleMandi,
  };
}
