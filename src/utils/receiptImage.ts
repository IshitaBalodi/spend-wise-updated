export interface CompressedReceipt {
  scanDataUrl: string;
  thumbDataUrl: string;
  mimeType: string;
}

function renderCanvas(
  source: HTMLImageElement | HTMLVideoElement,
  srcW: number,
  srcH: number,
  maxEdge: number,
  quality: number,
): string {
  const scale = Math.min(1, maxEdge / Math.max(srcW, srcH, 1));
  const w = Math.max(1, Math.round(srcW * scale));
  const h = Math.max(1, Math.round(srcH * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas compression is unavailable in this browser.');
  ctx.drawImage(source, 0, 0, w, h);
  return canvas.toDataURL('image/jpeg', quality);
}

export function compressVideoFrame(video: HTMLVideoElement): CompressedReceipt {
  const w = video.videoWidth || 1280;
  const h = video.videoHeight || 720;
  const scanDataUrl = renderCanvas(video, w, h, 1280, 0.8);
  const thumbDataUrl = renderCanvas(video, w, h, 520, 0.58);
  return { scanDataUrl, thumbDataUrl, mimeType: 'image/jpeg' };
}

export function compressImageFile(file: File): Promise<CompressedReceipt> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid or unsupported image file.'));
      img.onload = () => {
        try {
          const scanDataUrl = renderCanvas(img, img.naturalWidth, img.naturalHeight, 1280, 0.8);
          const thumbDataUrl = renderCanvas(img, img.naturalWidth, img.naturalHeight, 520, 0.58);
          resolve({ scanDataUrl, thumbDataUrl, mimeType: 'image/jpeg' });
        } catch (err) {
          reject(err);
        }
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}
