import { useEffect, useState } from 'react';
import type { TFunction } from 'i18next';
import type { AnalysisSession, SubsidyPacket } from '../types/mandimind';
import { computeNetProfit } from '../mocks/scenarios';

export const ADVICE_PDF_FILENAME = 'MandiMind-Crop-Advice.pdf';

/**
 * Pre-fetches ONLY the current session's crop advice PDF into a browser File
 * BEFORE the user taps Share, so navigator.share({ files }) runs synchronously
 * inside the click gesture without being blocked by the browser.
 */
export function usePreparedAdvicePdf(packet?: SubsidyPacket | null): {
  pdfFile: File | null;
  pdfBlobUrl: string | null;
  isPreparing: boolean;
} {
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null);
  const [isPreparing, setIsPreparing] = useState(false);

  // Share ONLY the current session's crop advice PDF (never weather damage reports)
  const isAdvicePdf =
    Boolean(packet?.pdfUrl) && packet?.documentType !== 'weather_damage';
  const targetUrl = isAdvicePdf ? packet?.pdfUrl ?? null : null;

  useEffect(() => {
    setPdfFile(null);
    let activeBlobUrl: string | null = null;
    let cancelled = false;

    if (!targetUrl) {
      setPdfBlobUrl(null);
      setIsPreparing(false);
      return;
    }

    const controller = new AbortController();
    setIsPreparing(true);

    void fetch(targetUrl, { signal: controller.signal })
      .then((res) => (res.ok ? res.blob() : null))
      .then((blob) => {
        if (cancelled || !blob || blob.size === 0) return;
        const pdfBlob =
          blob.type === 'application/pdf'
            ? blob
            : new Blob([blob], { type: 'application/pdf' });
        const file = new File([pdfBlob], ADVICE_PDF_FILENAME, {
          type: 'application/pdf',
        });
        activeBlobUrl = URL.createObjectURL(pdfBlob);
        setPdfFile(file);
        setPdfBlobUrl(activeBlobUrl);
      })
      .catch(() => {
        // Ignore network/abort errors — wa.me text-only fallback still works
      })
      .finally(() => {
        if (!cancelled) setIsPreparing(false);
      });

    return () => {
      cancelled = true;
      controller.abort();
      if (activeBlobUrl) {
        URL.revokeObjectURL(activeBlobUrl);
      }
    };
  }, [targetUrl]);

  return { pdfFile, pdfBlobUrl, isPreparing };
}

/**
 * Builds a concise WhatsApp summary in the active language (mr / hi / en).
 * Never includes session IDs or auto-sends. Clearly labels sample prices.
 */
export function buildWhatsAppSummaryText(
  session: AnalysisSession,
  t: TFunction,
  language: string,
): string {
  const locale =
    language.startsWith('hi')
      ? 'hi-IN'
      : language.startsWith('en')
        ? 'en-IN'
        : 'mr-IN';

  const formatINR = (amount: number) =>
    new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 0,
    }).format(amount);

  const checkDate = new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(session.createdAt));

  const cropLabel = t(`cropPicker.${session.crop}`);

  const activeLang: 'mr' | 'hi' | 'en' = language.startsWith('hi')
    ? 'hi'
    : language.startsWith('en')
      ? 'en'
      : 'mr';

  const diag = session.diagnosis;
  const localizedDiag = diag?.translations?.[activeLang];
  const rawDiseaseLabel = diag
    ? localizedDiag?.diseaseText ??
      diag.diseaseText ??
      (diag.diseaseKey ? t(diag.diseaseKey) : '')
    : '';
  // Never include confidence percentages in the shared WhatsApp message
  const diseaseLabel = rawDiseaseLabel
    .replace(/\s*\(\s*\d+\s*%\s*\)/g, '')
    .replace(/\s*with\s+\d+\s*%?\s*(?:percent\s+)?confidence\.?/gi, '')
    .trim();

  const firstSafeStep = diag
    ? localizedDiag?.careStepsText?.[0] ??
      diag.careStepsText?.[0] ??
      (diag.careStepKeys?.[0] ? t(diag.careStepKeys[0]) : '')
    : '';

  const comp = session.mandiComparison;
  const topRow = comp?.rows[0];
  const bestMandiName = topRow
    ? topRow.mandiNameText ?? (topRow.mandiNameKey ? t(topRow.mandiNameKey) : '')
    : '';
  const bestNetProfit =
    topRow && comp ? computeNetProfit(topRow, comp.quantityQuintals) : 0;

  const isSamplePrices = Boolean(comp?.isSampleData || !session.isLive);

  const lines: string[] = [
    `*${t('app.name')}* (${checkDate})`,
    `${t('share.cropLabel')}: ${cropLabel} (${session.quantityQuintals} ${t('cropPicker.quintalsUnit')})`,
  ];

  if (diseaseLabel) {
    lines.push(`${t('share.diseaseLabel')}: ${diseaseLabel}`);
  }
  if (firstSafeStep) {
    lines.push(`${t('share.safeStepLabel')}: ${firstSafeStep}`);
  }
  if (bestMandiName) {
    const sampleTag = isSamplePrices ? ` (${t('share.samplePriceTag')})` : '';
    lines.push(`${t('share.bestMandiLabel')}: ${bestMandiName}${sampleTag}`);
    lines.push(`${t('share.netProfitLabel')}: ${formatINR(bestNetProfit)}`);
  }

  return lines.join('\n');
}

export type ShareOutcome = 'shared_native' | 'opened_whatsapp' | 'cancelled';

/**
 * Triggers sharing synchronously inside a user click gesture.
 * Uses Web Share API with the pre-fetched advice PDF file where supported;
 * otherwise opens a wa.me link (text only) so the farmer picks the recipient.
 */
export async function shareSummaryOnWhatsApp(
  text: string,
  preparedPdfFile?: File | null,
): Promise<ShareOutcome> {
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;

  if (nav && typeof nav.share === 'function') {
    const canShareFile =
      Boolean(preparedPdfFile) &&
      typeof nav.canShare === 'function' &&
      nav.canShare({ files: [preparedPdfFile!] });

    if (canShareFile && preparedPdfFile) {
      try {
        await nav.share({
          files: [preparedPdfFile],
          text,
        });
        return 'shared_native';
      } catch (err: unknown) {
        if (err instanceof Error && err.name === 'AbortError') {
          return 'cancelled';
        }
        // Fall through to wa.me text link if native file share fails
      }
    }
  }

  const waUrl = `https://wa.me/?text=${encodeURIComponent(text)}`;
  window.open(waUrl, '_blank', 'noopener,noreferrer');
  return 'opened_whatsapp';
}
