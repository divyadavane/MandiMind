import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Calendar,
  Camera,
  CheckCircle2,
  FastForward,
  HeartPulse,
  Loader2,
  PhoneCall,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { API_BASE_URL } from '../../lib/api';
import { compressAndStripExif } from '../../lib/imageUtils';
import {
  approveRecoveryAction,
  deleteRecoveryCase,
  getRecoveryStatusMeta,
  loadCasePhotoLocally,
  runRecoveryFollowup,
  saveCasePhotoLocally,
  type RecoveryCase,
} from '../../lib/recoveryApi';
import { useAppStore } from '../../store/useAppStore';
import { ListenButton } from '../../components/ListenButton';
import type { Language } from '../../types/mandimind';

interface RecoveryCaseModalProps {
  recoveryCase: RecoveryCase | null;
  initialWarning?: string | null;
  initialPhotoDataUrl?: string;
  onCaseUpdated?: (updated: RecoveryCase) => void;
  onCaseDeleted?: (caseId: string) => void;
  onClose: () => void;
}

export function RecoveryCaseModal({
  recoveryCase,
  initialWarning,
  initialPhotoDataUrl,
  onCaseUpdated,
  onCaseDeleted,
  onClose,
}: RecoveryCaseModalProps) {
  const { t, i18n } = useTranslation();
  const consent = useAppStore((s) => s.consent);
  const useMockMode = useAppStore((s) => s.useMockMode);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [currentCase, setCurrentCase] = useState<RecoveryCase | null>(
    recoveryCase,
  );
  const [warning, setWarning] = useState<string | null>(initialWarning ?? null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [baselinePhoto, setBaselinePhoto] = useState<{
    photoDataUrl: string;
    photoDate: string;
  } | null>(null);
  const [newPhotoDataUrl, setNewPhotoDataUrl] = useState<string | null>(null);

  useEffect(() => {
    setCurrentCase(recoveryCase);
    setWarning(initialWarning ?? null);
    setError(null);
    setNewPhotoDataUrl(null);
  }, [recoveryCase, initialWarning]);

  useEffect(() => {
    if (!currentCase) return;
    let cancelled = false;
    void loadCasePhotoLocally(currentCase.case_id).then((stored) => {
      if (cancelled) return;
      if (stored) {
        setBaselinePhoto(stored);
      } else if (
        initialPhotoDataUrl &&
        !initialPhotoDataUrl.startsWith('data:image/svg+xml')
      ) {
        const entry = {
          photoDataUrl: initialPhotoDataUrl,
          photoDate: currentCase.created_at,
        };
        setBaselinePhoto(entry);
        void saveCasePhotoLocally(
          currentCase.case_id,
          entry.photoDataUrl,
          entry.photoDate,
        );
      } else {
        setBaselinePhoto(null);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [currentCase?.case_id, initialPhotoDataUrl, currentCase?.created_at]);

  if (!currentCase) return null;

  const rawLang = (i18n.language || 'mr').slice(0, 2);
  const activeLang: Language =
    rawLang === 'hi' ? 'hi' : rawLang === 'en' ? 'en' : 'mr';

  const statusMeta = getRecoveryStatusMeta(currentCase.status);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const looksLikeImage =
      file.type.startsWith('image/') ||
      /\.(jpe?g|png|webp|gif|bmp|jfif|heic|heif)$/i.test(file.name);
    if (!looksLikeImage) {
      setError(t('recovery.followupError'));
      return;
    }

    setError(null);
    try {
      const processed = await compressAndStripExif(file, consent.location);
      setNewPhotoDataUrl(processed.dataUrl);
    } catch {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          setNewPhotoDataUrl(reader.result);
        } else {
          setError(t('recovery.followupError'));
        }
      };
      reader.onerror = () => setError(t('recovery.followupError'));
      reader.readAsDataURL(file);
    }
  };

  const handleRunFollowup = async (simulateDaysAhead?: number) => {
    setBusy(true);
    setError(null);
    setWarning(null);
    try {
      const nowIso = new Date().toISOString();
      const resp = await runRecoveryFollowup(
        API_BASE_URL,
        currentCase.case_id,
        {
          language: activeLang,
          photo_consented: consent.photo,
          old_photo_base64: newPhotoDataUrl
            ? baselinePhoto?.photoDataUrl ?? null
            : null,
          new_photo_base64: newPhotoDataUrl ?? null,
          old_date: baselinePhoto?.photoDate ?? currentCase.created_at,
          new_date: nowIso,
          simulate_days_ahead: simulateDaysAhead ?? null,
        },
      );
      setCurrentCase(resp.case);
      setWarning(resp.warning ?? null);
      onCaseUpdated?.(resp.case);

      // Keep the latest real photo on-device as the new baseline for future checks
      if (newPhotoDataUrl) {
        const nextBaseline = {
          photoDataUrl: newPhotoDataUrl,
          photoDate: nowIso,
        };
        setBaselinePhoto(nextBaseline);
        await saveCasePhotoLocally(
          resp.case.case_id,
          nextBaseline.photoDataUrl,
          nextBaseline.photoDate,
        );
        setNewPhotoDataUrl(null);
      }
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : t('recovery.followupError'),
      );
    } finally {
      setBusy(false);
    }
  };

  const handleApproval = async (decision: 'approved' | 'declined') => {
    if (!currentCase.pending_approval) return;
    setBusy(true);
    setError(null);
    try {
      const resp = await approveRecoveryAction(
        API_BASE_URL,
        currentCase.case_id,
        currentCase.pending_approval.approval_id,
        decision,
      );
      setCurrentCase(resp.case);
      onCaseUpdated?.(resp.case);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : t('recovery.approvalError'),
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    setBusy(true);
    setError(null);
    try {
      await deleteRecoveryCase(API_BASE_URL, currentCase.case_id);
      onCaseDeleted?.(currentCase.case_id);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t('recovery.deleteError'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="recovery-case-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-soil-900/60 p-0 sm:items-center sm:p-4"
    >
      <div className="max-h-[92vh] w-full max-w-[440px] overflow-y-auto rounded-t-3xl bg-white p-4 shadow-xl sm:rounded-3xl space-y-4">
        {/* Header */}
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2">
            <HeartPulse
              className="h-5 w-5 shrink-0 text-leaf-700"
              aria-hidden="true"
            />
            <div>
              <h2
                id="recovery-case-title"
                className="text-base font-extrabold text-soil-900"
              >
                {t('recovery.title')}
              </h2>
              <p className="text-xs font-semibold text-soil-900/75">
                {t(`cropPicker.${currentCase.crop}`)} · {currentCase.disease_text}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border-2 border-soil-200 bg-soil-50 text-soil-900 hover:bg-soil-100"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Status & Next Check Date */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-soil-200 bg-soil-50 p-3">
          <span
            className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-extrabold ${statusMeta.badgeClass}`}
          >
            {t(statusMeta.labelKey)}
          </span>
          {currentCase.next_check_date && (
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-soil-900">
              <Calendar className="h-4 w-4 text-leaf-700" aria-hidden="true" />
              {t('recovery.nextCheckLabel')}: {currentCase.next_check_date}
            </span>
          )}
        </div>

        {warning && (
          <div
            role="status"
            className="rounded-xl border-2 border-sun-600 bg-sun-50 p-3 text-xs font-bold text-sun-700"
          >
            {warning}
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-xl border-2 border-red-700 bg-red-50 p-3 text-xs font-bold text-red-900 flex items-start gap-2"
          >
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {/* Current Plan */}
        <section className="rounded-2xl border-2 border-leaf-700/40 bg-leaf-50 p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold text-leaf-800">
              {t('recovery.planTitle')}
            </h3>
            <ListenButton text={currentCase.current_plan} compact />
          </div>
          <p className="text-sm font-semibold leading-relaxed text-soil-900">
            {currentCase.current_plan}
          </p>
        </section>

        {/* Escalation Banner (Kisan Call Centre 1800-180-1551, accurately labelled) */}
        {currentCase.status === 'escalated' && (
          <section className="rounded-2xl border-2 border-red-700 bg-red-50 p-3.5 space-y-2.5">
            <div className="flex items-start gap-2 text-red-900">
              <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <h3 className="text-sm font-extrabold">
                  {t('recovery.escalatedTitle')}
                </h3>
                <p className="mt-0.5 text-xs font-semibold leading-relaxed">
                  {currentCase.escalation_reason || t('recovery.escalatedDesc')}
                </p>
              </div>
            </div>
            <a
              href="tel:18001801551"
              className="touch-target flex w-full items-center justify-center gap-2 rounded-xl bg-red-700 px-4 py-3 text-sm font-extrabold text-white hover:bg-red-800"
            >
              <PhoneCall className="h-4 w-4" aria-hidden="true" />
              <span>{t('recovery.callKccButton')}</span>
            </a>
          </section>
        )}

        {/* Pending Approval for Reminder */}
        {currentCase.pending_approval &&
          currentCase.pending_approval.status === 'pending' && (
            <section className="rounded-2xl border-2 border-sun-600 bg-sun-50 p-3.5 space-y-2.5">
              <div className="text-sm font-extrabold text-sun-700">
                {t('recovery.approvalTitle')}
              </div>
              <p className="text-xs font-semibold text-soil-900">
                {t('recovery.approvalDesc', {
                  date: currentCase.pending_approval.next_check_date,
                })}
              </p>
              <p className="text-[11px] font-semibold text-soil-900/75">
                {t('recovery.inAppReminderNotice')}
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleApproval('approved')}
                  className="touch-target rounded-xl bg-leaf-700 px-3 py-2.5 text-xs font-extrabold text-white hover:bg-leaf-800 disabled:opacity-50"
                >
                  {t('recovery.approveButton')}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleApproval('declined')}
                  className="touch-target rounded-xl border-2 border-soil-300 bg-white px-3 py-2.5 text-xs font-extrabold text-soil-900 hover:bg-soil-50 disabled:opacity-50"
                >
                  {t('recovery.declineButton')}
                </button>
              </div>
            </section>
          )}

        {/* Follow-up Photo Upload (native <label> picker + full uncropped preview) */}
        <section className="rounded-2xl border-2 border-soil-200 bg-white p-3.5 space-y-2.5">
          <h3 className="text-sm font-extrabold text-soil-900">
            {t('recovery.followupTitle')}
          </h3>
          <input
            id="recovery-followup-file-input"
            ref={fileInputRef}
            type="file"
            accept="image/*,.jpg,.jpeg,.png,.webp,.jfif,.heic"
            onChange={handleFileChange}
            disabled={busy}
            className="sr-only"
          />

          {!consent.photo && (
            <div
              role="alert"
              className="rounded-xl border-2 border-sun-600 bg-sun-50 p-2.5 text-xs font-bold text-sun-700"
            >
              {t('home.photoConsentRequired')}
            </div>
          )}

          {baselinePhoto && !newPhotoDataUrl && (
            <div className="rounded-xl border border-soil-200 bg-soil-50 p-2 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-bold text-soil-900/75">
                <span>{t('progress.oldPhotoLabel')}</span>
                <span>
                  {new Date(baselinePhoto.photoDate).toLocaleDateString()}
                </span>
              </div>
              <img
                src={baselinePhoto.photoDataUrl}
                alt={t('progress.oldPhotoLabel')}
                className="max-h-44 w-full rounded-lg bg-white object-contain"
              />
            </div>
          )}

          {newPhotoDataUrl ? (
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-2">
                {baselinePhoto && (
                  <div className="rounded-xl border border-soil-200 bg-soil-50 p-1.5 space-y-1">
                    <div className="text-[10px] font-extrabold uppercase text-soil-900/70">
                      {t('progress.oldPhotoLabel')}
                    </div>
                    <img
                      src={baselinePhoto.photoDataUrl}
                      alt={t('progress.oldPhotoLabel')}
                      className="h-32 w-full rounded-lg bg-white object-contain"
                    />
                  </div>
                )}
                <div
                  className={`rounded-xl border border-leaf-600/40 bg-leaf-50/40 p-1.5 space-y-1 ${
                    baselinePhoto ? '' : 'col-span-2'
                  }`}
                >
                  <div className="text-[10px] font-extrabold uppercase text-leaf-800">
                    {t('progress.newPhotoLabel')}
                  </div>
                  <img
                    src={newPhotoDataUrl}
                    alt={t('progress.newPhotoLabel')}
                    className="h-32 w-full rounded-lg bg-white object-contain"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleRunFollowup()}
                  className="touch-target flex items-center justify-center gap-1.5 rounded-xl bg-leaf-700 px-3 py-2.5 text-xs font-extrabold text-white hover:bg-leaf-800 disabled:opacity-50"
                >
                  {busy ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <HeartPulse className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>{t('recovery.submitFollowup')}</span>
                </button>
                <label
                  htmlFor="recovery-followup-file-input"
                  className={`touch-target flex cursor-pointer items-center justify-center rounded-xl border-2 border-soil-300 bg-soil-50 px-3 py-2.5 text-xs font-extrabold text-soil-900 ${
                    busy ? 'pointer-events-none opacity-50' : ''
                  }`}
                >
                  {t('camera.retake')}
                </label>
              </div>
            </div>
          ) : (
            <label
              htmlFor="recovery-followup-file-input"
              className={`touch-target flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed border-leaf-700 bg-leaf-50 px-4 py-3 text-sm font-extrabold text-leaf-800 hover:bg-leaf-100 ${
                busy || !consent.photo ? 'pointer-events-none opacity-50' : ''
              }`}
            >
              <Camera className="h-5 w-5" aria-hidden="true" />
              <span>{t('recovery.uploadFollowupPhoto')}</span>
            </label>
          )}

          {/* Demo-only "Simulate 3 days later" button (clearly labelled as simulated) */}
          {useMockMode && (
            <button
              type="button"
              disabled={busy}
              onClick={() => handleRunFollowup(3)}
              className="touch-target flex w-full items-center justify-center gap-2 rounded-xl border-2 border-sun-700 bg-sun-50 px-3 py-2.5 text-xs font-extrabold text-sun-700 hover:bg-sun-100 disabled:opacity-50"
            >
              <FastForward className="h-4 w-4" aria-hidden="true" />
              <span>{t('recovery.simulate3DaysButton')}</span>
            </button>
          )}
        </section>

        {/* Activity Timeline */}
        <section className="space-y-2">
          <h3 className="text-sm font-extrabold text-soil-900">
            {t('recovery.timelineTitle')} ({currentCase.action_log.length})
          </h3>
          <ol className="space-y-2">
            {currentCase.action_log.map((entry) => (
              <li
                key={`${entry.step}-${entry.created_at}`}
                className="flex items-start gap-2.5 rounded-xl border border-soil-200 bg-soil-50 p-2.5 text-xs"
              >
                <div className="mt-0.5 shrink-0">
                  {entry.status === 'error' ? (
                    <XCircle className="h-4 w-4 text-red-700" aria-hidden="true" />
                  ) : entry.status === 'blocked' ? (
                    <AlertTriangle className="h-4 w-4 text-sun-600" aria-hidden="true" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4 text-leaf-700" aria-hidden="true" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1 font-extrabold text-soil-900">
                    <span className="font-mono text-[11px]">{entry.tool}</span>
                    <span className="text-[10px] font-semibold text-soil-900/60">
                      #{entry.step}
                    </span>
                  </div>
                  <p className="mt-0.5 font-semibold text-soil-900/90">
                    {entry.reason}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        {/* Delete Case */}
        <button
          type="button"
          disabled={busy}
          onClick={handleDelete}
          className="touch-target flex w-full items-center justify-center gap-2 rounded-xl border-2 border-red-700/60 bg-red-50 px-4 py-2.5 text-xs font-extrabold text-red-900 hover:bg-red-100"
        >
          <Trash2 className="h-4 w-4" aria-hidden="true" />
          <span>{t('recovery.deleteCaseButton')}</span>
        </button>
      </div>
    </div>
  );
}
