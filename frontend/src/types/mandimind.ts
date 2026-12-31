export type Language = 'mr' | 'hi' | 'en';

export type CropType = 'tomato' | 'onion';

export type WeatherDamageType = 'hail' | 'cloudburst' | 'flooding';

export type DemoScenarioId =
  | 'happy_path'
  | 'low_confidence'
  | 'price_fallback'
  | 'blurry_photo';

export type AppTab = 'home' | 'results' | 'history' | 'settings';

export type SessionStatus =
  | 'analyzing'
  | 'completed'
  | 'retake_needed'
  | 'queued'
  | 'error';

export type TraceEventType =
  | 'agent_started'
  | 'tool_called'
  | 'tool_result'
  | 'fallback_used'
  | 'guardrail_blocked'
  | 'approval_required'
  | 'validation_failed'
  | 'completed';

export interface TraceEvent {
  id: string;
  seq?: number;
  type: TraceEventType;
  agent: 'supervisor' | 'validator' | 'agronomy' | 'mandi' | 'subsidy';
  tool?: string;
  messageKey: string;
  messageParams?: Record<string, string | number>;
  latencyMs: number;
  status: 'ok' | 'warning' | 'error';
  timestamp: string;
  data?: Record<string, unknown>;
}

export interface DiagnosisCandidate {
  nameKey?: string;
  nameText?: string;
  confidence: number;
}

export interface IcarCitation {
  doc_id: string;
  title: string;
  section: string;
  source_url: string;
  snippet: string;
  /** True only when the backend retrieved text from a real ICAR/KVK document. */
  verified_document?: boolean;
}

export interface LocalizedDiagnosisText {
  diseaseText: string;
  careStepsText: string[];
  kvkAdviceText?: string;
}

export interface DiagnosisResult {
  diseaseKey?: string;
  diseaseText?: string;
  confidence: number; // 0-100
  confidenceLevel: 'high' | 'medium' | 'low';
  topCandidates: DiagnosisCandidate[];
  sourceLabelKey?: string;
  sourceLabelText?: string;
  // Strictly non-chemical cultural/IPM guidance & KVK escalation — never invented pesticide names or doses
  careStepKeys?: string[];
  careStepsText?: string[];
  kvkEscalationRequired: boolean;
  kvkAdviceKey?: string;
  kvkAdviceText?: string;
  isHealthy?: boolean;
  dosageWithheld?: boolean;
  citations?: IcarCitation[];
  translations?: Partial<Record<Language, LocalizedDiagnosisText>>;
  sprayWindow?: {
    status: 'avoid' | 'caution' | 'favorable';
    headlineKey?: string;
    detailKey?: string;
    headlineText?: string;
    detailText?: string;
    isSampleData?: boolean;
  };
}

export interface MandiRow {
  id: string;
  mandiNameKey: string;
  mandiNameText?: string;
  districtKey: string;
  districtText?: string;
  distanceKm: number;
  distanceIsFallback?: boolean;
  modalPricePerQuintal: number;
  transportPerQuintal: number;
  handlingPerQuintal: number;
  recommendedDayKey: string;
  recommendedDayText?: string;
}

export interface SubsidyPacket {
  approvalId: string;
  documentType?: 'crop_advice' | 'weather_damage';
  schemeName: string;
  pdfUrl: string;
  pdfSha256: string;
  expiresAt: string;
  status: 'pending' | 'approved' | 'edited_approved' | 'rejected' | 'expired';
  fields: Record<string, unknown>;
}

export interface MandiComparison {
  crop: CropType;
  quantityQuintals: number;
  rows: MandiRow[];
  isFallbackData: boolean;
  isSampleData?: boolean;
  asOfTimestamp: string;
}

export interface DamageWeatherSnapshot {
  available: boolean;
  reason?: string | null;
  message?: string | null;
  source?: string | null;
  attribution?: string | null;
  fetchedAt: string;
  locationPrecision: 'gps' | 'approximate' | 'unavailable';
  locationLabel?: string | null;
  observedAt?: string | null;
  rainfallMm?: number | null;
  windKmh?: number | null;
  windGustKmh?: number | null;
  conditionText?: string | null;
}

export interface DamageReport {
  id: string;
  weatherEvent: WeatherDamageType;
  crop: CropType;
  quantityQuintals: number;
  village: string;
  district: string;
  landAreaAcres: number;
  policyInsured: boolean;
  incidentDate: string;
  incidentDateTime?: string;
  photoDataUrl?: string;
  voiceNoteSummary?: string;
  weatherSnapshot?: DamageWeatherSnapshot;
  status: 'draft' | 'saved_for_farmer';
  preparedAt: string;
  referenceHash: string;
}

export interface ConsentState {
  accepted: boolean;
  photo: boolean;
  voice: boolean;
  location: boolean;
  acceptedAt?: string;
}

export interface FarmerProfile {
  name: string;
  village: string;
  district: string;
  landAreaAcres: number;
}

export interface AuthUser {
  uid: string;
  name: string;
  email?: string;
  phone?: string;
  photoUrl?: string;
  provider: 'google' | 'phone' | 'demo_google';
}

export type FeedbackReason =
  | 'wrong_disease'
  | 'wrong_price'
  | 'hard_to_understand'
  | 'other';

export interface SessionFeedbackRecord {
  sessionId: string;
  crop: CropType;
  helpful: boolean;
  reason?: FeedbackReason;
  savedAt: string;
}

export interface AnalysisSession {
  id: string;
  createdAt: string;
  crop: CropType;
  quantityQuintals: number;
  scenarioId: DemoScenarioId;
  status: SessionStatus;
  isLive?: boolean;
  modelUsed?: string;
  photoDataUrl?: string;
  voiceTranscriptKey?: string;
  customVoiceText?: string;
  traceEvents: TraceEvent[];
  retakeKind?: 'blurry' | 'wrong_crop' | 'not_a_leaf' | 'unsure';
  retakeReasonKey?: string;
  retakeReasonText?: string;
  retakeTipKey?: string;
  retakeTipText?: string;
  errorMessage?: string;
  diagnosis?: DiagnosisResult;
  mandiComparison?: MandiComparison;
  audioSummaryKey?: string;
  audioSummaryText?: string;
  audioSummaryByLang?: Partial<Record<Language, string>>;
  audioSummaryUrl?: string;
  audioSummaryLanguage?: Language;
  resultLanguage?: Language;
  subsidyPacket?: SubsidyPacket;
}
