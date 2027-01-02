import { Award, Clock, MapPin, Store, Truck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { MandiComparison } from '../../types/mandimind';
import { computeNetProfit } from '../../mocks/scenarios';
import { ListenButton } from '../../components/ListenButton';

interface MarginTableProps {
  comparison: MandiComparison;
}

export function MarginTable({ comparison }: MarginTableProps) {
  const { t, i18n } = useTranslation();
  const locale =
    i18n.language === 'hi' ? 'hi-IN' : i18n.language === 'en' ? 'en-IN' : 'mr-IN';

  const formatINR = (amount: number) =>
    new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 0,
    }).format(amount);

  const topMandi = comparison.rows[0];
  const topNet = topMandi
    ? computeNetProfit(topMandi, comparison.quantityQuintals)
    : 0;
  const topMandiName = topMandi
    ? topMandi.mandiNameText ?? (topMandi.mandiNameKey ? t(topMandi.mandiNameKey) : '')
    : '';
  const topRecDay = topMandi
    ? topMandi.recommendedDayText ??
      (topMandi.recommendedDayKey ? t(topMandi.recommendedDayKey) : '')
    : '';

  const spokenSummary = topMandi
    ? `${t('results.mandiTitle')}. ${topMandiName}: ${t(
        'results.netProfit',
      )} ${formatINR(topNet)}. ${t('results.bestSellDay')}: ${topRecDay}.`
    : t('results.mandiTitle');

  return (
    <section className="card-frosted p-4 sm:p-5 space-y-3.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Store className="h-5 w-5 shrink-0 text-[#E08A3C]" aria-hidden="true" />
            <h2 className="text-base font-extrabold text-white">
              {t('results.mandiTitle')}
            </h2>
          </div>
          <p className="mt-1 text-xs font-semibold text-white/80">
            {t('results.mandiSubtitle', {
              qty: comparison.quantityQuintals,
              crop: t(`cropPicker.${comparison.crop}`),
            })}
          </p>
        </div>
        <ListenButton
          text={spokenSummary}
          compact
          className="border-white/30 bg-white text-[#163F28] hover:bg-[#F7F5EE]"
        />
      </div>

      {/* Sample / 7-day fallback / Live freshness badge */}
      <div>
        {comparison.isSampleData ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border-2 border-sun-600 bg-sun-50 px-3 py-1 text-xs font-extrabold text-sun-700">
            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
            {t('results.sampleMandiBadge')}
          </span>
        ) : comparison.isFallbackData ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-sun-600 bg-sun-50 px-3 py-1 text-xs font-extrabold text-sun-700">
            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
            {t('results.fallbackBadge', { time: comparison.asOfTimestamp })}
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-leaf-600/40 bg-leaf-50 px-3 py-1 text-xs font-extrabold text-leaf-800">
            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
            {t('results.liveBadge')}
          </span>
        )}
      </div>

      {/* Stacked mobile-first cards (clean at 360px without horizontal scroll) */}
      <div className="space-y-2.5">
        {comparison.rows.map((row, index) => {
          const isBest = index === 0;
          const totalTransport =
            (row.transportPerQuintal + row.handlingPerQuintal) *
            comparison.quantityQuintals;
          const netProfit = computeNetProfit(row, comparison.quantityQuintals);

          return (
            <div
              key={row.id}
              className={`rounded-xl border p-3.5 text-[#1C241E] space-y-2 ${
                isBest
                  ? 'border-[#163F28] bg-[#F7F5EE] ring-2 ring-[#E08A3C]'
                  : 'border-white/40 bg-[#F7F5EE]/95'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-base font-extrabold text-soil-900">
                    {row.mandiNameText ?? (row.mandiNameKey ? t(row.mandiNameKey) : '')}
                  </div>
                  <div className="mt-0.5 flex items-center gap-1 text-xs font-semibold text-soil-900/70">
                    <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      {row.distanceKm} {t('results.km')} ·{' '}
                      {row.districtText ?? (row.districtKey ? t(row.districtKey) : '')}
                    </span>
                  </div>
                </div>

                {isBest && (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-leaf-700 px-2.5 py-1 text-xs font-extrabold text-white">
                    <Award className="h-3.5 w-3.5" aria-hidden="true" />
                    {t('results.bestChoice')}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2 rounded-lg bg-white/90 p-2.5 border border-soil-200/80 text-xs">
                <div>
                  <div className="font-semibold text-soil-900/70">
                    {t('results.modalPrice')}
                  </div>
                  <div className="mt-0.5 text-sm font-extrabold text-soil-900">
                    {formatINR(row.modalPricePerQuintal)}{' '}
                    <span className="text-[11px] font-semibold">
                      {t('results.perQuintal')}
                    </span>
                  </div>
                </div>

                <div>
                  <div className="flex items-center gap-1 font-semibold text-soil-900/70">
                    <Truck className="h-3.5 w-3.5" aria-hidden="true" />
                    {t('results.transportCost')}
                  </div>
                  <div className="mt-0.5 text-sm font-extrabold text-soil-900">
                    − {formatINR(totalTransport)}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-0.5">
                <div>
                  <div className="text-xs font-bold text-soil-900/70">
                    {t('results.bestSellDay')}
                  </div>
                  <div className="text-xs font-extrabold text-leaf-800">
                    {row.recommendedDayText ??
                      (row.recommendedDayKey ? t(row.recommendedDayKey) : '')}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-xs font-bold text-soil-900/70">
                    {t('results.netProfit')}
                  </div>
                  <div className="text-lg font-extrabold text-leaf-800">
                    {formatINR(netProfit)}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
