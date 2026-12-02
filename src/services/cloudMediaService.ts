import { deleteDoc, doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db } from '../firebase';
import { MediaKind } from '../types';

const MAX_SINGLE_DOC_DATA_URL_LEN = 820_000;
const CHUNK_CHAR_SIZE = 550_000;
const MAX_CHUNK_COUNT = 40;
const MAX_RAW_BYTES = 15 * 1024 * 1024;

const resolvedUrlCache = new Map<string, string>();
const inflightResolutions = new Map<string, Promise<string | null>>();
const verifiedCloudKeys = new Set<string>();

export function isValidCloudMediaKey(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length >= 16 &&
    value.length <= 128 &&
    /^[a-zA-Z0-9_\-]+$/.test(value)
  );
}

export function generateCloudMediaKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(12);
    crypto.getRandomValues(bytes);
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return `mb_${hex}`;
  }
  const partA = Math.random().toString(36).slice(2, 12);
  const partB = Math.random().toString(36).slice(2, 12);
  return `mb_${partA}${partB}`.slice(0, 27);
}

export function extractCloudMediaKey(
  url?: string | null,
  assetId?: string | null
): string | null {
  const trimmedUrl = (url ?? '').trim();
  if (trimmedUrl.startsWith('firestore-media://')) {
    const key = trimmedUrl.slice('firestore-media://'.length).split(/[/?#]/)[0];
    if (isValidCloudMediaKey(key)) return key;
  }

  if (trimmedUrl) {
    try {
      const parsed = trimmedUrl.startsWith('/')
        ? new URL(trimmedUrl, 'https://tabletop.local')
        : new URL(trimmedUrl);
      const mb = parsed.searchParams.get('mb');
      if (isValidCloudMediaKey(mb)) return mb;
    } catch {
      // Ignore unparseable URL strings
    }
  }

  if (assetId && assetId.startsWith('mb_')) {
    const suffixedMatch = assetId.match(/^(mb_[a-zA-Z0-9]{16,64})_(?:promotion|menu|special|google_review)_/);
    if (suffixedMatch && isValidCloudMediaKey(suffixedMatch[1])) {
      return suffixedMatch[1];
    }
    if (isValidCloudMediaKey(assetId)) {
      return assetId;
    }
  }

  return null;
}

export function attachCloudMediaKeyToUrl(url: string | null | undefined, mediaKey: string): string {
  const trimmed = (url ?? '').trim();
  if (!trimmed || trimmed.startsWith('blob:') || trimmed.startsWith('data:')) {
    return `firestore-media://${mediaKey}`;
  }
  if (trimmed.startsWith('/api/media/')) {
    const base = trimmed.split('?')[0];
    return `${base}?mb=${encodeURIComponent(mediaKey)}`;
  }
  return trimmed;
}

export function getCachedCloudMediaUrlSync(
  url?: string | null,
  assetId?: string | null
): string | null {
  const key = extractCloudMediaKey(url, assetId);
  if (key && resolvedUrlCache.has(key)) {
    return resolvedUrlCache.get(key) ?? null;
  }
  if (assetId && resolvedUrlCache.has(assetId)) {
    return resolvedUrlCache.get(assetId) ?? null;
  }
  return null;
}

export function cacheLocalMediaObjectUrl(key: string, objectUrl: string): void {
  if (!key || !objectUrl) return;
  resolvedUrlCache.set(key, objectUrl);
}

export async function ensureCloudMediaExists(mediaKey: string): Promise<boolean> {
  if (!isValidCloudMediaKey(mediaKey)) return false;
  if (verifiedCloudKeys.has(mediaKey)) return true;
  try {
    const snap = await getDoc(doc(db, 'mediaBlobs', mediaKey));
    if (!snap.exists()) return false;
    const data = snap.data() as { dataUrl?: string; chunkCount?: number };
    const chunkCount = typeof data.chunkCount === 'number' ? data.chunkCount : 0;
    const hasInlineData = typeof data.dataUrl === 'string' && data.dataUrl.length > 0;
    if (chunkCount === 0 && hasInlineData) {
      verifiedCloudKeys.add(mediaKey);
      return true;
    }
    if (chunkCount > 0) {
      const firstChunk = await getDoc(doc(db, 'mediaBlobs', mediaKey, 'chunks', '0'));
      if (firstChunk.exists()) {
        verifiedCloudKeys.add(mediaKey);
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Unable to read media file as data URL.'));
      }
    };
    reader.onerror = () => reject(reader.error || new Error('FileReader error'));
    reader.readAsDataURL(blob);
  });
}

function dataUrlToBlob(dataUrl: string): Blob | null {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return null;
  const header = dataUrl.slice(0, commaIdx);
  const base64 = dataUrl.slice(commaIdx + 1);
  const mimeMatch = header.match(/^data:([^;,]+)/i);
  const mimeType = mimeMatch?.[1] || 'application/octet-stream';
  try {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: mimeType });
  } catch {
    return null;
  }
}

function loadImageElement(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((b) => resolve(b), mimeType, quality);
  });
}

export async function optimizeMediaBlobForCloud(blob: Blob): Promise<Blob> {
  const mime = (blob.type || '').toLowerCase();
  const isStaticRaster =
    mime === 'image/jpeg' ||
    mime === 'image/jpg' ||
    mime === 'image/png' ||
    mime === 'image/webp';

  if (!isStaticRaster || typeof document === 'undefined') {
    return blob;
  }

  try {
    const img = await loadImageElement(blob);
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (!width || !height) return blob;

    // Already small and reasonably sized: keep original crisp asset
    if (blob.size <= 260_000 && Math.max(width, height) <= 1600) {
      return blob;
    }

    const attempts: Array<{ maxEdge: number; quality: number }> = [
      { maxEdge: 1600, quality: 0.86 },
      { maxEdge: 1280, quality: 0.8 },
    ];

    let bestBlob: Blob = blob;

    for (const attempt of attempts) {
      const scale = Math.min(1, attempt.maxEdge / Math.max(width, height));
      const targetW = Math.max(1, Math.round(width * scale));
      const targetH = Math.max(1, Math.round(height * scale));

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) break;
      ctx.drawImage(img, 0, 0, targetW, targetH);

      const webpBlob = await canvasToBlob(canvas, 'image/webp', attempt.quality);
      const jpegBlob =
        mime !== 'image/png'
          ? await canvasToBlob(canvas, 'image/jpeg', attempt.quality)
          : null;

      const candidate =
        webpBlob && webpBlob.type === 'image/webp'
          ? jpegBlob && jpegBlob.size < webpBlob.size
            ? jpegBlob
            : webpBlob
          : jpegBlob;

      if (candidate && candidate.size < bestBlob.size) {
        bestBlob = candidate;
      }

      if (bestBlob.size <= 480_000) {
        break;
      }
    }

    return bestBlob;
  } catch {
    return blob;
  }
}

export interface CloudMediaUploadResult {
  mediaKey: string;
  mimeType: string;
  mediaKind: MediaKind;
  byteSize: number;
  objectUrl: string;
}

export async function uploadBlobToFirestoreMedia(
  rawBlob: Blob,
  preferredKey?: string
): Promise<CloudMediaUploadResult | null> {
  const user = auth.currentUser;
  if (!user) return null;

  const optimizedBlob = await optimizeMediaBlobForCloud(rawBlob);
  if (optimizedBlob.size <= 0 || optimizedBlob.size > MAX_RAW_BYTES) {
    return null;
  }

  const mimeType = (optimizedBlob.type || rawBlob.type || 'application/octet-stream')
    .slice(0, 100);
  const mediaKind: MediaKind = mimeType.startsWith('video/') ? 'video' : 'image';
  const byteSize = Math.max(1, Math.round(optimizedBlob.size));

  let mediaKey = isValidCloudMediaKey(preferredKey)
    ? preferredKey
    : generateCloudMediaKey();

  if (isValidCloudMediaKey(preferredKey)) {
    const alreadyExists = await ensureCloudMediaExists(preferredKey);
    if (alreadyExists) {
      const existingObjUrl = URL.createObjectURL(optimizedBlob);
      resolvedUrlCache.set(preferredKey, existingObjUrl);
      return {
        mediaKey: preferredKey,
        mimeType,
        mediaKind,
        byteSize,
        objectUrl: existingObjUrl,
      };
    }
    try {
      const existingSnap = await getDoc(doc(db, 'mediaBlobs', preferredKey));
      if (existingSnap.exists()) {
        // Incomplete or immutable doc already occupies preferredKey; mint a fresh key
        mediaKey = generateCloudMediaKey();
      }
    } catch {
      // Proceed with preferredKey or fresh key on create
    }
  }

  const dataUrl = await blobToDataUrl(optimizedBlob);

  const localObjUrl = URL.createObjectURL(optimizedBlob);
  resolvedUrlCache.set(mediaKey, localObjUrl);

  try {
    if (dataUrl.length <= MAX_SINGLE_DOC_DATA_URL_LEN) {
      await setDoc(doc(db, 'mediaBlobs', mediaKey), {
        id: mediaKey,
        createdByUid: user.uid,
        mimeType,
        mediaKind,
        dataUrl,
        chunkCount: 0,
        byteSize,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const chunks: string[] = [];
      for (let i = 0; i < dataUrl.length; i += CHUNK_CHAR_SIZE) {
        chunks.push(dataUrl.slice(i, i + CHUNK_CHAR_SIZE));
      }
      if (chunks.length > MAX_CHUNK_COUNT) {
        return null;
      }

      await setDoc(doc(db, 'mediaBlobs', mediaKey), {
        id: mediaKey,
        createdByUid: user.uid,
        mimeType,
        mediaKind,
        dataUrl: '',
        chunkCount: chunks.length,
        byteSize,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      for (let i = 0; i < chunks.length; i++) {
        await setDoc(doc(db, 'mediaBlobs', mediaKey, 'chunks', String(i)), {
          id: String(i),
          mediaId: mediaKey,
          createdByUid: user.uid,
          index: i,
          data: chunks[i],
          createdAt: serverTimestamp(),
        });
      }
    }

    verifiedCloudKeys.add(mediaKey);
    return {
      mediaKey,
      mimeType,
      mediaKind,
      byteSize,
      objectUrl: localObjUrl,
    };
  } catch (err) {
    console.warn('Firestore cloud media upload failed:', err);
    return null;
  }
}

export async function resolveCloudMediaObjectUrl(
  mediaKey: string
): Promise<string | null> {
  if (!isValidCloudMediaKey(mediaKey)) return null;

  const cached = resolvedUrlCache.get(mediaKey);
  if (cached) return cached;

  const inflight = inflightResolutions.get(mediaKey);
  if (inflight) return inflight;

  const promise = (async (): Promise<string | null> => {
    try {
      const snap = await getDoc(doc(db, 'mediaBlobs', mediaKey));
      if (!snap.exists()) return null;

      const meta = snap.data() as {
        dataUrl?: string;
        chunkCount?: number;
      };

      let fullDataUrl = typeof meta.dataUrl === 'string' ? meta.dataUrl : '';
      const chunkCount = typeof meta.chunkCount === 'number' ? meta.chunkCount : 0;

      if (!fullDataUrl && chunkCount > 0 && chunkCount <= MAX_CHUNK_COUNT) {
        const chunkSnaps = await Promise.all(
          Array.from({ length: chunkCount }, (_, i) =>
            getDoc(doc(db, 'mediaBlobs', mediaKey, 'chunks', String(i)))
          )
        );
        const parts: string[] = [];
        for (const chunkSnap of chunkSnaps) {
          if (!chunkSnap.exists()) return null;
          const part = (chunkSnap.data() as { data?: string })?.data;
          if (typeof part !== 'string') return null;
          parts.push(part);
        }
        fullDataUrl = parts.join('');
      }

      if (!fullDataUrl) return null;

      const blob = dataUrlToBlob(fullDataUrl);
      if (!blob || blob.size <= 0) return null;

      verifiedCloudKeys.add(mediaKey);
      const objUrl = URL.createObjectURL(blob);
      resolvedUrlCache.set(mediaKey, objUrl);
      return objUrl;
    } catch {
      return null;
    } finally {
      inflightResolutions.delete(mediaKey);
    }
  })();

  inflightResolutions.set(mediaKey, promise);
  return promise;
}

export async function deleteCloudMediaBlob(mediaKey?: string | null): Promise<void> {
  if (!isValidCloudMediaKey(mediaKey) || !auth.currentUser) return;
  try {
    const ref = doc(db, 'mediaBlobs', mediaKey);
    const snap = await getDoc(ref).catch(() => null);
    if (snap?.exists()) {
      const chunkCount = Number((snap.data() as { chunkCount?: number })?.chunkCount || 0);
      if (chunkCount > 0 && chunkCount <= MAX_CHUNK_COUNT) {
        await Promise.all(
          Array.from({ length: chunkCount }, (_, i) =>
            deleteDoc(doc(db, 'mediaBlobs', mediaKey, 'chunks', String(i))).catch(() => null)
          )
        );
      }
      await deleteDoc(ref);
    }
    resolvedUrlCache.delete(mediaKey);
  } catch {
    // Non-blocking cleanup failure
  }
}
