import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Check, ChevronDown, Gamepad2, Maximize2, QrCode, Sparkles, Star, Utensils, X } from 'lucide-react';
import {
  AccentTheme,
  AdminNetworkAd,
  DailySpecial,
  EmulatorMode,
  MenuItem,
  PortalState,
  PromotionItem,
  StoreGameId,
  StoreGameRecord,
  TriviaQuestionRecord,
} from '../types';
import {
  DEFAULT_GOOGLE_REVIEW_HEADLINE,
  DEFAULT_GOOGLE_REVIEW_SUBHEADLINE,
  generateQrDataUrl,
} from '../utils/googleReview';
import { evaluatePromotionSchedule } from '../utils/schedule';
import { AD_NETWORK_HIGHLIGHT_INTERVAL } from '../data/seedData';
import { MediaAsset } from './MediaAsset';
import { TabletopGamesView } from './TabletopGamesView';

export type AttractSlide =
  | { kind: 'promo'; data: PromotionItem }
  | { kind: 'ad'; data: AdminNetworkAd };

const THEME_TOKENS: Record<
  AccentTheme,
  { buttonBg: string; buttonText: string; highlightText: string; activeTabBg: string }
> = {
  amber: {
    buttonBg: 'bg-amber-500 hover:bg-amber-400',
    buttonText: 'text-stone-950',
    highlightText: 'text-amber-400',
    activeTabBg: 'bg-amber-500 text-stone-950',
  },
  emerald: {
    buttonBg: 'bg-emerald-500 hover:bg-emerald-400',
    buttonText: 'text-stone-950',
    highlightText: 'text-emerald-400',
    activeTabBg: 'bg-emerald-500 text-stone-950',
  },
  crimson: {
    buttonBg: 'bg-rose-500 hover:bg-rose-400',
    buttonText: 'text-white',
    highlightText: 'text-rose-400',
    activeTabBg: 'bg-rose-600 text-white',
  },
  slate: {
    buttonBg: 'bg-stone-100 hover:bg-white',
    buttonText: 'text-stone-950',
    highlightText: 'text-stone-200',
    activeTabBg: 'bg-stone-100 text-stone-950',
  },
};

function gcd(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y !== 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x || 1;
}

function lcm(a: number, b: number): number {
  return (a * b) / gcd(a, b);
}

export function buildAttractSlides(
  state: PortalState,
  networkAds: AdminNetworkAd[],
  now: Date = new Date()
): AttractSlide[] {
  const activePromos = state.promotions.filter(
    (p) => evaluatePromotionSchedule(p, now).isEligible
  );
  const list: AttractSlide[] = [];

  if (activePromos.length === 0) {
    if (state.adMonetization.optedIn && networkAds.length > 0) {
      networkAds.forEach((ad) => list.push({ kind: 'ad', data: ad }));
    }
    return list;
  }

  if (!state.adMonetization.optedIn || networkAds.length === 0) {
    return activePromos.map((promo) => ({ kind: 'promo', data: promo }));
  }

  const totalPromoSlots = Math.min(
    400,
    lcm(activePromos.length, AD_NETWORK_HIGHLIGHT_INTERVAL)
  );
  let adCursor = 0;

  for (let i = 0; i < totalPromoSlots; i++) {
    list.push({ kind: 'promo', data: activePromos[i % activePromos.length] });
    if ((i + 1) % AD_NETWORK_HIGHLIGHT_INTERVAL === 0) {
      list.push({ kind: 'ad', data: networkAds[adCursor % networkAds.length] });
      adCursor += 1;
    }
  }

  return list;
}

interface TabletopScreenProps {
  state: PortalState;
  networkAds: AdminNetworkAd[];
  games?: StoreGameRecord[];
  triviaQuestions?: TriviaQuestionRecord[];
  mode: EmulatorMode;
  onModeChange: (mode: EmulatorMode) => void;
  slideIndex: number;
  onSlideIndexChange: (index: number) => void;
  isPlaying?: boolean;
  focusedCategoryId?: string | null;
  adIndex?: number;
  onAdIndexChange?: (index: number) => void;
  clientId?: string;
  kioskToken?: string;
  deviceId?: string;
  deviceName?: string;
  nativeDevice?: boolean;
  nowOverride?: Date | null;
}

export const TabletopScreen: React.FC<TabletopScreenProps> = ({
  state,
  networkAds,
  games = [],
  triviaQuestions,
  mode,
  onModeChange,
  slideIndex,
  onSlideIndexChange,
  isPlaying = true,
  focusedCategoryId,
  adIndex = 0,
  onAdIndexChange,
  clientId,
  kioskToken,
  deviceId,
  deviceName,
  nativeDevice = false,
  nowOverride = null,
}) => {
  const [activeCategoryId, setActiveCategoryId] = useState<string>(
    state.categories[0]?.id ?? ''
  );
  const [categoryMenuOpen, setCategoryMenuOpen] = useState(false);
  const [inspectedItem, setInspectedItem] = useState<MenuItem | null>(null);
  const [selectedOptionId, setSelectedOptionId] = useState<string | null>(null);
  const [inspectedSpecial, setInspectedSpecial] = useState<DailySpecial | null>(null);
  const [specialCountdownSec, setSpecialCountdownSec] = useState<number>(15);
  const [activeGameId, setActiveGameId] = useState<StoreGameId | null>(null);
  const [gameAdPopupOpen, setGameAdPopupOpen] = useState(false);
  const [googleReviewOpen, setGoogleReviewOpen] = useState(false);
  const [googleReviewQrUrl, setGoogleReviewQrUrl] = useState('');
  const [clockNow, setClockNow] = useState<Date>(() => new Date());
  const [nineSixteenMap, setNineSixteenMap] = useState<Record<string, boolean>>({});
  const screenRef = useRef<HTMLDivElement>(null);
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);
  const categoryMenuRef = useRef<HTMLDivElement>(null);

  const hasAvailableGames = games.length > 0;
  const googleReviewUrl = state.googleReview?.reviewUrl?.trim() || '';
  const hasGoogleReviewConnection = Boolean(
    state.googleReview?.connected && googleReviewUrl
  );
  const hasBottomCornerOverlays =
    mode !== 'games' && (hasGoogleReviewConnection || hasAvailableGames);

  useEffect(() => {
    setSelectedOptionId(inspectedItem?.options?.[0]?.id ?? null);
  }, [inspectedItem]);

  useEffect(() => {
    if (!hasGoogleReviewConnection) {
      setGoogleReviewOpen(false);
      setGoogleReviewQrUrl('');
      return;
    }

    let active = true;
    void generateQrDataUrl(googleReviewUrl, 360)
      .then((url) => {
        if (active) setGoogleReviewQrUrl(url);
      })
      .catch(() => {
        if (active) setGoogleReviewQrUrl('');
      });

    return () => {
      active = false;
    };
  }, [hasGoogleReviewConnection, googleReviewUrl]);

  useEffect(() => {
    if (!googleReviewOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setGoogleReviewOpen(false);
      }
    };
    const autoCloseTimer = window.setTimeout(() => {
      setGoogleReviewOpen(false);
    }, 45_000);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(autoCloseTimer);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [googleReviewOpen]);

  const handleAspectReport = (src: string | undefined, isNineSixteen: boolean) => {
    if (!src) return;
    setNineSixteenMap((prev) => {
      if (prev[src] === isNineSixteen) return prev;
      return { ...prev, [src]: isNineSixteen };
    });
  };

  useEffect(() => {
    if (nowOverride) return;
    const interval = window.setInterval(() => {
      setClockNow(new Date());
    }, 30_000);
    return () => window.clearInterval(interval);
  }, [nowOverride]);

  const effectiveNow = nowOverride ?? clockNow;

  const tokens = THEME_TOKENS[state.venue.accentTheme];
  const attractSlides = useMemo(
    () => buildAttractSlides(state, networkAds, effectiveNow),
    [state, networkAds, effectiveNow]
  );

  useEffect(() => {
    if (mode !== 'menu') {
      setInspectedItem(null);
      setCategoryMenuOpen(false);
    }
    if (mode !== 'specials') {
      setInspectedSpecial(null);
    }
    if (mode !== 'games') {
      setActiveGameId(null);
    }
  }, [mode]);

  useEffect(() => {
    if (activeGameId && !games.some((g) => g.id === activeGameId)) {
      setActiveGameId(null);
    }
  }, [games, activeGameId]);

  useEffect(() => {
    if (!categoryMenuOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (categoryMenuRef.current && !categoryMenuRef.current.contains(e.target as Node)) {
        setCategoryMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setCategoryMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [categoryMenuOpen]);

  useEffect(() => {
    if (focusedCategoryId) {
      setActiveCategoryId(focusedCategoryId);
    }
  }, [focusedCategoryId]);

  useEffect(() => {
    if (!state.categories.some((c) => c.id === activeCategoryId)) {
      setActiveCategoryId(state.categories[0]?.id ?? '');
    }
  }, [state.categories, activeCategoryId]);

  useEffect(() => {
    if (slideIndex >= attractSlides.length && attractSlides.length > 0) {
      onSlideIndexChange(0);
    }
  }, [attractSlides.length, slideIndex, onSlideIndexChange]);

  useEffect(() => {
    if (mode !== 'attract' || !isPlaying || attractSlides.length <= 1 || googleReviewOpen) return;
    const current = attractSlides[slideIndex];
    const durationMs = (current?.data.durationSec ?? 8) * 1000;
    const timer = window.setTimeout(() => {
      onSlideIndexChange((slideIndex + 1) % attractSlides.length);
    }, durationMs);
    return () => window.clearTimeout(timer);
  }, [mode, isPlaying, slideIndex, attractSlides, googleReviewOpen, onSlideIndexChange]);

  // Return to Highlights ('attract') after 20 seconds of no interaction with the screen
  // Pause the global 20s idle timer while a full-screen Daily Special, Google Review popup, pre-game ad popup, or active 30s Game is open
  useEffect(() => {
    if (
      mode === 'attract' ||
      inspectedSpecial ||
      googleReviewOpen ||
      gameAdPopupOpen ||
      (mode === 'games' && activeGameId !== null)
    ) {
      return;
    }

    const IDLE_TIMEOUT_MS = 20_000;
    const target: Window | HTMLDivElement | null = nativeDevice ? window : screenRef.current;
    if (!target) return;

    const returnToHighlights = () => {
      setInspectedItem(null);
      setInspectedSpecial(null);
      setActiveGameId(null);
      onSlideIndexChange(0);
      onModeChange('attract');
    };

    let timerId = window.setTimeout(returnToHighlights, IDLE_TIMEOUT_MS);

    const resetTimer = () => {
      window.clearTimeout(timerId);
      timerId = window.setTimeout(returnToHighlights, IDLE_TIMEOUT_MS);
    };

    const events = [
      'pointerdown',
      'mousedown',
      'touchstart',
      'touchmove',
      'touchend',
      'click',
      'wheel',
      'scroll',
      'keydown',
    ];

    events.forEach((evt) => {
      target.addEventListener(evt, resetTimer, { capture: true, passive: true });
    });

    return () => {
      window.clearTimeout(timerId);
      events.forEach((evt) => {
        target.removeEventListener(evt, resetTimer, { capture: true });
      });
    };
  }, [mode, nativeDevice, inspectedSpecial, googleReviewOpen, gameAdPopupOpen, activeGameId, onModeChange, onSlideIndexChange]);

  useEffect(() => {
    if (mode !== 'games') {
      setGameAdPopupOpen(false);
    }
  }, [mode]);

  // Countdown timer for full-screen Daily Special view
  useEffect(() => {
    if (mode !== 'specials' || !inspectedSpecial) return;
    const timer = window.setInterval(() => {
      setSpecialCountdownSec((prev) => {
        if (prev <= 1) {
          setInspectedSpecial(null);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [mode, inspectedSpecial?.id]);

  const currentSlide = attractSlides[slideIndex] ?? null;
  const isAttractNineSixteen = Boolean(
    currentSlide?.data.mediaUrl && nineSixteenMap[currentSlide.data.mediaUrl]
  );
  const hasAttractAdText =
    currentSlide?.kind === 'ad' &&
    Boolean(
      currentSlide.data.sponsorName.trim() ||
        currentSlide.data.headline.trim() ||
        currentSlide.data.bodyCopy.trim()
    );
  const showAttractOverlay =
    hasAttractAdText ||
    (currentSlide?.kind === 'promo' &&
      Boolean(
        currentSlide.data.scheduleLabel.trim() ||
          currentSlide.data.title.trim() ||
          currentSlide.data.subtitle.trim() ||
          currentSlide.data.ctaLabel?.trim()
      ));
  const currentAd =
    state.adMonetization.optedIn && networkAds.length > 0
      ? networkAds[adIndex % networkAds.length]
      : null;
  const hasCurrentAdText = Boolean(
    currentAd &&
      (currentAd.sponsorName.trim() ||
        currentAd.headline.trim() ||
        currentAd.bodyCopy.trim())
  );
  const isAdNineSixteen = Boolean(currentAd?.mediaUrl && nineSixteenMap[currentAd.mediaUrl]);
  const activeSpecials = state.specials.filter((s) => s.active);

  useEffect(() => {
    if (!inspectedSpecial) return;
    const matched = activeSpecials.find((s) => s.id === inspectedSpecial.id) ?? null;
    if (!matched) {
      setInspectedSpecial(null);
    } else if (matched !== inspectedSpecial) {
      setInspectedSpecial(matched);
    }
  }, [activeSpecials, inspectedSpecial]);

  const openFullScreenSpecial = (special: DailySpecial) => {
    const seconds = Math.min(300, Math.max(3, Math.round(special.returnTimerSec ?? 15)));
    setSpecialCountdownSec(seconds);
    setInspectedSpecial(special);
  };

  const isSpecialNineSixteen = Boolean(
    inspectedSpecial?.mediaUrl && nineSixteenMap[inspectedSpecial.mediaUrl]
  );

  const activeCategory =
    state.categories.find((c) => c.id === activeCategoryId) ?? state.categories[0] ?? null;

  const getCategoryItemCount = (categoryId: string) =>
    state.menuItems.filter((item) => {
      const ids =
        Array.isArray(item.categoryIds) && item.categoryIds.length > 0
          ? item.categoryIds
          : item.categoryId
            ? [item.categoryId]
            : [];
      return ids.includes(categoryId);
    }).length;

  const categoryItems = state.menuItems.filter((item) => {
    const ids =
      Array.isArray(item.categoryIds) && item.categoryIds.length > 0
        ? item.categoryIds
        : item.categoryId
          ? [item.categoryId]
          : [];
    return ids.includes(activeCategoryId);
  });

  return (
    <div
      ref={screenRef}
      tabIndex={-1}
      className="relative w-full h-full overflow-hidden bg-[#141210] text-stone-100 flex flex-col select-none focus:outline-none"
    >
      {/* In-Device Venue Top Bar */}
      <div
        className={`relative z-20 flex items-center justify-between bg-stone-950/90 border-b border-white/10 ${
          nativeDevice
            ? 'px-5 pb-3.5 pt-[max(0.875rem,env(safe-area-inset-top))]'
            : 'px-4 py-2.5'
        }`}
      >
        <div className="min-w-0 pr-2">
          <div
            className={`font-display font-semibold tracking-tight text-white truncate ${
              nativeDevice ? 'text-sm' : 'text-xs'
            }`}
          >
            {state.venue.name}
          </div>
          <div
            className={`text-stone-400 truncate ${
              nativeDevice ? 'text-[11px]' : 'text-[10px]'
            }`}
          >
            {state.venue.tagline}
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => {
              setInspectedItem(null);
              setInspectedSpecial(null);
              onModeChange('attract');
            }}
            className={`rounded font-medium transition-colors whitespace-nowrap ${
              nativeDevice ? 'px-2.5 py-1.5 text-xs' : 'px-2 py-1 text-[11px]'
            } ${
              mode === 'attract'
                ? tokens.activeTabBg
                : 'text-stone-300 hover:text-white hover:bg-white/10'
            }`}
          >
            Highlights
          </button>
          <button
            type="button"
            onClick={() => {
              setInspectedItem(null);
              setInspectedSpecial(null);
              onModeChange('menu');
            }}
            className={`rounded font-medium transition-colors whitespace-nowrap ${
              nativeDevice ? 'px-2.5 py-1.5 text-xs' : 'px-2 py-1 text-[11px]'
            } ${
              mode === 'menu'
                ? tokens.activeTabBg
                : 'text-stone-300 hover:text-white hover:bg-white/10'
            }`}
          >
            Menu
          </button>
          <button
            type="button"
            onClick={() => {
              setInspectedItem(null);
              setInspectedSpecial(null);
              onModeChange('specials');
            }}
            className={`rounded font-medium transition-colors whitespace-nowrap ${
              nativeDevice ? 'px-2.5 py-1.5 text-xs' : 'px-2 py-1 text-[11px]'
            } ${
              mode === 'specials'
                ? tokens.activeTabBg
                : 'text-stone-300 hover:text-white hover:bg-white/10'
            }`}
          >
            Specials
          </button>
        </div>
      </div>

      {/* Screen Viewport Content */}
      <div className="relative flex-1 min-h-0 overflow-hidden">
        {/* 1. ATTRACT LOOP VIEW */}
        {mode === 'attract' && (
          <div
            onPointerDown={(e) => {
              swipeStartRef.current = { x: e.clientX, y: e.clientY };
            }}
            onPointerUp={(e) => {
              const start = swipeStartRef.current;
              swipeStartRef.current = null;
              if (!start || attractSlides.length <= 1) return;
              const dx = e.clientX - start.x;
              const dy = e.clientY - start.y;
              if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) {
                if (dx < 0) {
                  onSlideIndexChange((slideIndex + 1) % attractSlides.length);
                } else {
                  onSlideIndexChange(
                    (slideIndex - 1 + attractSlides.length) % attractSlides.length
                  );
                }
              }
            }}
            className="relative w-full h-full flex flex-col bg-[#141210] overflow-hidden touch-pan-y"
          >
            {currentSlide ? (
              <>
                {/* Slide Progress Strip */}
                {attractSlides.length > 1 && (
                  <div className="absolute top-3 inset-x-4 flex items-center gap-1.5 z-20">
                    {attractSlides.map((s, idx) => (
                      <button
                        key={`${s.kind}-${s.data.id}-${idx}`}
                        type="button"
                        onClick={() => onSlideIndexChange(idx)}
                        aria-label={`Jump to slide ${idx + 1}`}
                        className={`h-1 flex-1 rounded-full transition-colors ${
                          idx === slideIndex ? 'bg-white' : 'bg-white/30 hover:bg-white/50'
                        }`}
                      />
                    ))}
                  </div>
                )}

                {/* Media Stage: 9:16 fills edge-to-edge; other sizes fit inside viewport dimensions */}
                <div
                  className={
                    isAttractNineSixteen
                      ? 'absolute inset-0 w-full h-full overflow-hidden'
                      : `relative flex-1 min-h-0 w-full flex items-center justify-center overflow-hidden ${
                          attractSlides.length > 1 ? 'pt-6' : 'pt-1'
                        }`
                  }
                >
                  <MediaAsset
                    key={`slide-${currentSlide.kind}-${currentSlide.data.id}-${currentSlide.data.mediaUrl}`}
                    src={currentSlide.data.mediaUrl}
                    assetId={currentSlide.kind === 'promo' ? currentSlide.data.mediaAssetId : undefined}
                    kind={currentSlide.data.mediaKind}
                    alt={
                      currentSlide.kind === 'promo'
                        ? currentSlide.data.title
                        : currentSlide.data.headline ||
                          currentSlide.data.sponsorName ||
                          'Sponsored partner ad'
                    }
                    fit="smart"
                    onAspectChange={(match) =>
                      handleAspectReport(currentSlide.data.mediaUrl, match)
                    }
                  />
                </div>

                {/* Slide Text Overlay (hidden when promo has no text) */}
                {showAttractOverlay && (
                  <div
                    className={`z-10 flex flex-col gap-2.5 ${
                      isAttractNineSixteen
                        ? `absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/70 to-transparent ${
                            nativeDevice
                              ? hasBottomCornerOverlays
                                ? 'px-6 pb-20 pt-10'
                                : 'px-6 pb-8 pt-10'
                              : hasBottomCornerOverlays
                                ? 'px-4 pb-16 pt-8 sm:px-5 sm:pb-16'
                                : 'px-4 pb-4 pt-8 sm:px-5 sm:pb-5'
                          }`
                        : `shrink-0 bg-[#141210] border-t border-white/10 ${
                            nativeDevice
                              ? hasBottomCornerOverlays
                                ? 'px-6 pt-5 pb-20'
                                : 'px-6 py-5 pb-7'
                              : hasBottomCornerOverlays
                                ? 'px-4 pt-3.5 pb-16'
                                : 'px-4 py-3.5'
                          }`
                    }`}
                  >
                    {currentSlide.kind === 'promo' ? (
                      <>
                        {currentSlide.data.scheduleLabel.trim() && (
                          <div className="text-xs font-medium text-stone-300">
                            {currentSlide.data.scheduleLabel}
                          </div>
                        )}
                        {currentSlide.data.title.trim() && (
                          <h3
                            className={`font-display font-bold text-white leading-tight text-balance ${
                              nativeDevice ? 'text-2xl' : 'text-lg sm:text-2xl'
                            }`}
                          >
                            {currentSlide.data.title}
                          </h3>
                        )}
                        {currentSlide.data.subtitle.trim() && (
                          <p
                            className={`text-stone-200 line-clamp-3 max-w-md ${
                              nativeDevice ? 'text-sm' : 'text-xs sm:text-sm'
                            }`}
                          >
                            {currentSlide.data.subtitle}
                          </p>
                        )}
                        {currentSlide.data.ctaLabel?.trim() && (
                          <div className="flex flex-wrap items-center gap-2.5 pt-1">
                            <button
                              type="button"
                              onClick={() => onModeChange('menu')}
                              className={`rounded-lg font-semibold transition-colors whitespace-nowrap ${
                                nativeDevice ? 'px-4 py-2.5 text-xs' : 'px-3.5 py-1.5 text-xs'
                              } ${tokens.buttonBg} ${tokens.buttonText}`}
                            >
                              {currentSlide.data.ctaLabel}
                            </button>
                          </div>
                        )}
                      </>
                    ) : (
                      <>
                        {currentSlide.data.sponsorName.trim() && (
                          <div className="text-xs font-medium text-stone-300">
                            <span>Sponsored Partner</span>
                            <span className="mx-1.5" aria-hidden="true">·</span>
                            <span>{currentSlide.data.sponsorName}</span>
                          </div>
                        )}
                        {currentSlide.data.headline.trim() && (
                          <h3
                            className={`font-display font-bold text-white leading-tight text-balance ${
                              nativeDevice ? 'text-2xl' : 'text-lg sm:text-2xl'
                            }`}
                          >
                            {currentSlide.data.headline}
                          </h3>
                        )}
                        {currentSlide.data.bodyCopy.trim() && (
                          <p
                            className={`text-stone-200 line-clamp-3 max-w-md ${
                              nativeDevice ? 'text-sm' : 'text-xs sm:text-sm'
                            }`}
                          >
                            {currentSlide.data.bodyCopy}
                          </p>
                        )}
                        <div className="pt-1">
                          <button
                            type="button"
                            onClick={() => onModeChange('menu')}
                            className={`rounded-lg bg-white/15 hover:bg-white/25 font-medium text-white transition-colors whitespace-nowrap ${
                              nativeDevice ? 'px-4 py-2.5 text-xs' : 'px-3.5 py-1.5 text-xs'
                            }`}
                          >
                            Return to Venue Menu
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                )}
              </>
            ) : (
              <div className="flex flex-col items-center justify-center h-full p-6 text-center text-stone-400">
                <Sparkles className="w-7 h-7 mb-2 text-stone-500" aria-hidden="true" />
                <p className="text-sm font-medium text-stone-200">No active attract slides</p>
                <p className="text-xs mt-1 max-w-xs">
                  Add or activate a promotion in the dashboard to display it here.
                </p>
              </div>
            )}
          </div>
        )}

        {/* 2. INTERACTIVE MENU VIEW */}
        {mode === 'menu' && (
          <div className="relative h-full flex flex-col bg-[#141210]">
            <div
              ref={categoryMenuRef}
              className="relative z-20 px-4 py-3 border-b border-white/10"
            >
              {state.categories.length === 0 ? (
                <div className="text-xs text-stone-400">No menu categories yet</div>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setCategoryMenuOpen((prev) => !prev)}
                    aria-expanded={categoryMenuOpen}
                    aria-haspopup="listbox"
                    className={`w-full flex items-center justify-between gap-3 rounded-lg border border-white/15 bg-white/[0.06] hover:bg-white/[0.1] text-white transition-colors focus:outline-none focus:ring-2 focus:ring-white/25 ${
                      nativeDevice ? 'px-4 py-2.5 text-sm' : 'px-3.5 py-2 text-xs'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span className="text-stone-400 font-normal shrink-0">Category:</span>
                      <span className="font-semibold truncate">
                        {activeCategory?.name ?? 'Select category'}
                      </span>
                      <span className="font-mono text-[11px] text-stone-400 tabular-nums shrink-0">
                        ({categoryItems.length})
                      </span>
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 text-stone-300 shrink-0 transition-transform ${
                        categoryMenuOpen ? 'rotate-180' : ''
                      }`}
                      aria-hidden="true"
                    />
                  </button>

                  {categoryMenuOpen && (
                    <div
                      role="listbox"
                      aria-label="Menu categories"
                      className="absolute left-4 right-4 top-full -mt-1 rounded-xl border border-white/15 bg-stone-950/95 backdrop-blur-md shadow-2xl py-1 max-h-64 overflow-y-auto studio-scroll divide-y divide-white/5"
                    >
                      {state.categories.map((cat) => {
                        const isSelected = cat.id === activeCategoryId;
                        const itemCount = getCategoryItemCount(cat.id);
                        return (
                          <button
                            key={cat.id}
                            type="button"
                            role="option"
                            aria-selected={isSelected}
                            onClick={() => {
                              setActiveCategoryId(cat.id);
                              setInspectedItem(null);
                              setCategoryMenuOpen(false);
                            }}
                            className={`w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-2 transition-colors ${
                              nativeDevice ? 'text-sm' : 'text-xs'
                            } ${
                              isSelected
                                ? 'bg-white/10 font-semibold text-white'
                                : 'text-stone-300 hover:bg-white/[0.06] hover:text-white'
                            }`}
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <span className="truncate">{cat.name}</span>
                              <span className="font-mono text-[11px] text-stone-400 tabular-nums shrink-0">
                                ({itemCount})
                              </span>
                            </span>
                            {isSelected && (
                              <Check
                                className={`w-3.5 h-3.5 shrink-0 ${tokens.highlightText}`}
                                aria-hidden="true"
                              />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>

            <div
              className={`flex-1 overflow-y-auto studio-scroll p-4 space-y-3 ${
                hasBottomCornerOverlays ? 'pb-20' : ''
              }`}
            >
              {categoryItems.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-full py-10 text-center text-stone-400">
                  <Utensils className="w-6 h-6 mb-2 text-stone-600" aria-hidden="true" />
                  <p className="text-xs">No items in this category yet.</p>
                </div>
              ) : (
                categoryItems.map((item) => {
                  const hasOptions = Boolean(item.options && item.options.length > 0);
                  const displayPriceLabel = (() => {
                    if (hasOptions && item.options) {
                      const prices = item.options.map((opt) => opt.price);
                      const minPrice = Math.min(...prices);
                      const maxPrice = Math.max(...prices);
                      return minPrice === maxPrice
                        ? `$${minPrice.toFixed(2)}`
                        : `From $${minPrice.toFixed(2)}`;
                    }
                    return `$${item.price.toFixed(2)}`;
                  })();
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setInspectedItem(item)}
                      className={`w-full text-left flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.04] hover:bg-white/[0.08] p-3 transition-colors ${
                        !item.available ? 'opacity-50' : ''
                      }`}
                    >
                      {item.mediaUrl && (
                        <div className="w-16 h-14 rounded-lg overflow-hidden bg-stone-900 shrink-0">
                          <MediaAsset src={item.mediaUrl} assetId={item.mediaAssetId} alt={item.name} />
                        </div>
                      )}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-sm font-medium text-white truncate">
                            {item.name}
                          </span>
                          <span className="text-sm font-mono font-semibold text-white tabular-nums shrink-0">
                            {displayPriceLabel}
                          </span>
                        </div>
                        <p className="text-xs text-stone-400 line-clamp-1 mt-0.5">
                          {item.description}
                        </p>
                        {hasOptions && item.options && (
                          <div className="text-[11px] text-stone-300 truncate mt-1">
                            {item.options
                              .map((opt) => `${opt.label} $${opt.price.toFixed(2)}`)
                              .join(' · ')}
                          </div>
                        )}
                        <div className="text-[11px] text-stone-400 mt-1 flex items-center gap-1.5">
                          {item.featured && (
                            <span className={`font-medium ${tokens.highlightText}`}>
                              House Favorite
                            </span>
                          )}
                          {item.featured && item.dietaryNotes && <span aria-hidden="true">·</span>}
                          {item.dietaryNotes && <span>{item.dietaryNotes}</span>}
                          {!item.available && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-rose-400 font-medium">Sold Out Tonight</span>
                            </>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            {inspectedItem && (() => {
              const activeOption =
                inspectedItem.options?.find((opt) => opt.id === selectedOptionId) ??
                inspectedItem.options?.[0] ??
                null;
              const activePrice = activeOption ? activeOption.price : inspectedItem.price;
              return (
                <div className="absolute inset-0 z-30 bg-stone-950/95 flex flex-col justify-between p-5 overflow-y-auto studio-scroll">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h4 className="text-base font-display font-semibold text-white">
                        {inspectedItem.name}
                      </h4>
                      <p className="text-xs text-stone-400 mt-0.5">
                        {inspectedItem.dietaryNotes || 'Prepared fresh to order'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setInspectedItem(null)}
                      className="p-1.5 rounded-md bg-white/10 text-stone-200 hover:bg-white/20"
                    >
                      <X className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>

                  {inspectedItem.mediaUrl && (
                    <div className="my-3 flex-1 min-h-[120px] rounded-xl overflow-hidden border border-white/10 bg-stone-900 flex items-center justify-center">
                      <MediaAsset
                        src={inspectedItem.mediaUrl}
                        assetId={inspectedItem.mediaAssetId}
                        alt={inspectedItem.name}
                        fit="contain"
                      />
                    </div>
                  )}

                  {inspectedItem.options && inspectedItem.options.length > 0 && (
                    <div className="my-2 space-y-1.5">
                      <div className="text-[11px] font-medium uppercase tracking-wider text-stone-400">
                        Options
                      </div>
                      <div className="grid grid-cols-1 gap-1.5 max-h-36 overflow-y-auto studio-scroll">
                        {inspectedItem.options.map((opt) => {
                          const isChosen = activeOption?.id === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => setSelectedOptionId(opt.id)}
                              className={`w-full flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs transition-colors ${
                                isChosen
                                  ? 'border-white/40 bg-white/15 text-white font-semibold'
                                  : 'border-white/10 bg-white/[0.04] text-stone-300 hover:bg-white/[0.08]'
                              }`}
                            >
                              <span className="truncate">{opt.label}</span>
                              <span className="font-mono tabular-nums shrink-0">
                                ${opt.price.toFixed(2)}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="flex items-end justify-between gap-4 pt-2">
                    <p className="text-sm text-stone-300 line-clamp-3">{inspectedItem.description}</p>
                    <div className="text-right shrink-0">
                      {activeOption && (
                        <div className="text-[11px] text-stone-400 truncate max-w-[140px]">
                          {activeOption.label}
                        </div>
                      )}
                      <div className="text-lg font-mono font-semibold text-white tabular-nums">
                        ${activePrice.toFixed(2)}
                      </div>
                      <div className="text-xs text-stone-400">
                        {inspectedItem.available ? 'Available' : 'Sold Out'}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>
        )}

        {/* 3. DAILY SPECIALS VIEW */}
        {mode === 'specials' && (
          <div
            className={`h-full overflow-y-auto studio-scroll p-4 space-y-3.5 bg-[#141210] ${
              hasBottomCornerOverlays ? 'pb-20' : ''
            }`}
          >
            {activeSpecials.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full py-10 text-center text-stone-400">
                <p className="text-sm font-medium text-stone-200">No active daily specials</p>
                <p className="text-xs mt-1">
                  Add or activate a special in the dashboard to feature it here.
                </p>
              </div>
            ) : (
              activeSpecials.map((special) => (
                <button
                  key={special.id}
                  type="button"
                  onClick={() => openFullScreenSpecial(special)}
                  className="w-full text-left rounded-xl overflow-hidden border border-white/10 bg-white/[0.04] hover:bg-white/[0.08] hover:border-white/25 transition-colors group focus:outline-none focus:ring-2 focus:ring-amber-500/60"
                >
                  <div
                    className={`relative overflow-hidden bg-stone-950 flex items-center justify-center ${
                      nativeDevice ? 'h-48' : 'h-32 sm:h-36'
                    }`}
                  >
                    <MediaAsset
                      src={special.mediaUrl}
                      assetId={special.mediaAssetId}
                      kind={special.mediaKind}
                      alt={special.title}
                      fit="contain"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent pointer-events-none" />
                    <div className="absolute top-2.5 right-2.5 inline-flex items-center gap-1 rounded bg-black/55 px-2 py-1 text-[10px] font-medium text-stone-200 group-hover:text-white group-hover:bg-black/75 transition-colors">
                      <Maximize2 className="w-3 h-3" aria-hidden="true" />
                      <span>Full screen</span>
                    </div>
                    <div className="absolute bottom-3 inset-x-3.5 flex items-end justify-between gap-2">
                      <div>
                        <div className={`text-[11px] font-medium ${tokens.highlightText}`}>
                          {special.windowLabel}
                        </div>
                        <h4 className="text-sm sm:text-base font-display font-semibold text-white">
                          {special.title}
                        </h4>
                      </div>
                      <div className="text-right font-mono tabular-nums shrink-0">
                        <div className="text-sm sm:text-base font-semibold text-white">
                          ${special.specialPrice.toFixed(2)}
                        </div>
                        {special.regularPrice && special.regularPrice > special.specialPrice && (
                          <div className="text-[11px] text-stone-400 line-through">
                            ${special.regularPrice.toFixed(2)}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs text-stone-300">
                    <span className="line-clamp-2">{special.description}</span>
                    <span className="shrink-0 font-mono text-[10px] text-stone-400 tabular-nums">
                      {special.returnTimerSec ?? 15}s
                    </span>
                  </div>
                </button>
              ))
            )}
          </div>
        )}

        {/* 4. ADMIN AD NETWORK SLOT PREVIEW */}
        {mode === 'ad-slot' && (
          <div className="relative h-full w-full flex flex-col bg-[#141210] overflow-hidden">
            {currentAd ? (
              <>
                {onAdIndexChange && (
                  <div className="absolute top-3 right-3 z-20 flex items-center gap-1">
                    {networkAds.map((ad, idx) => (
                      <button
                        key={ad.id}
                        type="button"
                        onClick={() => onAdIndexChange(idx)}
                        className={`px-2 py-1 rounded text-[10px] font-medium transition-colors ${
                          idx === adIndex % networkAds.length
                            ? 'bg-white text-stone-950'
                            : 'bg-black/50 text-stone-200 hover:bg-black/70'
                        }`}
                      >
                        Ad {idx + 1}
                      </button>
                    ))}
                  </div>
                )}

                <div
                  className={
                    isAdNineSixteen
                      ? 'absolute inset-0 w-full h-full overflow-hidden'
                      : 'relative flex-1 min-h-0 w-full flex items-center justify-center overflow-hidden pt-10'
                  }
                >
                  <MediaAsset
                    key={`ad-${currentAd.id}-${currentAd.mediaUrl}`}
                    src={currentAd.mediaUrl}
                    kind={currentAd.mediaKind}
                    alt={currentAd.headline || currentAd.sponsorName || 'Sponsored ad'}
                    fit="smart"
                    onAspectChange={(match) => handleAspectReport(currentAd.mediaUrl, match)}
                  />
                </div>

                {isAdNineSixteen && hasCurrentAdText && (
                  <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/45 to-black/20 pointer-events-none z-10" />
                )}

                {hasCurrentAdText && (
                  <div
                    className={`z-10 space-y-2 ${
                      isAdNineSixteen
                        ? `absolute inset-x-0 bottom-0 p-5 ${hasBottomCornerOverlays ? 'pb-16 sm:pb-20' : ''}`
                        : `shrink-0 bg-[#141210] border-t border-white/10 p-5 ${hasBottomCornerOverlays ? 'pb-16 sm:pb-20' : ''}`
                    }`}
                  >
                    <div className="text-xs font-medium text-emerald-400">
                      <span>
                        {currentAd.sponsorName.trim()
                          ? `${currentAd.sponsorName} · Admin Network`
                          : 'Sponsored Partner · Admin Network'}
                      </span>
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">Earning −$1.00/unit/mo</span>
                    </div>
                    {currentAd.headline.trim() && (
                      <h3 className="text-xl sm:text-2xl font-display font-bold text-white leading-tight">
                        {currentAd.headline}
                      </h3>
                    )}
                    {currentAd.bodyCopy.trim() && (
                      <p className="text-xs sm:text-sm text-stone-200 max-w-md">
                        {currentAd.bodyCopy}
                      </p>
                    )}
                  </div>
                )}
              </>
            ) : state.adMonetization.optedIn ? (
              <div className="flex flex-col items-center justify-center h-full p-6 text-center bg-stone-950">
                <p className="text-sm font-semibold text-white">Joined Ad Network</p>
                <p className="text-xs text-stone-400 mt-1.5 max-w-xs leading-relaxed">
                  No active 9:16 network ads are currently linked to {state.venue.name}. Linked campaigns from the Super Admin Ad Network will rotate here automatically.
                </p>
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center h-full p-6 text-center bg-stone-950">
                <p className="text-sm font-semibold text-white">Partner Ad Module Opted Out</p>
                <p className="text-xs text-stone-400 mt-1.5 max-w-xs leading-relaxed">
                  Network ads are currently suppressed on your {state.venue.unitCount} devices. Opt in under Ad Network to reduce your bill by $
                  {(state.venue.unitCount * state.adMonetization.creditPerUnitMonthly).toFixed(2)}/mo.
                </p>
              </div>
            )}
          </div>
        )}

        {/* 5. TABLETOP GAMES VIEW */}
        {mode === 'games' && (
          <TabletopGamesView
            games={games}
            networkAds={state.adMonetization.optedIn ? networkAds : []}
            triviaNetworkAds={networkAds}
            triviaQuestions={triviaQuestions}
            activeGameId={activeGameId}
            onSelectGame={setActiveGameId}
            onExitToGamesMenu={() => setActiveGameId(null)}
            onExitToHighlights={() => {
              setGameAdPopupOpen(false);
              setActiveGameId(null);
              onSlideIndexChange(0);
              onModeChange('attract');
            }}
            onAdPopupOpenChange={setGameAdPopupOpen}
            accentTheme={state.venue.accentTheme}
            venueName={state.venue.name}
            clientId={clientId || state.venue.clientId || 'demo_venue'}
            kioskToken={kioskToken}
            deviceId={deviceId}
            deviceName={deviceName}
            nativeDevice={nativeDevice}
          />
        )}

        {/* BOTTOM-LEFT GAMES OVERLAY TRIGGER */}
        {hasAvailableGames && mode !== 'games' && (
          <button
            type="button"
            onClick={() => {
              setInspectedItem(null);
              setInspectedSpecial(null);
              setActiveGameId(null);
              onModeChange('games');
            }}
            aria-label="Open Tabletop Games"
            title="Tabletop Games"
            className={`absolute z-20 flex items-center justify-center rounded-full bg-stone-950/90 text-white border border-white/25 backdrop-blur-md shadow-[0_8px_24px_rgba(0,0,0,0.5)] transition-transform duration-150 hover:scale-105 hover:bg-stone-900 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
              nativeDevice ? 'bottom-5 left-5 w-12 h-12' : 'bottom-3.5 left-3.5 w-11 h-11'
            }`}
          >
            <Gamepad2
              className={`${nativeDevice ? 'w-6 h-6' : 'w-5 h-5'} ${tokens.highlightText}`}
              aria-hidden="true"
            />
          </button>
        )}

        {/* BOTTOM-RIGHT GOOGLE REVIEW OVERLAY TRIGGER */}
        {hasGoogleReviewConnection && mode !== 'games' && (
          <button
            type="button"
            onClick={() => setGoogleReviewOpen(true)}
            aria-label="Leave a Google Review"
            title="Leave a Google Review"
            className={`absolute z-20 flex items-center justify-center rounded-full bg-white text-slate-900 shadow-[0_8px_24px_rgba(0,0,0,0.45)] ring-1 ring-black/15 transition-transform duration-150 hover:scale-105 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
              nativeDevice ? 'bottom-5 right-5 w-12 h-12' : 'bottom-3.5 right-3.5 w-11 h-11'
            }`}
          >
            <svg
              className={nativeDevice ? 'w-6 h-6' : 'w-5 h-5'}
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path
                fill="#4285F4"
                d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
              />
              <path
                fill="#FBBC05"
                d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
              />
              <path
                fill="#EA4335"
                d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
              />
            </svg>
          </button>
        )}
      </div>

      {/* FULL-SCREEN DAILY SPECIAL VIEW */}
      {mode === 'specials' && inspectedSpecial && (
        <div className="absolute inset-0 z-40 bg-[#141210] flex flex-col overflow-hidden">
          <div
            className={`z-20 flex items-center justify-between gap-3 px-4 py-3 ${
              isSpecialNineSixteen
                ? 'absolute top-0 inset-x-0 bg-gradient-to-b from-black/80 via-black/45 to-transparent'
                : 'shrink-0 border-b border-white/10 bg-stone-950/95'
            }`}
          >
            <button
              type="button"
              onClick={() => setInspectedSpecial(null)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white px-3 py-1.5 text-xs font-medium backdrop-blur-sm transition-colors"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span>Back</span>
            </button>

            <div className="inline-flex items-center rounded-md bg-black/55 border border-white/15 px-2.5 py-1 text-[11px] font-mono text-stone-200 tabular-nums backdrop-blur-sm">
              Returning in {specialCountdownSec}s
            </div>
          </div>

          <div
            className={
              isSpecialNineSixteen
                ? 'absolute inset-0 w-full h-full overflow-hidden'
                : 'relative flex-1 min-h-0 w-full flex items-center justify-center overflow-hidden bg-stone-950'
            }
          >
            <MediaAsset
              key={`special-${inspectedSpecial.id}-${inspectedSpecial.mediaUrl}`}
              src={inspectedSpecial.mediaUrl}
              assetId={inspectedSpecial.mediaAssetId}
              kind={inspectedSpecial.mediaKind}
              alt={inspectedSpecial.title}
              fit="smart"
              onAspectChange={(match) => handleAspectReport(inspectedSpecial.mediaUrl, match)}
            />
          </div>

          <div
            className={`z-20 ${
              isSpecialNineSixteen
                ? 'absolute inset-x-0 bottom-0 px-5 pb-5 pt-14 bg-gradient-to-t from-black/90 via-black/70 to-transparent'
                : 'shrink-0 border-t border-white/10 bg-[#141210] px-5 py-4'
            }`}
          >
            <div className="flex items-end justify-between gap-4">
              <div className="min-w-0">
                {inspectedSpecial.windowLabel && (
                  <div className={`text-[11px] font-medium ${tokens.highlightText}`}>
                    {inspectedSpecial.windowLabel}
                  </div>
                )}
                <h3 className="text-lg sm:text-xl font-display font-bold text-white leading-tight mt-0.5">
                  {inspectedSpecial.title}
                </h3>
                {inspectedSpecial.description && (
                  <p className="text-xs sm:text-sm text-stone-200 mt-1 max-w-md line-clamp-3">
                    {inspectedSpecial.description}
                  </p>
                )}
              </div>

              <div className="text-right font-mono tabular-nums shrink-0">
                <div className="text-lg sm:text-xl font-semibold text-white">
                  ${inspectedSpecial.specialPrice.toFixed(2)}
                </div>
                {inspectedSpecial.regularPrice &&
                  inspectedSpecial.regularPrice > inspectedSpecial.specialPrice && (
                    <div className="text-xs text-stone-400 line-through">
                      ${inspectedSpecial.regularPrice.toFixed(2)}
                    </div>
                  )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* GOOGLE REVIEW QR POPUP MODAL */}
      {hasGoogleReviewConnection && googleReviewOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="emulator-google-review-title"
          onClick={() => setGoogleReviewOpen(false)}
          className="absolute inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`relative w-full max-h-full overflow-y-auto studio-scroll rounded-2xl border border-white/15 bg-[#1b1815] text-stone-100 shadow-2xl flex flex-col items-center text-center ${
              nativeDevice ? 'max-w-sm p-6 gap-3.5' : 'max-w-[300px] p-4 gap-2.5'
            }`}
          >
            <div className="w-full flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-stone-200">
                <span className="w-6 h-6 rounded-full bg-white flex items-center justify-center shrink-0">
                  <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                    />
                  </svg>
                </span>
                <span>Google Review</span>
              </div>

              <button
                type="button"
                onClick={() => setGoogleReviewOpen(false)}
                aria-label="Close Google Review QR popup"
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg bg-white/10 text-stone-200 hover:bg-white/20 hover:text-white transition-colors"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-1">
              <div className="text-xs font-medium text-stone-300 truncate max-w-full">
                {state.googleReview?.businessName || state.venue.name}
              </div>
              <div className="flex items-center justify-center gap-1">
                {Array.from({ length: 5 }).map((_, idx) => (
                  <Star
                    key={idx}
                    className="w-3.5 h-3.5 fill-amber-400 text-amber-400"
                    aria-hidden="true"
                  />
                ))}
              </div>
              <h3
                id="emulator-google-review-title"
                className={`font-display font-bold text-white leading-tight text-balance ${
                  nativeDevice ? 'text-xl pt-0.5' : 'text-base'
                }`}
              >
                {state.googleReview?.headline || DEFAULT_GOOGLE_REVIEW_HEADLINE}
              </h3>
            </div>

            <div className="rounded-xl bg-white p-2.5 shadow-lg border border-white/20 shrink-0">
              {googleReviewQrUrl ? (
                <img
                  src={googleReviewQrUrl}
                  alt={`Google Review QR Code for ${
                    state.googleReview?.businessName || state.venue.name
                  }`}
                  className={`object-contain block ${
                    nativeDevice ? 'w-44 h-44 sm:w-48 sm:h-48' : 'w-32 h-32'
                  }`}
                />
              ) : (
                <div
                  className={`flex items-center justify-center text-slate-400 ${
                    nativeDevice ? 'w-44 h-44 sm:w-48 sm:h-48' : 'w-32 h-32'
                  }`}
                >
                  <QrCode className="w-10 h-10" aria-hidden="true" />
                </div>
              )}
            </div>

            <div className="space-y-1 max-w-xs">
              <p className={`text-stone-200 leading-snug ${nativeDevice ? 'text-sm' : 'text-xs'}`}>
                {state.googleReview?.subheadline || DEFAULT_GOOGLE_REVIEW_SUBHEADLINE}
              </p>
              <p className="text-[11px] text-stone-400">
                Open your phone camera and scan the code
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
