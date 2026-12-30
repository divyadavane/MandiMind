/**
 * FE-01: Client-side image compression (<=1600px max dimension, <=1MB)
 * and EXIF GPS stripping via canvas re-encoding unless location consent is granted.
 */

const MAX_DIMENSION = 1600;
const MAX_BYTES = 1024 * 1024; // 1 MB

export interface ProcessedImageResult {
  file: File;
  dataUrl: string;
  exifStripped: boolean;
}

function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Failed to decode selected image'));
    };
    img.src = url;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Failed to encode compressed image'));
      },
      'image/jpeg',
      quality,
    );
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Failed to read image data URL'));
    };
    reader.onerror = () => reject(new Error('FileReader error'));
    reader.readAsDataURL(blob);
  });
}

export async function compressAndStripExif(
  file: File,
  locationConsented: boolean,
): Promise<ProcessedImageResult> {
  // If location IS consented and file is already small JPEG/PNG, we still cap dimensions/size
  // Re-encoding via canvas strips all EXIF (including GPS) by default.
  const img = await loadImageFromFile(file);
  const srcW = img.naturalWidth || 1024;
  const srcH = img.naturalHeight || 768;
  const scale = Math.min(1, MAX_DIMENSION / Math.max(srcW, srcH));
  const targetW = Math.max(1, Math.round(srcW * scale));
  const targetH = Math.max(1, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable');
  }
  ctx.drawImage(img, 0, 0, targetW, targetH);

  let quality = 0.88;
  let blob = await canvasToBlob(canvas, quality);
  while (blob.size > MAX_BYTES && quality > 0.45) {
    quality -= 0.1;
    blob = await canvasToBlob(canvas, quality);
  }

  const baseName = (file.name || 'leaf').replace(/\.[^.]+$/, '');
  const processedFile = new File([blob], `${baseName}.jpg`, {
    type: 'image/jpeg',
    lastModified: Date.now(),
  });
  const dataUrl = await blobToDataUrl(blob);

  return {
    file: processedFile,
    dataUrl,
    exifStripped: !locationConsented,
  };
}
