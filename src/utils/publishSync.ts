import {
  attachCloudMediaKeyToUrl,
  ensureCloudMediaExists,
  extractCloudMediaKey,
  isValidCloudMediaKey,
  uploadBlobToFirestoreMedia,
} from '../services/cloudMediaService';
import { AdminNetworkAd, PortalState } from '../types';
import { getMediaBlob } from './storage';

export const SYNC_CHANNEL_NAME = 'tabletop_studio_sync_v1';

export interface PublishedPayload {
  state: PortalState;
  version: number;
  networkAds?: AdminNetworkAd[];
}

function itemNeedsCloudMigration(url?: string, assetId?: string): boolean {
  const trimmed = (url ?? '').trim();
  if (!trimmed) {
    return Boolean(assetId && assetId.trim().length > 0);
  }
  if (trimmed.startsWith('blob:') || trimmed.startsWith('data:')) return true;
  if (trimmed.startsWith('/api/media/') && !trimmed.includes('mb=')) {
    return true;
  }
  return false;
}

export function needsCloudMediaMigration(state: PortalState): boolean {
  if (state.promotions.some((p) => itemNeedsCloudMigration(p.mediaUrl, p.mediaAssetId))) {
    return true;
  }
  if (state.menuItems.some((m) => itemNeedsCloudMigration(m.mediaUrl, m.mediaAssetId))) {
    return true;
  }
  if (state.specials.some((s) => itemNeedsCloudMigration(s.mediaUrl, s.mediaAssetId))) {
    return true;
  }
  if (
    state.googleReview?.posterMediaUrl &&
    itemNeedsCloudMigration(
      state.googleReview.posterMediaUrl,
      state.googleReview.posterMediaAssetId
    )
  ) {
    return true;
  }
  return false;
}

export async function hasMissingCloudMedia(state: PortalState): Promise<boolean> {
  if (needsCloudMediaMigration(state)) return true;

  const pairs: Array<{ url?: string; assetId?: string }> = [
    ...state.promotions.map((p) => ({ url: p.mediaUrl, assetId: p.mediaAssetId })),
    ...state.menuItems.map((m) => ({ url: m.mediaUrl, assetId: m.mediaAssetId })),
    ...state.specials.map((s) => ({ url: s.mediaUrl, assetId: s.mediaAssetId })),
    ...(state.googleReview?.posterMediaUrl
      ? [
          {
            url: state.googleReview.posterMediaUrl,
            assetId: state.googleReview.posterMediaAssetId,
          },
        ]
      : []),
  ];

  const keys = Array.from(
    new Set(
      pairs
        .map(({ url, assetId }) => extractCloudMediaKey(url, assetId))
        .filter((key): key is string => Boolean(key))
    )
  );
  if (keys.length === 0) return false;

  const checks = await Promise.all(keys.map((key) => ensureCloudMediaExists(key)));
  return checks.some((exists) => !exists);
}

async function uploadBlobToServer(blob: Blob): Promise<string | null> {
  try {
    const res = await fetch('/api/media', {
      method: 'POST',
      headers: {
        'Content-Type': blob.type || 'application/octet-stream',
      },
      body: blob,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { url?: string };
    return data.url ?? null;
  } catch {
    return null;
  }
}

async function fetchServerBlobIfAvailable(url: string): Promise<Blob | null> {
  if (!url.startsWith('/api/media/')) return null;
  try {
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) return null;
    const blob = await res.blob();
    return blob.size > 0 ? blob : null;
  } catch {
    return null;
  }
}

/**
 * Ensures any locally dropped/uploaded `blob:` URLs or legacy `/api/media/` URLs
 * without a verified Firestore cloud media doc are persisted to Firestore `mediaBlobs`
 * so published builds and `/emulator` devices render them reliably across deployments.
 */
export async function resolvePublishableMedia(state: PortalState): Promise<PortalState> {
  const uploadedCache = new Map<string, { url: string; assetId?: string }>();

  const resolveItemMedia = async (
    url: string | undefined,
    assetId: string | undefined
  ): Promise<{ mediaUrl: string | undefined; mediaAssetId: string | undefined }> => {
    const trimmed = (url ?? '').trim();
    const existingCloudKey = extractCloudMediaKey(trimmed, assetId);

    // Non-/api/media/ external/static URLs need no cloud upload
    if (
      trimmed &&
      !trimmed.startsWith('blob:') &&
      !trimmed.startsWith('data:') &&
      !trimmed.startsWith('/api/media/') &&
      !trimmed.startsWith('firestore-media://')
    ) {
      return { mediaUrl: trimmed, mediaAssetId: assetId };
    }

    if (existingCloudKey) {
      const existsInCloud = await ensureCloudMediaExists(existingCloudKey);
      if (existsInCloud) {
        const normalizedUrl =
          trimmed.startsWith('firestore-media://') || trimmed.includes('mb=')
            ? trimmed
            : trimmed.startsWith('/api/media/')
              ? attachCloudMediaKeyToUrl(trimmed, existingCloudKey)
              : `firestore-media://${existingCloudKey}`;
        return {
          mediaUrl: normalizedUrl,
          mediaAssetId: existingCloudKey,
        };
      }
    }

    const cacheKey = assetId || trimmed;
    if (cacheKey && uploadedCache.has(cacheKey)) {
      const cached = uploadedCache.get(cacheKey)!;
      return {
        mediaUrl: cached.url,
        mediaAssetId: cached.assetId ?? assetId,
      };
    }

    const blob =
      (assetId ? await getMediaBlob(assetId) : null) ??
      (trimmed.startsWith('/api/media/') ? await fetchServerBlobIfAvailable(trimmed) : null) ??
      (trimmed.startsWith('data:') ? await fetch(trimmed).then((r) => r.blob()).catch(() => null) : null);

    if (!blob) {
      if (existingCloudKey && trimmed.startsWith('/api/media/') && !trimmed.includes('mb=')) {
        return {
          mediaUrl: attachCloudMediaKeyToUrl(trimmed, existingCloudKey),
          mediaAssetId: existingCloudKey,
        };
      }
      return { mediaUrl: url, mediaAssetId: assetId };
    }

    const preferredKey =
      existingCloudKey && isValidCloudMediaKey(existingCloudKey) ? existingCloudKey : undefined;

    const [serverUrl, cloudResult] = await Promise.all([
      trimmed.startsWith('/api/media/')
        ? Promise.resolve(trimmed.split('?')[0])
        : uploadBlobToServer(blob),
      uploadBlobToFirestoreMedia(blob, preferredKey),
    ]);

    let finalUrl = url;
    let finalAssetId = assetId;
    if (cloudResult) {
      finalUrl = attachCloudMediaKeyToUrl(serverUrl, cloudResult.mediaKey);
      finalAssetId = cloudResult.mediaKey;
    } else if (serverUrl) {
      finalUrl = existingCloudKey
        ? attachCloudMediaKeyToUrl(serverUrl, existingCloudKey)
        : serverUrl;
    }

    if (cacheKey && finalUrl) {
      uploadedCache.set(cacheKey, { url: finalUrl, assetId: finalAssetId });
    }
    return { mediaUrl: finalUrl, mediaAssetId: finalAssetId };
  };

  const promotions = await Promise.all(
    state.promotions.map(async (promo) => {
      const resolved = await resolveItemMedia(promo.mediaUrl, promo.mediaAssetId);
      return {
        ...promo,
        ...(resolved.mediaUrl ? { mediaUrl: resolved.mediaUrl } : {}),
        ...(resolved.mediaAssetId ? { mediaAssetId: resolved.mediaAssetId } : {}),
      };
    })
  );

  const menuItems = await Promise.all(
    state.menuItems.map(async (item) => {
      const resolved = await resolveItemMedia(item.mediaUrl, item.mediaAssetId);
      return {
        ...item,
        mediaUrl: resolved.mediaUrl,
        ...(resolved.mediaAssetId ? { mediaAssetId: resolved.mediaAssetId } : {}),
      };
    })
  );

  const specials = await Promise.all(
    state.specials.map(async (special) => {
      const resolved = await resolveItemMedia(special.mediaUrl, special.mediaAssetId);
      return {
        ...special,
        ...(resolved.mediaUrl ? { mediaUrl: resolved.mediaUrl } : {}),
        ...(resolved.mediaAssetId ? { mediaAssetId: resolved.mediaAssetId } : {}),
      };
    })
  );

  let googleReview = state.googleReview;
  if (googleReview?.posterMediaUrl) {
    const resolvedPoster = await resolveItemMedia(
      googleReview.posterMediaUrl,
      googleReview.posterMediaAssetId || undefined
    );
    if (resolvedPoster.mediaUrl || resolvedPoster.mediaAssetId) {
      googleReview = {
        ...googleReview,
        ...(resolvedPoster.mediaUrl ? { posterMediaUrl: resolvedPoster.mediaUrl } : {}),
        ...(resolvedPoster.mediaAssetId
          ? { posterMediaAssetId: resolvedPoster.mediaAssetId }
          : {}),
      };
    }
  }

  return {
    ...state,
    promotions,
    menuItems,
    specials,
    ...(googleReview ? { googleReview } : {}),
  };
}

export async function publishPortalState(
  draftState: PortalState
): Promise<{
  resolvedState: PortalState;
  lastPublishedAt: string;
  version: number;
  connectedDisplays: number;
}> {
  const resolvedState = await resolvePublishableMedia(draftState);

  const res = await fetch('/api/publish', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ state: resolvedState }),
  });

  if (!res.ok) {
    throw new Error('Failed to publish changes to connected devices');
  }

  const data = (await res.json()) as {
    lastPublishedAt: string;
    version: number;
    connectedDisplays: number;
  };

  const finalizedState: PortalState = {
    ...resolvedState,
    venue: {
      ...resolvedState.venue,
      lastPublishedAt: data.lastPublishedAt,
    },
  };

  if (typeof BroadcastChannel !== 'undefined') {
    const channel = new BroadcastChannel(SYNC_CHANNEL_NAME);
    channel.postMessage({
      type: 'published',
      state: finalizedState,
      version: data.version,
    });
    channel.close();
  }

  return {
    resolvedState: finalizedState,
    lastPublishedAt: data.lastPublishedAt,
    version: data.version,
    connectedDisplays: data.connectedDisplays ?? 0,
  };
}

export async function fetchPublishedState(): Promise<PublishedPayload | null> {
  try {
    const res = await fetch('/api/emulator/state', { cache: 'no-store' });
    if (!res.ok) return null;
    return (await res.json()) as PublishedPayload;
  } catch {
    return null;
  }
}

export async function resetPublishedStateOnServer(): Promise<void> {
  try {
    await fetch('/api/reset', { method: 'POST' });
  } catch {
    // Ignore if offline
  }
}
