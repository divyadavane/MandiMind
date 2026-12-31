import { useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  Loader2,
  PhoneCall,
  RefreshCw,
  TrendingUp,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { API_BASE_URL } from '../../lib/api';
import { compressAndStripExif } from '../../lib/imageUtils';
import {
  compareCropProgress,
  formatProgressDate,
  getProgressStatusMeta,
  isUsableProgressPhoto,
  type ProgressCompareResult,
} from '../../lib/progressCheck';
import { useAppStore } from '../../store/useAppStore';
import { ListenButton } from '../../components/ListenButton';
import type { AnalysisSession, Language } from '../../types/mandimind';

interface ProgressCheckModalProps {
  session: AnalysisSession | null;
  onClose: () => void;
}

export function ProgressCheckModal({
  session,
  onClose,
}: ProgressCheckModalProps) {
  const { t, i18n } = useTranslation();
  const consent = useAppStore((s) => s.consent);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [newPhotoDataUrl, setNewPhotoDataUrl] = useState<string | null>(null);
  const [newPhotoDate, setNewPhotoDate] = useState<string>(() =>
    new Date().toISOString(),
  );
  const [compressing, setCompressing] = useState(false);
  const [comparing, setComparing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [result, setResult] = useState<ProgressCompareResult | null>(null);

  if (!session) return null;

  const rawLang = (i18n.language || 'mr').slice(0, 2);
  const activeLang: Language =
    rawLang === 'hi' ? 'hi' : rawLang === 'en' ? 'en' : 'mr';

  const hasOldPhoto = isUsableProgressPhoto(session.photoDataUrl);
  const oldDateFormatted = formatProgressDate(session.createdAt, activeLang);
  const newDateFormatted = formatProgressDate(newPhotoDate, activeLang);

  const previousDisease =
    session.diagnosis?.translations?.[activeLang]?.diseaseText ??
    session.diagnosis?.diseaseText ??
    (session.diagnosis?.diseaseKey ? t(session.diagnosis.diseaseKey) : undefined);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !file.type.startsWith('image/')) return;
    setErrorMessage(null);
    setResult(null);
    setCompressing(true);
    try {
      const processed = await compressAndStripExif(file, consent.location);
      setNewPhotoDataUrl(processed.dataUrl);
      setNewPhotoDate(new Date().toISOString());
    } catch {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          setNewPhotoDataUrl(reader.result);
          setNewPhotoDate(new Date().toISOString());
        }
      };
      reader.readAsDataURL(file);
    } finally {
      setCompressing(false);
    }
  };

  const handleCompare = async () => {
    setErrorMessage(null);
    if (!consent.photo) {
      setErrorMessage(t('home.photoConsentRequired'));
      return;
    }
    if (!hasOldPhoto || !session.photoDataUrl) {
      setErrorMessage(t('progress.missingOldPhoto'));
      return;
    }
    if (!newPhotoDataUrl || !isUsableProgressPhoto(newPhotoDataUrl)) {
      setErrorMessage(t('progress.missingNewPhoto'));
      return;
    }

    setComparing(true);
    try {
      const token =
        typeof window !== 'undefined'
          ? window.localStorage.getItem('mandimind_jwt') || 'demo-token'
          : 'demo-token';
      const comparison = await compareCropProgress({
        apiBaseUrl: API_BASE_URL,
        crop: session.crop,
        language: activeLang,
        photoConsented: consent.photo,
        oldPhotoBase64: session.photoDataUrl,
        newPhotoBase64: newPhotoDataUrl,
        oldDate: session.createdAt,
        newDate: newPhotoDate,
        previousDisease,
        authHeaders: { Authorization: `Bearer ${token}` },
      });
      setResult(comparison);
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : t('progress.compareError');
      setResult(null);
      setErrorMessage(msg);
    } finally {
      setComparing(false);
    }
  };

  const handleClose = () => {
    setNewPhotoDataUrl(null);
    setErrorMessage(null);
    setResult(null);
    onClose();
  };

  const statusMeta = result ? getProgressStatusMeta(result.status) : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="progress-modal-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-soil-900/60 p-0 sm:items-center sm:p-4"
    >
      <div className="max-h-[92vh] w-full max-w-[440px] overflow-y-auto rounded-t-3xl bg-white p-4 shadow-xl sm:rounded-3xl space-y-4">
        {/* Header */}
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2">
            <TrendingUp
              className="h-5 w-5 shrink-0 text-leaf-700"
              aria-hidden="true"
            />
            <div>
              <h2
                id="progress-modal-title"
                className="text-base font-extrabold text-soil-900"
              >
                {t('progress.modalTitle')}
              </h2>
              <p className="text-xs font-semibold text-soil-900/70">
                {t(`cropPicker.${session.crop}`)} · {t('progress.sameCropHint')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label={t('common.close')}
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border-2 border-soil-200 bg-soil-50 text-soil-900 hover:bg-soil-100"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handleFileChange}
          className="sr-only"
          aria-label={t('progress.uploadNewPhoto')}
        />

        {/* Missing original photo error — never fabricate a comparison */}
        {!hasOldPhoto ? (
          <div
            role="alert"
            className="rounded-xl border-2 border-red-700 bg-red-50 p-3.5 text-sm font-bold text-red-900 space-y-1"
          >
            <div className="flex items-center gap-2">
              <AlertCircle className="h-5 w-5 shrink-0" aria-hidden="true" />
              <span>{t('progress.missingOldPhotoTitle')}</span>
            </div>
            <p className="text-xs font-semibold text-red-900/85">
              {t('progress.missingOldPhoto')}
            </p>
          </div>
        ) : (
          <>
            {/* Side-by-side photos with dates */}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-xl border-2 border-soil-200 bg-soil-50 p-2 space-y-1.5">
                <div className="text-[11px] font-extrabold uppercase tracking-wide text-soil-900/75">
                  {t('progress.oldPhotoLabel')}
                </div>
                <img
                  src={session.photoDataUrl}
                  alt={t('progress.oldPhotoLabel')}
                  className="h-32 w-full rounded-lg border border-soil-200 object-cover"
                />
                <div className="text-xs font-bold text-soil-900">
                  {oldDateFormatted}
                </div>
              </div>

              <div className="rounded-xl border-2 border-leaf-700/40 bg-leaf-50/40 p-2 space-y-1.5">
                <div className="text-[11px] font-extrabold uppercase tracking-wide text-leaf-800">
                  {t('progress.newPhotoLabel')}
                </div>
                {newPhotoDataUrl ? (
                  <>
                    <img
                      src={newPhotoDataUrl}
                      alt={t('progress.newPhotoLabel')}
                      className="h-32 w-full rounded-lg border border-leaf-600/40 object-cover"
                    />
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-bold text-soil-900">
                        {newDateFormatted}
                      </span>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="text-xs font-extrabold text-leaf-800 underline"
                      >
                        {t('camera.retake')}
                      </button>
                    </div>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={compressing}
                    className="flex h-32 w-full flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-leaf-700 bg-white px-2 text-center text-xs font-extrabold text-leaf-800 hover:bg-leaf-50"
                  >
                    <Camera className="h-6 w-6 shrink-0" aria-hidden="true" />
                    <span>
                      {compressing
                        ? t('camera.compressing')
                        : t('progress.uploadNewPhoto')}
                    </span>
                  </button>
                )}
              </div>
            </div>

            {!consent.photo && (
              <div
                role="alert"
                className="rounded-xl border-2 border-sun-600 bg-sun-50 p-3 text-xs font-bold text-sun-700"
              >
                {t('home.photoConsentRequired')}
              </div>
            )}

            {/* Compare CTA */}
            {newPhotoDataUrl && !result && (
              <button
                type="button"
                onClick={handleCompare}
                disabled={comparing || !consent.photo}
                className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-leaf-700 px-4 py-3 text-sm font-extrabold text-white shadow-sm hover:bg-leaf-800 disabled:opacity-60"
              >
                {comparing ? (
                  <>
                    <Loader2
                      className="h-5 w-5 animate-spin"
                      aria-hidden="true"
                    />
                    <span>{t('progress.comparing')}</span>
                  </>
                ) : (
                  <>
                    <TrendingUp className="h-5 w-5" aria-hidden="true" />
                    <span>{t('progress.compareButton')}</span>
                  </>
                )}
              </button>
            )}

            {/* Honest error alert (never a made-up result) */}
            {errorMessage && (
              <div
                role="alert"
                className="rounded-xl border-2 border-red-700 bg-red-50 p-3.5 space-y-2.5"
              >
                <div className="flex items-start gap-2 text-sm font-extrabold text-red-900">
                  <AlertCircle
                    className="mt-0.5 h-5 w-5 shrink-0"
                    aria-hidden="true"
                  />
                  <span>{t('progress.errorTitle')}</span>
                </div>
                <p className="text-xs font-semibold text-red-900/90">
                  {errorMessage}
                </p>
                {newPhotoDataUrl && (
                  <button
                    type="button"
                    onClick={handleCompare}
                    disabled={comparing}
                    className="touch-target flex w-full items-center justify-center gap-2 rounded-xl bg-leaf-700 px-4 py-2.5 text-sm font-extrabold text-white hover:bg-leaf-800"
                  >
                    <RefreshCw className="h-4 w-4" aria-hidden="true" />
                    <span>{t('analysis.retryButton')}</span>
                  </button>
                )}
              </div>
            )}

            {/* Comparison result */}
            {result && statusMeta && (
              <div
                className={`rounded-2xl border-2 p-4 space-y-3 ${statusMeta.borderClass}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`inline-flex items-center rounded-full border px-3 py-1 text-sm font-extrabold ${statusMeta.badgeClass}`}
                  >
                    {t(statusMeta.labelKey)}
                  </span>
                  <ListenButton
                    text={`${t(statusMeta.labelKey)}. ${result.reason}`}
                    compact
                  />
                </div>

                <p className="text-sm font-semibold leading-relaxed text-soil-900">
                  {result.reason}
                </p>

                {result.tooDifferentToCompare && (
                  <div className="rounded-xl border border-sun-600 bg-white p-3 space-y-2">
                    <p className="text-xs font-bold text-sun-700">
                      {result.retakeTip || t('progress.similarPhotoHint')}
                    </p>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="touch-target flex w-full items-center justify-center gap-2 rounded-xl border-2 border-leaf-700 bg-leaf-50 px-4 py-2.5 text-sm font-extrabold text-leaf-800 hover:bg-leaf-100"
                    >
                      <Camera className="h-4 w-4" aria-hidden="true" />
                      <span>{t('progress.takeSimilarPhoto')}</span>
                    </button>
                  </div>
                )}

                {result.adviseKvk && (
                  <div className="rounded-xl border-2 border-red-700/60 bg-white p-3 space-y-2">
                    <p className="text-xs font-extrabold text-red-900">
                      {t('progress.kvkAdvice')}
                    </p>
                    <a
                      href="tel:18001801551"
                      className="touch-target flex w-full items-center justify-center gap-2 rounded-xl bg-red-700 px-4 py-2.5 text-sm font-extrabold text-white hover:bg-red-800"
                    >
                      <PhoneCall className="h-4 w-4" aria-hidden="true" />
                      <span>{t('results.callKvkButton')}</span>
                    </a>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
