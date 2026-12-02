import { PortalState } from '../types';
import { SEED_PORTAL_STATE, stripLegacyMockPortalState } from '../data/seedData';
import {
  attachCloudMediaKeyToUrl,
  extractCloudMediaKey,
  generateCloudMediaKey,
  isValidCloudMediaKey,
  resolveCloudMediaObjectUrl,
  uploadBlobToFirestoreMedia,
} from '../services/cloudMediaService';
import { buildDefaultDevices } from './devices';

const STORAGE_KEY = 'tabletop_studio_portal_v1';
const DB_NAME = 'tabletop_studio_media_db';
const STORE_NAME = 'media_blobs';

function openMediaDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function saveMediaFile(file: File): Promise<{ assetId: string; objectUrl: string }> {
  const assetId = generateCloudMediaKey();
  let objectUrl = URL.createObjectURL(file);

  const dbPromise = (async () => {
    try {
      const db = await openMediaDB();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        store.put(file, assetId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {
      // Fallback gracefully if IndexedDB is blocked
    }
  })();

  const uploadPromise = (async (): Promise<string | null> => {
    try {
      const res = await fetch('/api/media', {
        method: 'POST',
        headers: {
          'Content-Type': file.type || 'application/octet-stream',
        },
        body: file,
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { url?: string };
      return data.url ?? null;
    } catch {
      return null;
    }
  })();

  const cloudPromise = uploadBlobToFirestoreMedia(file, assetId);

  const [, serverUrl, cloudResult] = await Promise.all([
    dbPromise,
    uploadPromise,
    cloudPromise,
  ]);

  if (cloudResult) {
    try {
      URL.revokeObjectURL(objectUrl);
    } catch {
      // Ignore revoke error
    }
    objectUrl = attachCloudMediaKeyToUrl(serverUrl, cloudResult.mediaKey);
  } else if (serverUrl) {
    try {
      URL.revokeObjectURL(objectUrl);
    } catch {
      // Ignore revoke error
    }
    objectUrl = serverUrl;
  }

  return { assetId, objectUrl };
}

export async function getMediaBlob(assetId: string): Promise<Blob | null> {
  try {
    const db = await openMediaDB();
    const blob = await new Promise<Blob | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(assetId);
      req.onsuccess = () => resolve(req.result as Blob | undefined);
      req.onerror = () => reject(req.error);
    });
    return blob ?? null;
  } catch {
    return null;
  }
}

export async function loadMediaObjectUrl(assetId: string): Promise<string | null> {
  const blob = await getMediaBlob(assetId);
  if (blob) {
    return URL.createObjectURL(blob);
  }
  const cloudKey =
    extractCloudMediaKey(null, assetId) ?? (isValidCloudMediaKey(assetId) ? assetId : null);
  if (cloudKey) {
    return resolveCloudMediaObjectUrl(cloudKey);
  }
  return null;
}

export interface StoredMediaBlobEntry {
  assetId: string;
  kind: 'image' | 'video';
  size: number;
  mimeType: string;
  name?: string;
  lastModified?: number;
  objectUrl: string;
}

export async function listStoredMediaBlobs(): Promise<StoredMediaBlobEntry[]> {
  try {
    const db = await openMediaDB();
    return await new Promise<StoredMediaBlobEntry[]>((resolve, reject) => {
      const entries: StoredMediaBlobEntry[] = [];
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) {
          resolve(entries);
          return;
        }
        const assetId = String(cursor.key);
        const value = cursor.value as Blob | File | undefined;
        if (value instanceof Blob) {
          const mimeType = value.type || 'application/octet-stream';
          const isVideo = mimeType.startsWith('video/');
          const maybeFile = value as Partial<File>;
          entries.push({
            assetId,
            kind: isVideo ? 'video' : 'image',
            size: value.size,
            mimeType,
            name: typeof maybeFile.name === 'string' ? maybeFile.name : undefined,
            lastModified:
              typeof maybeFile.lastModified === 'number' ? maybeFile.lastModified : undefined,
            objectUrl: URL.createObjectURL(value),
          });
        }
        cursor.continue();
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function deleteMediaBlob(assetId: string): Promise<void> {
  if (!assetId) return;
  try {
    const db = await openMediaDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(assetId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore deletion errors if IndexedDB unavailable
  }
}

async function hydrateMediaReference(
  mediaUrl: string | undefined,
  mediaAssetId: string | undefined
): Promise<{ mediaUrl: string | undefined; mediaAssetId: string | undefined }> {
  const trimmedUrl = (mediaUrl ?? '').trim();
  const cloudKey = extractCloudMediaKey(trimmedUrl, mediaAssetId);
  const nextAssetId = mediaAssetId || cloudKey || undefined;

  if (trimmedUrl.startsWith('/api/media/') && !trimmedUrl.includes('mb=') && cloudKey) {
    return {
      mediaUrl: attachCloudMediaKeyToUrl(trimmedUrl, cloudKey),
      mediaAssetId: nextAssetId,
    };
  }

  if (trimmedUrl && !trimmedUrl.startsWith('blob:')) {
    return {
      mediaUrl: trimmedUrl,
      mediaAssetId: nextAssetId,
    };
  }

  const lookupKey = cloudKey || mediaAssetId;
  if (!lookupKey) {
    return { mediaUrl, mediaAssetId: nextAssetId };
  }

  const restoredUrl = await loadMediaObjectUrl(lookupKey);
  if (cloudKey && restoredUrl) {
    return {
      mediaUrl: `firestore-media://${cloudKey}`,
      mediaAssetId: nextAssetId,
    };
  }

  return {
    mediaUrl: restoredUrl ?? (cloudKey ? `firestore-media://${cloudKey}` : mediaUrl),
    mediaAssetId: nextAssetId,
  };
}

export async function hydratePortalMedia(state: PortalState): Promise<PortalState> {
  const nextPromotions = await Promise.all(
    state.promotions.map(async (promo) => {
      if (!promo.mediaAssetId && !promo.mediaUrl) return promo;
      const hydrated = await hydrateMediaReference(promo.mediaUrl, promo.mediaAssetId);
      return {
        ...promo,
        ...(hydrated.mediaUrl !== undefined ? { mediaUrl: hydrated.mediaUrl } : {}),
        ...(hydrated.mediaAssetId ? { mediaAssetId: hydrated.mediaAssetId } : {}),
      };
    })
  );

  const nextMenuItems = await Promise.all(
    state.menuItems.map(async (item) => {
      if (!item.mediaAssetId && !item.mediaUrl) return item;
      const hydrated = await hydrateMediaReference(item.mediaUrl, item.mediaAssetId);
      return {
        ...item,
        ...(hydrated.mediaUrl !== undefined ? { mediaUrl: hydrated.mediaUrl } : {}),
        ...(hydrated.mediaAssetId ? { mediaAssetId: hydrated.mediaAssetId } : {}),
      };
    })
  );

  const nextSpecials = await Promise.all(
    state.specials.map(async (special) => {
      if (!special.mediaAssetId && !special.mediaUrl) return special;
      const hydrated = await hydrateMediaReference(special.mediaUrl, special.mediaAssetId);
      return {
        ...special,
        ...(hydrated.mediaUrl !== undefined ? { mediaUrl: hydrated.mediaUrl } : {}),
        ...(hydrated.mediaAssetId ? { mediaAssetId: hydrated.mediaAssetId } : {}),
      };
    })
  );

  let nextGoogleReview = state.googleReview;
  if (nextGoogleReview && (nextGoogleReview.posterMediaAssetId || nextGoogleReview.posterMediaUrl)) {
    const hydratedPoster = await hydrateMediaReference(
      nextGoogleReview.posterMediaUrl,
      nextGoogleReview.posterMediaAssetId
    );
    nextGoogleReview = {
      ...nextGoogleReview,
      ...(hydratedPoster.mediaUrl !== undefined
        ? { posterMediaUrl: hydratedPoster.mediaUrl }
        : {}),
      ...(hydratedPoster.mediaAssetId
        ? { posterMediaAssetId: hydratedPoster.mediaAssetId }
        : {}),
    };
  }

  return {
    ...state,
    promotions: nextPromotions,
    menuItems: nextMenuItems,
    specials: nextSpecials,
    ...(nextGoogleReview ? { googleReview: nextGoogleReview } : {}),
  };
}

const getScopedStorageKey = (scopeKey?: string | null): string =>
  scopeKey ? `${STORAGE_KEY}:${scopeKey}` : STORAGE_KEY;

export function hasSavedPortalState(scopeKey?: string | null): boolean {
  try {
    return Boolean(localStorage.getItem(getScopedStorageKey(scopeKey)));
  } catch {
    return false;
  }
}

export function loadPortalState(scopeKey?: string | null): PortalState {
  try {
    const raw = localStorage.getItem(getScopedStorageKey(scopeKey));
    if (!raw) return SEED_PORTAL_STATE;
    const parsed = JSON.parse(raw) as Partial<PortalState>;
    const venue = { ...SEED_PORTAL_STATE.venue, ...(parsed.venue ?? {}) };
    const devices = Array.isArray(parsed.devices)
      ? parsed.devices
      : buildDefaultDevices(venue.unitCount);
    const assembled: PortalState = {
      venue,
      devices,
      promotions: Array.isArray(parsed.promotions) ? parsed.promotions : [],
      categories: Array.isArray(parsed.categories) ? parsed.categories : SEED_PORTAL_STATE.categories,
      menuItems: Array.isArray(parsed.menuItems) ? parsed.menuItems : [],
      specials: Array.isArray(parsed.specials) ? parsed.specials : [],
      ...(parsed.googleReview ? { googleReview: parsed.googleReview } : {}),
      adMonetization: {
        ...SEED_PORTAL_STATE.adMonetization,
        ...(parsed.adMonetization ?? {}),
      },
    };
    const cleaned = stripLegacyMockPortalState(assembled);
    if (
      cleaned.promotions.length !== assembled.promotions.length ||
      cleaned.menuItems.length !== assembled.menuItems.length ||
      cleaned.specials.length !== assembled.specials.length ||
      JSON.stringify(cleaned.categories) !== JSON.stringify(assembled.categories) ||
      cleaned.adMonetization.rotationRatioLabel !== assembled.adMonetization.rotationRatioLabel
    ) {
      savePortalState(cleaned, scopeKey);
    }
    return cleaned;
  } catch {
    return SEED_PORTAL_STATE;
  }
}

export function savePortalState(state: PortalState, scopeKey?: string | null): void {
  try {
    localStorage.setItem(getScopedStorageKey(scopeKey), JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

export async function clearAllPortalStorage(scopeKey?: string | null): Promise<void> {
  try {
    localStorage.removeItem(getScopedStorageKey(scopeKey));
    const db = await openMediaDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore errors
  }
}
