import {
  Download,
  ExternalLink,
  FileCheck2,
  FileText,
  Share2,
  ShieldCheck,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { SubsidyPacket } from '../../types/mandimind';
import { ADVICE_PDF_FILENAME } from '../../lib/shareWhatsApp';

interface PdfPreviewCardProps {
  packet: SubsidyPacket;
  downloadHref?: string | null;
  onShareWhatsApp?: () => void;
  onOpenApproval?: () => void;
}

export function PdfPreviewCard({
  packet,
  downloadHref,
  onShareWhatsApp,
  onOpenApproval,
}: PdfPreviewCardProps) {
  const { t } = useTranslation();
  const isDamage = packet.documentType === 'weather_damage';
  const heading = isDamage ? t('pdf.damageTitle') : t('pdf.adviceTitle');
  const effectiveDownloadUrl = downloadHref || packet.pdfUrl;

  return (
    <section className="card-sunlight p-4 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <FileText className="h-5 w-5 shrink-0 text-leaf-700" aria-hidden="true" />
          <div>
            <h2 className="text-base font-extrabold text-soil-900">
              {heading}
            </h2>
            <p className="text-xs font-semibold text-soil-900/75">
              {packet.schemeName}
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full bg-leaf-50 px-2.5 py-1 text-xs font-extrabold text-leaf-800 border border-leaf-600/40">
          <FileCheck2 className="h-3.5 w-3.5" aria-hidden="true" />
          {packet.status}
        </span>
      </div>

      <div className="overflow-hidden rounded-xl border-2 border-soil-200 bg-soil-50">
        <iframe
          key={packet.pdfUrl}
          src={`${packet.pdfUrl}#view=FitH`}
          title={heading}
          className="h-64 w-full bg-white"
        />
      </div>

      <div className="flex items-center gap-2 rounded-xl bg-soil-50 px-3 py-2 text-[11px] font-mono text-soil-900/80 border border-soil-200">
        <ShieldCheck className="h-4 w-4 shrink-0 text-leaf-700" aria-hidden="true" />
        <span className="truncate">SHA-256: {packet.pdfSha256}</span>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <a
          href={packet.pdfUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="touch-target flex items-center justify-center gap-2 rounded-xl border-2 border-leaf-700 bg-white px-4 py-2.5 text-sm font-extrabold text-leaf-800 hover:bg-leaf-50"
        >
          <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{t('pdf.openFull')}</span>
        </a>

        {onShareWhatsApp && !isDamage && (
          <button
            type="button"
            onClick={onShareWhatsApp}
            className="touch-target flex items-center justify-center gap-2 rounded-xl bg-leaf-700 px-4 py-2.5 text-sm font-extrabold text-white hover:bg-leaf-800"
          >
            <Share2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t('share.whatsappButton')}</span>
          </button>
        )}

        <a
          href={effectiveDownloadUrl}
          download={ADVICE_PDF_FILENAME}
          className="touch-target flex items-center justify-center gap-2 rounded-xl border-2 border-soil-200 bg-soil-50 px-4 py-2.5 text-sm font-extrabold text-soil-900 hover:bg-soil-100"
        >
          <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{t('pdf.downloadPdf')}</span>
        </a>

        {onOpenApproval && packet.status === 'pending' && (
          <button
            type="button"
            onClick={onOpenApproval}
            className="touch-target flex items-center justify-center gap-2 rounded-xl bg-leaf-700 px-4 py-2.5 text-sm font-extrabold text-white hover:bg-leaf-800"
          >
            <span>{t('approval.reviewPacket')}</span>
          </button>
        )}
      </div>
    </section>
  );
}
