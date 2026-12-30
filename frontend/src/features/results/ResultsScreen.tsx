import { useState } from 'react';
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
import { ApprovalSheet } from '../approval/ApprovalSheet';
import { TraceTimeline } from '../session/TraceTimeline';
import { SCENARIO_MARATHI_AUDIO_URLS } from '../../mocks/scenarios';

export function ResultsScreen() {
  const { t } = useTranslation();
  const sessions = useAppStore((s) => s.sessions);
  const activeSessionId = useAppStore((s) => s.activeSessionId);
  const useMockMode = useAppStore((s) => s.useMockMode);
  const setActiveTab = useAppStore((s) => s.setActiveTab);
  const openDamageModal = useAppStore((s) => s.openDamageModal);
  const finishAnalyzingSession = useAppStore((s) => s.finishAnalyzingSession);

  const [showTrace, setShowTrace] = useState(useMockMode);
  const [approvalOpen, setApprovalOpen] = useState(false);

  const session =
    sessions.find((s) => s.id === activeSessionId && s.status === 'completed') ??
    sessions.find((s) => s.status === 'completed');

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

  const summaryText =
    session.audioSummaryText ??
    (session.audioSummaryKey
      ? t(session.audioSummaryKey)
      : t('mock.audio.happySummary'));

  // Only pass bundled scenario fallback audio in mock mode; in live mode, text-only if no Marathi voice
  const fallbackAudioUrl = session.isLive
    ? undefined
    : SCENARIO_MARATHI_AUDIO_URLS[session.scenarioId];

  return (
    <div className="space-y-4">
      <AudioSummary
        summaryText={summaryText}
        audioUrl={session.audioSummaryUrl}
        fallbackAudioUrl={fallbackAudioUrl}
      />

      <TreatmentCard
        diagnosis={session.diagnosis}
        photoDataUrl={session.photoDataUrl}
        onRetake={() => setActiveTab('home')}
      />

      <MarginTable comparison={session.mandiComparison} />

      {session.subsidyPacket && (
        <PdfPreviewCard
          packet={session.subsidyPacket}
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
    </div>
  );
}
