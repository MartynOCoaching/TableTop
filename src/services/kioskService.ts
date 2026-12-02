import {
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { auth, db } from '../firebase';
import {
  AdminNetworkAd,
  DailySpecial,
  KioskBinding,
  KioskDisplayRecord,
  MenuCategory,
  MenuItem,
  PortalState,
  PromotionItem,
  PublicGoogleReviewDisplay,
  ScreenOrientation,
  ScreenStatus,
  TabletopDevice,
} from '../types';
import { normalizeRotationRatioLabel } from '../data/seedData';
import { generatePublicDisplayKey, sanitizeFirestoreId } from './clientTablesService';

function isValidOpaqueKey(val: unknown, minLen = 16): val is string {
  return (
    typeof val === 'string' &&
    val.length >= minLen &&
    val.length <= 128 &&
    /^[a-zA-Z0-9_\-]+$/.test(val)
  );
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Authentication required before pairing or syncing tabletop hardware.');
  }
  const token = await user.getIdToken();
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

function cleanPromotionsForKiosk(promotions: PromotionItem[]): PromotionItem[] {
  return promotions.slice(0, 100).map((p) => {
    const clean: PromotionItem = {
      id: String(p.id || ''),
      title: String(p.title || '').slice(0, 140),
      subtitle: String(p.subtitle || '').slice(0, 400),
      scheduleLabel: String(p.scheduleLabel || '').slice(0, 140),
      durationSec: Math.max(1, Math.min(300, Math.round(Number(p.durationSec) || 8))),
      mediaUrl: String(p.mediaUrl || '').slice(0, 1000),
      mediaKind: p.mediaKind === 'video' ? 'video' : 'image',
      active: Boolean(p.active),
    };
    if (p.mediaAssetId) clean.mediaAssetId = String(p.mediaAssetId);
    if (p.ctaLabel) clean.ctaLabel = String(p.ctaLabel).slice(0, 60);
    if (p.schedule) {
      clean.schedule = {
        mode: p.schedule.mode === 'scheduled' ? 'scheduled' : 'always',
        ...(p.schedule.startDate ? { startDate: String(p.schedule.startDate) } : {}),
        ...(p.schedule.endDate ? { endDate: String(p.schedule.endDate) } : {}),
        ...(p.schedule.startTime ? { startTime: String(p.schedule.startTime) } : {}),
        ...(p.schedule.endTime ? { endTime: String(p.schedule.endTime) } : {}),
      };
    }
    return clean;
  });
}

function cleanCategoriesForKiosk(categories: MenuCategory[]): MenuCategory[] {
  return categories.slice(0, 100).map((c) => ({
    id: String(c.id || ''),
    name: String(c.name || '').slice(0, 80),
  }));
}

function cleanMenuItemsForKiosk(menuItems: MenuItem[]): MenuItem[] {
  return menuItems.slice(0, 400).map((item) => {
    const clean: MenuItem = {
      id: String(item.id || ''),
      categoryId: String(item.categoryId || ''),
      name: String(item.name || '').slice(0, 120),
      description: String(item.description || '').slice(0, 500),
      price: Math.max(0, Number(item.price) || 0),
      dietaryNotes: String(item.dietaryNotes || '').slice(0, 120),
      available: Boolean(item.available),
      featured: Boolean(item.featured),
    };
    if (Array.isArray(item.categoryIds) && item.categoryIds.length > 0) {
      clean.categoryIds = item.categoryIds.map((id) => String(id)).slice(0, 30);
    }
    if (Array.isArray(item.options) && item.options.length > 0) {
      clean.options = item.options
        .map((opt) => ({
          id: String(opt.id || ''),
          label: String(opt.label || '').slice(0, 80),
          price: Math.max(0, Number(opt.price) || 0),
        }))
        .filter((opt) => opt.label.length > 0)
        .slice(0, 30);
    }
    if (item.mediaUrl) clean.mediaUrl = String(item.mediaUrl).slice(0, 1000);
    if (item.mediaAssetId) clean.mediaAssetId = String(item.mediaAssetId);
    return clean;
  });
}

function cleanSpecialsForKiosk(specials: DailySpecial[]): DailySpecial[] {
  return specials.slice(0, 100).map((s) => {
    const clean: DailySpecial = {
      id: String(s.id || ''),
      title: String(s.title || '').slice(0, 140),
      description: String(s.description || '').slice(0, 500),
      specialPrice: Math.max(0, Number(s.specialPrice) || 0),
      windowLabel: String(s.windowLabel || '').slice(0, 120),
      mediaUrl: String(s.mediaUrl || '').slice(0, 1000),
      mediaKind: s.mediaKind === 'video' ? 'video' : 'image',
      active: Boolean(s.active),
    };
    if (typeof s.regularPrice === 'number' && s.regularPrice > 0) {
      clean.regularPrice = s.regularPrice;
    }
    if (s.mediaAssetId) clean.mediaAssetId = String(s.mediaAssetId);
    if (typeof s.returnTimerSec === 'number') {
      clean.returnTimerSec = Math.max(3, Math.min(300, Math.round(s.returnTimerSec)));
    }
    return clean;
  });
}

function cleanPublicGoogleReview(
  gr: PortalState['googleReview'] | undefined
): PublicGoogleReviewDisplay | undefined {
  if (!gr) return undefined;
  return {
    connected: Boolean(gr.connected),
    businessName: String(gr.businessName || '').slice(0, 140),
    formattedAddress: String(gr.formattedAddress || '').slice(0, 240),
    reviewUrl: String(gr.reviewUrl || '').slice(0, 500),
    headline: String(gr.headline || '').slice(0, 120),
    subheadline: String(gr.subheadline || '').slice(0, 200),
    posterMediaUrl: String(gr.posterMediaUrl || '').slice(0, 1000),
    posterMediaAssetId: gr.posterMediaAssetId
      ? sanitizeFirestoreId(gr.posterMediaAssetId, 'asset')
      : '',
    linkedPromotionId: gr.linkedPromotionId
      ? sanitizeFirestoreId(gr.linkedPromotionId, 'promo')
      : '',
    updatedAt: String(gr.updatedAt || '').slice(0, 60),
  };
}

export async function ensureClientPublicDisplayKey(
  clientId: string,
  existingKey?: string | null
): Promise<string> {
  if (isValidOpaqueKey(existingKey, 16)) {
    return existingKey;
  }
  const cleanClientId = sanitizeFirestoreId(clientId, 'client');
  const clientRef = doc(db, 'clientAccounts', cleanClientId);
  try {
    const snap = await getDoc(clientRef);
    if (snap.exists()) {
      const storedKey = snap.data()?.publicDisplayKey;
      if (isValidOpaqueKey(storedKey, 16)) {
        return storedKey;
      }
      const nextKey = generatePublicDisplayKey();
      await updateDoc(clientRef, {
        publicDisplayKey: nextKey,
        updatedAt: serverTimestamp(),
      });
      return nextKey;
    }
  } catch {
    // Fall through if account is not yet readable
  }
  return generatePublicDisplayKey();
}

export async function syncPublicKioskDisplayToFirestore(params: {
  uid: string;
  clientId: string;
  displayKey: string;
  portalState: PortalState;
}): Promise<void> {
  const { uid, clientId, displayKey, portalState } = params;
  if (!isValidOpaqueKey(displayKey, 16)) return;

  const cleanClientId = sanitizeFirestoreId(clientId, 'client');
  const displayRef = doc(db, 'kioskDisplays', displayKey);
  const publicReview = cleanPublicGoogleReview(portalState.googleReview);

  const mutablePayload = {
    venueName: String(portalState.venue.name || 'Venue').trim().slice(0, 120) || 'Venue',
    venueTagline: String(portalState.venue.tagline || '').trim().slice(0, 160),
    accentTheme: portalState.venue.accentTheme || 'amber',
    adProgramOptedIn: Boolean(portalState.adMonetization?.optedIn),
    creditPerUnitMonthly: Math.max(
      0,
      Math.min(1000, Number(portalState.adMonetization?.creditPerUnitMonthly ?? 1) || 0)
    ),
    rotationRatioLabel: String(
      normalizeRotationRatioLabel(portalState.adMonetization?.rotationRatioLabel)
    ).slice(0, 120),
    adActiveSince: String(portalState.adMonetization?.activeSince || '').slice(0, 60),
    lastPublishedAt: String(
      portalState.venue.lastPublishedAt || new Date().toISOString()
    ).slice(0, 60),
    promotions: cleanPromotionsForKiosk(portalState.promotions || []),
    categories: cleanCategoriesForKiosk(portalState.categories || []),
    menuItems: cleanMenuItemsForKiosk(portalState.menuItems || []),
    specials: cleanSpecialsForKiosk(portalState.specials || []),
    ...(publicReview ? { googleReview: publicReview } : {}),
  };

  const snap = await getDoc(displayRef);
  if (!snap.exists()) {
    await setDoc(displayRef, {
      displayKey,
      clientId: cleanClientId,
      createdByUid: uid,
      ...mutablePayload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } else {
    await updateDoc(displayRef, {
      ...mutablePayload,
      updatedAt: serverTimestamp(),
    });
  }
}

export async function upsertKioskLinkInFirestore(params: {
  kioskToken: string;
  clientId: string;
  displayKey: string;
  deviceId: string;
  deviceName: string;
  locationZone: string;
  orientation: ScreenOrientation;
  status: ScreenStatus;
  uid: string;
  clientContactEmail: string;
}): Promise<void> {
  if (!isValidOpaqueKey(params.kioskToken, 16) || !isValidOpaqueKey(params.displayKey, 16)) {
    return;
  }

  const cleanClientId = sanitizeFirestoreId(params.clientId, 'client');
  const cleanDeviceId = sanitizeFirestoreId(params.deviceId, 'dev');
  const linkRef = doc(db, 'kioskLinks', params.kioskToken);

  const mutableFields = {
    deviceId: cleanDeviceId,
    deviceName: String(params.deviceName || 'Screen').trim().slice(0, 100) || 'Screen',
    locationZone: String(params.locationZone || 'Main Dining').trim().slice(0, 80),
    orientation: params.orientation === 'landscape-10' ? 'landscape-10' : 'portrait-9-16',
    status: params.status === 'paused' ? 'paused' : 'active',
    clientContactEmail: String(params.clientContactEmail || '').trim().toLowerCase().slice(0, 200),
  };

  const snap = await getDoc(linkRef);
  if (!snap.exists()) {
    await setDoc(linkRef, {
      kioskToken: params.kioskToken,
      clientId: cleanClientId,
      displayKey: params.displayKey,
      ...mutableFields,
      createdByUid: params.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } else {
    await updateDoc(linkRef, {
      ...mutableFields,
      updatedAt: serverTimestamp(),
    });
  }
}

export async function deleteKioskLinkInFirestore(kioskToken?: string | null): Promise<void> {
  if (!isValidOpaqueKey(kioskToken, 16)) return;
  try {
    await deleteDoc(doc(db, 'kioskLinks', kioskToken));
  } catch {
    // Ignore already-deleted or offline link doc errors
  }
}

export async function syncKioskNetworkAdsSnapshot(
  uid: string,
  ads: AdminNetworkAd[]
): Promise<void> {
  const cleanAds = ads
    .filter(
      (ad) =>
        ad.id !== 'net-ad-1' &&
        ad.id !== 'net-ad-2' &&
        !(ad.mediaUrl || '').startsWith('/src/assets/images/')
    )
    .slice(0, 100)
    .map((ad) => ({
      id: String(ad.id || ''),
      sponsorName: String(ad.sponsorName || '').slice(0, 120),
      headline: String(ad.headline || '').slice(0, 140),
      bodyCopy: String(ad.bodyCopy || '').slice(0, 400),
      mediaUrl: String(ad.mediaUrl || '').slice(0, 1000),
      mediaKind: ad.mediaKind === 'video' ? ('video' as const) : ('image' as const),
      durationSec: Math.max(1, Math.min(120, Math.round(Number(ad.durationSec) || 10))),
      categoryTag: String(ad.categoryTag || '').slice(0, 80),
      active: ad.active !== false,
      targetScope: ad.targetScope === 'selected' ? ('selected' as const) : ('all' as const),
      targetClientIds: Array.isArray(ad.targetClientIds)
        ? ad.targetClientIds.map((id) => String(id)).slice(0, 100)
        : [],
    }));

  const ref = doc(db, 'kioskNetworkAds', 'active');
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        id: 'active',
        ads: cleanAds,
        updatedByUid: uid,
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        ads: cleanAds,
        updatedByUid: uid,
        updatedAt: serverTimestamp(),
      });
    }
  } catch {
    // Non-blocking snapshot sync; server SSE fallback remains active
  }
}

export function kioskDisplayToPortalState(display: KioskDisplayRecord): PortalState {
  return {
    venue: {
      clientId: display.clientId,
      name: display.venueName || 'Venue',
      tagline: display.venueTagline || '',
      unitCount: 1,
      monthlyBaseFeePerUnit: 15,
      accentTheme: display.accentTheme || 'amber',
      lastPublishedAt: display.lastPublishedAt || new Date().toISOString(),
    },
    devices: [],
    promotions: Array.isArray(display.promotions) ? display.promotions : [],
    categories: Array.isArray(display.categories) ? display.categories : [],
    menuItems: Array.isArray(display.menuItems) ? display.menuItems : [],
    specials: Array.isArray(display.specials) ? display.specials : [],
    ...(display.googleReview
      ? {
          googleReview: {
            ...display.googleReview,
            sourceMode: 'manual',
            placeId: '',
            connectedGoogleEmail: '',
          },
        }
      : {}),
    adMonetization: {
      optedIn: Boolean(display.adProgramOptedIn),
      creditPerUnitMonthly: Number(display.creditPerUnitMonthly ?? 1) || 0,
      rotationRatioLabel: normalizeRotationRatioLabel(display.rotationRatioLabel),
      activeSince: display.adActiveSince || '2025-02-01',
    },
  };
}

export async function claimKioskDeviceWithPin(params: {
  pin: string;
  clientId: string;
  publicDisplayKey: string;
  deviceName: string;
  locationZone: string;
  orientation: ScreenOrientation;
  venueName: string;
}): Promise<{
  deviceId: string;
  kioskToken: string;
  displayKey: string;
  pairingCode: string;
  binding: KioskBinding;
}> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/kiosk/claim', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
    deviceId?: string;
    kioskToken?: string;
    displayKey?: string;
    pairingCode?: string;
    binding?: KioskBinding;
  };
  if (!res.ok || !data.ok || !data.binding || !data.kioskToken || !data.deviceId) {
    throw new Error(
      data.error || 'Could not pair tabletop screen. Confirm the 6-digit PIN and try again.'
    );
  }
  return {
    deviceId: data.deviceId,
    kioskToken: data.kioskToken,
    displayKey: data.displayKey || params.publicDisplayKey,
    pairingCode: data.pairingCode || params.pin,
    binding: data.binding,
  };
}

export async function publishClientToKiosks(params: {
  clientId: string;
  displayKey: string;
  state: PortalState;
  devices: TabletopDevice[];
}): Promise<void> {
  try {
    const headers = await getAuthHeaders();
    await fetch('/api/kiosk/publish-client', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        clientId: params.clientId,
        displayKey: params.displayKey,
        state: params.state,
        devices: params.devices.map((d) => ({
          id: d.id,
          kioskToken: d.kioskToken,
          name: d.name,
          locationZone: d.locationZone,
          orientation: d.orientation,
          status: d.status,
        })),
      }),
    });
  } catch {
    // Firestore kioskDisplays & kioskLinks already store authoritative data
  }
}

export async function unpairKioskDevice(params: {
  clientId: string;
  kioskToken?: string;
  deviceId?: string;
}): Promise<void> {
  if (params.kioskToken) {
    await deleteKioskLinkInFirestore(params.kioskToken);
  }
  try {
    const headers = await getAuthHeaders();
    await fetch('/api/kiosk/unpair', {
      method: 'POST',
      headers,
      body: JSON.stringify(params),
    });
  } catch {
    // Firestore deletion triggers remote unpair even if server SSE is unreachable
  }
}
