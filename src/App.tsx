import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BadgeDollarSign,
  Check,
  Cloud,
  Copy,
  ExternalLink,
  Flame,
  FolderOpen,
  Image as ImageIcon,
  LogOut,
  Megaphone,
  Monitor,
  Plus,
  QrCode,
  ShieldCheck,
  SlidersHorizontal,
  Star,
  Trophy,
  UploadCloud,
  User,
  UtensilsCrossed,
} from 'lucide-react';
import { doc, getDoc, onSnapshot, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db } from './firebase';
import {
  SEED_PORTAL_STATE,
  hasLegacyDefaultCategories,
  migrateLegacyDefaultCategories,
} from './data/seedData';
import {
  AdminNetworkAd,
  ClientAccount,
  DashboardTab,
  EmulatorMode,
  MediaAssetRecord,
  PortalState,
  StoreGameRecord,
  TabletopDevice,
  TriviaQuestionRecord,
  VenueProfile,
} from './types';
import {
  clearAllPortalStorage,
  deleteMediaBlob,
  hasSavedPortalState,
  hydratePortalMedia,
  loadPortalState,
  savePortalState,
} from './utils/storage';
import { countActiveDevices, reconcileDevicesWithUnitCount } from './utils/devices';
import {
  hasMissingCloudMedia,
  needsCloudMediaMigration,
  publishPortalState,
} from './utils/publishSync';
import {
  deleteCloudMediaBlob,
  extractCloudMediaKey,
} from './services/cloudMediaService';
import { PromotionsManager } from './components/PromotionsManager';
import { MenuManager } from './components/MenuManager';
import { SpecialsManager } from './components/SpecialsManager';
import { DevicesManager, PairPhysicalScreenInput } from './components/DevicesManager';
import { AdMonetizationManager } from './components/AdMonetizationManager';
import { GoogleReviewManager } from './components/GoogleReviewManager';
import { MediaLibraryManager, StoredMediaEntry } from './components/MediaLibraryManager';
import { TriviaNightManager } from './components/TriviaNightManager';
import { DeviceEmulator } from './components/DeviceEmulator';
import { VenueSettingsModal } from './components/VenueSettingsModal';
import { StandaloneEmulatorPage } from './components/StandaloneEmulatorPage';
import { SuperAdminDashboard } from './components/SuperAdminDashboard';
import { LandingAuthPage } from './components/LandingAuthPage';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import {
  clientTablesToPortalState,
  fetchClientAccountsForUser,
  fetchClientTablesFromFirestore,
  loadOrProvisionClientWorkspace,
  slugifyClientId,
  syncClientTablesToFirestore,
} from './services/clientTablesService';
import {
  claimKioskDeviceWithPin,
  ensureClientPublicDisplayKey,
  publishClientToKiosks,
  syncPublicKioskDisplayToFirestore,
  unpairKioskDevice,
  upsertKioskLinkInFirestore,
} from './services/kioskService';
import {
  fetchServerNetworkAds,
  filterNetworkAdsForClient,
  subscribeActiveNetworkAds,
} from './services/networkAdsService';
import {
  fetchServerStoreGames,
  filterGamesForClient,
  loadCachedStoreGames,
  STORE_GAMES_UPDATED_EVENT,
  subscribeKioskGamesSnapshot,
} from './services/gamesStoreService';
import {
  fetchServerTriviaQuestions,
  loadCachedTriviaQuestions,
  subscribeKioskTriviaQuestionsSnapshot,
  TRIVIA_QUESTIONS_UPDATED_EVENT,
} from './services/triviaQuestionsService';
import { computeClientBilling } from './services/superAdminService';

const ACTIVE_CLIENT_STORAGE_KEY = 'tabletop_studio_active_client_id';

const NAV_TABS: {
  id: DashboardTab;
  label: string;
  mobileLabel: string;
  icon: typeof ImageIcon;
}[] = [
  { id: 'promotions', label: 'Promotions', mobileLabel: 'Promos', icon: ImageIcon },
  { id: 'menu', label: 'Menu', mobileLabel: 'Menu', icon: UtensilsCrossed },
  { id: 'specials', label: 'Daily Specials', mobileLabel: 'Specials', icon: Flame },
  { id: 'devices', label: 'Devices', mobileLabel: 'Devices', icon: Monitor },
  { id: 'media', label: 'Media', mobileLabel: 'Media', icon: FolderOpen },
  { id: 'google-review', label: 'Google Review', mobileLabel: 'Reviews', icon: QrCode },
  { id: 'ads', label: 'Ad Network', mobileLabel: 'Ads', icon: BadgeDollarSign },
  { id: 'trivia-night', label: 'Trivia Night', mobileLabel: 'Trivia Night', icon: Trophy },
];

type AppRoute = 'landing' | 'client' | 'admin' | 'emulator';

function resolveRoute(): AppRoute {
  if (typeof window === 'undefined') return 'landing';
  const p = window.location.pathname.replace(/\/+$/, '');
  if (p === '/emulator') return 'emulator';
  if (p === '/admin') return 'admin';
  if (p === '/client') return 'client';
  return 'landing';
}

function extractPairPinFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = new URLSearchParams(window.location.search).get('pairPin') || '';
    const digits = raw.replace(/\D/g, '');
    return /^\d{6}$/.test(digits) ? digits : null;
  } catch {
    return null;
  }
}

export default function App() {
  const [route, setRoute] = useState<AppRoute>(() => resolveRoute());
  const [pendingPairPin, setPendingPairPin] = useState<string | null>(() =>
    extractPairPinFromUrl()
  );

  const [activeClientId, setActiveClientId] = useState<string | null>(() => {
    try {
      return localStorage.getItem(ACTIVE_CLIENT_STORAGE_KEY);
    } catch {
      return null;
    }
  });
  const [adminInspectClientId, setAdminInspectClientId] = useState<string | null>(null);
  const [portalReloadKey, setPortalReloadKey] = useState(0);

  const updateActiveClientId = (nextId: string | null) => {
    setActiveClientId(nextId);
    try {
      if (nextId) {
        localStorage.setItem(ACTIVE_CLIENT_STORAGE_KEY, nextId);
      } else {
        localStorage.removeItem(ACTIVE_CLIENT_STORAGE_KEY);
      }
    } catch {
      // Ignore storage quota errors
    }
  };

  useEffect(() => {
    const handlePop = () => {
      setRoute(resolveRoute());
      const pinFromUrl = extractPairPinFromUrl();
      if (pinFromUrl) {
        setPendingPairPin(pinFromUrl);
      }
    };
    window.addEventListener('popstate', handlePop);
    return () => window.removeEventListener('popstate', handlePop);
  }, []);

  const navigate = (nextRoute: AppRoute) => {
    const path = nextRoute === 'landing' ? '/' : `/${nextRoute}`;
    if (window.location.pathname !== path) {
      window.history.pushState(null, '', path);
    }
    setRoute(nextRoute);
  };

  const handleConsumePairPin = useCallback(() => {
    setPendingPairPin(null);
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('pairPin')) {
        url.searchParams.delete('pairPin');
        const nextUrl = url.pathname + (url.searchParams.toString() ? `?${url.searchParams.toString()}` : '') + url.hash;
        window.history.replaceState(null, '', nextUrl);
      }
    } catch {
      // Ignore history errors
    }
  }, []);

  if (route === 'emulator') {
    return <StandaloneEmulatorPage />;
  }

  return (
    <ErrorBoundary>
      <AuthProvider>
        <AuthenticatedAppRouter
          route={route}
          navigate={navigate}
          activeClientId={activeClientId}
          adminInspectClientId={adminInspectClientId}
          portalReloadKey={portalReloadKey}
          pendingPairPin={pendingPairPin}
          onConsumePairPin={handleConsumePairPin}
          onActiveClientIdChange={updateActiveClientId}
          onAdminInspectClientChange={setAdminInspectClientId}
          onBumpPortalReloadKey={() => setPortalReloadKey((k) => k + 1)}
        />
      </AuthProvider>
    </ErrorBoundary>
  );
}

function AuthenticatedAppRouter({
  route,
  navigate,
  activeClientId,
  adminInspectClientId,
  portalReloadKey,
  pendingPairPin,
  onConsumePairPin,
  onActiveClientIdChange,
  onAdminInspectClientChange,
  onBumpPortalReloadKey,
}: {
  route: AppRoute;
  navigate: (nextRoute: AppRoute) => void;
  activeClientId: string | null;
  adminInspectClientId: string | null;
  portalReloadKey: number;
  pendingPairPin: string | null;
  onConsumePairPin: () => void;
  onActiveClientIdChange: (clientId: string | null) => void;
  onAdminInspectClientChange: (clientId: string | null) => void;
  onBumpPortalReloadKey: () => void;
}) {
  const { user, authReady, isSuperAdmin, portalIntent } = useAuth();

  // Clear stale client session pointers when user signs out
  useEffect(() => {
    if (authReady && !user) {
      onActiveClientIdChange(null);
      onAdminInspectClientChange(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, user?.uid]);

  // Route authenticated users landing on '/' cleanly into their respective portal
  useEffect(() => {
    if (!authReady || !user) return;
    if (route === 'landing') {
      if (isSuperAdmin && portalIntent === 'admin' && !pendingPairPin) {
        navigate('admin');
      } else {
        navigate('client');
      }
    }
  }, [authReady, user, isSuperAdmin, portalIntent, pendingPairPin, route, navigate]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-sm text-slate-500">Checking session...</div>
      </div>
    );
  }

  if (route === 'admin') {
    return (
      <SuperAdminDashboard
        onNavigateLanding={() => navigate('landing')}
        onNavigateClientPortal={() => {
          onAdminInspectClientChange(null);
          navigate('client');
        }}
        onOpenClientInPortal={(loadedState, clientId) => {
          savePortalState(loadedState, clientId);
          onActiveClientIdChange(clientId);
          onAdminInspectClientChange(clientId);
          onBumpPortalReloadKey();
          navigate('client');
        }}
      />
    );
  }

  if (!user) {
    return (
      <LandingAuthPage
        initialPortal={route === 'client' || pendingPairPin ? 'client' : portalIntent}
        pendingPairPin={pendingPairPin}
      />
    );
  }

  if (route === 'landing') {
    if (isSuperAdmin && portalIntent === 'admin' && !pendingPairPin) {
      return (
        <SuperAdminDashboard
          onNavigateLanding={() => navigate('landing')}
          onNavigateClientPortal={() => {
            onAdminInspectClientChange(null);
            navigate('client');
          }}
          onOpenClientInPortal={(loadedState, clientId) => {
            savePortalState(loadedState, clientId);
            onActiveClientIdChange(clientId);
            onAdminInspectClientChange(clientId);
            onBumpPortalReloadKey();
            navigate('client');
          }}
        />
      );
    }
  }

  return (
    <ClientPortalDashboard
      key={`${user.uid}-${portalReloadKey}`}
      activeClientId={activeClientId}
      adminInspectClientId={adminInspectClientId}
      pendingPairPin={pendingPairPin}
      onConsumePairPin={onConsumePairPin}
      onActiveClientIdChange={onActiveClientIdChange}
      onExitToLanding={() => navigate('landing')}
      onNavigateAdmin={() => {
        onAdminInspectClientChange(null);
        navigate('admin');
      }}
    />
  );
}

function ClientPortalDashboard({
  activeClientId,
  adminInspectClientId,
  pendingPairPin,
  onConsumePairPin,
  onActiveClientIdChange,
  onExitToLanding,
  onNavigateAdmin,
}: {
  activeClientId: string | null;
  adminInspectClientId: string | null;
  pendingPairPin: string | null;
  onConsumePairPin: () => void;
  onActiveClientIdChange: (clientId: string | null) => void;
  onExitToLanding: () => void;
  onNavigateAdmin: () => void;
}) {
  const {
    user,
    isSuperAdmin,
    isBootstrapAdmin,
    consumePendingVenueName,
    signOut,
  } = useAuth();

  const initialScopeKey = adminInspectClientId || activeClientId || user?.uid || null;
  const [state, setState] = useState<PortalState>(() => loadPortalState(initialScopeKey));
  const [clientAccounts, setClientAccounts] = useState<ClientAccount[]>([]);
  const [cloudMediaAssets, setCloudMediaAssets] = useState<MediaAssetRecord[]>([]);
  const [workspaceLoading, setWorkspaceLoading] = useState(true);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<DashboardTab>('promotions');
  const [emulatorMode, setEmulatorMode] = useState<EmulatorMode>('attract');
  const [mobilePane, setMobilePane] = useState<'editor' | 'emulator'>('editor');
  const [focusedPromoId, setFocusedPromoId] = useState<string | null>(null);
  const [previewNonce, setPreviewNonce] = useState(0);
  const [focusedCategoryId, setFocusedCategoryId] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [createMenuOpen, setCreateMenuOpen] = useState(false);
  const [publishStatus, setPublishStatus] = useState<'idle' | 'publishing' | 'synced' | 'error'>(
    'idle'
  );
  const [cloudSyncState, setCloudSyncState] = useState<'idle' | 'syncing' | 'synced' | 'error'>(
    'idle'
  );
  const [cloudSyncError, setCloudSyncError] = useState<string | null>(null);
  const [hasUnpublishedChanges, setHasUnpublishedChanges] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [networkAds, setNetworkAds] = useState<AdminNetworkAd[]>([]);
  const [storeGames, setStoreGames] = useState<StoreGameRecord[]>(() =>
    loadCachedStoreGames(user?.uid)
  );
  const [triviaQuestions, setTriviaQuestions] = useState<TriviaQuestionRecord[]>(() =>
    loadCachedTriviaQuestions()
  );

  const latestStateRef = useRef<PortalState>(state);
  latestStateRef.current = state;
  const hydratedClientIdRef = useRef<string | null>(null);
  const publicDisplayKeyRef = useRef<string | null>(null);
  const draftDirtyRef = useRef(false);
  const draftVersionRef = useRef(0);
  const syncTimerRef = useRef<number | null>(null);
  const syncPromiseRef = useRef<Promise<void> | null>(null);
  const syncRequestedAgainRef = useRef(false);

  // Jump straight to Devices -> Pair Screen if user arrived via scanning tabletop QR
  useEffect(() => {
    if (pendingPairPin) {
      setActiveTab('devices');
      setMobilePane('editor');
      setCreateMenuOpen(false);
    }
  }, [pendingPairPin]);

  useEffect(() => {
    if (!createMenuOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setCreateMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [createMenuOpen]);

  useEffect(() => {
    if (!user) return;
    let active = true;
    let hasCollectionAds = false;
    let hasSnapshotFallbackAds = false;

    void fetchServerNetworkAds().then((ads) => {
      if (!active || hasCollectionAds || hasSnapshotFallbackAds) return;
      if (Array.isArray(ads) && ads.length > 0) {
        setNetworkAds(ads);
      }
    });

    const unsubCollection = subscribeActiveNetworkAds(
      (ads) => {
        if (!active) return;
        hasCollectionAds = true;
        if (ads.length > 0 || !hasSnapshotFallbackAds) {
          setNetworkAds(ads);
        }
      },
      () => {
        // Fallback to kioskNetworkAds/active snapshot or server cache
      }
    );

    const unsubKioskAds = onSnapshot(
      doc(db, 'kioskNetworkAds', 'active'),
      (snap) => {
        if (!active || !snap.exists()) return;
        const data = snap.data() as { ads?: AdminNetworkAd[] };
        if (!Array.isArray(data.ads) || data.ads.length === 0) return;
        const activeRows = data.ads.filter((ad) => ad.active !== false);
        if (activeRows.length === 0) return;
        hasSnapshotFallbackAds = true;
        if (!hasCollectionAds) {
          setNetworkAds(activeRows);
        } else {
          setNetworkAds((prev) => (prev.length > 0 ? prev : activeRows));
        }
      },
      () => {
        // Non-blocking fallback
      }
    );

    return () => {
      active = false;
      unsubCollection();
      unsubKioskAds();
    };
  }, [user?.uid]);

  useEffect(() => {
    let active = true;
    void fetchServerStoreGames().then((games) => {
      if (active && games) {
        setStoreGames(games);
      }
    });

    const handleLocalGamesUpdate = (event: Event) => {
      const customEvent = event as CustomEvent<StoreGameRecord[]>;
      if (Array.isArray(customEvent.detail)) {
        setStoreGames(customEvent.detail);
      }
    };
    window.addEventListener(STORE_GAMES_UPDATED_EVENT, handleLocalGamesUpdate);

    const unsubGames = subscribeKioskGamesSnapshot(
      (games) => {
        if (active) setStoreGames(games);
      },
      () => {
        // Non-blocking fallback to server/local cache
      }
    );

    return () => {
      active = false;
      window.removeEventListener(STORE_GAMES_UPDATED_EVENT, handleLocalGamesUpdate);
      unsubGames();
    };
  }, [user?.uid]);

  useEffect(() => {
    let active = true;
    void fetchServerTriviaQuestions().then((questions) => {
      if (active && questions) {
        setTriviaQuestions(questions);
      }
    });

    const handleLocalTriviaUpdate = (event: Event) => {
      const customEvent = event as CustomEvent<TriviaQuestionRecord[]>;
      if (Array.isArray(customEvent.detail)) {
        setTriviaQuestions(customEvent.detail);
      }
    };
    window.addEventListener(TRIVIA_QUESTIONS_UPDATED_EVENT, handleLocalTriviaUpdate);

    const unsubTrivia = subscribeKioskTriviaQuestionsSnapshot(
      (questions) => {
        if (active) setTriviaQuestions(questions);
      },
      () => {
        // Non-blocking fallback to server/local cache
      }
    );

    return () => {
      active = false;
      window.removeEventListener(TRIVIA_QUESTIONS_UPDATED_EVENT, handleLocalTriviaUpdate);
      unsubTrivia();
    };
  }, [user?.uid]);

  const resolvedClientId = activeClientId || state.venue.clientId || null;

  const flushCloudSync = useCallback(
    async (explicitPayload?: PortalState) => {
      if (!user) return;
      if (syncTimerRef.current !== null) {
        window.clearTimeout(syncTimerRef.current);
        syncTimerRef.current = null;
      }

      if (explicitPayload) {
        latestStateRef.current = explicitPayload;
      }

      const candidateClientId =
        hydratedClientIdRef.current ||
        activeClientId ||
        latestStateRef.current.venue.clientId;
      if (!candidateClientId) return;

      if (syncPromiseRef.current) {
        syncRequestedAgainRef.current = true;
        return syncPromiseRef.current;
      }

      const runSyncLoop = async () => {
        do {
          syncRequestedAgainRef.current = false;
          const versionAtStart = draftVersionRef.current;
          const payloadToSync = latestStateRef.current;
          const targetClientId =
            hydratedClientIdRef.current ||
            activeClientId ||
            payloadToSync.venue.clientId ||
            slugifyClientId(payloadToSync.venue.name);

          setCloudSyncState('syncing');
          setCloudSyncError(null);

          const inputPromoUrlMap = new Map(
            payloadToSync.promotions.map((p) => [p.id, p.mediaUrl])
          );
          const inputMenuUrlMap = new Map(
            payloadToSync.menuItems.map((m) => [m.id, m.mediaUrl])
          );
          const inputSpecialUrlMap = new Map(
            payloadToSync.specials.map((s) => [s.id, s.mediaUrl])
          );
          const inputPosterUrl = payloadToSync.googleReview?.posterMediaUrl;

          try {
            const syncResult = await syncClientTablesToFirestore({
              uid: user.uid,
              userEmail: user.email ?? '',
              isAdmin: isSuperAdmin,
              isBootstrapAdmin,
              clientId: targetClientId,
              portalState: payloadToSync,
            });

            hydratedClientIdRef.current = syncResult.clientId;
            publicDisplayKeyRef.current = syncResult.publicDisplayKey;
            onActiveClientIdChange(syncResult.clientId);
            setCloudMediaAssets(syncResult.mediaAssets);

            // Merge only resolved media URLs and canonical clientId without clobbering newer edits
            let mergedForKiosk: PortalState = {
              ...syncResult.resolvedPortalState,
              venue: {
                ...syncResult.resolvedPortalState.venue,
                clientId: syncResult.clientId,
              },
            };

            setState((prev) => {
              const promoMap = new Map(
                syncResult.resolvedPortalState.promotions.map((p) => [p.id, p])
              );
              const menuMap = new Map(
                syncResult.resolvedPortalState.menuItems.map((m) => [m.id, m])
              );
              const specialMap = new Map(
                syncResult.resolvedPortalState.specials.map((s) => [s.id, s])
              );
              const resolvedPosterUrl =
                syncResult.resolvedPortalState.googleReview?.posterMediaUrl;
              const resolvedPosterAssetId =
                syncResult.resolvedPortalState.googleReview?.posterMediaAssetId;

              const next: PortalState = {
                ...prev,
                venue: {
                  ...prev.venue,
                  clientId: syncResult.clientId,
                },
                promotions: prev.promotions.map((p) => {
                  const resolved = promoMap.get(p.id);
                  const syncedInput = inputPromoUrlMap.get(p.id);
                  if (!resolved || p.mediaUrl !== syncedInput) return p;
                  const nextUrl =
                    resolved.mediaUrl && resolved.mediaUrl !== syncedInput
                      ? resolved.mediaUrl
                      : p.mediaUrl;
                  const nextAssetId = resolved.mediaAssetId || p.mediaAssetId;
                  return nextUrl !== p.mediaUrl || nextAssetId !== p.mediaAssetId
                    ? { ...p, mediaUrl: nextUrl, mediaAssetId: nextAssetId }
                    : p;
                }),
                menuItems: prev.menuItems.map((m) => {
                  const resolved = menuMap.get(m.id);
                  const syncedInput = inputMenuUrlMap.get(m.id);
                  if (!resolved || m.mediaUrl !== syncedInput) return m;
                  const nextUrl =
                    resolved.mediaUrl && resolved.mediaUrl !== syncedInput
                      ? resolved.mediaUrl
                      : m.mediaUrl;
                  const nextAssetId = resolved.mediaAssetId || m.mediaAssetId;
                  return nextUrl !== m.mediaUrl || nextAssetId !== m.mediaAssetId
                    ? { ...m, mediaUrl: nextUrl, mediaAssetId: nextAssetId }
                    : m;
                }),
                specials: prev.specials.map((s) => {
                  const resolved = specialMap.get(s.id);
                  const syncedInput = inputSpecialUrlMap.get(s.id);
                  if (!resolved || s.mediaUrl !== syncedInput) return s;
                  const nextUrl =
                    resolved.mediaUrl && resolved.mediaUrl !== syncedInput
                      ? resolved.mediaUrl
                      : s.mediaUrl;
                  const nextAssetId = resolved.mediaAssetId || s.mediaAssetId;
                  return nextUrl !== s.mediaUrl || nextAssetId !== s.mediaAssetId
                    ? { ...s, mediaUrl: nextUrl, mediaAssetId: nextAssetId }
                    : s;
                }),
                ...(prev.googleReview &&
                prev.googleReview.posterMediaUrl === inputPosterUrl &&
                ((resolvedPosterUrl && resolvedPosterUrl !== inputPosterUrl) ||
                  (resolvedPosterAssetId &&
                    resolvedPosterAssetId !== prev.googleReview.posterMediaAssetId))
                  ? {
                      googleReview: {
                        ...prev.googleReview,
                        ...(resolvedPosterUrl ? { posterMediaUrl: resolvedPosterUrl } : {}),
                        ...(resolvedPosterAssetId
                          ? { posterMediaAssetId: resolvedPosterAssetId }
                          : {}),
                      },
                    }
                  : {}),
              };

              latestStateRef.current = next;
              mergedForKiosk = next;
              savePortalState(next, syncResult.clientId);
              return next;
            });

            // Push live auto-sync updates independently so a single device-link hiccup never blocks kioskDisplays
            const pairedDevices = mergedForKiosk.devices.filter((d) => Boolean(d.kioskToken));
            const kioskResults = await Promise.allSettled([
              syncPublicKioskDisplayToFirestore({
                uid: user.uid,
                clientId: syncResult.clientId,
                displayKey: syncResult.publicDisplayKey,
                portalState: mergedForKiosk,
              }),
              publishClientToKiosks({
                clientId: syncResult.clientId,
                displayKey: syncResult.publicDisplayKey,
                state: mergedForKiosk,
                devices: mergedForKiosk.devices,
              }),
              ...pairedDevices.map((d) =>
                upsertKioskLinkInFirestore({
                  kioskToken: d.kioskToken!,
                  clientId: syncResult.clientId,
                  displayKey: syncResult.publicDisplayKey,
                  deviceId: d.id,
                  deviceName: d.name,
                  locationZone: d.locationZone,
                  orientation: d.orientation,
                  status: d.status,
                  uid: user.uid,
                  clientContactEmail: user.email ?? '',
                })
              ),
            ]);

            if (kioskResults[0].status === 'rejected') {
              console.error('Failed to sync kioskDisplays document:', kioskResults[0].reason);
            }

            if (draftVersionRef.current === versionAtStart) {
              draftDirtyRef.current = false;
              setCloudSyncState('synced');
            } else {
              syncRequestedAgainRef.current = true;
            }
          } catch (err) {
            setCloudSyncState('error');
            setCloudSyncError(
              err instanceof Error ? err.message : 'Unable to sync venue tables to cloud.'
            );
            syncRequestedAgainRef.current = false;
          }
        } while (syncRequestedAgainRef.current);
      };

      const promise = runSyncLoop().finally(() => {
        syncPromiseRef.current = null;
      });
      syncPromiseRef.current = promise;
      return promise;
    },
    [user, activeClientId, isSuperAdmin, isBootstrapAdmin, onActiveClientIdChange]
  );

  const scheduleAutoCloudSync = useCallback(() => {
    if (!user || !hydratedClientIdRef.current) return;
    if (syncTimerRef.current !== null) {
      window.clearTimeout(syncTimerRef.current);
    }
    syncTimerRef.current = window.setTimeout(() => {
      syncTimerRef.current = null;
      void flushCloudSync();
    }, 50);
  }, [user, flushCloudSync]);

  // Flush any pending draft sync if user leaves or refreshes the page
  useEffect(() => {
    const flushIfNeeded = () => {
      if (draftDirtyRef.current || syncTimerRef.current !== null) {
        void flushCloudSync();
      }
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushIfNeeded();
      }
    };
    window.addEventListener('pagehide', flushIfNeeded);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', flushIfNeeded);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (syncTimerRef.current !== null) {
        window.clearTimeout(syncTimerRef.current);
        syncTimerRef.current = null;
      }
    };
  }, [flushCloudSync]);

  // Load or provision the authenticated client's own Firestore workspace
  useEffect(() => {
    if (!user) return;
    let active = true;
    hydratedClientIdRef.current = null;

    const hydrateWorkspace = async () => {
      setWorkspaceLoading(true);
      setWorkspaceError(null);
      try {
        if (isSuperAdmin && adminInspectClientId) {
          const [bundle, accessibleAccounts] = await Promise.all([
            fetchClientTablesFromFirestore({
              clientId: adminInspectClientId,
              uid: user.uid,
              userEmail: user.email ?? '',
              isBootstrapAdmin,
            }),
            fetchClientAccountsForUser(
              user.uid,
              user.email ?? '',
              isBootstrapAdmin
            ).catch(() => [] as ClientAccount[]),
          ]);
          const rawPortal = clientTablesToPortalState(bundle);
          const needsCategoryMigration = hasLegacyDefaultCategories(
            rawPortal.categories,
            rawPortal.menuItems
          );
          const normalizedPortal = migrateLegacyDefaultCategories({
            ...rawPortal,
            venue: { ...rawPortal.venue, clientId: bundle.account.id },
          });
          const hydrated = await hydratePortalMedia(normalizedPortal);
          if (!active) return;
          hydratedClientIdRef.current = bundle.account.id;
          publicDisplayKeyRef.current = bundle.account.publicDisplayKey ?? null;
          const mergedAccounts = accessibleAccounts.some((a) => a.id === bundle.account.id)
            ? accessibleAccounts
            : [bundle.account, ...accessibleAccounts];
          setClientAccounts(mergedAccounts);
          setCloudMediaAssets(bundle.mediaAssets);
          onActiveClientIdChange(bundle.account.id);
          if (draftDirtyRef.current) {
            setState((prev) => ({
              ...prev,
              venue: { ...prev.venue, clientId: bundle.account.id },
            }));
            void flushCloudSync();
          } else {
            latestStateRef.current = hydrated;
            setState(hydrated);
            savePortalState(hydrated, bundle.account.id);
            setHasUnpublishedChanges(false);
            setCloudSyncState('synced');
            if (needsCategoryMigration || needsCloudMediaMigration(hydrated)) {
              scheduleAutoCloudSync();
            } else {
              void hasMissingCloudMedia(hydrated).then((missing) => {
                if (active && missing) {
                  scheduleAutoCloudSync();
                }
              });
            }
          }
          return;
        }

        const pendingVenueName = consumePendingVenueName();
        const workspace = await loadOrProvisionClientWorkspace({
          uid: user.uid,
          userEmail: user.email ?? '',
          displayName: user.displayName,
          preferredClientId: activeClientId,
          pendingVenueName,
          isBootstrapAdmin,
        });

        const needsCategoryMigration = hasLegacyDefaultCategories(
          workspace.portalState.categories,
          workspace.portalState.menuItems
        );
        const migratedPortal = migrateLegacyDefaultCategories(workspace.portalState);
        const hydrated = await hydratePortalMedia(migratedPortal);
        if (!active) return;
        hydratedClientIdRef.current = workspace.clientId;
        publicDisplayKeyRef.current = workspace.publicDisplayKey ?? null;
        setClientAccounts(workspace.accounts);
        setCloudMediaAssets(workspace.mediaAssets);
        onActiveClientIdChange(workspace.clientId);
        if (draftDirtyRef.current) {
          setState((prev) => ({
            ...prev,
            venue: { ...prev.venue, clientId: workspace.clientId },
          }));
          void flushCloudSync();
        } else {
          latestStateRef.current = hydrated;
          setState(hydrated);
          savePortalState(hydrated, workspace.clientId);
          setHasUnpublishedChanges(false);
          setCloudSyncState('synced');
          if (needsCategoryMigration || needsCloudMediaMigration(hydrated)) {
            scheduleAutoCloudSync();
          } else {
            void hasMissingCloudMedia(hydrated).then((missing) => {
              if (active && missing) {
                scheduleAutoCloudSync();
              }
            });
          }
        }
      } catch (err) {
        if (!active) return;
        setWorkspaceError(
          err instanceof Error ? err.message : 'Unable to load your venue workspace.'
        );
      } finally {
        if (active) {
          setWorkspaceLoading(false);
        }
      }
    };

    void hydrateWorkspace();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid, user?.email, adminInspectClientId, isSuperAdmin]);

  useEffect(() => {
    if (!user || !resolvedClientId || workspaceLoading) return;
    let active = true;
    void getDoc(doc(db, 'clientAccounts', resolvedClientId))
      .then((snap) => {
        if (!active || !snap.exists()) return;
        const acc = snap.data() as ClientAccount;
        setState((prev) => {
          const remoteGr = acc.googleReview;
          const shouldSyncGr = Boolean(
            remoteGr?.connected &&
              (!prev.googleReview?.connected ||
                (remoteGr.updatedAt &&
                  (!prev.googleReview?.updatedAt ||
                    remoteGr.updatedAt > prev.googleReview.updatedAt)))
          );
          if (
            prev.adMonetization.optedIn === Boolean(acc.adProgramOptedIn) &&
            prev.venue.clientId === resolvedClientId &&
            !shouldSyncGr
          ) {
            return prev;
          }
          return {
            ...prev,
            venue: {
              ...prev.venue,
              clientId: resolvedClientId,
            },
            ...(shouldSyncGr && remoteGr ? { googleReview: remoteGr } : {}),
            adMonetization: {
              ...prev.adMonetization,
              optedIn: Boolean(acc.adProgramOptedIn),
            },
          };
        });
      })
      .catch(() => {
        // Client doc may not exist in Firestore yet
      });
    return () => {
      active = false;
    };
  }, [user?.uid, resolvedClientId, workspaceLoading]);

  const clientNetworkAds = useMemo(
    () => filterNetworkAdsForClient(networkAds, resolvedClientId, state.venue.name),
    [networkAds, resolvedClientId, state.venue.name]
  );

  const clientGames = useMemo(
    () => filterGamesForClient(storeGames, resolvedClientId, state.venue.name),
    [storeGames, resolvedClientId, state.venue.name]
  );

  // Persist structured portal edits scoped to the active client
  useEffect(() => {
    if (workspaceLoading) return;
    const scopeKey = hydratedClientIdRef.current || resolvedClientId || user?.uid;
    if (scopeKey) {
      savePortalState(state, scopeKey);
    }
  }, [state, resolvedClientId, user?.uid, workspaceLoading]);

  const updateDraftState = (updater: (prev: PortalState) => PortalState) => {
    draftVersionRef.current += 1;
    draftDirtyRef.current = true;
    setState((prev) => {
      const next = updater(prev);
      latestStateRef.current = next;
      const scopeKey = hydratedClientIdRef.current || resolvedClientId || user?.uid;
      if (scopeKey) {
        savePortalState(next, scopeKey);
      }
      return next;
    });
    setHasUnpublishedChanges(true);
    scheduleAutoCloudSync();
  };

  const handleSwitchClientVenue = async (nextClientId: string) => {
    if (!user || !nextClientId || nextClientId === resolvedClientId) return;
    if (draftDirtyRef.current) {
      await flushCloudSync();
    }
    setWorkspaceLoading(true);
    setWorkspaceError(null);
    try {
      const bundle = await fetchClientTablesFromFirestore({
        clientId: nextClientId,
        uid: user.uid,
        userEmail: user.email ?? '',
        isBootstrapAdmin,
      });
      const rawPortal = clientTablesToPortalState(bundle);
      const needsCategoryMigration = hasLegacyDefaultCategories(
        rawPortal.categories,
        rawPortal.menuItems
      );
      const hydrated = await hydratePortalMedia(
        migrateLegacyDefaultCategories({
          ...rawPortal,
          venue: { ...rawPortal.venue, clientId: nextClientId },
        })
      );
      hydratedClientIdRef.current = nextClientId;
      publicDisplayKeyRef.current = bundle.account.publicDisplayKey ?? null;
      draftDirtyRef.current = false;
      onActiveClientIdChange(nextClientId);
      latestStateRef.current = hydrated;
      setCloudMediaAssets(bundle.mediaAssets);
      setState(hydrated);
      savePortalState(hydrated, nextClientId);
      setHasUnpublishedChanges(false);
      setCloudSyncState('synced');
      if (needsCategoryMigration || needsCloudMediaMigration(hydrated)) {
        scheduleAutoCloudSync();
      } else {
        void hasMissingCloudMedia(hydrated).then((missing) => {
          if (missing && hydratedClientIdRef.current === nextClientId) {
            scheduleAutoCloudSync();
          }
        });
      }
    } catch (err) {
      setWorkspaceError(
        err instanceof Error ? err.message : 'Unable to switch venue workspace.'
      );
    } finally {
      setWorkspaceLoading(false);
    }
  };

  const handleTabSelect = (tab: DashboardTab) => {
    setActiveTab(tab);
    if (tab === 'promotions') setEmulatorMode('attract');
    if (tab === 'menu') setEmulatorMode('menu');
    if (tab === 'specials') setEmulatorMode('specials');
    if (tab === 'ads') setEmulatorMode('ad-slot');
    if (tab === 'trivia-night') setEmulatorMode('games');
  };

  const syncPortalToCloud = async (portalPayload: PortalState) => {
    await flushCloudSync(portalPayload);
  };

  const handlePairDeviceWithPin = async (input: PairPhysicalScreenInput) => {
    if (!user) {
      throw new Error('You must be signed in to pair tabletop screens.');
    }
    const targetClientId =
      hydratedClientIdRef.current ||
      resolvedClientId ||
      slugifyClientId(latestStateRef.current.venue.name);
    const displayKey = await ensureClientPublicDisplayKey(
      targetClientId,
      publicDisplayKeyRef.current
    );
    publicDisplayKeyRef.current = displayKey;

    const currentSnapshot: PortalState = {
      ...latestStateRef.current,
      venue: {
        ...latestStateRef.current.venue,
        clientId: targetClientId,
      },
    };

    // Ensure display payload is published BEFORE claiming so the tablet receives live data immediately
    await syncPublicKioskDisplayToFirestore({
      uid: user.uid,
      clientId: targetClientId,
      displayKey,
      portalState: currentSnapshot,
    });
    await publishClientToKiosks({
      clientId: targetClientId,
      displayKey,
      state: currentSnapshot,
      devices: currentSnapshot.devices,
    });

    const claim = await claimKioskDeviceWithPin({
      pin: input.pin,
      clientId: targetClientId,
      publicDisplayKey: displayKey,
      deviceName: input.name,
      locationZone: input.locationZone,
      orientation: input.orientation,
      venueName: currentSnapshot.venue.name,
    });

    const newDevice: TabletopDevice = {
      id: claim.deviceId,
      name: input.name,
      locationZone: input.locationZone,
      orientation: input.orientation,
      pairingCode: claim.pairingCode,
      status: 'active',
      kioskToken: claim.kioskToken,
      pairedAt: new Date().toISOString(),
    };

    await upsertKioskLinkInFirestore({
      kioskToken: claim.kioskToken,
      clientId: targetClientId,
      displayKey,
      deviceId: claim.deviceId,
      deviceName: input.name,
      locationZone: input.locationZone,
      orientation: input.orientation,
      status: 'active',
      uid: user.uid,
      clientContactEmail: user.email ?? '',
    });

    updateDraftState((prev) => {
      const nextDevices = [newDevice, ...prev.devices];
      return {
        ...prev,
        devices: nextDevices,
        venue: {
          ...prev.venue,
          clientId: targetClientId,
          unitCount: countActiveDevices(nextDevices),
        },
      };
    });
  };

  const handleUnpairDevice = async (device: TabletopDevice) => {
    if (resolvedClientId && device.kioskToken) {
      await unpairKioskDevice({
        clientId: resolvedClientId,
        kioskToken: device.kioskToken,
        deviceId: device.id,
      });
    }
    updateDraftState((prev) => {
      const nextDevices = prev.devices.filter((d) => d.id !== device.id);
      return {
        ...prev,
        devices: nextDevices,
        venue: {
          ...prev.venue,
          unitCount: countActiveDevices(nextDevices),
        },
      };
    });
  };

  const handlePublish = async () => {
    setPublishStatus('publishing');
    try {
      const payloadToPublish: PortalState =
        resolvedClientId && state.venue.clientId !== resolvedClientId
          ? {
              ...state,
              venue: { ...state.venue, clientId: resolvedClientId },
            }
          : state;
      const result = await publishPortalState(payloadToPublish);
      latestStateRef.current = result.resolvedState;
      setState(result.resolvedState);
      setHasUnpublishedChanges(false);
      setPublishStatus('synced');
      if (user) {
        await flushCloudSync(result.resolvedState);
      }
      window.setTimeout(() => setPublishStatus('idle'), 2800);
    } catch {
      setPublishStatus('error');
      window.setTimeout(() => setPublishStatus('idle'), 3000);
    }
  };

  const handleResetDraft = () => {
    const scopeKey = resolvedClientId || user?.uid;
    void clearAllPortalStorage(scopeKey).then(async () => {
      if (user && resolvedClientId) {
        try {
          const bundle = await fetchClientTablesFromFirestore({
            clientId: resolvedClientId,
            uid: user.uid,
            userEmail: user.email ?? '',
            isBootstrapAdmin,
          });
          const restored = await hydratePortalMedia(clientTablesToPortalState(bundle));
          setCloudMediaAssets(bundle.mediaAssets);
          setState(restored);
          setHasUnpublishedChanges(false);
          return;
        } catch {
          // Fall back to clean blank venue state below
        }
      }
      setCloudMediaAssets([]);
      setState({
        ...SEED_PORTAL_STATE,
        venue: {
          ...SEED_PORTAL_STATE.venue,
          clientId: resolvedClientId ?? undefined,
          name: state.venue.name,
        },
      });
      setHasUnpublishedChanges(false);
      setEmulatorMode('attract');
      setFocusedPromoId(null);
      setFocusedCategoryId(null);
    });
  };

  const handleCopyEmulatorUrl = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/emulator`);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleSignOut = async () => {
    onActiveClientIdChange(null);
    await signOut();
    onExitToLanding();
  };

  const deleteStoredMediaEntries = async (entries: StoredMediaEntry[]) => {
    if (entries.length === 0) return;

    const serverFilenames = new Set<string>();
    const assetIds = new Set<string>();
    const cloudMediaKeys = new Set<string>();
    const promoIds = new Set<string>();
    const specialIds = new Set<string>();
    const menuIds = new Set<string>();
    let clearsGoogleReview = false;

    entries.forEach((entry) => {
      if (entry.serverFilename) {
        serverFilenames.add(entry.serverFilename);
      }
      if (entry.assetId) {
        assetIds.add(entry.assetId);
      }
      const cloudKey = extractCloudMediaKey(
        entry.serverUrl ?? entry.previewUrl,
        entry.assetId
      );
      if (cloudKey) {
        cloudMediaKeys.add(cloudKey);
      }
      entry.usages.forEach((usage) => {
        if (usage.sourceType === 'promotion') promoIds.add(usage.sourceId);
        if (usage.sourceType === 'special') specialIds.add(usage.sourceId);
        if (usage.sourceType === 'menu') menuIds.add(usage.sourceId);
        if (usage.sourceType === 'google-review') clearsGoogleReview = true;
      });
    });

    await Promise.all([
      ...Array.from(serverFilenames).map((filename) =>
        fetch(`/api/media/${encodeURIComponent(filename)}`, {
          method: 'DELETE',
        }).catch(() => null)
      ),
      ...Array.from(assetIds).map((assetId) => deleteMediaBlob(assetId)),
      ...Array.from(cloudMediaKeys).map((mediaKey) => deleteCloudMediaBlob(mediaKey)),
    ]);

    setCloudMediaAssets((prev) =>
      prev.filter((record) => {
        if (assetIds.has(record.id)) return false;
        const recordCloudKey = extractCloudMediaKey(record.url, record.id);
        if (recordCloudKey && cloudMediaKeys.has(recordCloudKey)) return false;
        if (record.sourceType === 'promotion' && promoIds.has(record.sourceId)) return false;
        if (record.sourceType === 'special' && specialIds.has(record.sourceId)) return false;
        if (record.sourceType === 'menu' && menuIds.has(record.sourceId)) return false;
        if (record.url) {
          for (const filename of serverFilenames) {
            if (record.url.includes(`/${filename}`)) return false;
          }
        }
        return true;
      })
    );

    const matchesGoogleReviewPoster = (
      gr: PortalState['googleReview']
    ): boolean => {
      if (!gr) return false;
      if (clearsGoogleReview) return true;
      if (gr.posterMediaAssetId && assetIds.has(gr.posterMediaAssetId)) return true;
      const posterCloudKey = extractCloudMediaKey(gr.posterMediaUrl, gr.posterMediaAssetId);
      if (posterCloudKey && cloudMediaKeys.has(posterCloudKey)) return true;
      if (gr.linkedPromotionId && promoIds.has(gr.linkedPromotionId)) return true;
      if (gr.posterMediaUrl) {
        for (const filename of serverFilenames) {
          if (gr.posterMediaUrl.endsWith(`/${filename}`)) return true;
        }
      }
      return false;
    };

    if (
      promoIds.size > 0 ||
      specialIds.size > 0 ||
      menuIds.size > 0 ||
      assetIds.size > 0 ||
      cloudMediaKeys.size > 0 ||
      serverFilenames.size > 0 ||
      clearsGoogleReview
    ) {
      updateDraftState((prev) => {
        const clearPoster = matchesGoogleReviewPoster(prev.googleReview);
        const removedLinkedPromo = Boolean(
          prev.googleReview?.linkedPromotionId &&
            promoIds.has(prev.googleReview.linkedPromotionId)
        );
        const nextGoogleReview =
          prev.googleReview && (clearPoster || removedLinkedPromo)
            ? {
                ...prev.googleReview,
                ...(clearPoster
                  ? { posterMediaUrl: '', posterMediaAssetId: '', linkedPromotionId: '' }
                  : {}),
                ...(removedLinkedPromo ? { linkedPromotionId: '' } : {}),
              }
            : prev.googleReview;

        return {
          ...prev,
          promotions:
            promoIds.size > 0
              ? prev.promotions.filter((p) => !promoIds.has(p.id))
              : prev.promotions,
          specials:
            specialIds.size > 0
              ? prev.specials.filter((s) => !specialIds.has(s.id))
              : prev.specials,
          menuItems:
            menuIds.size > 0
              ? prev.menuItems.map((m) =>
                  menuIds.has(m.id)
                    ? { ...m, mediaUrl: undefined, mediaAssetId: undefined }
                    : m
                )
              : prev.menuItems,
          ...(nextGoogleReview ? { googleReview: nextGoogleReview } : {}),
        };
      });
    }
  };

  const monthlyAdCredit = state.adMonetization.optedIn
    ? state.venue.unitCount * state.adMonetization.creditPerUnitMonthly
    : 0;

  const formattedPublishedTime = (() => {
    try {
      return new Date(state.venue.lastPublishedAt).toLocaleTimeString([], {
        hour: 'numeric',
        minute: '2-digit',
      });
    } catch {
      return 'Recently';
    }
  })();

  if (workspaceLoading && !hasSavedPortalState(initialScopeKey)) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-sm text-slate-500">Loading your venue dashboard...</div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Top Bar Contract: 3 clean zones separated by gap-8 */}
      <header className="md:sticky md:top-0 z-30 bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            handleTabSelect('promotions');
          }}
          className="text-lg font-display font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          Tabletop Studio
        </a>

        <nav
          aria-label="Portal sections"
          className="hidden md:flex items-center gap-3.5 lg:gap-5 xl:gap-6 min-w-0 overflow-x-auto text-sm font-medium"
        >
          {NAV_TABS.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleTabSelect(tab.id)}
                className={`py-5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'border-slate-900 text-slate-900'
                    : 'border-transparent text-slate-500 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={() => void handlePublish()}
            disabled={publishStatus === 'publishing'}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-70 ${
              publishStatus === 'synced'
                ? 'bg-emerald-700 text-white'
                : publishStatus === 'error'
                  ? 'bg-red-700 text-white'
                  : hasUnpublishedChanges
                    ? 'bg-amber-700 text-white hover:bg-amber-800'
                    : 'bg-slate-900 text-white hover:bg-slate-800'
            }`}
          >
            {publishStatus === 'synced' ? (
              <>
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                Published to /emulator
              </>
            ) : publishStatus === 'publishing' ? (
              <>
                <UploadCloud className="w-3.5 h-3.5" aria-hidden="true" />
                Publishing...
              </>
            ) : publishStatus === 'error' ? (
              <span>Retry Publish</span>
            ) : (
              <>
                <UploadCloud className="w-3.5 h-3.5" aria-hidden="true" />
                {hasUnpublishedChanges ? 'Publish Changes' : 'Publish to Devices'}
              </>
            )}
          </button>
        </div>
      </header>

      {/* Venue Workspace Toolbar */}
      <div className="border-b border-slate-200 bg-white/70 px-4 sm:px-6 lg:px-8 py-3 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 min-w-0">
          {clientAccounts.length > 1 ? (
            <select
              aria-label="Switch venue workspace"
              value={resolvedClientId ?? ''}
              onChange={(e) => void handleSwitchClientVenue(e.target.value)}
              className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-sm font-semibold text-slate-900 focus:border-amber-600 focus:outline-none"
            >
              {clientAccounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.businessName}
                </option>
              ))}
            </select>
          ) : (
            <h1 className="text-sm font-semibold text-slate-900 truncate">{state.venue.name}</h1>
          )}
          <div className="text-xs text-slate-500 tabular-nums">
            <span>{state.venue.unitCount} active tabletop units</span>
            <span className="mx-1.5" aria-hidden="true">·</span>
            <span className={state.adMonetization.optedIn ? 'text-emerald-700 font-medium' : ''}>
              {state.adMonetization.optedIn
                ? `Ad Credit −$${monthlyAdCredit.toFixed(2)}/mo`
                : 'Ad Network Opted Out'}
            </span>
            <span className="mx-1.5 hidden sm:inline" aria-hidden="true">·</span>
            <span className="hidden sm:inline">
              {hasUnpublishedChanges
                ? 'Unpublished draft edits'
                : `Last pushed ${formattedPublishedTime}`}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Mobile Split-Screen Pane Switcher (< lg) */}
          <div className="flex lg:hidden items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
            <button
              type="button"
              onClick={() => setMobilePane('editor')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap ${
                mobilePane === 'editor' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              Editor
            </button>
            <button
              type="button"
              onClick={() => setMobilePane('emulator')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap ${
                mobilePane === 'emulator' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              Live Emulator
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              handleTabSelect('devices');
              setMobilePane('editor');
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
              activeTab === 'devices'
                ? 'border-slate-900 bg-slate-900 text-white'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            Add Devices
            <span className="font-mono tabular-nums opacity-75">({state.devices.length})</span>
          </button>

          <a
            href="/emulator"
            target="_blank"
            rel="noopener noreferrer"
            className="hidden md:inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            Tabletop Setup
          </a>

          <button
            type="button"
            onClick={() => void syncPortalToCloud(state)}
            disabled={cloudSyncState === 'syncing'}
            title={
              cloudSyncError ||
              `Sync ${state.venue.name} tables to Firestore (${user?.email})`
            }
            className={`hidden md:inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
              cloudSyncState === 'synced'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                : cloudSyncState === 'error'
                  ? 'border-red-200 bg-red-50 text-red-700'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Cloud className="w-3.5 h-3.5" aria-hidden="true" />
            {cloudSyncState === 'syncing'
              ? 'Syncing DB...'
              : cloudSyncState === 'synced'
                ? 'DB Synced'
                : cloudSyncState === 'error'
                  ? 'Retry DB Sync'
                  : 'Sync to DB'}
          </button>

          {isSuperAdmin && (
            <button
              type="button"
              onClick={onNavigateAdmin}
              className="hidden md:inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-100 whitespace-nowrap shrink-0"
            >
              <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
              Return to Super Admin
            </button>
          )}

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="hidden md:inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            Venue Settings
          </button>

          <button
            type="button"
            onClick={() => void handleSignOut()}
            title={`Signed in as ${user?.email ?? ''}`}
            className="hidden md:inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            Sign Out
          </button>
        </div>
      </div>

      {(cloudSyncError || workspaceError) && (
        <div className="border-b border-red-200 bg-red-50 px-4 sm:px-6 lg:px-8 py-2 text-xs text-red-700 flex items-center justify-between gap-2">
          <span>{workspaceError || `Database sync notice: ${cloudSyncError}`}</span>
          <button
            type="button"
            onClick={() => {
              setCloudSyncError(null);
              setWorkspaceError(null);
            }}
            className="text-red-700 hover:underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Split-Screen Workspace */}
      <main className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-0">
        {/* Left Pane: Client Content & Monetization Dashboard */}
        <section
          aria-label="Content Editor"
          className={`lg:col-span-6 xl:col-span-6 border-r border-slate-200 bg-slate-50 px-4 sm:px-6 lg:px-8 py-6 pb-28 md:pb-8 lg:h-[calc(100vh-7.25rem)] lg:overflow-y-auto studio-scroll ${
            mobilePane === 'editor' ? 'block' : 'hidden lg:block'
          }`}
        >
          <div className="max-w-2xl mx-auto pb-4">
            {activeTab === 'promotions' && (
              <PromotionsManager
                promotions={state.promotions}
                onChange={(promotions) => updateDraftState((prev) => ({ ...prev, promotions }))}
                onPreviewSlide={(promoId, openEmulator = true) => {
                  setFocusedPromoId(promoId);
                  setPreviewNonce((n) => n + 1);
                  setEmulatorMode('attract');
                  if (openEmulator) {
                    setMobilePane('emulator');
                  }
                }}
              />
            )}

            {activeTab === 'menu' && (
              <MenuManager
                categories={state.categories}
                items={state.menuItems}
                onCategoriesChange={(categories) =>
                  updateDraftState((prev) => ({ ...prev, categories }))
                }
                onItemsChange={(menuItems) => updateDraftState((prev) => ({ ...prev, menuItems }))}
                onPreviewMenu={(categoryId, openEmulator = true) => {
                  if (categoryId) setFocusedCategoryId(categoryId);
                  setEmulatorMode('menu');
                  if (openEmulator) {
                    setMobilePane('emulator');
                  }
                }}
              />
            )}

            {activeTab === 'specials' && (
              <SpecialsManager
                specials={state.specials}
                onChange={(specials) => updateDraftState((prev) => ({ ...prev, specials }))}
                onPreviewSpecials={(openEmulator = true) => {
                  setEmulatorMode('specials');
                  if (openEmulator) {
                    setMobilePane('emulator');
                  }
                }}
              />
            )}

            {activeTab === 'devices' && (
              <DevicesManager
                venueName={state.venue.name}
                monthlyBaseFeePerUnit={state.venue.monthlyBaseFeePerUnit}
                devices={state.devices}
                onChange={(devices) =>
                  updateDraftState((prev) => ({
                    ...prev,
                    devices,
                    venue: {
                      ...prev.venue,
                      unitCount: countActiveDevices(devices),
                    },
                  }))
                }
                onPreviewDevice={() => {
                  setEmulatorMode('attract');
                  setMobilePane('emulator');
                }}
                onPairDeviceWithPin={handlePairDeviceWithPin}
                onUnpairDevice={handleUnpairDevice}
                initialPairPin={pendingPairPin}
                onConsumeInitialPairPin={onConsumePairPin}
              />
            )}

            {activeTab === 'media' && (
              <MediaLibraryManager
                state={state}
                cloudMediaAssets={cloudMediaAssets}
                onDeleteMedia={(entry) => deleteStoredMediaEntries([entry])}
                onDeleteUnusedMedia={(entries) => deleteStoredMediaEntries(entries)}
                onNavigateTab={(tab) => handleTabSelect(tab)}
              />
            )}

            {activeTab === 'google-review' && (
              <GoogleReviewManager
                venue={state.venue}
                config={state.googleReview}
                promotions={state.promotions}
                onChangeConfig={(googleReview) =>
                  updateDraftState((prev) => ({ ...prev, googleReview }))
                }
                onUpsertPromotionSlide={(promo, googleReview, openEmulator) => {
                  updateDraftState((prev) => {
                    const exists = prev.promotions.some((p) => p.id === promo.id);
                    const nextPromotions = exists
                      ? prev.promotions.map((p) => (p.id === promo.id ? promo : p))
                      : [promo, ...prev.promotions];
                    return {
                      ...prev,
                      promotions: nextPromotions,
                      googleReview,
                    };
                  });
                  setFocusedPromoId(promo.id);
                  setPreviewNonce((n) => n + 1);
                  setEmulatorMode('attract');
                  if (openEmulator) {
                    setMobilePane('emulator');
                  }
                }}
              />
            )}

            {activeTab === 'ads' && (
              <AdMonetizationManager
                venue={state.venue}
                config={state.adMonetization}
                networkAds={clientNetworkAds}
                onToggleOptIn={(optedIn) => {
                  updateDraftState((prev) => ({
                    ...prev,
                    adMonetization: { ...prev.adMonetization, optedIn },
                  }));
                  if (user && resolvedClientId) {
                    const billing = computeClientBilling({
                      activeUnits: state.venue.unitCount,
                      monthlySubscriptionFee:
                        state.venue.unitCount * state.venue.monthlyBaseFeePerUnit,
                      adProgramOptedIn: optedIn,
                      creditPerUnitMonthly: state.adMonetization.creditPerUnitMonthly,
                    });
                    void updateDoc(doc(db, 'clientAccounts', resolvedClientId), {
                      adProgramOptedIn: optedIn,
                      monthlyCredit: billing.monthlyCredit,
                      totalMonthlyBill: billing.totalMonthlyBill,
                      updatedAt: serverTimestamp(),
                    }).catch(() => {
                      // Ignore if client account hasn't been synced to Firestore yet
                    });
                  }
                }}
                onUpdateUnitCount={(unitCount) =>
                  updateDraftState((prev) => ({
                    ...prev,
                    venue: { ...prev.venue, unitCount },
                    devices: reconcileDevicesWithUnitCount(prev.devices, unitCount),
                  }))
                }
                onPreviewAdSlot={() => {
                  setEmulatorMode('ad-slot');
                  setMobilePane('emulator');
                }}
              />
            )}

            {activeTab === 'trivia-night' && (
              <TriviaNightManager
                clientId={resolvedClientId || slugifyClientId(state.venue.name)}
                uid={user?.uid || ''}
                userEmail={user?.email || ''}
                isBootstrapAdmin={isBootstrapAdmin}
                triviaQuestions={triviaQuestions}
              />
            )}
          </div>
        </section>

        {/* Right Pane: Real-Time Tabletop Device Emulator */}
        <section
          aria-label="Live Device Emulator"
          className={`lg:col-span-6 xl:col-span-6 bg-white px-4 sm:px-6 lg:px-8 py-6 pb-28 md:pb-8 lg:h-[calc(100vh-7.25rem)] lg:sticky lg:top-16 overflow-y-auto studio-scroll ${
            mobilePane === 'emulator' ? 'block' : 'hidden lg:block'
          }`}
        >
          <div className="h-full max-w-2xl mx-auto flex flex-col">
            <DeviceEmulator
              state={state}
              networkAds={clientNetworkAds}
              games={clientGames}
              triviaQuestions={triviaQuestions}
              mode={emulatorMode}
              onModeChange={setEmulatorMode}
              focusedPromoId={focusedPromoId}
              previewTrigger={previewNonce}
              focusedCategoryId={focusedCategoryId}
              headerAction={
                <button
                  type="button"
                  onClick={() => void handleCopyEmulatorUrl()}
                  title="Copy standalone /emulator URL for client presentations"
                  className="hidden md:inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  {copiedLink ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      /emulator URL
                    </>
                  )}
                </button>
              }
            />
          </div>
        </section>
      </main>

      {/* Small Screen Sculpted Bottom Navigation Bar (< md) */}
      {createMenuOpen && (
        <>
          <div
            aria-hidden="true"
            onClick={() => setCreateMenuOpen(false)}
            className="md:hidden fixed inset-0 z-30 bg-slate-900/20 backdrop-blur-[1px]"
          />
          <div
            role="menu"
            aria-label="Content pages"
            className="md:hidden fixed bottom-[calc(5.75rem+env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 z-40 w-[min(calc(100vw-2rem),17.5rem)] rounded-2xl border border-slate-200 bg-white shadow-2xl p-1.5 divide-y divide-slate-100"
          >
            {(
              [
                { id: 'promotions', label: 'Promotions', icon: ImageIcon },
                { id: 'menu', label: 'Menu Items', icon: UtensilsCrossed },
                { id: 'specials', label: 'Specials', icon: Flame },
                { id: 'trivia-night', label: 'Trivia Night', icon: Trophy },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const isItemActive = !settingsOpen && activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setSettingsOpen(false);
                    setCreateMenuOpen(false);
                    handleTabSelect(item.id);
                    setMobilePane('editor');
                  }}
                  className={`w-full min-h-[48px] flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm font-medium rounded-xl transition-colors ${
                    isItemActive
                      ? 'bg-teal-50 text-[#008b96]'
                      : 'text-slate-700 hover:bg-slate-50 hover:text-slate-900'
                  }`}
                >
                  <span className="flex items-center gap-3 whitespace-nowrap">
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        isItemActive ? 'text-[#00a8b5]' : 'text-slate-500'
                      }`}
                      aria-hidden="true"
                    />
                    <span>{item.label}</span>
                  </span>
                  {isItemActive && (
                    <Check className="w-4 h-4 text-[#00a8b5] shrink-0" aria-hidden="true" />
                  )}
                </button>
              );
            })}
          </div>
        </>
      )}

      <nav
        aria-label="Mobile portal navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pointer-events-none"
      >
        <div className="relative mx-auto max-w-md pointer-events-auto">
          {/* Sculpted White Pill Bar with Smooth Center Cutout */}
          <div
            aria-hidden="true"
            className="flex items-end h-16 drop-shadow-[0_6px_18px_rgba(15,23,42,0.12)]"
          >
            <div className="flex-1 h-16 bg-white rounded-l-[28px]" />
            <svg
              className="w-[96px] h-16 shrink-0 -mx-px block"
              viewBox="0 0 96 64"
              fill="none"
            >
              <path
                d="M0 0 L4 0 C12 0 14.5 5 16.5 13 A32.76 32.76 0 0 0 79.5 13 C81.5 5 84 0 92 0 L96 0 L96 64 L0 64 Z"
                fill="#ffffff"
              />
            </svg>
            <div className="flex-1 h-16 bg-white rounded-r-[28px]" />
          </div>

          {/* 5 Interactive Navigation Slots: Media, Review, +, Ads, Profile */}
          <div className="absolute inset-0 grid grid-cols-5 items-center px-1">
            {(
              [
                { id: 'media', label: 'Media', icon: FolderOpen },
                { id: 'google-review', label: 'Review', icon: Star },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const isActive = !settingsOpen && activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setSettingsOpen(false);
                    setCreateMenuOpen(false);
                    handleTabSelect(item.id);
                    setMobilePane('editor');
                  }}
                  className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors min-w-0 ${
                    isActive
                      ? 'text-[#008b96]'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Icon
                    className={`w-5 h-5 shrink-0 ${
                      isActive ? 'text-[#00a8b5]' : 'text-slate-700'
                    }`}
                    strokeWidth={1.85}
                    aria-hidden="true"
                  />
                  <span className="truncate max-w-full whitespace-nowrap">{item.label}</span>
                </button>
              );
            })}

            {/* Center Elevated + Popup Menu Trigger */}
            <div className="relative h-full flex items-center justify-center">
              <button
                type="button"
                onClick={() => setCreateMenuOpen((prev) => !prev)}
                aria-expanded={createMenuOpen}
                aria-haspopup="menu"
                aria-label="Open Promotions, Menu Items, and Specials menu"
                className={`absolute -top-6 left-1/2 -translate-x-1/2 w-14 h-14 rounded-full border-[4px] border-white text-white shadow-[0_6px_18px_rgba(0,168,181,0.38)] flex items-center justify-center transition-all duration-150 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00a8b5] ${
                  createMenuOpen ||
                  (!settingsOpen &&
                    (activeTab === 'promotions' ||
                      activeTab === 'menu' ||
                      activeTab === 'specials'))
                    ? 'bg-[#0095a1]'
                    : 'bg-[#00a8b5] hover:bg-[#0095a1]'
                }`}
              >
                <Plus
                  className={`w-7 h-7 transition-transform duration-150 ${
                    createMenuOpen ? 'rotate-45' : ''
                  }`}
                  strokeWidth={2.5}
                  aria-hidden="true"
                />
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                setSettingsOpen(false);
                setCreateMenuOpen(false);
                handleTabSelect('ads');
                setMobilePane('editor');
              }}
              className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors min-w-0 ${
                !settingsOpen && activeTab === 'ads'
                  ? 'text-[#008b96]'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Megaphone
                className={`w-5 h-5 shrink-0 ${
                  !settingsOpen && activeTab === 'ads' ? 'text-[#00a8b5]' : 'text-slate-700'
                }`}
                strokeWidth={1.85}
                aria-hidden="true"
              />
              <span className="truncate max-w-full whitespace-nowrap">Ads</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setCreateMenuOpen(false);
                setSettingsOpen(true);
              }}
              className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors min-w-0 ${
                settingsOpen
                  ? 'text-[#008b96]'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <User
                className={`w-5 h-5 shrink-0 ${
                  settingsOpen ? 'text-[#00a8b5]' : 'text-slate-700'
                }`}
                strokeWidth={1.85}
                aria-hidden="true"
              />
              <span className="truncate max-w-full whitespace-nowrap">Profile</span>
            </button>
          </div>
        </div>
      </nav>

      {settingsOpen && (
        <VenueSettingsModal
          venue={state.venue}
          deviceCount={state.devices.length}
          userEmail={user?.email}
          onManageDevices={() => {
            setSettingsOpen(false);
            handleTabSelect('devices');
            setMobilePane('editor');
          }}
          onClose={() => setSettingsOpen(false)}
          onSave={(venue: VenueProfile) =>
            updateDraftState((prev) => ({
              ...prev,
              venue,
              devices: reconcileDevicesWithUnitCount(prev.devices, venue.unitCount),
            }))
          }
          onResetDemo={handleResetDraft}
          onSignOut={() => {
            setSettingsOpen(false);
            void handleSignOut();
          }}
          onOpenSuperAdmin={
            isSuperAdmin
              ? () => {
                  setSettingsOpen(false);
                  onNavigateAdmin();
                }
              : undefined
          }
        />
      )}
    </div>
  );
}
