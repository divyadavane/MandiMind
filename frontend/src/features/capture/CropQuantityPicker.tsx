import { Check, Minus, Plus, TrendingUp } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ONION_MANDI_ROWS, TOMATO_MANDI_ROWS } from '../../mocks/scenarios';
import type { CropType } from '../../types/mandimind';

interface CropQuantityPickerProps {
  crop: CropType;
  quantityQuintals: number;
  onCropChange: (crop: CropType) => void;
  onQuantityChange: (qty: number) => void;
}

const PRESETS = [5, 10, 20, 30];

const CROP_MICRO_RATES: Record<
  CropType,
  { pricePerQtl: number; trendPct: number; image: string; labelKey: string }
> = {
  tomato: {
    pricePerQtl: TOMATO_MANDI_ROWS[0]?.modalPricePerQuintal ?? 2150,
    trendPct: 3,
    image: '/images/crop-tomato.jpg',
    labelKey: 'cropPicker.tomato',
  },
  onion: {
    pricePerQtl: ONION_MANDI_ROWS[0]?.modalPricePerQuintal ?? 2420,
    trendPct: 4,
    image: '/images/crop-onion.jpg',
    labelKey: 'cropPicker.onion',
  },
};

export function CropQuantityPicker({
  crop,
  quantityQuintals,
  onCropChange,
  onQuantityChange,
}: CropQuantityPickerProps) {
  const { t, i18n } = useTranslation();
  const locale =
    i18n.language === 'hi' ? 'hi-IN' : i18n.language === 'en' ? 'en-IN' : 'mr-IN';

  const formatINR = (val: number) =>
    new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 0,
    }).format(val);

  const selectedRate = CROP_MICRO_RATES[crop].pricePerQtl;
  const estGross = selectedRate * quantityQuintals;

  return (
    <div className="space-y-5">
      <div>
        <div className="mb-2.5 text-xs font-bold uppercase tracking-wider text-white/80">
          {t('cropPicker.cropLabel')}
        </div>
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          {(['tomato', 'onion'] as CropType[]).map((id) => {
            const meta = CROP_MICRO_RATES[id];
            const active = crop === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onCropChange(id)}
                aria-pressed={active}
                className={`group relative flex min-h-[108px] items-end justify-between overflow-hidden rounded-2xl border text-left transition-all ${
                  active
                    ? 'border-white ring-2 ring-[#E08A3C] shadow-md'
                    : 'border-white/30 opacity-90 hover:border-white/60 hover:opacity-100'
                }`}
              >
                <img
                  src={meta.image}
                  alt=""
                  aria-hidden="true"
                  className="absolute inset-0 h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                />
                <span
                  aria-hidden="true"
                  className="absolute inset-0"
                  style={{
                    background: active
                      ? 'linear-gradient(180deg, rgba(16,38,24,0.18) 0%, rgba(16,38,24,0.85) 100%)'
                      : 'linear-gradient(180deg, rgba(16,38,24,0.34) 0%, rgba(16,38,24,0.90) 100%)',
                  }}
                />
                <div className="relative z-10 w-full px-4 py-3 flex items-end justify-between gap-2">
                  <div>
                    <div className="text-lg font-extrabold tracking-tight text-white drop-shadow-sm">
                      {t(meta.labelKey)}
                    </div>
                    <div className="mt-0.5 inline-flex items-center gap-1 rounded-md bg-black/35 px-2 py-0.5 text-[11px] font-bold text-white/95 tabular-nums">
                      <span>
                        {formatINR(meta.pricePerQtl)}
                        {t('cropPicker.perQtl')}
                      </span>
                      <span className="text-emerald-300 inline-flex items-center gap-0.5">
                        · <TrendingUp className="h-3 w-3" aria-hidden="true" />
                        {meta.trendPct}%
                      </span>
                    </div>
                  </div>
                </div>
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute right-3 top-3 z-10 flex h-6 w-6 items-center justify-center rounded-full border border-white/80 bg-[#163F28] text-white shadow"
                  >
                    <Check className="h-3.5 w-3.5" strokeWidth={3} />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <div className="mb-2.5 text-xs font-bold uppercase tracking-wider text-white/80">
          {t('cropPicker.quantityLabel')}
        </div>
        <div className="flex items-center justify-between gap-3 rounded-full border border-white/40 bg-[#F7F5EE] p-2 text-[#1C241E] shadow-sm">
          <button
            type="button"
            onClick={() => onQuantityChange(quantityQuintals - 1)}
            aria-label={t('cropPicker.decrease')}
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-soil-200 bg-white text-[#1C241E] shadow-sm transition-colors hover:bg-soil-100 active:scale-95"
          >
            <Minus className="h-5 w-5" aria-hidden="true" />
          </button>

          <div className="flex items-baseline justify-center gap-2 text-center">
            <span className="text-3xl font-extrabold tracking-tight text-[#1C241E] tabular-nums">
              {quantityQuintals}
            </span>
            <span className="text-sm font-bold text-[#536055]">
              {t('cropPicker.quintalsUnit')}
            </span>
          </div>

          <button
            type="button"
            onClick={() => onQuantityChange(quantityQuintals + 1)}
            aria-label={t('cropPicker.increase')}
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#163F28] text-white shadow-sm transition-colors hover:bg-[#0F2D1C] active:scale-95"
          >
            <Plus className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-3 grid w-full grid-cols-4 gap-2.5">
          {PRESETS.map((preset) => {
            const active = quantityQuintals === preset;
            return (
              <button
                key={preset}
                type="button"
                onClick={() => onQuantityChange(preset)}
                className={`min-h-[44px] w-full rounded-xl border text-sm font-bold tabular-nums transition-colors ${
                  active
                    ? 'border-white/60 bg-[#163F28] text-white shadow-sm'
                    : 'border-white/25 bg-white/10 text-white hover:bg-white/20'
                }`}
              >
                {preset}
              </button>
            );
          })}
        </div>

        <div className="mt-3 flex items-center justify-between rounded-xl border border-white/15 bg-black/20 px-3.5 py-2 text-xs">
          <span className="font-semibold text-white/80">
            {t('cropPicker.estGrossLabel')}
          </span>
          <span className="font-extrabold text-[#F6D399] tabular-nums">
            {formatINR(estGross)}
          </span>
        </div>
      </div>
    </div>
  );
}
