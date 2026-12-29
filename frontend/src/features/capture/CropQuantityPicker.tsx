import { Minus, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { CropType } from '../../types/mandimind';

interface CropQuantityPickerProps {
  crop: CropType;
  quantityQuintals: number;
  onCropChange: (crop: CropType) => void;
  onQuantityChange: (qty: number) => void;
}

const PRESETS = [5, 10, 20, 30];

export function CropQuantityPicker({
  crop,
  quantityQuintals,
  onCropChange,
  onQuantityChange,
}: CropQuantityPickerProps) {
  const { t } = useTranslation();

  return (
    <div className="space-y-4">
      <div>
        <div className="mb-2 text-xs font-bold uppercase tracking-wide text-soil-900/75">
          {t('cropPicker.cropLabel')}
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => onCropChange('tomato')}
            aria-pressed={crop === 'tomato'}
            className={`flex min-h-[56px] items-center justify-center gap-2 rounded-xl border-2 px-3 py-3 text-base font-extrabold transition-colors ${
              crop === 'tomato'
                ? 'border-leaf-700 bg-leaf-700 text-white shadow-sm'
                : 'border-soil-200 bg-soil-50 text-soil-900 hover:bg-soil-100'
            }`}
          >
            <span className="text-xl" aria-hidden="true">
              🍅
            </span>
            <span>{t('cropPicker.tomato')}</span>
          </button>

          <button
            type="button"
            onClick={() => onCropChange('onion')}
            aria-pressed={crop === 'onion'}
            className={`flex min-h-[56px] items-center justify-center gap-2 rounded-xl border-2 px-3 py-3 text-base font-extrabold transition-colors ${
              crop === 'onion'
                ? 'border-leaf-700 bg-leaf-700 text-white shadow-sm'
                : 'border-soil-200 bg-soil-50 text-soil-900 hover:bg-soil-100'
            }`}
          >
            <span className="text-xl" aria-hidden="true">
              🧅
            </span>
            <span>{t('cropPicker.onion')}</span>
          </button>
        </div>
      </div>

      <div>
        <div className="mb-2 text-xs font-bold uppercase tracking-wide text-soil-900/75">
          {t('cropPicker.quantityLabel')}
        </div>
        <div className="flex items-center justify-between gap-3 rounded-xl border-2 border-soil-200 bg-soil-50 p-2">
          <button
            type="button"
            onClick={() => onQuantityChange(quantityQuintals - 1)}
            aria-label={t('cropPicker.decrease')}
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border-2 border-soil-200 bg-white text-soil-900 hover:bg-soil-100 active:scale-95"
          >
            <Minus className="h-6 w-6" aria-hidden="true" />
          </button>

          <div className="text-center">
            <span className="text-2xl font-extrabold text-soil-900">
              {quantityQuintals}
            </span>{' '}
            <span className="text-sm font-bold text-soil-900/80">
              {t('cropPicker.quintalsUnit')}
            </span>
          </div>

          <button
            type="button"
            onClick={() => onQuantityChange(quantityQuintals + 1)}
            aria-label={t('cropPicker.increase')}
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border-2 border-leaf-700 bg-leaf-700 text-white hover:bg-leaf-800 active:scale-95"
          >
            <Plus className="h-6 w-6" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-2 grid grid-cols-4 gap-2">
          {PRESETS.map((preset) => {
            const active = quantityQuintals === preset;
            return (
              <button
                key={preset}
                type="button"
                onClick={() => onQuantityChange(preset)}
                className={`min-h-[44px] rounded-xl border-2 text-sm font-extrabold transition-colors ${
                  active
                    ? 'border-leaf-700 bg-leaf-100 text-leaf-800'
                    : 'border-soil-200 bg-white text-soil-900 hover:bg-soil-50'
                }`}
              >
                {preset}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
