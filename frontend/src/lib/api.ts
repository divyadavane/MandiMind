import type {
  AnalysisSession,
  CropType,
  Language,
} from '../types/mandimind';
import { buildMandiComparison } from '../mocks/scenarios';

export const API_BASE_URL =
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/+$/, '') ||
  'http://localhost:8000';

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
