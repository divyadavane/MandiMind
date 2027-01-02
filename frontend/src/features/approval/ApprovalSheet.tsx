import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Copy,
  PhoneCall,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { submitApprovalDecision } from '../../lib/api';
import type { DamageReport, SubsidyPacket } from '../../types/mandimind';

interface ApprovalSheetProps {
  report: DamageReport | null;
  subsidyPacket?: SubsidyPacket | null;
  onClose: () => void;
  onSave: (id: string, patch: Partial<DamageReport>) => void;
  onSubsidyDecision?: (
    status: SubsidyPacket['status'],
    editedFields?: Record<string, unknown>,
  ) => void;
}

const EVENT_LABEL_KEY: Record<DamageReport['weatherEvent'], string> = {
  hail: 'damage.eventHail',
  cloudburst: 'damage.eventCloudburst',
  flooding: 'damage.eventFlooding',
};

function formatCountdown(msLeft: number): string {
  const totalSec = Math.max(0, Math.floor(msLeft / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function ApprovalSheet({
  report,
  subsidyPacket,
  onClose,
  onSave,
  onSubsidyDecision,
}: ApprovalSheetProps) {
  const { t } = useTranslation();
  const [village, setVillage] = useState(
    report?.village ?? String(subsidyPacket?.fields?.village ?? ''),
  );
  const [district, setDistrict] = useState(
    report?.district ?? String(subsidyPacket?.fields?.district ?? ''),
  );
  const [landArea, setLandArea] = useState(
    String(report?.landAreaAcres ?? subsidyPacket?.fields?.land_area_acres ?? 2),
  );
  const [notes, setNotes] = useState(report?.voiceNoteSummary ?? '');
  const [saved, setSaved] = useState(report?.status === 'saved_for_farmer');
  const [decisionStatus, setDecisionStatus] = useState<SubsidyPacket['status'] | null>(
    subsidyPacket?.status && subsidyPacket.status !== 'pending'
      ? subsidyPacket.status
      : null,
  );
  const [copied, setCopied] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [msRemaining, setMsRemaining] = useState<number>(() => {
    if (!subsidyPacket?.expiresAt) return 15 * 60 * 1000;
    return Math.max(0, new Date(subsidyPacket.expiresAt).getTime() - Date.now());
  });

  useEffect(() => {
    if (!subsidyPacket?.expiresAt) return;
    const timer = window.setInterval(() => {
      setMsRemaining(
        Math.max(0, new Date(subsidyPacket.expiresAt).getTime() - Date.now()),
      );
    }, 1000);
    return () => window.clearInterval(timer);
  }, [subsidyPacket?.expiresAt]);

  if (!report && !subsidyPacket) return null;

  const isExpired = Boolean(subsidyPacket && msRemaining <= 0);

  const handleConfirmSave = () => {
    if (!report) return;
    const parsedArea = Number.parseFloat(landArea);
    onSave(report.id, {
      village: village.trim() || report.village,
      district: district.trim() || report.district,
      landAreaAcres:
        Number.isFinite(parsedArea) && parsedArea > 0
          ? parsedArea
          : report.landAreaAcres,
      voiceNoteSummary: notes.trim() || undefined,
      status: 'saved_for_farmer',
    });
    setSaved(true);
  };

  const handleSubsidyAction = async (action: 'approve' | 'edit' | 'reject') => {
    if (!subsidyPacket || submitting || isExpired) return;
    setSubmitting(true);
    setSubmitError(null);
    const idempotencyKey =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `idem-${Date.now()}-${Math.random().toString(36).slice(2)}`;

    const editedFields =
      action === 'edit'
        ? {
            village: village.trim(),
            district: district.trim(),
            land_area_acres: Number.parseFloat(landArea) || 2,
            notes: notes.trim() || undefined,
          }
        : undefined;

    try {
      const resp = await submitApprovalDecision({
        approvalId: subsidyPacket.approvalId,
        action,
        pdfSha256: subsidyPacket.pdfSha256,
        idempotencyKey,
        editedFields,
        reason: action === 'reject' ? notes.trim() || 'Farmer rejected packet' : undefined,
      });
      onSubsidyDecision?.(resp.status, editedFields);
      setDecisionStatus(resp.status);
      setSaved(true);
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Approval submission failed',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopy = async () => {
    if (!report) return;
    const summary = [
      `${t('damage.cardTitle')} (${report.referenceHash})`,
      `${t('damage.fieldEvent')}: ${t(EVENT_LABEL_KEY[report.weatherEvent])}`,
      `${t('damage.fieldCrop')}: ${t(`cropPicker.${report.crop}`)} (${report.quantityQuintals} ${t('cropPicker.quintalsUnit')})`,
      `${t('damage.fieldVillage')}: ${village}, ${district}`,
      `${t('damage.fieldArea')}: ${landArea}`,
      `${t('damage.fieldDate')}: ${report.incidentDate}`,
      notes ? `${t('approval.editNotes')}: ${notes}` : '',
      t('damage.openInsuranceAppHint'),
    ]
      .filter(Boolean)
      .join('\n');

    try {
      await navigator.clipboard.writeText(summary);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard may be restricted in some browsers
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 p-2 backdrop-blur-sm sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="approval-sheet-title"
    >
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-white/25 bg-[#2B3A2E]/95 p-5 sm:p-6 text-white shadow-2xl backdrop-blur-md space-y-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2
              id="approval-sheet-title"
              className="text-lg font-extrabold text-white"
            >
              {t('approval.title')}
            </h2>
            <p className="mt-0.5 text-xs font-semibold text-white/80">
              {subsidyPacket ? subsidyPacket.schemeName : t('approval.subtitle')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('approval.close')}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/20 bg-white/10 text-white hover:bg-white/20"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {subsidyPacket && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-[#E08A3C]/50 bg-[#4A2E14]/90 px-3 py-2 text-xs font-extrabold text-[#FDECC2]">
            <span className="inline-flex items-center gap-1.5">
              <Clock className="h-4 w-4" aria-hidden="true" />
              {isExpired
                ? t('approval.expiredLabel')
                : t('approval.countdownLabel', {
                    time: formatCountdown(msRemaining),
                  })}
            </span>
            <span className="inline-flex items-center gap-1 font-mono text-[10px]">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              {subsidyPacket.pdfSha256.slice(0, 12)}…
            </span>
          </div>
        )}

        {submitError && (
          <div
            role="alert"
            className="rounded-xl border border-red-300 bg-red-50 p-3 text-xs font-bold text-red-900"
          >
            {submitError}
          </div>
        )}

        {saved ? (
          <div className="space-y-3">
            {decisionStatus === 'rejected' ? (
              <div className="rounded-xl border-2 border-red-700/60 bg-red-50 p-3.5 space-y-1">
                <div className="flex items-center gap-2 text-base font-extrabold text-red-900">
                  <XCircle className="h-5 w-5" aria-hidden="true" />
                  <span>{t('approval.rejectedTitle', { defaultValue: 'Packet rejected' })}</span>
                </div>
                <p className="text-xs font-semibold leading-relaxed text-soil-900">
                  {t('approval.rejectedDesc', {
                    defaultValue: 'Your rejection was logged. Nothing was submitted.',
                  })}
                </p>
              </div>
            ) : (
              <div className="rounded-xl border-2 border-leaf-600 bg-leaf-50 p-3.5 space-y-1">
                <div className="flex items-center gap-2 text-base font-extrabold text-leaf-800">
                  <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                  <span>{t('approval.savedTitle')}</span>
                </div>
                <p className="text-xs font-semibold leading-relaxed text-soil-900">
                  {t('approval.savedDesc')}
                </p>
              </div>
            )}

            <a
              href="tel:14447"
              className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-sun-600 px-4 py-3 text-sm font-extrabold text-white hover:bg-sun-700"
            >
              <PhoneCall className="h-5 w-5" aria-hidden="true" />
              <span>{t('damage.callHelpline')}</span>
            </a>

            {report && (
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="touch-target flex w-full items-center justify-center gap-2 rounded-xl border-2 border-leaf-700 bg-leaf-50 px-4 py-3 text-sm font-extrabold text-leaf-800"
              >
                <Copy className="h-4 w-4" aria-hidden="true" />
                <span>
                  {copied ? t('approval.copied') : t('approval.copySummary')}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="touch-target w-full rounded-xl border-2 border-soil-200 bg-white px-4 py-3 text-sm font-extrabold text-soil-900"
            >
              {t('approval.close')}
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            <label className="block space-y-1">
              <span className="text-xs font-extrabold text-white/90">
                {t('approval.editVillage')}
              </span>
              <input
                type="text"
                value={village}
                onChange={(e) => setVillage(e.target.value)}
                className="min-h-[48px] w-full rounded-xl border border-white/40 bg-[#F7F5EE] px-3 py-2 text-sm font-bold text-[#1C241E] focus:border-white focus:outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-extrabold text-white/90">
                {t('approval.editDistrict')}
              </span>
              <input
                type="text"
                value={district}
                onChange={(e) => setDistrict(e.target.value)}
                className="min-h-[48px] w-full rounded-xl border border-white/40 bg-[#F7F5EE] px-3 py-2 text-sm font-bold text-[#1C241E] focus:border-white focus:outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-extrabold text-white/90">
                {t('approval.editArea')}
              </span>
              <input
                type="number"
                step="0.5"
                min="0.5"
                value={landArea}
                onChange={(e) => setLandArea(e.target.value)}
                className="min-h-[48px] w-full rounded-xl border border-white/40 bg-[#F7F5EE] px-3 py-2 text-sm font-bold text-[#1C241E] focus:border-white focus:outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-extrabold text-white/90">
                {t('approval.editNotes')}
              </span>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full rounded-xl border border-white/40 bg-[#F7F5EE] px-3 py-2 text-sm font-semibold text-[#1C241E] focus:border-white focus:outline-none"
              />
            </label>

            {subsidyPacket ? (
              <div className="grid grid-cols-1 gap-2 pt-1">
                <button
                  type="button"
                  disabled={submitting || isExpired}
                  onClick={() => void handleSubsidyAction('approve')}
                  className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-leaf-700 px-4 py-3 text-sm font-extrabold text-white hover:bg-leaf-800 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                  <span>{t('approval.approvePacket')}</span>
                </button>
                <button
                  type="button"
                  disabled={submitting || isExpired}
                  onClick={() => void handleSubsidyAction('edit')}
                  className="touch-target flex w-full items-center justify-center gap-2 rounded-xl border-2 border-leaf-700 bg-leaf-50 px-4 py-3 text-sm font-extrabold text-leaf-800 disabled:opacity-50"
                >
                  <span>{t('approval.editAndApprove')}</span>
                </button>
                <button
                  type="button"
                  disabled={submitting || isExpired}
                  onClick={() => void handleSubsidyAction('reject')}
                  className="touch-target flex w-full items-center justify-center gap-2 rounded-xl border-2 border-red-700/50 bg-red-50 px-4 py-3 text-sm font-extrabold text-red-900 disabled:opacity-50"
                >
                  <XCircle className="h-4 w-4" aria-hidden="true" />
                  <span>{t('approval.rejectPacket')}</span>
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleConfirmSave}
                  className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-leaf-700 px-4 py-3 text-sm font-extrabold text-white hover:bg-leaf-800"
                >
                  <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                  <span>{t('approval.approveSave')}</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="touch-target w-full rounded-xl border-2 border-soil-200 bg-white px-4 py-3 text-sm font-extrabold text-soil-900"
                >
                  {t('approval.cancelButton')}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
