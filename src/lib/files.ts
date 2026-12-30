import { VALIDATION, type AllowedImageMime } from '../types';

// Prefer smaller 180 KB binary chunks (~240 KB base64) for fast, reliable Firestore writes,
// scaling up to 420 KB (~560 KB base64) only when needed to stay within the Firestore chunk cap.
const PREFERRED_CHUNK_BYTES = 180 * 1024;
const MAX_CHUNK_BYTES = 420 * 1024;

function uint8ArrayToBase64(bytes: Uint8Array): string {
  const step = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += step) {
    const slice = bytes.subarray(i, Math.min(i + step, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function blobToBase64Chunks(
  blob: Blob,
  maxChunks: number = VALIDATION.MAX_CHUNKS_BINARY,
): Promise<string[]> {
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  if (bytes.length === 0) {
    throw new Error('The selected file is empty (0 bytes).');
  }

  const minChunkSizeForCap = Math.ceil(bytes.length / Math.max(1, maxChunks));
  const chunkSize = Math.min(MAX_CHUNK_BYTES, Math.max(PREFERRED_CHUNK_BYTES, minChunkSizeForCap));

  const chunks: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const slice = bytes.subarray(offset, Math.min(offset + chunkSize, bytes.length));
    chunks.push(uint8ArrayToBase64(slice));
  }
  return chunks;
}

export function chunksToBlob(
  chunks: Array<{ chunkIndex: number; data: string }>,
  mimeType = 'application/octet-stream',
): Blob {
  const sorted = [...chunks].sort((a, b) => a.chunkIndex - b.chunkIndex);
  const arrays = sorted.map((c) => base64ToUint8Array(c.data));
  const totalLength = arrays.reduce((sum, arr) => sum + arr.length, 0);
  const combined = new Uint8Array(totalLength);
  let offset = 0;
  for (const arr of arrays) {
    combined.set(arr, offset);
    offset += arr.length;
  }
  return new Blob([combined], { type: mimeType });
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function sanitizeFileName(rawName: string, fallback: string): string {
  const trimmed = rawName.trim();
  if (!trimmed) return fallback;
  if (trimmed.length <= VALIDATION.MAX_FILENAME_LENGTH) return trimmed;
  const dotIdx = trimmed.lastIndexOf('.');
  if (dotIdx > 0) {
    const ext = trimmed.slice(dotIdx);
    const stem = trimmed.slice(0, VALIDATION.MAX_FILENAME_LENGTH - ext.length);
    return `${stem}${ext}`;
  }
  return trimmed.slice(0, VALIDATION.MAX_FILENAME_LENGTH);
}

export async function preparePaymentSlipImage(file: File): Promise<{
  blob: Blob;
  mime: AllowedImageMime;
  size: number;
  name: string;
}> {
  const isAllowedDirect = (VALIDATION.ALLOWED_IMAGE_MIMES as readonly string[]).includes(file.type);
  const shouldCompress = !isAllowedDirect || file.size > 900 * 1024;

  if (!shouldCompress && isAllowedDirect) {
    return {
      blob: file,
      mime: file.type as AllowedImageMime,
      size: file.size,
      name: sanitizeFileName(file.name, 'payment-slip.jpg'),
    };
  }

  const imageUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Unable to read the selected image file.'));
      el.src = imageUrl;
    });

    const maxDim = 1600;
    let width = img.naturalWidth;
    let height = img.naturalHeight;
    if (width > maxDim || height > maxDim) {
      if (width >= height) {
        height = Math.round((height * maxDim) / width);
        width = maxDim;
      } else {
        width = Math.round((width * maxDim) / height);
        height = maxDim;
      }
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Image processing context unavailable.');
    }
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (result) => {
          if (result) resolve(result);
          else reject(new Error('Failed to optimize payment slip image.'));
        },
        'image/jpeg',
        0.84,
      );
    });

    const baseName = file.name.replace(/\.[^.]+$/, '') || 'payment-slip';
    return {
      blob,
      mime: 'image/jpeg',
      size: blob.size,
      name: sanitizeFileName(`${baseName}.jpg`, 'payment-slip.jpg'),
    };
  } finally {
    URL.revokeObjectURL(imageUrl);
  }
}
