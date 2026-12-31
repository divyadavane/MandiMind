import { useRef, useState } from 'react';
import { Camera, CheckCircle2, Image as ImageIcon, RefreshCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  SAMPLE_BLURRY_PHOTO_SVG,
  SAMPLE_ONION_LEAF_SVG,
  SAMPLE_TOMATO_LEAF_SVG,
} from '../../mocks/sampleLeaf';
import { compressAndStripExif } from '../../lib/imageUtils';
import { useAppStore } from '../../store/useAppStore';
import type { CropType, DemoScenarioId } from '../../types/mandimind';

interface CameraCaptureProps {
  crop: CropType;
  scenarioId: DemoScenarioId;
  photoDataUrl: string | null;
  onPhotoChange: (dataUrl: string | null, file?: File | null) => void;
}

export function CameraCapture({
  crop,
  scenarioId,
  photoDataUrl,
  onPhotoChange,
}: CameraCaptureProps) {
  const { t } = useTranslation();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const locationConsented = useAppStore((s) => s.consent.location);
  // Sample pictures are for Mock/demo mode only — never for a real (Live) check
  const useMockMode = useAppStore((s) => s.useMockMode);
  const [compressing, setCompressing] = useState(false);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCompressing(true);
    try {
      const processed = await compressAndStripExif(file, locationConsented);
      onPhotoChange(processed.dataUrl, processed.file);
    } catch {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          onPhotoChange(reader.result, file);
        }
      };
      reader.readAsDataURL(file);
    } finally {
      setCompressing(false);
    }
  };

  const handleUseSample = () => {
    if (scenarioId === 'blurry_photo') {
      onPhotoChange(SAMPLE_BLURRY_PHOTO_SVG, null);
    } else if (crop === 'onion') {
      onPhotoChange(SAMPLE_ONION_LEAF_SVG, null);
    } else {
      onPhotoChange(SAMPLE_TOMATO_LEAF_SVG, null);
    }
  };

  return (
    <div className="space-y-3">
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleFileChange}
        className="sr-only"
        aria-label={t('camera.takePhoto')}
      />

      {photoDataUrl ? (
        <div className="space-y-2.5">
          <div className="relative overflow-hidden rounded-xl border-2 border-leaf-600 bg-soil-100">
            <img
              src={photoDataUrl}
              alt={t('camera.photoReady')}
              className="h-44 w-full object-cover"
            />
            <span className="absolute left-2.5 top-2.5 inline-flex items-center gap-1 rounded-full bg-leaf-700 px-3 py-1 text-xs font-bold text-white shadow">
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              {t('camera.photoReady')}
            </span>
          </div>
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="touch-target flex w-full items-center justify-center gap-2 rounded-xl border-2 border-soil-200 bg-white px-4 py-2.5 text-sm font-bold text-soil-900 hover:bg-soil-50"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            {t('camera.retake')}
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="flex min-h-[56px] items-center justify-center gap-2.5 rounded-xl border-2 border-leaf-700 bg-leaf-700 px-4 py-3 text-base font-extrabold text-white shadow-sm hover:bg-leaf-800"
          >
            <Camera className="h-6 w-6 shrink-0" aria-hidden="true" />
            <span>{t('camera.takePhoto')}</span>
          </button>

          {useMockMode && (
          <button
            type="button"
            onClick={handleUseSample}
            className="flex min-h-[56px] items-center justify-center gap-2 rounded-xl border-2 border-leaf-700 bg-leaf-50 px-4 py-3 text-sm font-extrabold text-leaf-800 hover:bg-leaf-100"
          >
            <ImageIcon className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>{t('camera.useSample')}</span>
          </button>
          )}
        </div>
      )}

      <p className="text-xs font-medium text-soil-900/75">
        {compressing ? t('camera.compressing') : t('camera.tip')}
      </p>
    </div>
  );
}
