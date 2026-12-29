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
  | 'validation_failed'
  | 'completed';

export interface TraceEvent {
  id: string;
  type: TraceEventType;
  agent: 'supervisor' | 'validator' | 'agronomy' | 'mandi';
  tool?: string;
  messageKey: string;
  messageParams?: Record<string, string | number>;
  latencyMs: number;
  status: 'ok' | 'warning' | 'error';
  timestamp: string;
}

export interface DiagnosisCandidate {
  nameKey?: string;
  nameText?: string;
  confidence: number;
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
  sprayWindow?: {
    status: 'avoid' | 'caution' | 'favorable';
    headlineKey: string;
    detailKey: string;
  };
}

export interface MandiRow {
  id: string;
  mandiNameKey: string;
  districtKey: string;
  distanceKm: number;
  modalPricePerQuintal: number;
  transportPerQuintal: number;
  handlingPerQuintal: number;
  recommendedDayKey: string;
}

export interface MandiComparison {
  crop: CropType;
  quantityQuintals: number;
  rows: MandiRow[];
  isFallbackData: boolean;
  isSampleData?: boolean;
  asOfTimestamp: string;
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
  photoDataUrl?: string;
  voiceNoteSummary?: string;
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
  retakeReasonKey?: string;
  retakeReasonText?: string;
  retakeTipKey?: string;
  retakeTipText?: string;
  errorMessage?: string;
  diagnosis?: DiagnosisResult;
  mandiComparison?: MandiComparison;
  audioSummaryKey?: string;
  audioSummaryText?: string;
}
