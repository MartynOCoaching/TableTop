import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { doc, getDoc, onSnapshot } from 'firebase/firestore';
import {
  CheckCircle2,
  Download,
  PauseCircle,
  RefreshCw,
  Share,
  WifiOff,
  X,
} from 'lucide-react';
import { SEED_PORTAL_STATE } from '../data/seedData';
import { db } from '../firebase';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';
import { kioskDisplayToPortalState } from '../services/kioskService';
import {
  fetchServerStoreGames,
  filterGamesForClient,
  loadCachedStoreGames,
  normalizeStoreGames,
  saveCachedStoreGames,
} from '../services/gamesStoreService';
import { filterNetworkAdsForClient } from '../services/networkAdsService';
import {
  fetchServerTriviaQuestions,
  loadCachedTriviaQuestions,
  normalizeTriviaQuestionsList,
  saveCachedTriviaQuestions,
  subscribeKioskTriviaQuestionsSnapshot,
} from '../services/triviaQuestionsService';
import {
  AdminNetworkAd,
  EmulatorMode,
  KioskBinding,
  KioskDisplayRecord,
  KioskLinkRecord,
  PortalState,
  ScreenOrientation,
  ScreenStatus,
  StoreGameRecord,
  TriviaQuestionRecord,
} from '../types';
import { generateQrDataUrl } from '../utils/googleReview';
import { TabletopScreen } from './TabletopScreen';

const HARDWARE_ID_KEY = 'tabletop_hardware_id_v1';
const BINDING_STORAGE_KEY = 'tabletop_kiosk_binding_v1';
const CACHED_DISPLAY_KEY = 'tabletop_kiosk_cached_display_v1';

interface CachedKioskSnapshot {
  state: PortalState;
  networkAds: AdminNetworkAd[];
  storeGames?: StoreGameRecord[];
  triviaQuestions?: TriviaQuestionRecord[];
  status: ScreenStatus;
  orientation: ScreenOrientation;
}

function getOrCreateHardwareId(): string {
  try {
    const existing = localStorage.getItem(HARDWARE_ID_KEY);
    if (existing && /^[a-zA-Z0-9_-]{12,128}$/.test(existing)) {
      return existing;
    }
    let nextId = '';
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const bytes = new Uint8Array(12);
      crypto.getRandomValues(bytes);
      const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
      nextId = `hw_${hex}`;
    } else {
      nextId = `hw_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    }
    localStorage.setItem(HARDWARE_ID_KEY, nextId);
    return nextId;
  } catch {
    return `hw_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  }
}

function loadSavedBinding(): KioskBinding | null {
  try {
    const raw = localStorage.getItem(BINDING_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<KioskBinding>;
    if (
      typeof parsed?.kioskToken === 'string' &&
      parsed.kioskToken.length >= 16 &&
      typeof parsed?.displayKey === 'string' &&
      parsed.displayKey.length >= 16 &&
      typeof parsed?.clientId === 'string'
    ) {
      return parsed as KioskBinding;
    }
    return null;
  } catch {
    return null;
  }
}

function saveBinding(binding: KioskBinding | null): void {
  try {
    if (binding) {
      localStorage.setItem(BINDING_STORAGE_KEY, JSON.stringify(binding));
    } else {
      localStorage.removeItem(BINDING_STORAGE_KEY);
      localStorage.removeItem(CACHED_DISPLAY_KEY);
    }
  } catch {
    // Ignore storage quota errors
  }
}

function loadCachedDisplay(): CachedKioskSnapshot | null {
  try {
    const raw = localStorage.getItem(CACHED_DISPLAY_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedKioskSnapshot>;
    if (parsed?.state?.venue) {
      return {
        state: parsed.state,
        networkAds: Array.isArray(parsed.networkAds) ? parsed.networkAds : [],
        storeGames: Array.isArray(parsed.storeGames)
          ? normalizeStoreGames(parsed.storeGames)
          : undefined,
        triviaQuestions: Array.isArray(parsed.triviaQuestions)
          ? normalizeTriviaQuestionsList(parsed.triviaQuestions)
          : undefined,
        status: parsed.status === 'paused' ? 'paused' : 'active',
        orientation:
          parsed.orientation === 'landscape-10' ? 'landscape-10' : 'portrait-9-16',
      };
    }
    return null;
  } catch {
    return null;
  }
}

function saveCachedDisplay(snapshot: CachedKioskSnapshot): void {
  try {
    localStorage.setItem(CACHED_DISPLAY_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota errors
  }
}

function formatCountdownMs(msRemaining: number): string {
  const totalSec = Math.max(0, Math.floor(msRemaining / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function isAlreadyFullscreenOrStandalone(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  const docAny = document as Document & { webkitFullscreenElement?: Element | null };
  if (docAny.fullscreenElement || docAny.webkitFullscreenElement) return true;
  if (
    window.matchMedia('(display-mode: fullscreen)').matches ||
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  ) {
    return true;
  }
  return false;
}

async function tryEnterKioskFullscreen(): Promise<void> {
  if (typeof document === 'undefined' || isAlreadyFullscreenOrStandalone()) return;
  const rootEl = document.documentElement as HTMLElement & {
    requestFullscreen?: (options?: { navigationUI?: 'auto' | 'hide' | 'show' }) => Promise<void>;
    webkitRequestFullscreen?: () => Promise<void> | void;
  };
  try {
    if (typeof rootEl.requestFullscreen === 'function') {
      await rootEl.requestFullscreen({ navigationUI: 'hide' });
    } else if (typeof rootEl.webkitRequestFullscreen === 'function') {
      await Promise.resolve(rootEl.webkitRequestFullscreen());
    }
  } catch {
    // Some browsers block fullscreen without a fresh user gesture; pointer fallback retries cleanly
  }
}

export const StandaloneEmulatorPage: React.FC = () => {
  const hardwareId = useMemo(() => getOrCreateHardwareId(), []);
  const initialCache = useMemo(() => loadCachedDisplay(), []);
  const online = useOnlineStatus();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  const [binding, setBinding] = useState<KioskBinding | null>(() => loadSavedBinding());
  const [justPairedSuccess, setJustPairedSuccess] = useState(false);

  // Unpaired setup session state
  const [pairPin, setPairPin] = useState<string>('');
  const [pairExpiresAt, setPairExpiresAt] = useState<number>(0);
  const [remainingMs, setRemainingMs] = useState<number>(0);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [sessionLoading, setSessionLoading] = useState(false);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [showIosInstallHelp, setShowIosInstallHelp] = useState(false);

  // Paired live display state
  const [state, setState] = useState<PortalState>(() => initialCache?.state ?? SEED_PORTAL_STATE);
  const [networkAds, setNetworkAds] = useState<AdminNetworkAd[]>(
    () => initialCache?.networkAds ?? []
  );
  const [storeGames, setStoreGames] = useState<StoreGameRecord[]>(
    () => initialCache?.storeGames ?? loadCachedStoreGames()
  );
  const [triviaQuestions, setTriviaQuestions] = useState<TriviaQuestionRecord[]>(
    () => initialCache?.triviaQuestions ?? loadCachedTriviaQuestions()
  );
  const [linkStatus, setLinkStatus] = useState<ScreenStatus>(
    () => initialCache?.status ?? 'active'
  );
  const [orientation, setOrientation] = useState<ScreenOrientation>(
    () => binding?.orientation ?? initialCache?.orientation ?? 'portrait-9-16'
  );
  const [mode, setMode] = useState<EmulatorMode>('attract');
  const [slideIndex, setSlideIndex] = useState(0);

  const hasSeenFirestoreLinkRef = useRef(false);
  const hasFirestoreDisplayRef = useRef(false);
  const hasFirestoreNetworkAdsRef = useRef(false);
  const latestDisplayPublishedMsRef = useRef(0);

  const resetToUnpairedSetup = useCallback(() => {
    hasSeenFirestoreLinkRef.current = false;
    hasFirestoreDisplayRef.current = false;
    hasFirestoreNetworkAdsRef.current = false;
    latestDisplayPublishedMsRef.current = 0;
    saveBinding(null);
    setBinding(null);
    setJustPairedSuccess(false);
    setState(SEED_PORTAL_STATE);
    setNetworkAds([]);
    setLinkStatus('active');
    setMode('attract');
    setSlideIndex(0);
  }, []);

  const acceptPairedBinding = useCallback(
    (
      nextBinding: KioskBinding,
      initialState?: PortalState | null,
      initialAds?: AdminNetworkAd[],
      nextStatus: ScreenStatus = 'active',
      showSuccessSplash = true
    ) => {
      hasSeenFirestoreLinkRef.current = false;
      hasFirestoreDisplayRef.current = false;
      hasFirestoreNetworkAdsRef.current = false;
      latestDisplayPublishedMsRef.current = 0;
      saveBinding(nextBinding);
      setBinding(nextBinding);
      setOrientation(nextBinding.orientation || 'portrait-9-16');
      setLinkStatus(nextStatus);
      if (initialState) {
        const parsedMs = Date.parse(initialState.venue?.lastPublishedAt || '');
        if (Number.isFinite(parsedMs)) {
          latestDisplayPublishedMsRef.current = parsedMs;
        }
        setState(initialState);
      } else {
        setState((prev) => ({
          ...prev,
          venue: {
            ...prev.venue,
            clientId: nextBinding.clientId,
            name: nextBinding.venueName || prev.venue.name,
          },
        }));
      }
      if (Array.isArray(initialAds)) {
        setNetworkAds(initialAds);
      }
      setJustPairedSuccess(showSuccessSplash);
    },
    []
  );

  // Connection success screen auto-transition (~2.4s) + fullscreen attempt
  useEffect(() => {
    if (!justPairedSuccess) return;
    void tryEnterKioskFullscreen();
    const timer = window.setTimeout(() => {
      setJustPairedSuccess(false);
      void tryEnterKioskFullscreen();
    }, 2400);
    return () => window.clearTimeout(timer);
  }, [justPairedSuccess]);

  // Keep paired kiosk display in true browser fullscreen (hiding URL/nav bars & back buttons)
  useEffect(() => {
    if (!binding) return;
    void tryEnterKioskFullscreen();

    const handleGestureFullscreen = () => {
      if (!isAlreadyFullscreenOrStandalone()) {
        void tryEnterKioskFullscreen();
      }
    };

    window.addEventListener('pointerdown', handleGestureFullscreen, { capture: true, passive: true });
    window.addEventListener('click', handleGestureFullscreen, { capture: true, passive: true });
    return () => {
      window.removeEventListener('pointerdown', handleGestureFullscreen, { capture: true });
      window.removeEventListener('click', handleGestureFullscreen, { capture: true });
    };
  }, [binding?.kioskToken]);

  // Persist live display cache whenever paired state updates
  useEffect(() => {
    if (!binding) return;
    saveCachedDisplay({
      state,
      networkAds,
      storeGames,
      triviaQuestions,
      status: linkStatus,
      orientation,
    });
  }, [binding, state, networkAds, storeGames, triviaQuestions, linkStatus, orientation]);

  const requestPairSession = useCallback(
    async (forceRefresh = false) => {
      setSessionLoading(true);
      setSessionError(null);
      try {
        const res = await fetch('/api/kiosk/pair-session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ hardwareId, forceRefresh }),
        });
        if (!res.ok) {
          throw new Error('Unable to register pairing code with server.');
        }
        const data = (await res.json()) as { pin: string; expiresAt: number };
        setPairPin(data.pin);
        setPairExpiresAt(data.expiresAt);
        setRemainingMs(Math.max(0, data.expiresAt - Date.now()));
      } catch (err) {
        setSessionError(
          err instanceof Error ? err.message : 'Waiting for network connection to start pairing...'
        );
      } finally {
        setSessionLoading(false);
      }
    },
    [hardwareId]
  );

  // Generate QR code data URL whenever the 6-digit PIN updates
  useEffect(() => {
    if (binding || !pairPin) {
      setQrDataUrl('');
      return;
    }
    let active = true;
    const pairingUrl = `${window.location.origin}/client?pairPin=${encodeURIComponent(pairPin)}`;
    void generateQrDataUrl(pairingUrl, 360).then((url) => {
      if (active) {
        setQrDataUrl(url);
      }
    });
    return () => {
      active = false;
    };
  }, [binding, pairPin]);

  // Countdown + auto-refresh when pairing PIN expires while unpaired
  useEffect(() => {
    if (binding || !pairExpiresAt) return;
    const tick = () => {
      const diff = pairExpiresAt - Date.now();
      setRemainingMs(Math.max(0, diff));
      if (diff <= 0) {
        void requestPairSession(true);
      }
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [binding, pairExpiresAt, requestPairSession]);

  // STATE 1 (UNPAIRED): Acquire pairing PIN and listen via SSE + polling for claim
  useEffect(() => {
    if (binding) return;

    let active = true;
    void requestPairSession(false);

    const es = new EventSource(`/api/kiosk/stream?hardwareId=${encodeURIComponent(hardwareId)}`);

    const handlePairedPayload = (raw: string) => {
      if (!active) return;
      try {
        const payload = JSON.parse(raw) as {
          binding?: KioskBinding;
          link?: { status?: ScreenStatus };
          state?: PortalState | null;
          networkAds?: AdminNetworkAd[];
        };
        if (payload?.binding) {
          acceptPairedBinding(
            payload.binding,
            payload.state,
            payload.networkAds,
            payload.link?.status === 'paused' ? 'paused' : 'active',
            true
          );
        }
      } catch {
        // Ignore malformed event
      }
    };

    es.addEventListener('init', (event) => {
      if (!active) return;
      try {
        const payload = JSON.parse((event as MessageEvent).data) as {
          session?: { status?: string; binding?: KioskBinding } | null;
          networkAds?: AdminNetworkAd[];
        };
        if (payload?.session?.status === 'paired' && payload.session.binding) {
          acceptPairedBinding(
            payload.session.binding,
            null,
            payload.networkAds,
            'active',
            true
          );
        }
      } catch {
        // Ignore malformed init
      }
    });

    es.addEventListener('paired', (event) => {
      handlePairedPayload((event as MessageEvent).data);
    });

    const pollInterval = window.setInterval(async () => {
      if (!active) return;
      try {
        const res = await fetch(
          `/api/kiosk/session-status?hardwareId=${encodeURIComponent(hardwareId)}`,
          { cache: 'no-store' }
        );
        if (!res.ok) return;
        const data = (await res.json()) as {
          status?: string;
          binding?: KioskBinding;
          pin?: string;
          expiresAt?: number;
        };
        if (!active) return;
        if (data.status === 'paired' && data.binding) {
          acceptPairedBinding(data.binding, null, undefined, 'active', true);
        } else if (data.status === 'expired') {
          void requestPairSession(true);
        }
      } catch {
        // Ignore transient offline poll error
      }
    }, 3500);

    return () => {
      active = false;
      es.close();
      window.clearInterval(pollInterval);
    };
  }, [binding, hardwareId, requestPairSession, acceptPairedBinding]);

  // STATE 3 (PAIRED): Real-time auto-sync via Firestore single-doc onSnapshot + targeted SSE
  useEffect(() => {
    if (!binding) return;

    let active = true;
    hasSeenFirestoreLinkRef.current = false;
    hasFirestoreDisplayRef.current = false;
    hasFirestoreNetworkAdsRef.current = false;
    latestDisplayPublishedMsRef.current = 0;

    const applyFallbackServerNetworkAds = (incoming?: AdminNetworkAd[] | null) => {
      if (!active || hasFirestoreNetworkAdsRef.current) return;
      if (!Array.isArray(incoming) || incoming.length === 0) return;
      const hasCloudKey = (ads: AdminNetworkAd[]) =>
        ads.some((ad) => {
          const u = (ad.mediaUrl ?? '').trim();
          return u.includes('mb=') || u.startsWith('firestore-media://') || u.startsWith('https://');
        });
      setNetworkAds((prev) => {
        if (prev.length === 0) return incoming;
        if (!hasCloudKey(prev) && hasCloudKey(incoming)) return incoming;
        return prev;
      });
    };

    const applyServerDisplayStateIfFresher = (
      candidate: PortalState | null | undefined,
      isLivePush = false
    ) => {
      if (!active || !candidate?.venue) return;
      const incomingMs = Date.parse(candidate.venue.lastPublishedAt || '');
      const validIncomingMs = Number.isFinite(incomingMs) ? incomingMs : 0;

      if (hasFirestoreDisplayRef.current) {
        if (!isLivePush) {
          // Never let SSE init or 25s server heartbeat overwrite authoritative Firestore state unless strictly newer
          if (!validIncomingMs || validIncomingMs <= latestDisplayPublishedMsRef.current) {
            return;
          }
        } else if (
          validIncomingMs > 0 &&
          latestDisplayPublishedMsRef.current > 0 &&
          validIncomingMs < latestDisplayPublishedMsRef.current
        ) {
          return;
        }
      }

      if (validIncomingMs > latestDisplayPublishedMsRef.current) {
        latestDisplayPublishedMsRef.current = validIncomingMs;
      }
      setState(candidate);
    };

    const applyFirestoreDisplay = (displayData: KioskDisplayRecord) => {
      if (!active) return;
      hasFirestoreDisplayRef.current = true;
      const converted = kioskDisplayToPortalState(displayData);
      const parsedMs = Date.parse(converted.venue.lastPublishedAt || '');
      if (Number.isFinite(parsedMs) && parsedMs >= latestDisplayPublishedMsRef.current) {
        latestDisplayPublishedMsRef.current = parsedMs;
      }
      setState(converted);
    };

    // Immediate one-shot Firestore reads so live cloud images appear without waiting for SSE/cache
    void getDoc(doc(db, 'kioskDisplays', binding.displayKey))
      .then((snap) => {
        if (active && snap.exists()) {
          applyFirestoreDisplay(snap.data() as KioskDisplayRecord);
        }
      })
      .catch(() => {
        // Non-blocking: onSnapshot and SSE fallback continue below
      });

    void getDoc(doc(db, 'kioskNetworkAds', 'active'))
      .then((snap) => {
        if (!active || !snap.exists()) return;
        const data = snap.data() as { ads?: AdminNetworkAd[] };
        if (Array.isArray(data.ads)) {
          hasFirestoreNetworkAdsRef.current = true;
          setNetworkAds(data.ads);
        }
      })
      .catch(() => {
        // Non-blocking: onSnapshot and SSE fallback continue below
      });

    const es = new EventSource(`/api/kiosk/stream?kioskToken=${encodeURIComponent(binding.kioskToken)}`);

    es.addEventListener('init', (event) => {
      if (!active) return;
      try {
        const payload = JSON.parse((event as MessageEvent).data) as {
          link?: {
            status?: ScreenStatus;
            orientation?: ScreenOrientation;
            deviceName?: string;
            locationZone?: string;
          } | null;
          state?: PortalState | null;
          networkAds?: AdminNetworkAd[];
          storeGames?: StoreGameRecord[];
          triviaQuestions?: TriviaQuestionRecord[];
        };
        if (payload.link && !hasSeenFirestoreLinkRef.current) {
          setLinkStatus(payload.link.status === 'paused' ? 'paused' : 'active');
          if (payload.link.orientation) setOrientation(payload.link.orientation);
        }
        applyServerDisplayStateIfFresher(payload.state, false);
        applyFallbackServerNetworkAds(payload.networkAds);
        if (Array.isArray(payload.storeGames) && payload.storeGames.length > 0) {
          const normalized = normalizeStoreGames(payload.storeGames);
          saveCachedStoreGames(normalized);
          setStoreGames(normalized);
        }
        if (Array.isArray(payload.triviaQuestions)) {
          const normalizedTrivia = normalizeTriviaQuestionsList(payload.triviaQuestions);
          saveCachedTriviaQuestions(normalizedTrivia);
          setTriviaQuestions(normalizedTrivia);
        }
      } catch {
        // Ignore malformed init
      }
    });

    es.addEventListener('display-updated', (event) => {
      if (!active) return;
      try {
        const payload = JSON.parse((event as MessageEvent).data) as {
          state?: PortalState;
          networkAds?: AdminNetworkAd[];
        };
        applyServerDisplayStateIfFresher(payload.state, true);
        applyFallbackServerNetworkAds(payload.networkAds);
      } catch {
        // Ignore malformed payload
      }
    });

    es.addEventListener('link-updated', (event) => {
      if (!active) return;
      try {
        const payload = JSON.parse((event as MessageEvent).data) as {
          link?: {
            status?: ScreenStatus;
            orientation?: ScreenOrientation;
            deviceName?: string;
            locationZone?: string;
            venueName?: string;
          };
        };
        if (payload.link) {
          setLinkStatus(payload.link.status === 'paused' ? 'paused' : 'active');
          if (payload.link.orientation) {
            setOrientation(payload.link.orientation);
          }
          setBinding((prev) =>
            prev
              ? {
                  ...prev,
                  deviceName: payload.link?.deviceName || prev.deviceName,
                  locationZone: payload.link?.locationZone || prev.locationZone,
                  orientation: payload.link?.orientation || prev.orientation,
                  venueName: payload.link?.venueName || prev.venueName,
                }
              : prev
          );
        }
      } catch {
        // Ignore malformed link update
      }
    });

    es.addEventListener('network-ads', (event) => {
      if (!active || hasFirestoreNetworkAdsRef.current) return;
      try {
        const payload = JSON.parse((event as MessageEvent).data) as { ads?: AdminNetworkAd[] };
        if (Array.isArray(payload.ads)) {
          applyFallbackServerNetworkAds(payload.ads);
        }
      } catch {
        // Ignore malformed ads event
      }
    });

    es.addEventListener('store-games', (event) => {
      if (!active) return;
      try {
        const payload = JSON.parse((event as MessageEvent).data) as { games?: StoreGameRecord[] };
        if (Array.isArray(payload.games)) {
          const normalized = normalizeStoreGames(payload.games);
          saveCachedStoreGames(normalized);
          setStoreGames(normalized);
        }
      } catch {
        // Ignore malformed store games event
      }
    });

    es.addEventListener('trivia-questions', (event) => {
      if (!active) return;
      try {
        const payload = JSON.parse((event as MessageEvent).data) as {
          questions?: TriviaQuestionRecord[];
        };
        if (Array.isArray(payload.questions)) {
          const normalizedTrivia = normalizeTriviaQuestionsList(payload.questions);
          saveCachedTriviaQuestions(normalizedTrivia);
          setTriviaQuestions(normalizedTrivia);
        }
      } catch {
        // Ignore malformed trivia questions event
      }
    });

    es.addEventListener('unpaired', () => {
      if (active) {
        resetToUnpairedSetup();
      }
    });

    // Firestore live single-doc listeners (unguessable IDs; list disabled in rules)
    const unsubLink = onSnapshot(
      doc(db, 'kioskLinks', binding.kioskToken),
      (snap) => {
        if (!active) return;
        if (snap.exists()) {
          hasSeenFirestoreLinkRef.current = true;
          const linkData = snap.data() as KioskLinkRecord;
          setLinkStatus(linkData.status === 'paused' ? 'paused' : 'active');
          setOrientation(
            linkData.orientation === 'landscape-10' ? 'landscape-10' : 'portrait-9-16'
          );
          setBinding((prev) => {
            if (!prev) return prev;
            const updated: KioskBinding = {
              ...prev,
              deviceName: linkData.deviceName || prev.deviceName,
              locationZone: linkData.locationZone || prev.locationZone,
              orientation:
                linkData.orientation === 'landscape-10' ? 'landscape-10' : 'portrait-9-16',
            };
            saveBinding(updated);
            return updated;
          });
        } else if (hasSeenFirestoreLinkRef.current && !snap.metadata.fromCache) {
          // Confirmed remote unpair from client dashboard
          resetToUnpairedSetup();
        }
      },
      () => {
        // Non-blocking: SSE + local cache keep display running
      }
    );

    const unsubDisplay = onSnapshot(
      doc(db, 'kioskDisplays', binding.displayKey),
      (snap) => {
        if (!active || !snap.exists()) return;
        applyFirestoreDisplay(snap.data() as KioskDisplayRecord);
      },
      () => {
        // Non-blocking fallback
      }
    );

    const unsubAds = onSnapshot(
      doc(db, 'kioskNetworkAds', 'active'),
      (snap) => {
        if (!active || !snap.exists()) return;
        const data = snap.data() as { ads?: AdminNetworkAd[] };
        if (Array.isArray(data.ads)) {
          hasFirestoreNetworkAdsRef.current = true;
          setNetworkAds(data.ads);
        }
      },
      () => {
        // Non-blocking fallback
      }
    );

    const unsubGames = onSnapshot(
      doc(db, 'kioskGames', 'active'),
      (snap) => {
        if (!active || !snap.exists()) return;
        const data = snap.data() as { games?: StoreGameRecord[] };
        if (Array.isArray(data.games)) {
          const normalized = normalizeStoreGames(data.games);
          saveCachedStoreGames(normalized);
          setStoreGames(normalized);
        }
      },
      () => {
        // Non-blocking fallback
      }
    );

    const unsubTrivia = subscribeKioskTriviaQuestionsSnapshot(
      (questions) => {
        if (!active) return;
        setTriviaQuestions(questions);
      },
      () => {
        // Non-blocking fallback
      }
    );

    void fetchServerStoreGames().then((games) => {
      if (active && games) {
        setStoreGames(games);
      }
    });

    void fetchServerTriviaQuestions().then((questions) => {
      if (active && questions) {
        setTriviaQuestions(questions);
      }
    });

    // Periodic authoritative status verification when online
    const checkLinkHeartbeat = async () => {
      if (!active || !online) return;
      try {
        const res = await fetch(
          `/api/kiosk/session-status?kioskToken=${encodeURIComponent(binding.kioskToken)}`,
          { cache: 'no-store' }
        );
        if (!res.ok) return;
        const data = (await res.json()) as {
          status?: string;
          link?: { status?: ScreenStatus; orientation?: ScreenOrientation };
          state?: PortalState | null;
          networkAds?: AdminNetworkAd[];
          storeGames?: StoreGameRecord[];
          triviaQuestions?: TriviaQuestionRecord[];
        };
        if (!active) return;
        if (data.status === 'unpaired') {
          return;
        }
        if (data.link && !hasSeenFirestoreLinkRef.current) {
          setLinkStatus(data.link.status === 'paused' ? 'paused' : 'active');
          if (data.link.orientation) setOrientation(data.link.orientation);
        }
        applyServerDisplayStateIfFresher(data.state, false);
        applyFallbackServerNetworkAds(data.networkAds);
        if (Array.isArray(data.storeGames) && data.storeGames.length > 0) {
          const normalized = normalizeStoreGames(data.storeGames);
          saveCachedStoreGames(normalized);
          setStoreGames(normalized);
        }
        if (Array.isArray(data.triviaQuestions)) {
          const normalizedTrivia = normalizeTriviaQuestionsList(data.triviaQuestions);
          saveCachedTriviaQuestions(normalizedTrivia);
          setTriviaQuestions(normalizedTrivia);
        }
      } catch {
        // Ignore transient offline error
      }
    };

    const heartbeatTimer = window.setInterval(() => {
      void checkLinkHeartbeat();
    }, 25_000);

    return () => {
      active = false;
      es.close();
      unsubLink();
      unsubDisplay();
      unsubAds();
      unsubGames();
      unsubTrivia();
      window.clearInterval(heartbeatTimer);
    };
  }, [binding?.kioskToken, binding?.displayKey, online, resetToUnpairedSetup]);

  const linkedAds = useMemo(
    () =>
      filterNetworkAdsForClient(
        networkAds,
        binding?.clientId || state.venue.clientId,
        state.venue.name
      ),
    [networkAds, binding?.clientId, state.venue.clientId, state.venue.name]
  );

  const linkedGames = useMemo(
    () =>
      filterGamesForClient(
        storeGames,
        binding?.clientId || state.venue.clientId,
        state.venue.name
      ),
    [storeGames, binding?.clientId, state.venue.clientId, state.venue.name]
  );

  const spacedPin = useMemo(() => {
    if (!pairPin || pairPin.length !== 6) return '------';
    return `${pairPin.slice(0, 3)} ${pairPin.slice(3)}`;
  }, [pairPin]);

  // STATE 2: CONNECTION SUCCESS SCREEN
  if (binding && justPairedSuccess) {
    return (
      <main
        onClick={() => void tryEnterKioskFullscreen()}
        className="fixed inset-0 h-dvh w-screen overflow-hidden overscroll-none bg-[#141210] text-stone-100 flex items-center justify-center p-6"
      >
        <div className="max-w-md w-full rounded-2xl border border-emerald-500/30 bg-stone-900/90 px-8 py-10 text-center space-y-5 shadow-2xl">
          <div className="w-16 h-16 rounded-full bg-emerald-500/15 border border-emerald-400/40 flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-9 h-9 text-emerald-400" aria-hidden="true" />
          </div>
          <div className="space-y-1.5">
            <div className="text-xs font-medium uppercase tracking-[0.2em] text-emerald-400">
              Tabletop Connected
            </div>
            <h1 className="text-2xl font-display font-bold text-white">
              Device Connected
            </h1>
            <p className="text-sm text-stone-300">
              {binding.venueName || state.venue.name}
            </p>
          </div>
          <div className="rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3 text-xs text-stone-300 space-y-1">
            <div className="font-semibold text-white">{binding.deviceName}</div>
            <div className="text-stone-400">
              {binding.locationZone || 'Main Dining'} ·{' '}
              {orientation === 'landscape-10' ? 'Landscape 10"' : 'Portrait 9:16'}
            </div>
          </div>
          <p className="text-xs text-stone-400">Starting full-screen venue display...</p>
        </div>
      </main>
    );
  }

  // STATE 1: UNPAIRED SETUP SCREEN (QR + 6-DIGIT PIN + OPTIONAL PWA INSTALL)
  if (!binding) {
    return (
      <main className="min-h-dvh w-screen overflow-y-auto bg-[#141210] text-stone-100 flex flex-col items-center justify-center p-5 sm:p-8">
        <div className="w-full max-w-md rounded-2xl border border-white/10 bg-stone-950/90 p-6 sm:p-8 shadow-2xl space-y-6">
          <div className="text-center space-y-1.5">
            <div className="text-[11px] font-medium uppercase tracking-[0.2em] text-amber-400">
              Tabletop Display Setup
            </div>
            <h1 className="text-2xl font-display font-bold tracking-tight text-white">
              Pair This Screen
            </h1>
            <p className="text-xs text-stone-400 leading-relaxed">
              Scan the QR code below or enter the 6-digit PIN inside your Client Dashboard under{' '}
              <span className="text-stone-200 font-medium">Devices &rarr; Add Device</span>.
            </p>
          </div>

          {!online && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200 flex items-center gap-2">
              <WifiOff className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Connect this device to venue Wi-Fi to finish pairing.</span>
            </div>
          )}

          {sessionError && (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200">
              {sessionError}
            </div>
          )}

          {/* High-Contrast QR Card */}
          <div className="flex flex-col items-center gap-4">
            <div className="w-56 h-56 sm:w-64 sm:h-64 rounded-2xl bg-white p-3.5 shadow-xl flex items-center justify-center">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={`QR code for pairing tabletop screen ${spacedPin}`}
                  className="w-full h-full object-contain"
                />
              ) : (
                <div className="text-xs text-slate-500">
                  {sessionLoading ? 'Generating pairing QR...' : 'Waiting for network...'}
                </div>
              )}
            </div>

            {/* 6-Digit Pairing PIN */}
            <div className="w-full rounded-xl border border-white/10 bg-white/[0.04] px-4 py-4 text-center space-y-1.5">
              <div className="text-[11px] uppercase tracking-[0.16em] text-stone-400">
                6-Digit Pairing PIN
              </div>
              <div className="text-3xl sm:text-4xl font-mono font-bold tracking-[0.25em] text-white tabular-nums">
                {spacedPin}
              </div>
              <div className="flex items-center justify-center gap-3 pt-1 text-[11px] text-stone-400 tabular-nums">
                <span>Refreshes in {formatCountdownMs(remainingMs)}</span>
                <button
                  type="button"
                  onClick={() => void requestPairSession(true)}
                  disabled={sessionLoading}
                  className="inline-flex items-center gap-1 text-amber-400 hover:text-amber-300 font-medium disabled:opacity-50"
                >
                  <RefreshCw
                    className={`w-3 h-3 ${sessionLoading ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  New Code
                </button>
              </div>
            </div>
          </div>

          {/* 3-Step Pairing Guide */}
          <ol className="rounded-xl border border-white/10 bg-white/[0.02] px-4 py-3.5 space-y-2 text-xs text-stone-300">
            <li>1. Connect this tabletop screen to venue Wi-Fi.</li>
            <li>2. Open your Client Dashboard on phone or desktop.</li>
            <li>3. Go to Devices &rarr; Add Device and scan or enter the PIN.</li>
          </ol>

          {/* Conditional PWA Install CTA (hidden once installed or paired) */}
          {!isInstalled && (isInstallable || isIOS) && (
            <div className="pt-1 border-t border-white/10 space-y-2">
              {isInstallable ? (
                <button
                  type="button"
                  onClick={() => void install()}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 hover:bg-white/15 px-4 py-2.5 text-xs font-semibold text-white transition-colors"
                >
                  <Download className="w-4 h-4 text-amber-400" aria-hidden="true" />
                  Install Tabletop App on This Screen
                </button>
              ) : isIOS ? (
                <button
                  type="button"
                  onClick={() => setShowIosInstallHelp((prev) => !prev)}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 hover:bg-white/15 px-4 py-2.5 text-xs font-semibold text-white transition-colors"
                >
                  <Share className="w-4 h-4 text-amber-400" aria-hidden="true" />
                  Install Full-Screen Kiosk App (iPadOS / iOS)
                </button>
              ) : null}

              {showIosInstallHelp && isIOS && (
                <div className="rounded-xl border border-amber-500/30 bg-stone-900 p-3.5 text-xs text-stone-200 flex items-start justify-between gap-2">
                  <span>
                    In Safari, tap <strong className="text-white">Share</strong> then choose{' '}
                    <strong className="text-white">Add to Home Screen</strong> to launch without browser controls.
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowIosInstallHelp(false)}
                    className="p-1 text-stone-400 hover:text-white shrink-0"
                    aria-label="Close install instructions"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </main>
    );
  }

  // STATE 4: PAUSED STANDBY (controlled strictly from Client Dashboard)
  if (linkStatus === 'paused') {
    return (
      <main className="fixed inset-0 h-dvh w-screen overflow-hidden overscroll-none bg-[#141210] text-stone-100 flex items-center justify-center p-6">
        <div className="max-w-sm w-full rounded-2xl border border-white/10 bg-stone-950/90 px-7 py-9 text-center space-y-4">
          <PauseCircle className="w-10 h-10 text-stone-400 mx-auto" aria-hidden="true" />
          <div className="space-y-1">
            <h1 className="text-lg font-display font-semibold text-white">Display Paused</h1>
            <p className="text-xs text-stone-400">
              {binding.venueName || state.venue.name} · {binding.deviceName}
            </p>
          </div>
          <p className="text-xs text-stone-500">
            This screen is temporarily paused from the venue dashboard.
          </p>
        </div>
      </main>
    );
  }

  // STATE 3: PAIRED LIVE FULL-SCREEN MULTI-TENANT DISPLAY (edge-to-edge, no browser chrome or letterboxing)
  return (
    <main className="fixed inset-0 h-dvh w-screen overflow-hidden overscroll-none bg-[#141210] select-none touch-manipulation">
      {!online && (
        <div className="fixed top-2 right-2 z-50 inline-flex items-center gap-1.5 rounded-md bg-black/75 border border-amber-500/40 px-2.5 py-1 text-[11px] font-medium text-amber-300 backdrop-blur-sm">
          <WifiOff className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Offline</span>
        </div>
      )}
      <div className="h-full w-full overflow-hidden">
        <TabletopScreen
          state={state}
          networkAds={linkedAds}
          games={linkedGames}
          triviaQuestions={triviaQuestions}
          mode={mode}
          onModeChange={setMode}
          slideIndex={slideIndex}
          onSlideIndexChange={setSlideIndex}
          isPlaying
          clientId={binding.clientId}
          kioskToken={binding.kioskToken}
          deviceId={binding.deviceId}
          deviceName={binding.deviceName}
          nativeDevice
        />
      </div>
    </main>
  );
};
