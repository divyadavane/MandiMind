import { useState } from 'react';
import {
  ArrowRight,
  CloudRainWind,
  History,
  Send,
  WifiOff,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAppStore, isDrawnPicture } from '../../store/useAppStore';
import { enqueueOfflineRequest } from '../../lib/offlineQueue';
import { CropQuantityPicker } from './CropQuantityPicker';
import { CameraCapture } from './CameraCapture';
import { VoiceRecorder } from './VoiceRecorder';
import { StatusPill } from '../../components/StatusPill';
import type { AnalysisSession } from '../../types/mandimind';

export interface StartPipelinePayload {
  session: AnalysisSession;
  photoFile?: File | null;
  audioBlob?: Blob | null;
}

interface HomeScreenProps {
  onStartPipeline: (payload: StartPipelinePayload) => void;
}

export function HomeScreen({ onStartPipeline }: HomeScreenProps) {
  const { t } = useTranslation();
  const profile = useAppStore((s) => s.profile);
  const consent = useAppStore((s) => s.consent);
  const selectedCrop = useAppStore((s) => s.selectedCrop);
  const quantityQuintals = useAppStore((s) => s.quantityQuintals);
  const offlineMode = useAppStore((s) => s.offlineMode);
  const demoScenario = useAppStore((s) => s.demoScenario);
  const sessions = useAppStore((s) => s.sessions);

  const setSelectedCrop = useAppStore((s) => s.setSelectedCrop);
  const setQuantityQuintals = useAppStore((s) => s.setQuantityQuintals);
  const queueOfflineSession = useAppStore((s) => s.queueOfflineSession);
  const openSessionResult = useAppStore((s) => s.openSessionResult);
  const setActiveTab = useAppStore((s) => s.setActiveTab);
  const openDamageModal = useAppStore((s) => s.openDamageModal);

  const [photoDataUrl, setPhotoDataUrl] = useState<string | null>(null);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [voiceText, setVoiceText] = useState<string | null>(null);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [voiceResetKey, setVoiceResetKey] = useState(0);
  const [validationErrorKey, setValidationErrorKey] = useState<string | null>(null);

  const queuedSessions = sessions.filter((s) => s.status === 'queued');
  const recentSessions = sessions.slice(0, 2);

  const canSubmit = Boolean(photoDataUrl && consent.photo);
  const useMockMode = useAppStore((s) => s.useMockMode);

  const buildNewSession = (): AnalysisSession => {
    const cleanedVoice = consent.voice ? voiceText?.trim() || undefined : undefined;
    return {
      id: `sess-${Date.now()}`,
      createdAt: new Date().toISOString(),
      crop: selectedCrop,
      quantityQuintals,
      scenarioId: demoScenario,
      status: offlineMode ? 'queued' : 'analyzing',
      photoDataUrl: photoDataUrl ?? undefined,
      customVoiceText: cleanedVoice,
      // Only attach sample transcript keys in Mock mode; Live mode sends nothing when no question was given
      voiceTranscriptKey: useMockMode
        ? selectedCrop === 'onion'
          ? 'voice.sampleQuestionOnion'
          : 'voice.sampleQuestion'
        : undefined,
      traceEvents: [],
    };
  };

  const handleSubmit = () => {
    setValidationErrorKey(null);
    if (!consent.photo) {
      setValidationErrorKey('home.photoConsentRequired');
      return;
    }
    if (!photoDataUrl) {
      setValidationErrorKey('home.photoRequiredHint');
      return;
    }
    // Never send a drawn/sample picture for a real Live check
    if (!useAppStore.getState().useMockMode && isDrawnPicture(photoDataUrl)) {
      setPhotoDataUrl(null);
      setPhotoFile(null);
      setValidationErrorKey('home.photoRequiredHint');
      return;
    }
    if ((audioBlob || voiceText?.trim()) && !consent.voice) {
      setValidationErrorKey('home.voiceConsentRequired');
      return;
    }
    const newSession = buildNewSession();
    const submittedPhotoFile = photoFile;
    const submittedAudioBlob = consent.voice ? audioBlob : null;

    // Clear photo, voice and transcript for the next check so nothing leaks across checks
    setPhotoDataUrl(null);
    setPhotoFile(null);
    setVoiceText(null);
    setAudioBlob(null);
    setVoiceResetKey((k) => k + 1);

    if (offlineMode) {
      queueOfflineSession(newSession);
      void enqueueOfflineRequest({
        id: newSession.id,
        createdAt: newSession.createdAt,
        crop: newSession.crop,
        quantityQuintals: newSession.quantityQuintals,
        language: 'mr',
        photoDataUrl: newSession.photoDataUrl,
        voiceText: newSession.customVoiceText,
        farmerName: profile.name,
        village: profile.village,
        district: profile.district,
        landAreaAcres: profile.landAreaAcres,
      });
      return;
    }
    onStartPipeline({
      session: newSession,
      photoFile: submittedPhotoFile,
      audioBlob: submittedAudioBlob,
    });
  };

  const handleFlushFirstQueued = () => {
    const first = queuedSessions[0];
    if (!first) return;
    onStartPipeline({
      session: { ...first, status: 'analyzing', traceEvents: [] },
    });
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-leaf-50 border-2 border-leaf-600/30 p-3.5">
        <p className="text-base font-extrabold text-leaf-800">
          {t('home.greeting', { name: profile.name })}
        </p>
      </div>

      {offlineMode && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-2xl border-2 border-sun-600 bg-sun-50 p-3.5 text-sm font-bold text-sun-700"
        >
          <WifiOff className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          <p>{t('home.offlineBanner')}</p>
        </div>
      )}

      {!offlineMode && queuedSessions.length > 0 && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border-2 border-sun-600 bg-sun-50 p-3.5">
          <div className="text-sm font-extrabold text-sun-700">
            {t('home.queuedBannerTitle', { count: queuedSessions.length })}
          </div>
          <button
            type="button"
            onClick={handleFlushFirstQueued}
            className="touch-target shrink-0 rounded-xl bg-sun-600 px-3.5 py-2 text-xs font-extrabold text-white hover:bg-sun-700"
          >
            {t('home.queuedBannerAction')}
          </button>
        </div>
      )}

      {/* Step 1: Crop & Quantity */}
      <section className="card-sunlight p-4">
        <h2 className="mb-3 text-base font-extrabold text-soil-900">
          {t('home.step1Title')}
        </h2>
        <CropQuantityPicker
          crop={selectedCrop}
          quantityQuintals={quantityQuintals}
          onCropChange={setSelectedCrop}
          onQuantityChange={setQuantityQuintals}
        />
      </section>

      {/* Step 2: Leaf Photo */}
      <section className="card-sunlight p-4">
        <h2 className="mb-3 text-base font-extrabold text-soil-900">
          {t('home.step2Title')}
        </h2>
        {!consent.photo ? (
          <div
            role="alert"
            className="rounded-xl border-2 border-sun-600 bg-sun-50 p-3 text-xs font-bold text-sun-700"
          >
            {t('home.photoConsentRequired')}
          </div>
        ) : (
          <CameraCapture
            crop={selectedCrop}
            scenarioId={demoScenario}
            photoDataUrl={photoDataUrl}
            onPhotoChange={(url, file) => {
              setPhotoDataUrl(url);
              setPhotoFile(file ?? null);
              setValidationErrorKey(null);
            }}
          />
        )}
      </section>

      {/* Step 3: Voice Question */}
      <section className="card-sunlight p-4">
        <h2 className="mb-3 text-base font-extrabold text-soil-900">
          {t('home.step3Title')}
        </h2>
        {!consent.voice ? (
          <div
            role="alert"
            className="rounded-xl border-2 border-sun-600 bg-sun-50 p-3 text-xs font-bold text-sun-700"
          >
            {t('home.voiceConsentRequired')}
          </div>
        ) : (
          <VoiceRecorder
            key={voiceResetKey}
            recordedText={voiceText}
            onVoiceChange={setVoiceText}
            onAudioBlobChange={setAudioBlob}
          />
        )}
      </section>

      {validationErrorKey && (
        <div
          role="alert"
          className="rounded-xl border-2 border-red-700/50 bg-red-50 p-3 text-xs font-extrabold text-red-900"
        >
          {t(validationErrorKey)}
        </div>
      )}

      {/* Primary Action */}
      <button
        type="button"
        onClick={handleSubmit}
        disabled={!canSubmit}
        className="flex min-h-[60px] w-full items-center justify-center gap-2.5 rounded-2xl bg-leaf-700 px-5 py-4 text-lg font-extrabold text-white shadow-md transition-colors hover:bg-leaf-800 active:scale-[0.99] disabled:cursor-not-allowed disabled:bg-soil-200 disabled:text-soil-900/50"
      >
        <Send className="h-5 w-5" aria-hidden="true" />
        <span>
          {offlineMode ? t('home.queueButton') : t('home.analyzeButton')}
        </span>
      </button>

      {/* Dedicated Weather Damage Report Entry (NEVER tied to disease diagnosis) */}
      <section className="rounded-2xl border-2 border-sun-600/60 bg-sun-50 p-4 space-y-2.5">
        <div className="flex items-start gap-2.5">
          <CloudRainWind
            className="mt-0.5 h-6 w-6 shrink-0 text-sun-700"
            aria-hidden="true"
          />
          <div>
            <h2 className="text-base font-extrabold text-soil-900">
              {t('home.weatherDamageCtaTitle')}
            </h2>
            <p className="mt-1 text-xs font-medium leading-relaxed text-soil-900/80">
              {t('home.weatherDamageCtaDesc')}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={openDamageModal}
          className="touch-target flex w-full items-center justify-center gap-2 rounded-xl border-2 border-sun-700 bg-sun-600 px-4 py-3 text-sm font-extrabold text-white hover:bg-sun-700"
        >
          <CloudRainWind className="h-5 w-5" aria-hidden="true" />
          <span>{t('home.weatherDamageCtaButton')}</span>
        </button>
      </section>

      {/* Recent Checks */}
      {recentSessions.length > 0 && (
        <section className="card-sunlight p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-1.5 text-sm font-extrabold text-soil-900">
              <History className="h-4 w-4 text-leaf-700" aria-hidden="true" />
              {t('home.recentTitle')}
            </h2>
            <button
              type="button"
              onClick={() => setActiveTab('history')}
              className="min-h-[40px] px-2 text-xs font-extrabold text-leaf-700 hover:underline"
            >
              {t('home.viewAll')}
            </button>
          </div>

          <div className="space-y-2">
            {recentSessions.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() =>
                  item.status === 'completed'
                    ? openSessionResult(item.id)
                    : setActiveTab('history')
                }
                className="flex min-h-[56px] w-full items-center justify-between gap-2 rounded-xl border border-soil-200 bg-soil-50 px-3 py-2.5 text-left hover:bg-soil-100"
              >
                <div className="min-w-0">
                  <div className="truncate text-sm font-extrabold text-soil-900">
                    {t(`cropPicker.${item.crop}`)} · {item.quantityQuintals}{' '}
                    {t('cropPicker.quintalsUnit')}
                  </div>
                  {item.diagnosis && (
                    <div className="truncate text-xs font-medium text-soil-900/75">
                      {item.diagnosis.diseaseText ??
                        (item.diagnosis.diseaseKey
                          ? t(item.diagnosis.diseaseKey)
                          : '')}
                    </div>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <StatusPill
                    status={
                      item.status === 'analyzing'
                        ? 'queued'
                        : item.status === 'error'
                          ? 'retake_needed'
                          : item.status
                    }
                  />
                  <ArrowRight className="h-4 w-4 text-soil-900/50" aria-hidden="true" />
                </div>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
