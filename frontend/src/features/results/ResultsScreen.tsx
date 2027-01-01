import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  CloudRainWind,
  PlusCircle,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAppStore } from '../../store/useAppStore';
import { AudioSummary } from './AudioSummary';
import { TreatmentCard } from './TreatmentCard';
import { MarginTable } from './MarginTable';
import { PdfPreviewCard } from './PdfPreviewCard';
import { FeedbackCard } from './FeedbackCard';
import { ApprovalSheet } from '../approval/ApprovalSheet';
import { TraceTimeline } from '../session/TraceTimeline';
import { SCENARIO_MARATHI_AUDIO_URLS, computeNetProfit } from '../../mocks/scenarios';
import { localizeSessionResult } from '../../lib/api';
import {
  buildWhatsAppSummaryText,
  shareSummaryOnWhatsApp,
  usePreparedAdvicePdf,
} from '../../lib/shareWhatsApp';
import type { DiagnosisResult, Language } from '../../types/mandimind';

/** Strip any stray confidence-percentage phrases from older cached summaries. */
function stripConfidencePhrases(text: string): string {
  return text
    .replace(/\s*with\s+\d+\s*%?\s*(?:percent\s+)?confidence\.?/gi, '')
    .replace(/\s*\([^)]*\d+\s*(?:%|percent|प्रतिशत|टक्के)[^)]*\)/gi, '')
    .replace(/\s*आणि\s+विश्वासार्हता\s+\d+\s*टक्के\s+आहे\.?/gi, '')
    .replace(/\s*\(\s*\d+\s*%\s*\)/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function ResultsScreen() {
  const { t, i18n } = useTranslation();
  const sessions = useAppStore((s) => s.sessions);
  const activeSessionId = useAppStore((s) => s.activeSessionId);
  const useMockMode = useAppStore((s) => s.useMockMode);
  const setActiveTab = useAppStore((s) => s.setActiveTab);
  const openDamageModal = useAppStore((s) => s.openDamageModal);
  const finishAnalyzingSession = useAppStore((s) => s.finishAnalyzingSession);

  const [showTrace, setShowTrace] = useState(useMockMode);
  const [approvalOpen, setApprovalOpen] = useState(false);
  const [shareNotice, setShareNotice] = useState<string | null>(null);
  const localizingKeyRef = useRef<string | null>(null);

  const rawLang = (i18n.language || 'mr').slice(0, 2);
  const activeLang: Language =
    rawLang === 'hi' ? 'hi' : rawLang === 'en' ? 'en' : 'mr';

  const session =
    sessions.find((s) => s.id === activeSessionId && s.status === 'completed') ??
    sessions.find((s) => s.status === 'completed');

  // Pre-fetch ONLY the current session's crop advice PDF before Share is tapped
  const { pdfFile: preparedAdvicePdf, pdfBlobUrl } = usePreparedAdvicePdf(
    session?.subsidyPacket,
  );

  // When switching language on a Live session (or opening an older saved check in another language),
  // fetch localized text on-demand WITHOUT requiring a new photo upload.
  useEffect(() => {
    if (!session || !session.isLive || !session.diagnosis) return;
    const hasDiagTrans = Boolean(session.diagnosis.translations?.[activeLang]);
    const hasSummaryTrans = Boolean(session.audioSummaryByLang?.[activeLang]);
    if (hasDiagTrans && hasSummaryTrans) return;

    const reqKey = `${session.id}:${activeLang}`;
    if (localizingKeyRef.current === reqKey) return;
    localizingKeyRef.current = reqKey;

    const controller = new AbortController();
    const topRow = session.mandiComparison?.rows[0];
    const topMandiName = topRow?.mandiNameText ?? '';
    const netProfit =
      topRow && session.mandiComparison
        ? computeNetProfit(topRow, session.mandiComparison.quantityQuintals)
        : 0;

    void localizeSessionResult({
      crop: session.crop,
      targetLanguage: activeLang,
      diseaseText: session.diagnosis.diseaseText ?? '',
      careStepsText: session.diagnosis.careStepsText ?? [],
      kvkAdviceText: session.diagnosis.kvkAdviceText ?? '',
      topMandiName,
      netProfit,
      kvkEscalation: session.diagnosis.kvkEscalationRequired,
      signal: controller.signal,
    }).then((localized) => {
      if (controller.signal.aborted || !localized) return;
      finishAnalyzingSession({
        ...session,
        audioSummaryByLang: {
          ...(session.audioSummaryByLang ?? {}),
          [activeLang]: localized.audioSummaryText,
        },
        diagnosis: {
          ...session.diagnosis!,
          translations: {
            ...(session.diagnosis!.translations ?? {}),
            [activeLang]: {
              diseaseText: localized.diseaseText,
              careStepsText: localized.careStepsText,
              kvkAdviceText: localized.kvkAdviceText,
            },
          },
        },
      });
    });

    return () => {
      controller.abort();
      if (localizingKeyRef.current === reqKey) {
        localizingKeyRef.current = null;
      }
    };
  }, [session, activeLang, finishAnalyzingSession]);

  if (!session || !session.diagnosis || !session.mandiComparison) {
    return (
      <section className="card-sunlight p-6 text-center space-y-3">
        <h2 className="text-lg font-extrabold text-soil-900">
          {t('results.emptyTitle')}
        </h2>
        <p className="text-sm font-medium text-soil-900/75">
          {t('results.emptyDesc')}
        </p>
        <button
          type="button"
          onClick={() => setActiveTab('home')}
          className="touch-target mx-auto inline-flex items-center justify-center rounded-xl bg-leaf-700 px-5 py-3 text-sm font-extrabold text-white"
        >
          {t('results.goHome')}
        </button>
      </section>
    );
  }

  // Resolve diagnosis and summary strictly in the currently selected language
  const localizedDiag = session.diagnosis.translations?.[activeLang];
  const displayDiagnosis: DiagnosisResult = localizedDiag
    ? {
        ...session.diagnosis,
        diseaseText: localizedDiag.diseaseText,
        careStepsText:
          localizedDiag.careStepsText.length > 0
            ? localizedDiag.careStepsText
            : session.diagnosis.careStepsText,
        kvkAdviceText:
          localizedDiag.kvkAdviceText ?? session.diagnosis.kvkAdviceText,
      }
    : session.diagnosis;

  const rawSummaryText =
    session.audioSummaryByLang?.[activeLang] ??
    (session.isLive
      ? session.audioSummaryText ?? ''
      : session.audioSummaryKey
        ? t(session.audioSummaryKey)
        : t('mock.audio.happySummary'));
  const summaryText = stripConfidencePhrases(rawSummaryText);

  // Only pass bundled Marathi fallback audio in mock mode when Marathi is selected
  const fallbackAudioUrl =
    !session.isLive && activeLang === 'mr'
      ? SCENARIO_MARATHI_AUDIO_URLS[session.scenarioId]
      : undefined;

  const handleShareWhatsApp = () => {
    setShareNotice(null);
    const shareText = buildWhatsAppSummaryText(
      { ...session, diagnosis: displayDiagnosis },
      t,
      activeLang,
    );
    void shareSummaryOnWhatsApp(shareText, preparedAdvicePdf).then((outcome) => {
      if (outcome === 'opened_whatsapp' && session.subsidyPacket) {
        setShareNotice(t('share.fallbackHint'));
      }
    });
  };

  return (
    <div className="space-y-4">
      <AudioSummary
        summaryText={summaryText}
        audioUrl={session.audioSummaryUrl}
        audioLanguage={session.audioSummaryLanguage ?? session.resultLanguage}
        fallbackAudioUrl={fallbackAudioUrl}
        fallbackAudioLanguage={fallbackAudioUrl ? 'mr' : undefined}
        onShareWhatsApp={handleShareWhatsApp}
        shareNotice={shareNotice}
      />

      <TreatmentCard
        diagnosis={displayDiagnosis}
        photoDataUrl={session.photoDataUrl}
        onRetake={() => setActiveTab('home')}
      />

      <MarginTable comparison={session.mandiComparison} />

      {session.subsidyPacket && (
        <PdfPreviewCard
          packet={session.subsidyPacket}
          downloadHref={pdfBlobUrl}
          onShareWhatsApp={handleShareWhatsApp}
          onOpenApproval={() => setApprovalOpen(true)}
        />
      )}

      {session.traceEvents.length > 0 && (
        <div className="space-y-2">
          {!useMockMode && (
            <button
              type="button"
              onClick={() => setShowTrace((v) => !v)}
              className="touch-target flex w-full items-center justify-between rounded-xl border-2 border-soil-200 bg-white px-4 py-3 text-sm font-extrabold text-soil-900"
            >
              <span>
                {showTrace
                  ? t('analysis.traceToggleHide')
                  : t('analysis.traceToggleShow')}
              </span>
              {showTrace ? (
                <ChevronUp className="h-5 w-5" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-5 w-5" aria-hidden="true" />
              )}
            </button>
          )}
          {(useMockMode || showTrace) && (
            <TraceTimeline events={session.traceEvents} />
          )}
        </div>
      )}

      {approvalOpen && session.subsidyPacket && (
        <ApprovalSheet
          key={session.subsidyPacket.approvalId}
          report={null}
          subsidyPacket={session.subsidyPacket}
          onClose={() => setApprovalOpen(false)}
          onSave={() => {}}
          onSubsidyDecision={(nextStatus, editedFields) => {
            finishAnalyzingSession({
              ...session,
              subsidyPacket: {
                ...session.subsidyPacket!,
                status: nextStatus,
                fields: editedFields
                  ? { ...session.subsidyPacket!.fields, ...editedFields }
                  : session.subsidyPacket!.fields,
              },
            });
          }}
        />
      )}

      {/* Explicit separate weather-damage entry (NEVER triggered by disease diagnosis) */}
      <section className="rounded-2xl border-2 border-sun-600/50 bg-sun-50 p-4 space-y-2.5">
        <div className="flex items-start gap-2">
          <CloudRainWind
            className="mt-0.5 h-5 w-5 shrink-0 text-sun-700"
            aria-hidden="true"
          />
          <div>
            <h3 className="text-sm font-extrabold text-soil-900">
              {t('results.weatherDamageFooterTitle')}
            </h3>
            <p className="mt-0.5 text-xs font-medium text-soil-900/80">
              {t('results.weatherDamageFooterDesc')}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={openDamageModal}
          className="touch-target flex w-full items-center justify-center gap-2 rounded-xl border-2 border-sun-700 bg-white px-4 py-2.5 text-sm font-extrabold text-sun-700 hover:bg-sun-100"
        >
          <CloudRainWind className="h-4 w-4" aria-hidden="true" />
          <span>{t('results.weatherDamageFooterBtn')}</span>
        </button>
      </section>

      <button
        type="button"
        onClick={() => setActiveTab('home')}
        className="flex min-h-[56px] w-full items-center justify-center gap-2 rounded-2xl border-2 border-leaf-700 bg-leaf-50 px-5 py-3 text-base font-extrabold text-leaf-800 hover:bg-leaf-100"
      >
        <PlusCircle className="h-5 w-5" aria-hidden="true" />
        <span>{t('results.newCheckButton')}</span>
      </button>

      <FeedbackCard sessionId={session.id} crop={session.crop} />
    </div>
  );
}
