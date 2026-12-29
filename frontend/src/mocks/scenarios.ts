import type {
  AnalysisSession,
  CropType,
  DemoScenarioId,
  DiagnosisResult,
  MandiComparison,
  MandiRow,
} from '../types/mandimind';
import {
  SAMPLE_ONION_LEAF_SVG,
  SAMPLE_TOMATO_LEAF_SVG,
} from './sampleLeaf';

export const SCENARIO_MARATHI_AUDIO_URLS: Record<DemoScenarioId, string> = {
  happy_path: '/audio/marathi-happy-path.wav',
  low_confidence: '/audio/marathi-low-confidence.wav',
  price_fallback: '/audio/marathi-price-fallback.wav',
  blurry_photo: '/audio/marathi-blurry-photo.wav',
};

export const TOMATO_MANDI_ROWS: MandiRow[] = [
  {
    id: 'pimpalgaon',
    mandiNameKey: 'mock.mandi.pimpalgaon',
    districtKey: 'mock.mandi.districtNashik',
    distanceKm: 18,
    modalPricePerQuintal: 2150,
    transportPerQuintal: 110,
    handlingPerQuintal: 55,
    recommendedDayKey: 'mock.mandi.dayTomorrowMorning',
  },
  {
    id: 'nashik',
    mandiNameKey: 'mock.mandi.nashik',
    districtKey: 'mock.mandi.districtNashik',
    distanceKm: 34,
    modalPricePerQuintal: 2180,
    transportPerQuintal: 195,
    handlingPerQuintal: 70,
    recommendedDayKey: 'mock.mandi.dayTomorrowMorning',
  },
  {
    id: 'lasalgaon',
    mandiNameKey: 'mock.mandi.lasalgaon',
    districtKey: 'mock.mandi.districtNashik',
    distanceKm: 42,
    modalPricePerQuintal: 1980,
    transportPerQuintal: 220,
    handlingPerQuintal: 60,
    recommendedDayKey: 'mock.mandi.dayInTwoDays',
  },
];

export const ONION_MANDI_ROWS: MandiRow[] = [
  {
    id: 'lasalgaon',
    mandiNameKey: 'mock.mandi.lasalgaon',
    districtKey: 'mock.mandi.districtNashik',
    distanceKm: 22,
    modalPricePerQuintal: 2420,
    transportPerQuintal: 120,
    handlingPerQuintal: 60,
    recommendedDayKey: 'mock.mandi.dayTomorrowMorning',
  },
  {
    id: 'pimpalgaon',
    mandiNameKey: 'mock.mandi.pimpalgaon',
    districtKey: 'mock.mandi.districtNashik',
    distanceKm: 18,
    modalPricePerQuintal: 2340,
    transportPerQuintal: 105,
    handlingPerQuintal: 55,
    recommendedDayKey: 'mock.mandi.dayTodayEvening',
  },
  {
    id: 'nashik',
    mandiNameKey: 'mock.mandi.nashik',
    districtKey: 'mock.mandi.districtNashik',
    distanceKm: 36,
    modalPricePerQuintal: 2310,
    transportPerQuintal: 190,
    handlingPerQuintal: 65,
    recommendedDayKey: 'mock.mandi.dayInTwoDays',
  },
];

export function computeNetProfit(row: MandiRow, quantityQuintals: number): number {
  const netPerQuintal =
    row.modalPricePerQuintal - row.transportPerQuintal - row.handlingPerQuintal;
  return Math.max(0, netPerQuintal * quantityQuintals);
}

export function buildMandiComparison(
  crop: CropType,
  quantityQuintals: number,
  isFallbackData: boolean,
): MandiComparison {
  const baseRows = crop === 'onion' ? ONION_MANDI_ROWS : TOMATO_MANDI_ROWS;
  const rows = [...baseRows].sort(
    (a, b) => computeNetProfit(b, quantityQuintals) - computeNetProfit(a, quantityQuintals),
  );
  return {
    crop,
    quantityQuintals,
    rows,
    isFallbackData,
    asOfTimestamp: isFallbackData ? '29 Dec, 08:30 AM' : 'Live',
  };
}

export function buildDiagnosis(
  scenarioId: DemoScenarioId,
  crop: CropType,
): DiagnosisResult {
  if (scenarioId === 'low_confidence') {
    return {
      diseaseKey:
        crop === 'onion' ? 'mock.disease.purpleBlotch' : 'mock.disease.earlyBlight',
      confidence: 64,
      confidenceLevel: 'low',
      topCandidates:
        crop === 'onion'
          ? [
              { nameKey: 'mock.disease.purpleBlotch', confidence: 64 },
              { nameKey: 'mock.disease.stemphyliumBlight', confidence: 23 },
              { nameKey: 'mock.disease.thripsDamage', confidence: 13 },
            ]
          : [
              { nameKey: 'mock.disease.earlyBlight', confidence: 64 },
              { nameKey: 'mock.disease.septoriaLeafSpot', confidence: 22 },
              { nameKey: 'mock.disease.bacterialSpot', confidence: 14 },
            ],
      sourceLabelKey: 'mock.sources.icarKvk',
      careStepKeys: [
        'mock.care.consultKvkPhoto',
        'mock.care.avoidOverheadWater',
      ],
      kvkEscalationRequired: true,
      kvkAdviceKey: 'mock.kvk.escalate',
      sprayWindow: {
        status: 'caution',
        headlineKey: 'mock.spray.clearHeadline',
        detailKey: 'mock.spray.clearDetail',
      },
    };
  }

  return {
    diseaseKey:
      crop === 'onion' ? 'mock.disease.purpleBlotch' : 'mock.disease.earlyBlight',
    confidence: 88,
    confidenceLevel: 'high',
    topCandidates:
      crop === 'onion'
        ? [
            { nameKey: 'mock.disease.purpleBlotch', confidence: 88 },
            { nameKey: 'mock.disease.stemphyliumBlight', confidence: 8 },
            { nameKey: 'mock.disease.thripsDamage', confidence: 4 },
          ]
        : [
            { nameKey: 'mock.disease.earlyBlight', confidence: 88 },
            { nameKey: 'mock.disease.septoriaLeafSpot', confidence: 8 },
            { nameKey: 'mock.disease.bacterialSpot', confidence: 4 },
          ],
    sourceLabelKey: 'mock.sources.icarKvk',
    careStepKeys: [
      'mock.care.removeAffectedLeaves',
      'mock.care.avoidOverheadWater',
      'mock.care.spacingAirflow',
      'mock.care.consultKvkPhoto',
    ],
    kvkEscalationRequired: false,
    kvkAdviceKey: 'mock.kvk.standard',
    sprayWindow: {
      status: 'avoid',
      headlineKey: 'mock.spray.rainHeadline',
      detailKey: 'mock.spray.rainDetail',
    },
  };
}

export const INITIAL_HISTORY_SESSIONS: AnalysisSession[] = [
  {
    id: 'seed-tomato-01',
    createdAt: '2026-12-28T09:15:00.000Z',
    crop: 'tomato',
    quantityQuintals: 10,
    scenarioId: 'happy_path',
    status: 'completed',
    photoDataUrl: SAMPLE_TOMATO_LEAF_SVG,
    voiceTranscriptKey: 'voice.sampleQuestion',
    traceEvents: [],
    diagnosis: buildDiagnosis('happy_path', 'tomato'),
    mandiComparison: buildMandiComparison('tomato', 10, false),
    audioSummaryKey: 'mock.audio.happySummary',
  },
  {
    id: 'seed-onion-02',
    createdAt: '2026-12-26T16:40:00.000Z',
    crop: 'onion',
    quantityQuintals: 15,
    scenarioId: 'low_confidence',
    status: 'completed',
    photoDataUrl: SAMPLE_ONION_LEAF_SVG,
    voiceTranscriptKey: 'voice.sampleQuestionOnion',
    traceEvents: [],
    diagnosis: buildDiagnosis('low_confidence', 'onion'),
    mandiComparison: buildMandiComparison('onion', 15, false),
    audioSummaryKey: 'mock.audio.lowConfSummary',
  },
];
