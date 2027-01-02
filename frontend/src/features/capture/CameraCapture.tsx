import { useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Image as ImageIcon,
  RefreshCw,
  ScanLine,
  Upload,
} from 'lucide-react';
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
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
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
    <div className="space-y-3.5">
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleFileChange}
        className="sr-only"
        aria-label={t('camera.takePhoto')}
      />
      <input
        ref={uploadInputRef}
        type="file"
        accept="image/*"
        onChange={handleFileChange}
        className="sr-only"
        aria-label={t('camera.uploadPhoto')}
      />

      {photoDataUrl ? (
        <div className="space-y-3">
          <div className="relative overflow-hidden rounded-xl border border-white/30 bg-[#16261B]">
            <img
              src={photoDataUrl}
              alt={t('camera.photoReady')}
              className="h-52 w-full object-cover"
            />
            <span className="absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full border border-white/30 bg-[#163F28] px-3 py-1 text-xs font-bold text-white shadow-sm">
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              {t('camera.photoReady')}
            </span>
          </div>
          <button
            type="button"
            onClick={() => cameraInputRef.current?.click()}
            className="touch-target flex w-full items-center justify-center gap-2 rounded-xl border border-white/25 bg-white/15 px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-white/25"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            <span>{t('camera.retake')}</span>
          </button>
        </div>
      ) : (
        <div className="space-y-2.5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => cameraInputRef.current?.click()}
              className="flex min-h-[54px] w-full items-center justify-center gap-2.5 whitespace-nowrap rounded-xl border border-white/25 bg-[#163F28] px-5 py-3 text-base font-bold text-white shadow-md transition-colors hover:bg-[#0F2D1C] active:scale-[0.99]"
            >
              <Camera className="h-5 w-5 shrink-0" aria-hidden="true" />
              <span>{t('camera.takePhoto')}</span>
            </button>

            <button
              type="button"
              onClick={() => uploadInputRef.current?.click()}
              className="flex min-h-[54px] w-full items-center justify-center gap-2.5 whitespace-nowrap rounded-xl border border-white/30 bg-white/15 px-5 py-3 text-base font-bold text-white transition-colors hover:bg-white/25 active:scale-[0.99]"
            >
              <Upload className="h-5 w-5 shrink-0" aria-hidden="true" />
              <span>{t('camera.uploadPhoto')}</span>
            </button>
          </div>

          {useMockMode && (
            <button
              type="button"
              onClick={handleUseSample}
              className="flex min-h-[46px] w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-white/20 bg-white/10 px-4 py-2.5 text-sm font-bold text-white/90 transition-colors hover:bg-white/20"
            >
              <ImageIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t('camera.useSample')}</span>
            </button>
          )}
        </div>
      )}

      <div className="flex items-center gap-2 text-xs font-medium text-white/80">
        <ScanLine className="h-4 w-4 shrink-0 text-[#F6D399]" aria-hidden="true" />
        <span>{compressing ? t('camera.compressing') : t('camera.tip')}</span>
      </div>
    </div>
  );
}
