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
    <section className="card-frosted p-4 sm:p-5 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <FileText className="h-5 w-5 shrink-0 text-[#E08A3C]" aria-hidden="true" />
          <div>
            <h2 className="text-base font-extrabold text-white">
              {heading}
            </h2>
            <p className="text-xs font-semibold text-white/75">
              {packet.schemeName}
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full border border-white/25 bg-[#163F28] px-2.5 py-1 text-xs font-extrabold text-white">
          <FileCheck2 className="h-3.5 w-3.5" aria-hidden="true" />
          {packet.status}
        </span>
      </div>

      <div className="overflow-hidden rounded-xl border border-white/30 bg-white">
        <iframe
          key={packet.pdfUrl}
          src={`${packet.pdfUrl}#view=FitH`}
          title={heading}
          className="h-64 w-full bg-white"
        />
      </div>

      <div className="flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-[11px] font-mono text-white/90">
        <ShieldCheck className="h-4 w-4 shrink-0 text-[#F6D399]" aria-hidden="true" />
        <span className="truncate">SHA-256: {packet.pdfSha256}</span>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <a
          href={packet.pdfUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="touch-target flex items-center justify-center gap-2 rounded-xl border border-white/30 bg-[#F7F5EE] px-4 py-2.5 text-sm font-extrabold text-[#163F28] hover:bg-white"
        >
          <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{t('pdf.openFull')}</span>
        </a>

        {onShareWhatsApp && !isDamage && (
          <button
            type="button"
            onClick={onShareWhatsApp}
            className="touch-target flex items-center justify-center gap-2 rounded-xl border border-white/25 bg-[#163F28] px-4 py-2.5 text-sm font-extrabold text-white hover:bg-[#0F2D1C]"
          >
            <Share2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t('share.whatsappButton')}</span>
          </button>
        )}

        <a
          href={effectiveDownloadUrl}
          download={ADVICE_PDF_FILENAME}
          className="touch-target flex items-center justify-center gap-2 rounded-xl border border-white/25 bg-white/15 px-4 py-2.5 text-sm font-extrabold text-white hover:bg-white/25"
        >
          <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{t('pdf.downloadPdf')}</span>
        </a>

        {onOpenApproval && packet.status === 'pending' && (
          <button
            type="button"
            onClick={onOpenApproval}
            className="touch-target flex items-center justify-center gap-2 rounded-xl border border-white/25 bg-[#C86D2D] px-4 py-2.5 text-sm font-extrabold text-white hover:bg-[#9E4F1B]"
          >
            <span>{t('approval.reviewPacket')}</span>
          </button>
        )}
      </div>
    </section>
  );
}
