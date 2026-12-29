export type SupportedBackdropMime = 'image/jpeg' | 'image/png' | 'image/webp';

export interface CompressedBackdropResult {
  dataUrl: string;
  mimeType: SupportedBackdropMime;
  sizeBytes: number;
}

export const MAX_BACKDROP_DATA_URL_LENGTH = 400000;
export const CLOUD_BACKDROP_PREFIX = 'cloud://backdrop?v=';
export const CLOUD_BACKDROP_REGEX = /^cloud:\/\/backdrop\?v=([0-9]+)$/;

export function makeCloudBackdropMarker(version: string | number): string {
  return `${CLOUD_BACKDROP_PREFIX}${version}`;
}

export function extractCloudBackdropVersion(url: string | undefined | null): string | null {
  if (typeof url !== 'string') return null;
  const match = CLOUD_BACKDROP_REGEX.exec(url);
  return match ? match[1] : null;
}

export function parseImageDataUrlMime(dataUrl: string): SupportedBackdropMime | null {
  const match = /^data:(image\/(?:jpeg|png|webp));base64,[A-Za-z0-9+/=]+$/.exec(dataUrl);
  if (!match) return null;
  return match[1] as SupportedBackdropMime;
}

function estimateBase64Bytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  const b64Len = commaIdx >= 0 ? dataUrl.length - commaIdx - 1 : dataUrl.length;
  return Math.floor((b64Len * 3) / 4);
}

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('无法读取该图片文件，请更换 JPG、PNG 或 WebP 格式重试'));
    };
    img.src = objectUrl;
  });
}

function renderToJpegDataUrl(
  img: HTMLImageElement,
  maxEdge: number,
  quality: number
): string {
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  const scale = Math.min(1, maxEdge / Math.max(srcW, srcH, 1));
  const targetW = Math.max(1, Math.round(srcW * scale));
  const targetH = Math.max(1, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('当前浏览器不支持图片压缩处理');
  }
  ctx.fillStyle = '#0E1525';
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.drawImage(img, 0, 0, targetW, targetH);
  return canvas.toDataURL('image/jpeg', quality);
}

/**
 * Compresses an uploaded church backdrop image to a lightweight JPEG data URL
 * strictly bounded within Firestore's document safety limit (<= 400KB chars).
 */
export async function compressBackdropImage(file: File): Promise<CompressedBackdropResult> {
  if (!file.type.startsWith('image/')) {
    throw new Error('请选择图片文件（支持 JPG、PNG、WebP 等格式）');
  }
  if (file.size > 20 * 1024 * 1024) {
    throw new Error('图片体积过大（超过 20MB），请先裁剪或选择较小图片');
  }

  const img = await loadImageElement(file);
  const attempts: Array<{maxEdge: number; quality: number}> = [
    {maxEdge: 1600, quality: 0.78},
    {maxEdge: 1600, quality: 0.66},
    {maxEdge: 1440, quality: 0.58},
    {maxEdge: 1280, quality: 0.52},
    {maxEdge: 1080, quality: 0.46},
    {maxEdge: 960, quality: 0.4},
  ];

  for (const {maxEdge, quality} of attempts) {
    const dataUrl = renderToJpegDataUrl(img, maxEdge, quality);
    if (dataUrl.length <= MAX_BACKDROP_DATA_URL_LENGTH && parseImageDataUrlMime(dataUrl)) {
      return {
        dataUrl,
        mimeType: 'image/jpeg',
        sizeBytes: estimateBase64Bytes(dataUrl),
      };
    }
  }

  throw new Error('图片压缩后仍超出云端同步大小限制，请更换更简洁的图片重试');
}

export interface PreparedRosterImage {
  base64: string;
  mimeType: SupportedBackdropMime;
  previewUrl: string;
  sizeBytes: number;
}

const MAX_ROSTER_PASSTHROUGH_BYTES = 900 * 1024;
const MAX_ROSTER_UPLOAD_BYTES = 1.6 * 1024 * 1024;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('无法读取该图片文件，请重试'));
    reader.readAsDataURL(file);
  });
}

function renderToWhiteJpegDataUrl(
  img: HTMLImageElement,
  maxEdge: number,
  quality: number
): string {
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  const scale = Math.min(1, maxEdge / Math.max(srcW, srcH, 1));
  const targetW = Math.max(1, Math.round(srcW * scale));
  const targetH = Math.max(1, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('当前浏览器不支持图片处理');
  }
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.drawImage(img, 0, 0, targetW, targetH);
  return canvas.toDataURL('image/jpeg', quality);
}

/**
 * Prepares a ministry schedule table screenshot for server-side recognition.
 * Preserves sharp original PNG/WebP/JPEG bytes under 900KB and smoothly scales larger photos
 * into crisp white-background JPEGs to avoid proxy payload limits and timeouts.
 */
export async function prepareRosterImageForUpload(file: File): Promise<PreparedRosterImage> {
  const isImageMime = file.type.startsWith('image/');
  const isImageExt = /\.(png|jpe?g|webp|heic|heif)$/i.test(file.name || '');
  if (!isImageMime && !isImageExt) {
    throw new Error('请选择图片文件（支持 PNG、JPG、WebP 格式）');
  }
  if (file.size > 25 * 1024 * 1024) {
    throw new Error('图片体积过大（超过 25MB），请先裁剪或压缩后再上传');
  }

  const supportedMime =
    file.type === 'image/png' || file.type === 'image/jpeg' || file.type === 'image/webp'
      ? (file.type as SupportedBackdropMime)
      : null;

  if (supportedMime && file.size <= MAX_ROSTER_PASSTHROUGH_BYTES) {
    const dataUrl = await readFileAsDataUrl(file);
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx > 0 && parseImageDataUrlMime(dataUrl)) {
      return {
        base64: dataUrl.slice(commaIdx + 1),
        mimeType: supportedMime,
        previewUrl: dataUrl,
        sizeBytes: file.size,
      };
    }
  }

  const img = await loadImageElement(file);
  const attempts: Array<{maxEdge: number; quality: number}> = [
    {maxEdge: 1920, quality: 0.88},
    {maxEdge: 1800, quality: 0.82},
    {maxEdge: 1600, quality: 0.76},
    {maxEdge: 1400, quality: 0.7},
  ];
  for (const {maxEdge, quality} of attempts) {
    const dataUrl = renderToWhiteJpegDataUrl(img, maxEdge, quality);
    const bytes = estimateBase64Bytes(dataUrl);
    if (bytes <= MAX_ROSTER_UPLOAD_BYTES && parseImageDataUrlMime(dataUrl)) {
      const commaIdx = dataUrl.indexOf(',');
      return {
        base64: dataUrl.slice(commaIdx + 1),
        mimeType: 'image/jpeg',
        previewUrl: dataUrl,
        sizeBytes: bytes,
      };
    }
  }

  throw new Error('图片处理后体积仍然过大，请裁剪至表格区域后重试');
}

