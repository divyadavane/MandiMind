import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAppStore } from './store/useAppStore';
import { runMockAnalysisPipeline } from './mocks/mockPipeline';
import { runLiveSessionV1 } from './lib/api';
import { TopBar } from './components/TopBar';
import { BottomNav } from './components/BottomNav';
import { PwaInstallBanner } from './components/PwaInstallBanner';
import { AuthScreen } from './features/auth/AuthScreen';
import { WelcomeScreen } from './features/welcome/WelcomeScreen';
import {
  HomeScreen,
  type StartPipelinePayload,
} from './features/capture/HomeScreen';
import { LiveAnalysisScreen } from './features/session/LiveAnalysisScreen';
import { ResultsScreen } from './features/results/ResultsScreen';
import { HistoryScreen } from './features/history/HistoryScreen';
import { SettingsScreen } from './features/settings/SettingsScreen';
import { WeatherDamageModal } from './features/results/WeatherDamageModal';
import { ApprovalSheet } from './features/approval/ApprovalSheet';
import type { Language, SubsidyPacket } from './types/mandimind';

export function App() {
  const { i18n } = useTranslation();
  const authUser = useAppStore((s) => s.authUser);
  const consentAccepted = useAppStore((s) => s.consent.accepted);
  const activeTab = useAppStore((s) => s.activeTab);
  const largeText = useAppStore((s) => s.largeText);
  const useMockMode = useAppStore((s) => s.useMockMode);
  const analyzingSession = useAppStore((s) => s.analyzingSession);
  const profile = useAppStore((s) => s.profile);
  const photoConsented = useAppStore((s) => s.consent.photo);
  const voiceConsented = useAppStore((s) => s.consent.voice);
  const locationConsented = useAppStore((s) => s.consent.location);

  const [pendingApproval, setPendingApproval] = useState<SubsidyPacket | null>(
    null,
  );

  const startAnalyzingSession = useAppStore((s) => s.startAnalyzingSession);
  const appendTraceEvent = useAppStore((s) => s.appendTraceEvent);
  const finishAnalyzingSession = useAppStore((s) => s.finishAnalyzingSession);
  const cancelAnalyzingSession = useAppStore((s) => s.cancelAnalyzingSession);
  const setActiveTab = useAppStore((s) => s.setActiveTab);

  const cancelPipelineRef = useRef<(() => void) | null>(null);
  const lastPayloadRef = useRef<StartPipelinePayload | null>(null);

  useEffect(() => {
    document.documentElement.classList.toggle('large-text', largeText);
  }, [largeText]);

  useEffect(() => {
    return () => {
      cancelPipelineRef.current?.();
    };
  }, []);

  const handleStartPipeline = (payload: StartPipelinePayload) => {
    cancelPipelineRef.current?.();
    lastPayloadRef.current = payload;
    startAnalyzingSession(payload.session);

    if (useMockMode) {
      cancelPipelineRef.current = runMockAnalysisPipeline(payload.session, {
        onTraceEvent: (evt) => appendTraceEvent(evt),
        onComplete: (completed) => finishAnalyzingSession(completed),
      });
      return;
    }

    // Live Backend Mode — NEVER fall back to mock results on error or timeout
    const controller = new AbortController();
    cancelPipelineRef.current = () => controller.abort();

    const lang = (i18n.language || 'mr').slice(0, 2);
    const normalizedLang: Language =
      lang === 'hi' ? 'hi' : lang === 'en' ? 'en' : 'mr';

    void runLiveSessionV1({
      session: payload.session,
      photoFile: payload.photoFile,
      audioBlob: payload.audioBlob,
      language: normalizedLang,
      profile,
      photoConsented,
      voiceConsented,
      locationConsented,
      signal: controller.signal,
      onTraceEvent: (evt) => appendTraceEvent(evt),
      onApprovalRequired: (packet) => setPendingApproval(packet),
    }).then(
      (completed) => {
        if (!controller.signal.aborted) {
          setPendingApproval(null);
          finishAnalyzingSession(completed);
        }
      },
      (err: unknown) => {
        if (controller.signal.aborted) return;
        setPendingApproval(null);
        const message =
          err instanceof Error ? err.message : 'Live backend request failed.';
        finishAnalyzingSession({
          ...payload.session,
          status: 'error',
          isLive: true,
          errorMessage: message,
        });
      },
    );
  };

  const handleRetry = () => {
    if (!lastPayloadRef.current) return;
    const prev = lastPayloadRef.current;
    handleStartPipeline({
      ...prev,
      session: {
        ...prev.session,
        status: 'analyzing',
        errorMessage: undefined,
        traceEvents: [],
      },
    });
  };

  const handleRetake = () => {
    cancelPipelineRef.current?.();
    cancelAnalyzingSession();
    setActiveTab('home');
  };

  if (!authUser) {
    return (
      <div className="relative min-h-screen">
        <div
          aria-hidden="true"
          className="fixed inset-0 -z-20 bg-cover bg-center bg-no-repeat"
          style={{ backgroundImage: "url('/images/field-bg.jpg')" }}
        />
        <div
          aria-hidden="true"
          className="fixed inset-0 -z-10"
          style={{
            background:
              'linear-gradient(180deg, rgba(16,38,24,0.42) 0%, rgba(16,38,24,0.58) 100%)',
          }}
        />
        <AuthScreen />
      </div>
    );
  }

  if (!consentAccepted) {
    return (
      <div className="relative min-h-screen">
        <div
          aria-hidden="true"
          className="fixed inset-0 -z-20 bg-cover bg-center bg-no-repeat"
          style={{ backgroundImage: "url('/images/field-bg.jpg')" }}
        />
        <div
          aria-hidden="true"
          className="fixed inset-0 -z-10"
          style={{
            background:
              'linear-gradient(180deg, rgba(16,38,24,0.42) 0%, rgba(16,38,24,0.58) 100%)',
          }}
        />
        <WelcomeScreen />
      </div>
    );
  }

  return (
    <div className="relative min-h-screen text-white pb-32">
      <div
        aria-hidden="true"
        className="fixed inset-0 -z-20 bg-cover bg-center bg-no-repeat"
        style={{ backgroundImage: "url('/images/field-bg.jpg')" }}
      />
      <div
        aria-hidden="true"
        className="fixed inset-0 -z-10"
        style={{
          background:
            'linear-gradient(180deg, rgba(16,38,24,0.42) 0%, rgba(16,38,24,0.58) 100%)',
        }}
      />
      <TopBar />

      <main className="mx-auto w-full max-w-3xl px-5 sm:px-8 py-6">
        <PwaInstallBanner />
        {analyzingSession ? (
          <LiveAnalysisScreen
            session={analyzingSession}
            onRetake={handleRetake}
            onRetry={analyzingSession.status === 'error' ? handleRetry : undefined}
          />
        ) : activeTab === 'home' ? (
          <HomeScreen onStartPipeline={handleStartPipeline} />
        ) : activeTab === 'results' ? (
          <ResultsScreen />
        ) : activeTab === 'history' ? (
          <HistoryScreen onRunQueuedSession={handleStartPipeline} />
        ) : (
          <SettingsScreen />
        )}
      </main>

      <BottomNav />
      <WeatherDamageModal />
      {pendingApproval && (
        <ApprovalSheet
          key={pendingApproval.approvalId}
          report={null}
          subsidyPacket={pendingApproval}
          onClose={() => setPendingApproval(null)}
          onSave={() => {}}
          onSubsidyDecision={() => setPendingApproval(null)}
        />
      )}
    </div>
  );
}

export default App;
