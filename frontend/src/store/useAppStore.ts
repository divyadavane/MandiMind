import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type {
  AnalysisSession,
  AppTab,
  AuthUser,
  ConsentState,
  CropType,
  DamageReport,
  DemoScenarioId,
  FarmerProfile,
  SessionFeedbackRecord,
} from '../types/mandimind';
import { INITIAL_HISTORY_SESSIONS } from '../mocks/scenarios';

/** Drawn/generated SVG illustrations are never real farmer photos. */
export function isDrawnPicture(url?: string | null): boolean {
  return Boolean(url && url.startsWith('data:image/svg+xml'));
}

interface AppState {
  activeTab: AppTab;
  authUser: AuthUser | null;
  consent: ConsentState;
  profile: FarmerProfile;
  selectedCrop: CropType;
  quantityQuintals: number;
  largeText: boolean;
  offlineMode: boolean;
  useMockMode: boolean;
  demoScenario: DemoScenarioId;

  sessions: AnalysisSession[];
  activeSessionId: string | null;
  analyzingSession: AnalysisSession | null;

  damageReports: DamageReport[];
  activeDamageReportId: string | null;
  damageModalOpen: boolean;

  feedbackBySession: Record<string, SessionFeedbackRecord>;

  setActiveTab: (tab: AppTab) => void;
  setAuthUser: (user: AuthUser | null) => void;
  logout: () => void;
  setConsent: (consent: ConsentState) => void;
  updateConsentField: (
    field: 'photo' | 'voice' | 'location',
    value: boolean,
  ) => void;
  withdrawConsent: () => void;
  updateProfile: (partial: Partial<FarmerProfile>) => void;
  setSelectedCrop: (crop: CropType) => void;
  setQuantityQuintals: (qty: number) => void;
  setLargeText: (enabled: boolean) => void;
  setOfflineMode: (offline: boolean) => void;
  setUseMockMode: (mock: boolean) => void;
  setDemoScenario: (scenario: DemoScenarioId) => void;

  startAnalyzingSession: (session: AnalysisSession) => void;
  appendTraceEvent: (event: AnalysisSession['traceEvents'][number]) => void;
  finishAnalyzingSession: (completed: AnalysisSession) => void;
  cancelAnalyzingSession: () => void;
  queueOfflineSession: (session: AnalysisSession) => void;
  openSessionResult: (sessionId: string) => void;

  openDamageModal: () => void;
  closeDamageModal: () => void;
  addDamageReport: (report: DamageReport) => void;
  updateDamageReport: (id: string, patch: Partial<DamageReport>) => void;
  setActiveDamageReportId: (id: string | null) => void;
  recordSessionFeedback: (record: SessionFeedbackRecord) => void;

  deleteAllSavedData: () => void;
}

const DEFAULT_CONSENT: ConsentState = {
  accepted: false,
  photo: true,
  voice: true,
  location: true,
};

const DEFAULT_PROFILE: FarmerProfile = {
  name: 'रमेश',
  village: 'ओझर',
  district: 'नाशिक',
  landAreaAcres: 2.5,
};

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      activeTab: 'home',
      authUser: null,
      consent: DEFAULT_CONSENT,
      profile: DEFAULT_PROFILE,
      selectedCrop: 'tomato',
      quantityQuintals: 10,
      largeText: false,
      offlineMode: false,
      useMockMode: false,
      demoScenario: 'happy_path',

      sessions: INITIAL_HISTORY_SESSIONS,
      activeSessionId: INITIAL_HISTORY_SESSIONS[0]?.id ?? null,
      analyzingSession: null,

      damageReports: [],
      activeDamageReportId: null,
      damageModalOpen: false,
      feedbackBySession: {},

      setActiveTab: (tab) => set({ activeTab: tab }),
      setAuthUser: (authUser) =>
        set((s) => ({
          authUser,
          profile:
            authUser?.name && (!s.profile.name || s.profile.name === 'रमेश')
              ? { ...s.profile, name: authUser.name }
              : s.profile,
        })),
      logout: () => {
        if (typeof window !== 'undefined') {
          window.localStorage.removeItem('mandimind_jwt');
        }
        set({
          authUser: null,
          analyzingSession: null,
          activeTab: 'home',
        });
      },
      setConsent: (consent) => set({ consent }),
      updateConsentField: (field, value) =>
        set((s) => ({
          consent: { ...s.consent, [field]: value },
        })),
      withdrawConsent: () =>
        set({
          consent: {
            accepted: false,
            photo: false,
            voice: false,
            location: false,
          },
          analyzingSession: null,
          activeTab: 'home',
        }),
      updateProfile: (partial) =>
        set((s) => ({ profile: { ...s.profile, ...partial } })),
      setSelectedCrop: (selectedCrop) => set({ selectedCrop }),
      setQuantityQuintals: (qty) =>
        set({ quantityQuintals: Math.max(1, Math.min(200, Math.round(qty))) }),
      setLargeText: (largeText) => set({ largeText }),
      setOfflineMode: (offlineMode) => set({ offlineMode }),
      setUseMockMode: (useMockMode) => set({ useMockMode }),
      setDemoScenario: (demoScenario) => set({ demoScenario }),

      startAnalyzingSession: (session) =>
        set({ analyzingSession: session }),

      appendTraceEvent: (event) =>
        set((s) =>
          s.analyzingSession
            ? {
                analyzingSession: {
                  ...s.analyzingSession,
                  traceEvents: [...s.analyzingSession.traceEvents, event],
                },
              }
            : s,
        ),

      finishAnalyzingSession: (completed) =>
        set((s) => {
          const withoutDup = s.sessions.filter((item) => item.id !== completed.id);
          return {
            sessions: [completed, ...withoutDup],
            activeSessionId:
              completed.status === 'completed' ? completed.id : s.activeSessionId,
            analyzingSession:
              completed.status === 'retake_needed' || completed.status === 'error'
                ? completed
                : null,
            activeTab:
              completed.status === 'completed' ? 'results' : s.activeTab,
          };
        }),

      cancelAnalyzingSession: () => set({ analyzingSession: null }),

      queueOfflineSession: (session) =>
        set((s) => ({
          sessions: [{ ...session, status: 'queued' }, ...s.sessions],
        })),

      openSessionResult: (sessionId) =>
        set({
          activeSessionId: sessionId,
          activeTab: 'results',
          analyzingSession: null,
        }),

      openDamageModal: () => set({ damageModalOpen: true }),
      closeDamageModal: () => set({ damageModalOpen: false }),

      addDamageReport: (report) =>
        set((s) => ({
          damageReports: [report, ...s.damageReports],
          activeDamageReportId: report.id,
          damageModalOpen: false,
        })),

      updateDamageReport: (id, patch) =>
        set((s) => ({
          damageReports: s.damageReports.map((r) =>
            r.id === id ? { ...r, ...patch } : r,
          ),
        })),

      setActiveDamageReportId: (id) => set({ activeDamageReportId: id }),

      recordSessionFeedback: (record) =>
        set((s) => ({
          feedbackBySession: {
            ...s.feedbackBySession,
            [record.sessionId]: record,
          },
        })),

      deleteAllSavedData: () => {
        if (typeof window !== 'undefined') {
          window.localStorage.removeItem('mandimind_state_v1');
          window.localStorage.removeItem('mandimind_state_v2');
        }
        set({
          profile: { name: '', village: '', district: '', landAreaAcres: 1 },
          sessions: [],
          activeSessionId: null,
          damageReports: [],
          activeDamageReportId: null,
          analyzingSession: null,
          feedbackBySession: {},
        });
      },
    }),
    {
      name: 'mandimind_state_v2',
      partialize: (state) => ({
        authUser: state.authUser,
        consent: state.consent,
        profile: state.profile,
        selectedCrop: state.selectedCrop,
        quantityQuintals: state.quantityQuintals,
        largeText: state.largeText,
        useMockMode: state.useMockMode,
        demoScenario: state.demoScenario,
        sessions: state.sessions.map((s) =>
          isDrawnPicture(s.photoDataUrl) ? { ...s, photoDataUrl: undefined } : s,
        ),
        damageReports: state.damageReports.map((r) =>
          isDrawnPicture(r.photoDataUrl)
            ? { ...r, photoDataUrl: undefined }
            : r,
        ),
        feedbackBySession: state.feedbackBySession,
      }),
      onRehydrateStorage: () => (state) => {
        if (!state) return;
        // Strip any legacy drawn SVG illustrations from previously saved drafts and checks
        const hadSvg =
          state.damageReports.some((r) => isDrawnPicture(r.photoDataUrl)) ||
          state.sessions.some((s) => isDrawnPicture(s.photoDataUrl));
        if (hadSvg) {
          useAppStore.setState({
            sessions: state.sessions.map((s) =>
              isDrawnPicture(s.photoDataUrl) ? { ...s, photoDataUrl: undefined } : s,
            ),
            damageReports: state.damageReports.map((r) =>
              isDrawnPicture(r.photoDataUrl)
                ? { ...r, photoDataUrl: undefined }
                : r,
            ),
          });
        }
      },
    },
  ),
);
