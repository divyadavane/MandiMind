import { useState } from 'react';
import { CheckCircle2, Copy, PhoneCall, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { DamageReport } from '../../types/mandimind';

interface ApprovalSheetProps {
  report: DamageReport | null;
  onClose: () => void;
  onSave: (id: string, patch: Partial<DamageReport>) => void;
}

const EVENT_LABEL_KEY: Record<DamageReport['weatherEvent'], string> = {
  hail: 'damage.eventHail',
  cloudburst: 'damage.eventCloudburst',
  flooding: 'damage.eventFlooding',
};

export function ApprovalSheet({ report, onClose, onSave }: ApprovalSheetProps) {
  const { t } = useTranslation();
  const [village, setVillage] = useState(report?.village ?? '');
  const [district, setDistrict] = useState(report?.district ?? '');
  const [landArea, setLandArea] = useState(String(report?.landAreaAcres ?? 2));
  const [notes, setNotes] = useState(report?.voiceNoteSummary ?? '');
  const [saved, setSaved] = useState(report?.status === 'saved_for_farmer');
  const [copied, setCopied] = useState(false);

  if (!report) return null;

  const handleConfirmSave = () => {
    const parsedArea = Number.parseFloat(landArea);
    onSave(report.id, {
      village: village.trim() || report.village,
      district: district.trim() || report.district,
      landAreaAcres: Number.isFinite(parsedArea) && parsedArea > 0 ? parsedArea : report.landAreaAcres,
      voiceNoteSummary: notes.trim() || undefined,
      status: 'saved_for_farmer',
    });
    setSaved(true);
  };

  const handleCopy = async () => {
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
      // Clipboard may be restricted in some browsers; fail silently
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-2 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="approval-sheet-title"
    >
      <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border-2 border-leaf-700 bg-white p-4 shadow-xl space-y-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2
              id="approval-sheet-title"
              className="text-lg font-extrabold text-soil-900"
            >
              {t('approval.title')}
            </h2>
            <p className="mt-0.5 text-xs font-semibold text-soil-900/75">
              {t('approval.subtitle')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('approval.close')}
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-soil-200 bg-soil-50 text-soil-900"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {saved ? (
          <div className="space-y-3">
            <div className="rounded-xl border-2 border-leaf-600 bg-leaf-50 p-3.5 space-y-1">
              <div className="flex items-center gap-2 text-base font-extrabold text-leaf-800">
                <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                <span>{t('approval.savedTitle')}</span>
              </div>
              <p className="text-xs font-semibold leading-relaxed text-soil-900">
                {t('approval.savedDesc')}
              </p>
            </div>

            <a
              href="tel:14447"
              className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-sun-600 px-4 py-3 text-sm font-extrabold text-white hover:bg-sun-700"
            >
              <PhoneCall className="h-5 w-5" aria-hidden="true" />
              <span>{t('damage.callHelpline')}</span>
            </a>

            <button
              type="button"
              onClick={() => void handleCopy()}
              className="touch-target flex w-full items-center justify-center gap-2 rounded-xl border-2 border-leaf-700 bg-leaf-50 px-4 py-3 text-sm font-extrabold text-leaf-800"
            >
              <Copy className="h-4 w-4" aria-hidden="true" />
              <span>{copied ? t('approval.copied') : t('approval.copySummary')}</span>
            </button>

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
              <span className="text-xs font-extrabold text-soil-900">
                {t('approval.editVillage')}
              </span>
              <input
                type="text"
                value={village}
                onChange={(e) => setVillage(e.target.value)}
                className="min-h-[48px] w-full rounded-xl border-2 border-soil-200 px-3 py-2 text-sm font-bold text-soil-900 focus:border-leaf-700 focus:outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-extrabold text-soil-900">
                {t('approval.editDistrict')}
              </span>
              <input
                type="text"
                value={district}
                onChange={(e) => setDistrict(e.target.value)}
                className="min-h-[48px] w-full rounded-xl border-2 border-soil-200 px-3 py-2 text-sm font-bold text-soil-900 focus:border-leaf-700 focus:outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-extrabold text-soil-900">
                {t('approval.editArea')}
              </span>
              <input
                type="number"
                step="0.5"
                min="0.5"
                value={landArea}
                onChange={(e) => setLandArea(e.target.value)}
                className="min-h-[48px] w-full rounded-xl border-2 border-soil-200 px-3 py-2 text-sm font-bold text-soil-900 focus:border-leaf-700 focus:outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-extrabold text-soil-900">
                {t('approval.editNotes')}
              </span>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full rounded-xl border-2 border-soil-200 px-3 py-2 text-sm font-semibold text-soil-900 focus:border-leaf-700 focus:outline-none"
              />
            </label>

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
          </div>
        )}
      </div>
    </div>
  );
}
