import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Building2,
  CalendarClock,
  Check,
  ChevronDown,
  Copy,
  Download,
  ExternalLink,
  Film,
  Flame,
  Image as ImageIcon,
  Layers,
  Maximize2,
  Monitor,
  QrCode,
  RefreshCw,
  Star,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { normalizeRotationRatioLabel } from '../data/seedData';
import { extractCloudMediaKey } from '../services/cloudMediaService';
import {
  ClientPortalTablesBundle,
  MediaKind,
  PromotionItem,
} from '../types';
import { generateQrDataUrl } from '../utils/googleReview';
import { evaluatePromotionSchedule } from '../utils/schedule';
import { MediaAsset } from './MediaAsset';

type TableInspectorTab =
  | 'promotions'
  | 'media'
  | 'devices'
  | 'menu'
  | 'specials'
  | 'google-review'
  | 'profile';

interface PreviewMediaItem {
  url: string;
  assetId?: string;
  kind: MediaKind;
  title: string;
  subtitle?: string;
  scheduleSummary?: string;
}

interface EffectiveMediaAssetItem {
  id: string;
  url: string;
  assetId?: string;
  kind: MediaKind;
  sourceType: 'promotion' | 'menu' | 'special' | 'google-review';
  label: string;
}

interface ClientTablesModalProps {
  bundle: ClientPortalTablesBundle | null;
  loading: boolean;
  error: string | null;
  clientNameFallback?: string;
  canSyncFromPortal?: boolean;
  syncingFromPortal?: boolean;
  localPortalCounts?: {
    promotions: number;
    menuItems: number;
    specials: number;
  };
  onSyncFromPortal?: () => void;
  onClose: () => void;
  onLoadIntoPortal?: (bundle: ClientPortalTablesBundle) => void;
}

export const ClientTablesModal: React.FC<ClientTablesModalProps> = ({
  bundle,
  loading,
  error,
  clientNameFallback,
  canSyncFromPortal = false,
  syncingFromPortal = false,
  localPortalCounts,
  onSyncFromPortal,
  onClose,
  onLoadIntoPortal,
}) => {
  const [activeTab, setActiveTab] = useState<TableInspectorTab>('promotions');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const mobileMenuRef = useRef<HTMLDivElement>(null);
  const [lightboxMedia, setLightboxMedia] = useState<PreviewMediaItem | null>(null);
  const [reviewQrDataUrl, setReviewQrDataUrl] = useState('');
  const [copiedReviewLink, setCopiedReviewLink] = useState(false);

  const businessName = bundle?.account.businessName || clientNameFallback || 'Client Account';
  const googleReview = bundle?.account.googleReview;
  const linkedReviewPromo = useMemo(() => {
    if (!bundle || !googleReview?.linkedPromotionId) return null;
    return bundle.promotions.find((p) => p.id === googleReview.linkedPromotionId) ?? null;
  }, [bundle, googleReview?.linkedPromotionId]);

  useEffect(() => {
    let active = true;
    const reviewUrl = googleReview?.reviewUrl?.trim() ?? '';
    if (!reviewUrl) {
      setReviewQrDataUrl('');
      return () => {
        active = false;
      };
    }
    void generateQrDataUrl(reviewUrl, 320)
      .then((url) => {
        if (active) setReviewQrDataUrl(url);
      })
      .catch(() => {
        if (active) setReviewQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [googleReview?.reviewUrl]);

  const now = new Date();
  const promotionEvaluations = useMemo(() => {
    if (!bundle) return [];
    return bundle.promotions.map((promo) => {
      const asItem: PromotionItem = {
        id: promo.id,
        title: promo.title,
        subtitle: promo.subtitle,
        scheduleLabel: promo.scheduleLabel,
        durationSec: promo.durationSec,
        mediaUrl: promo.mediaUrl,
        mediaKind: promo.mediaKind,
        mediaAssetId: promo.mediaAssetId,
        active: promo.active,
        ctaLabel: promo.ctaLabel,
        schedule: {
          mode: promo.scheduleMode,
          startDate: promo.startDate || undefined,
          endDate: promo.endDate || undefined,
          startTime: promo.startTime || undefined,
          endTime: promo.endTime || undefined,
        },
      };
      return {
        record: promo,
        evalResult: evaluatePromotionSchedule(asItem, now),
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bundle]);

  const livePromoCount = promotionEvaluations.filter((p) => p.evalResult.isEligible).length;
  const scheduledPromoCount = promotionEvaluations.filter(
    (p) => p.record.active && !p.evalResult.isEligible
  ).length;

  const effectiveMediaAssets = useMemo<EffectiveMediaAssetItem[]>(() => {
    if (!bundle) return [];

    const promoAssetIdMap = new Map(
      bundle.promotions.map((p) => [p.id, p.mediaAssetId] as const)
    );
    const menuAssetIdMap = new Map(
      bundle.menuItems.map((m) => [m.id, m.mediaAssetId] as const)
    );
    const specialAssetIdMap = new Map(
      bundle.specials.map((s) => [s.id, s.mediaAssetId] as const)
    );

    const items: EffectiveMediaAssetItem[] = [];
    const seenKeys = new Set<string>();

    const register = (entry: EffectiveMediaAssetItem) => {
      const trimmedUrl = entry.url.trim();
      const cloudKey = extractCloudMediaKey(trimmedUrl, entry.assetId);
      const dedupeKey = cloudKey || trimmedUrl || entry.assetId;
      if (!dedupeKey || seenKeys.has(dedupeKey)) return;
      seenKeys.add(dedupeKey);
      items.push({ ...entry, url: trimmedUrl });
    };

    bundle.mediaAssets.forEach((asset) => {
      const sourceAssetId =
        asset.sourceType === 'promotion'
          ? promoAssetIdMap.get(asset.sourceId)
          : asset.sourceType === 'menu'
            ? menuAssetIdMap.get(asset.sourceId)
            : specialAssetIdMap.get(asset.sourceId);

      register({
        id: asset.id,
        url: asset.url || '',
        assetId: sourceAssetId || asset.id,
        kind: asset.kind,
        sourceType: asset.sourceType,
        label: asset.label,
      });
    });

    bundle.promotions.forEach((promo, idx) => {
      if (!promo.mediaUrl && !promo.mediaAssetId) return;
      register({
        id: `promo_${promo.id}`,
        url: promo.mediaUrl || '',
        assetId: promo.mediaAssetId || undefined,
        kind: promo.mediaKind,
        sourceType: 'promotion',
        label: promo.title || promo.scheduleLabel || `Promotion ${idx + 1}`,
      });
    });

    bundle.menuItems.forEach((item) => {
      if (!item.mediaUrl && !item.mediaAssetId) return;
      register({
        id: `menu_${item.id}`,
        url: item.mediaUrl || '',
        assetId: item.mediaAssetId || undefined,
        kind: 'image',
        sourceType: 'menu',
        label: item.name,
      });
    });

    bundle.specials.forEach((special) => {
      if (!special.mediaUrl && !special.mediaAssetId) return;
      register({
        id: `special_${special.id}`,
        url: special.mediaUrl || '',
        assetId: special.mediaAssetId || undefined,
        kind: special.mediaKind,
        sourceType: 'special',
        label: special.title,
      });
    });

    if (
      bundle.account.googleReview?.posterMediaUrl ||
      bundle.account.googleReview?.posterMediaAssetId
    ) {
      register({
        id: `google_review_${bundle.account.id}`,
        url: bundle.account.googleReview.posterMediaUrl || '',
        assetId: bundle.account.googleReview.posterMediaAssetId || undefined,
        kind: 'image',
        sourceType: 'google-review',
        label: `${bundle.account.googleReview.businessName || businessName} · Google Review Poster`,
      });
    }

    return items;
  }, [bundle, businessName]);

  const tabs: { id: TableInspectorTab; label: string; count?: number }[] = [
    { id: 'promotions', label: 'Images & Promotions', count: bundle?.promotions.length ?? 0 },
    { id: 'media', label: 'All Stored Media', count: effectiveMediaAssets.length },
    { id: 'devices', label: 'Assigned Screens', count: bundle?.devices.length ?? 0 },
    { id: 'menu', label: 'Menu', count: bundle?.menuItems.length ?? 0 },
    { id: 'specials', label: 'Daily Specials', count: bundle?.specials.length ?? 0 },
    { id: 'google-review', label: 'Google Review' },
    { id: 'profile', label: 'Business Profile & Billing' },
  ];

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (lightboxMedia) {
          setLightboxMedia(null);
        } else if (mobileMenuOpen) {
          setMobileMenuOpen(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [lightboxMedia, mobileMenuOpen, onClose]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (mobileMenuRef.current && !mobileMenuRef.current.contains(e.target as Node)) {
        setMobileMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [mobileMenuOpen]);

  const activeTabMeta = tabs.find((t) => t.id === activeTab) ?? tabs[0];

  const formatDateTime = (raw?: string) => {
    if (!raw) return 'Not published yet';
    try {
      return new Date(raw).toLocaleString();
    } catch {
      return raw;
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 backdrop-blur-xs p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="client-tables-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl max-h-[92vh] rounded-[28px] border border-white/90 bg-[#f8fafc] shadow-[0_24px_64px_rgba(15,23,42,0.22)] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="shrink-0 px-5 sm:px-6 py-4 sm:py-5 border-b border-slate-200/80 flex items-start justify-between gap-4 bg-white">
          <div className="min-w-0 flex-1 space-y-3">
            <div className="flex items-start gap-3 min-w-0">
              <div className="w-10 h-10 rounded-2xl bg-[#ecfeff] text-[#008b96] flex items-center justify-center shrink-0 mt-0.5">
                <Building2 className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <h2
                    id="client-tables-modal-title"
                    className="text-base sm:text-lg font-display font-bold text-slate-900 truncate"
                  >
                    {businessName}
                  </h2>
                  {bundle && (
                    <span
                      className={`text-xs font-semibold capitalize shrink-0 ${
                        bundle.account.status === 'active'
                          ? 'text-emerald-700'
                          : bundle.account.status === 'onboarding'
                            ? 'text-[#008b96]'
                            : 'text-slate-400'
                      }`}
                    >
                      · {bundle.account.status}
                    </span>
                  )}
                </div>
                {bundle && (
                  <p className="text-xs text-slate-500 mt-0.5 tabular-nums truncate">
                    {bundle.account.contactEmail || 'No contact email'} · {bundle.devices.length} screens · {bundle.promotions.length} promos ({livePromoCount} live, {scheduledPromoCount} scheduled) · {effectiveMediaAssets.length} uploaded images/videos · {bundle.menuItems.length} menu items · {bundle.specials.length} specials
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {canSyncFromPortal && onSyncFromPortal && (
                <button
                  type="button"
                  onClick={onSyncFromPortal}
                  disabled={syncingFromPortal}
                  className="inline-flex items-center gap-1.5 rounded-2xl border border-slate-200/90 bg-white px-3.5 py-2 text-xs font-semibold text-[#008b96] hover:bg-[#ecfeff] shadow-[0_2px_10px_rgba(15,23,42,0.04)] transition-colors whitespace-nowrap disabled:opacity-60"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${syncingFromPortal ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  {syncingFromPortal ? 'Syncing Portal...' : 'Sync Latest Uploads'}
                </button>
              )}

              {bundle && onLoadIntoPortal && (
                <button
                  type="button"
                  onClick={() => onLoadIntoPortal(bundle)}
                  className="inline-flex items-center gap-1.5 rounded-2xl bg-[#00a8b5] hover:bg-[#0095a1] px-4 py-2 text-xs font-semibold text-white shadow-[0_6px_16px_rgba(0,168,181,0.28)] transition-all whitespace-nowrap"
                >
                  <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                  Load into Client Portal
                </button>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center justify-center rounded-xl border border-slate-200/80 bg-slate-50 w-9 h-9 text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors shrink-0"
            aria-label="Exit selected client"
            title="Exit selected client (Esc)"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Always-Visible Client Billing & Units Strip */}
        {bundle && (
          <div className="shrink-0 border-b border-slate-200/80 bg-[#f8fafc] px-5 sm:px-6 py-3 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
            <div>
              <span className="text-slate-500 font-medium">Active Table Top Units</span>
              <div className="font-mono font-semibold text-slate-900 tabular-nums mt-0.5">
                {bundle.account.activeUnits} units
              </div>
            </div>
            <div>
              <span className="text-slate-500 font-medium">Monthly Subscription</span>
              <div className="font-mono font-medium text-slate-900 tabular-nums mt-0.5">
                ${bundle.account.monthlySubscriptionFee.toFixed(2)}/mo
              </div>
            </div>
            <div>
              <span className="text-slate-500 font-medium">Monthly Credit (Ad Spend)</span>
              <div
                className={`font-mono font-semibold tabular-nums mt-0.5 ${
                  bundle.account.adProgramOptedIn && bundle.account.monthlyCredit > 0
                    ? 'text-emerald-700'
                    : 'text-slate-500'
                }`}
              >
                {bundle.account.adProgramOptedIn && bundle.account.monthlyCredit > 0
                  ? `−$${bundle.account.monthlyCredit.toFixed(2)}/mo`
                  : '$0.00/mo'}
              </div>
            </div>
            <div>
              <span className="text-slate-500 font-medium">Total Monthly Bill</span>
              <div className="font-mono font-bold text-slate-900 tabular-nums mt-0.5">
                ${bundle.account.totalMonthlyBill.toFixed(2)}/mo
              </div>
            </div>
            <div>
              <span className="text-slate-500 font-medium">Google Review</span>
              <div
                className={`font-semibold mt-0.5 ${
                  googleReview?.connected && googleReview.reviewUrl
                    ? 'text-emerald-700'
                    : 'text-slate-500'
                }`}
              >
                {googleReview?.connected && googleReview.reviewUrl
                  ? googleReview.linkedPromotionId
                    ? 'Connected · In Slideshow'
                    : 'Connected'
                  : 'Not Connected'}
              </div>
            </div>
            <div>
              <span className="text-slate-500 font-medium">Ad Network</span>
              <div
                className={`font-semibold mt-0.5 ${
                  bundle.account.adProgramOptedIn ? 'text-emerald-700' : 'text-slate-600'
                }`}
              >
                {bundle.account.adProgramOptedIn ? 'Opted In' : 'Opted Out'}
              </div>
            </div>
          </div>
        )}

        {/* Subcollection Navigation: Dropdown on small screens (< md), Tabs on md+ */}
        <div className="shrink-0 md:hidden px-4 py-2.5 border-b border-slate-200/80 bg-white relative z-20" ref={mobileMenuRef}>
          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-expanded={mobileMenuOpen}
            aria-haspopup="listbox"
            className="w-full flex items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-[#f8fafc] px-3.5 py-2.5 text-xs font-semibold text-slate-900 shadow-xs hover:border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#00a8b5]"
          >
            <span className="flex items-center gap-1.5 truncate">
              <span className="truncate">{activeTabMeta.label}</span>
              {typeof activeTabMeta.count === 'number' && (
                <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                  ({activeTabMeta.count})
                </span>
              )}
            </span>
            <ChevronDown
              className={`w-4 h-4 text-[#008b96] shrink-0 transition-transform ${
                mobileMenuOpen ? 'rotate-180' : ''
              }`}
              aria-hidden="true"
            />
          </button>

          {mobileMenuOpen && (
            <div
              role="listbox"
              aria-label="Client sections"
              className="absolute left-4 right-4 top-full mt-1.5 rounded-2xl border border-slate-200/80 bg-white shadow-[0_14px_40px_rgba(15,23,42,0.14)] py-1 divide-y divide-slate-100 overflow-hidden"
            >
              {tabs.map((tab) => {
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="option"
                    aria-selected={isActive}
                    onClick={() => {
                      setActiveTab(tab.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full px-4 py-3 text-left text-xs flex items-center justify-between gap-2 transition-colors ${
                      isActive
                        ? 'bg-[#ecfeff] font-semibold text-[#008b96]'
                        : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span className="flex items-center gap-1.5 truncate">
                      <span>{tab.label}</span>
                      {typeof tab.count === 'number' && (
                        <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                          ({tab.count})
                        </span>
                      )}
                    </span>
                    {isActive && (
                      <Check className="w-3.5 h-3.5 text-[#008b96] shrink-0" aria-hidden="true" />
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="shrink-0 hidden md:flex px-6 border-b border-slate-200/80 bg-white items-center gap-6 overflow-x-auto">
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`py-3.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                  isActive
                    ? 'border-[#00a8b5] text-[#008b96]'
                    : 'border-transparent text-slate-500 hover:text-slate-900'
                }`}
              >
                <span>{tab.label}</span>
                {typeof tab.count === 'number' && (
                  <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                    ({tab.count})
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Content Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-5 sm:p-6 bg-[#f8fafc]">
          {loading ? (
            <div className="py-16 text-center text-sm text-slate-500">
              Loading client images, promotions, and tables...
            </div>
          ) : error ? (
            <div className="rounded-2xl border border-red-200/90 bg-red-50/90 px-4 py-3 text-xs text-red-700">
              {error}
            </div>
          ) : !bundle ? (
            <div className="py-16 text-center text-sm text-slate-500">
              No records found for this client yet.
            </div>
          ) : (
            <>
              {/* 1. Images & Promotions (Default Tab) */}
              {activeTab === 'promotions' && (
                <div className="space-y-6">
                  {canSyncFromPortal &&
                    localPortalCounts &&
                    (localPortalCounts.promotions !== bundle.promotions.length ||
                      bundle.promotions.length === 0) &&
                    onSyncFromPortal && (
                      <div className="rounded-[20px] border border-[#00a8b5]/25 bg-[#ecfeff]/80 px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                        <span className="text-slate-700">
                          Client Portal workspace for <strong>{businessName}</strong> currently holds{' '}
                          <span className="font-mono font-semibold">{localPortalCounts.promotions}</span>{' '}
                          promotions,{' '}
                          <span className="font-mono font-semibold">{localPortalCounts.menuItems}</span>{' '}
                          menu items, and{' '}
                          <span className="font-mono font-semibold">{localPortalCounts.specials}</span>{' '}
                          specials.
                        </span>
                        <button
                          type="button"
                          onClick={onSyncFromPortal}
                          disabled={syncingFromPortal}
                          className="rounded-xl bg-[#00a8b5] hover:bg-[#0095a1] px-3.5 py-2 text-xs font-semibold text-white whitespace-nowrap disabled:opacity-60 shadow-xs transition-colors"
                        >
                          {syncingFromPortal ? 'Syncing...' : 'Pull Latest from Portal'}
                        </button>
                      </div>
                    )}

                  {/* Promotions & Scheduled Device Playback */}
                  <section className="space-y-3">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <h3 className="text-sm font-display font-bold text-slate-900">
                        Device Promotions & Scheduled Playback ({bundle.promotions.length})
                      </h3>
                      <div className="text-xs text-slate-500 tabular-nums">
                        <span>{livePromoCount} playing now</span>
                        <span className="mx-1.5" aria-hidden="true">·</span>
                        <span>{scheduledPromoCount} scheduled / off-hours</span>
                      </div>
                    </div>

                    {bundle.promotions.length === 0 ? (
                      <div className="py-10 text-center text-xs text-slate-500 border border-dashed border-slate-200 bg-white rounded-[22px] space-y-2.5">
                        <p>No promotions uploaded for {businessName} yet.</p>
                        {canSyncFromPortal && onSyncFromPortal && (
                          <button
                            type="button"
                            onClick={onSyncFromPortal}
                            disabled={syncingFromPortal}
                            className="inline-flex items-center gap-1.5 rounded-2xl bg-[#00a8b5] hover:bg-[#0095a1] px-4 py-2 text-xs font-semibold text-white shadow-[0_6px_16px_rgba(0,168,181,0.28)]"
                          >
                            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                            Import Client Portal Uploads
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                        {promotionEvaluations.map(({ record: promo, evalResult }) => {
                          const statusColor =
                            evalResult.status === 'live'
                              ? 'text-emerald-700'
                              : evalResult.status === 'scheduled' || evalResult.status === 'off-hours'
                                ? 'text-[#008b96]'
                                : 'text-slate-400';

                          return (
                            <div
                              key={promo.id}
                              className="rounded-[22px] border border-white/90 bg-white p-4 shadow-[0_4px_18px_rgba(15,23,42,0.04)] flex gap-3.5 items-start"
                            >
                              <button
                                type="button"
                                onClick={() =>
                                  (promo.mediaUrl || promo.mediaAssetId) &&
                                  setLightboxMedia({
                                    url: promo.mediaUrl,
                                    assetId: promo.mediaAssetId,
                                    kind: promo.mediaKind,
                                    title: promo.title || promo.scheduleLabel || 'Promotion Slide',
                                    subtitle: promo.subtitle,
                                    scheduleSummary: `${evalResult.statusLabel} · ${evalResult.windowSummary}`,
                                  })
                                }
                                disabled={!promo.mediaUrl && !promo.mediaAssetId}
                                title={promo.mediaUrl || promo.mediaAssetId ? 'Click to preview full media' : 'No media'}
                                className="group relative w-24 h-36 rounded-xl border border-slate-200/80 bg-slate-950 overflow-hidden shrink-0 flex items-center justify-center focus:outline-none focus:ring-2 focus:ring-[#00a8b5]"
                              >
                                {promo.mediaUrl || promo.mediaAssetId ? (
                                  <>
                                    <MediaAsset
                                      src={promo.mediaUrl}
                                      assetId={promo.mediaAssetId}
                                      kind={promo.mediaKind}
                                      alt={promo.title || 'Promotion slide'}
                                      fit="contain"
                                      autoPlay={false}
                                      className="w-full h-full object-contain"
                                    />
                                    <span className="absolute bottom-1.5 right-1.5 p-1 rounded-lg bg-slate-950/75 text-white opacity-0 group-hover:opacity-100 transition-opacity">
                                      <Maximize2 className="w-3 h-3" aria-hidden="true" />
                                    </span>
                                  </>
                                ) : (
                                  <ImageIcon className="w-5 h-5 text-slate-500" aria-hidden="true" />
                                )}
                              </button>

                              <div className="flex-1 min-w-0 space-y-1.5 text-xs">
                                <div className="flex items-start justify-between gap-2">
                                  <div className="font-display font-bold text-slate-900 leading-snug">
                                    {promo.title || (
                                      <span className="font-normal text-slate-400">
                                        Image Only (No overlay text)
                                      </span>
                                    )}
                                  </div>
                                  <span className={`font-semibold shrink-0 ${statusColor}`}>
                                    {evalResult.statusLabel}
                                  </span>
                                </div>

                                {promo.scheduleLabel && (
                                  <div className="text-slate-600 font-medium">
                                    {promo.scheduleLabel}
                                  </div>
                                )}

                                {promo.subtitle && (
                                  <p className="text-slate-600 line-clamp-2 leading-relaxed">
                                    {promo.subtitle}
                                  </p>
                                )}

                                <div className="pt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-500 tabular-nums">
                                  <span className="inline-flex items-center gap-1">
                                    {promo.mediaKind === 'video' ? (
                                      <Film className="w-3 h-3" aria-hidden="true" />
                                    ) : (
                                      <ImageIcon className="w-3 h-3" aria-hidden="true" />
                                    )}
                                    {promo.mediaKind === 'video' ? 'Video' : 'Image'}
                                  </span>
                                  <span aria-hidden="true">·</span>
                                  <span>{promo.durationSec}s hold</span>
                                  {promo.ctaLabel && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span>CTA: {promo.ctaLabel}</span>
                                    </>
                                  )}
                                </div>

                                <div className="pt-1 flex items-center gap-1.5 text-[11px] text-slate-700">
                                  <CalendarClock
                                    className="w-3.5 h-3.5 text-[#008b96] shrink-0"
                                    aria-hidden="true"
                                  />
                                  <span className="font-mono">
                                    {promo.scheduleMode === 'scheduled'
                                      ? evalResult.windowSummary
                                      : 'Always in device rotation'}
                                  </span>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </section>

                  {/* Visual Uploaded Images & Videos Gallery */}
                  <section className="space-y-3 pt-4 border-t border-slate-200/80">
                    <div className="flex items-baseline justify-between gap-2">
                      <h3 className="text-sm font-display font-bold text-slate-900">
                        Uploaded Client Media ({effectiveMediaAssets.length})
                      </h3>
                      <span className="text-xs text-slate-500">
                        Click any image or video to inspect full size
                      </span>
                    </div>

                    {effectiveMediaAssets.length === 0 ? (
                      <div className="py-8 text-center text-xs text-slate-500 border border-dashed border-slate-200 bg-white rounded-[22px]">
                        No uploaded images or videos stored for this client yet.
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3.5">
                        {effectiveMediaAssets.map((asset) => (
                          <div
                            key={asset.id}
                            className="rounded-2xl border border-slate-200/80 bg-white overflow-hidden flex flex-col shadow-[0_2px_10px_rgba(15,23,42,0.03)]"
                          >
                            <button
                              type="button"
                              onClick={() =>
                                setLightboxMedia({
                                  url: asset.url,
                                  assetId: asset.assetId,
                                  kind: asset.kind,
                                  title: asset.label,
                                  subtitle: `Source: ${asset.sourceType.replace('-', ' ')}`,
                                })
                              }
                              className="group relative aspect-square bg-slate-950 overflow-hidden flex items-center justify-center focus:outline-none focus:ring-2 focus:ring-inset focus:ring-[#00a8b5]"
                            >
                              <MediaAsset
                                src={asset.url}
                                assetId={asset.assetId}
                                kind={asset.kind}
                                alt={asset.label}
                                fit="contain"
                                autoPlay={false}
                                className="w-full h-full object-contain"
                              />
                              <span className="absolute bottom-2 right-2 p-1.5 rounded-lg bg-slate-950/75 text-white opacity-0 group-hover:opacity-100 transition-opacity">
                                <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
                              </span>
                            </button>
                            <div className="p-3 text-xs space-y-0.5">
                              <div className="font-semibold text-slate-900 truncate">
                                {asset.label}
                              </div>
                              <div className="text-[11px] text-slate-500 flex items-center justify-between gap-2">
                                <span className="capitalize">{asset.sourceType.replace('-', ' ')}</span>
                                <span className="uppercase font-mono">{asset.kind}</span>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                </div>
              )}

              {/* 2. Stored Media Assets Registry (Full Table + Links) */}
              {activeTab === 'media' && (
                <div className="space-y-3">
                  {effectiveMediaAssets.length === 0 ? (
                    <div className="py-12 text-center text-xs text-slate-500 border border-dashed border-slate-200 bg-white rounded-[22px]">
                      No images or videos stored in <code className="font-mono">mediaAssets</code> table yet.
                    </div>
                  ) : (
                    <div className="overflow-x-auto border border-slate-200/80 bg-white rounded-[22px] shadow-[0_4px_18px_rgba(15,23,42,0.04)]">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-[#f8fafc] border-b border-slate-200/80 text-slate-500">
                            <th className="py-3 px-4 font-semibold">Preview</th>
                            <th className="py-3 px-4 font-semibold">Asset Label</th>
                            <th className="py-3 px-4 font-semibold">Media Kind</th>
                            <th className="py-3 px-4 font-semibold">Source Table</th>
                            <th className="py-3 px-4 font-semibold">Stored URL</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {effectiveMediaAssets.map((asset) => {
                            const isCloudOrInternalUrl =
                              !asset.url ||
                              asset.url.startsWith('firestore-media://') ||
                              asset.url.startsWith('blob:');
                            return (
                              <tr key={asset.id} className="align-middle hover:bg-slate-50/70">
                                <td className="py-3 px-4 w-16">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setLightboxMedia({
                                        url: asset.url,
                                        assetId: asset.assetId,
                                        kind: asset.kind,
                                        title: asset.label,
                                        subtitle: `Source: ${asset.sourceType.replace('-', ' ')}`,
                                      })
                                    }
                                    className="w-12 h-12 rounded-xl border border-slate-200/80 bg-slate-950 overflow-hidden block"
                                  >
                                    <MediaAsset
                                      src={asset.url}
                                      assetId={asset.assetId}
                                      kind={asset.kind}
                                      alt={asset.label}
                                      fit="contain"
                                      autoPlay={false}
                                      className="w-full h-full object-contain"
                                    />
                                  </button>
                                </td>
                                <td className="py-3 px-4 font-semibold text-slate-900">
                                  {asset.label}
                                </td>
                                <td className="py-3 px-4 uppercase font-mono text-[11px] text-slate-600">
                                  {asset.kind}
                                </td>
                                <td className="py-3 px-4 capitalize text-slate-700">
                                  {asset.sourceType.replace('-', ' ')}
                                </td>
                                <td className="py-3 px-4 max-w-[280px]">
                                  {isCloudOrInternalUrl ? (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setLightboxMedia({
                                          url: asset.url,
                                          assetId: asset.assetId,
                                          kind: asset.kind,
                                          title: asset.label,
                                          subtitle: `Source: ${asset.sourceType.replace('-', ' ')}`,
                                        })
                                      }
                                      className="inline-flex items-center gap-1 font-mono text-[11px] text-[#008b96] hover:underline truncate max-w-full text-left"
                                    >
                                      <span className="truncate">
                                        {asset.url || `cloud:${asset.assetId}`}
                                      </span>
                                      <Maximize2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                                    </button>
                                  ) : (
                                    <a
                                      href={asset.url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 font-mono text-[11px] text-[#008b96] hover:underline truncate max-w-full"
                                    >
                                      <span className="truncate">{asset.url}</span>
                                      <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                                    </a>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* 2b. Assigned Tabletop Screens */}
              {activeTab === 'devices' && (
                <div className="space-y-3">
                  {bundle.devices.length === 0 ? (
                    <div className="py-12 text-center text-xs text-slate-500 border border-dashed border-slate-200 bg-white rounded-[22px]">
                      No assigned tabletop screens stored for {businessName} yet.
                    </div>
                  ) : (
                    <div className="overflow-x-auto border border-slate-200/80 bg-white rounded-[22px] shadow-[0_4px_18px_rgba(15,23,42,0.04)]">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-[#f8fafc] border-b border-slate-200/80 text-slate-500">
                            <th className="py-3 px-4 font-semibold">Screen Name</th>
                            <th className="py-3 px-4 font-semibold">Location / Zone</th>
                            <th className="py-3 px-4 font-semibold">Orientation</th>
                            <th className="py-3 px-4 font-semibold">Pairing Code</th>
                            <th className="py-3 px-4 font-semibold">Kiosk Link</th>
                            <th className="py-3 px-4 font-semibold">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {bundle.devices.map((device) => (
                            <tr key={device.id} className="align-middle hover:bg-slate-50/70">
                              <td className="py-3 px-4 font-semibold text-slate-900">
                                <div className="flex items-center gap-2">
                                  <Monitor className="w-3.5 h-3.5 text-[#008b96] shrink-0" aria-hidden="true" />
                                  <span>{device.name}</span>
                                </div>
                              </td>
                              <td className="py-3 px-4 text-slate-700">
                                {device.locationZone || <span className="text-slate-400">—</span>}
                              </td>
                              <td className="py-3 px-4 text-slate-700 whitespace-nowrap">
                                {device.orientation === 'portrait-9-16'
                                  ? '9:16 Portrait'
                                  : '10" Landscape'}
                              </td>
                              <td className="py-3 px-4 font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                                {device.pairingCode || '—'}
                              </td>
                              <td className="py-3 px-4 whitespace-nowrap">
                                {device.kioskToken ? (
                                  <span className="text-emerald-700 font-semibold">
                                    Paired{device.pairedAt ? ` · ${formatDateTime(device.pairedAt)}` : ''}
                                  </span>
                                ) : (
                                  <span className="text-slate-400">Unpaired</span>
                                )}
                              </td>
                              <td className="py-3 px-4 whitespace-nowrap">
                                <span
                                  className={`font-semibold capitalize ${
                                    device.status === 'active'
                                      ? 'text-emerald-700'
                                      : 'text-slate-400'
                                  }`}
                                >
                                  {device.status}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* 3. Menu Categories & Menu Items Table */}
              {activeTab === 'menu' && (
                <div className="space-y-5">
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2.5 flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5 text-[#008b96]" aria-hidden="true" />
                      Menu Categories ({bundle.categories.length})
                    </h3>
                    {bundle.categories.length === 0 ? (
                      <p className="text-xs text-slate-500">No menu categories stored.</p>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {bundle.categories.map((cat) => (
                          <div
                            key={cat.id}
                            className="rounded-xl border border-slate-200/80 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-800 shadow-2xs"
                          >
                            {cat.name}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2.5 flex items-center gap-1.5">
                      <UtensilsCrossed className="w-3.5 h-3.5 text-[#008b96]" aria-hidden="true" />
                      Menu Items ({bundle.menuItems.length})
                    </h3>
                    {bundle.menuItems.length === 0 ? (
                      <div className="py-12 text-center text-xs text-slate-500 border border-dashed border-slate-200 bg-white rounded-[22px]">
                        No items stored in <code className="font-mono">menuItems</code> table yet.
                      </div>
                    ) : (
                      <div className="overflow-x-auto border border-slate-200/80 bg-white rounded-[22px] shadow-[0_4px_18px_rgba(15,23,42,0.04)]">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="bg-[#f8fafc] border-b border-slate-200/80 text-slate-500">
                              <th className="py-3 px-4 font-semibold">Image</th>
                              <th className="py-3 px-4 font-semibold">Item Name</th>
                              <th className="py-3 px-4 font-semibold">Category</th>
                              <th className="py-3 px-4 font-semibold">Price</th>
                              <th className="py-3 px-4 font-semibold">Dietary & Description</th>
                              <th className="py-3 px-4 font-semibold">Available to Order</th>
                              <th className="py-3 px-4 font-semibold">House Favorite</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {bundle.menuItems.map((item) => (
                              <tr key={item.id} className="align-top hover:bg-slate-50/70">
                                <td className="py-3 px-4 w-16">
                                  {item.mediaUrl || item.mediaAssetId ? (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setLightboxMedia({
                                          url: item.mediaUrl,
                                          assetId: item.mediaAssetId,
                                          kind: 'image',
                                          title: item.name,
                                          subtitle: item.description,
                                        })
                                      }
                                      className="w-12 h-12 rounded-xl border border-slate-200/80 overflow-hidden block bg-slate-950"
                                    >
                                      <MediaAsset
                                        src={item.mediaUrl}
                                        assetId={item.mediaAssetId}
                                        kind="image"
                                        alt={item.name}
                                        fit="cover"
                                        className="w-full h-full object-cover"
                                      />
                                    </button>
                                  ) : (
                                    <div className="w-12 h-12 rounded-xl border border-slate-200/80 bg-[#f8fafc] flex items-center justify-center text-slate-400">
                                      <ImageIcon className="w-4 h-4" />
                                    </div>
                                  )}
                                </td>
                                <td className="py-3 px-4 font-semibold text-slate-900 min-w-[140px]">
                                  {item.name}
                                </td>
                                <td className="py-3 px-4 text-slate-700">
                                  {item.categoryNames && item.categoryNames.length > 0
                                    ? item.categoryNames.join(', ')
                                    : item.categoryName || item.categoryId}
                                </td>
                                <td className="py-3 px-4 font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                                  <div>${item.price.toFixed(2)}</div>
                                  {item.options && item.options.length > 0 && (
                                    <div className="mt-1 space-y-0.5 font-sans text-[11px] font-normal text-slate-600">
                                      {item.options.map((opt) => (
                                        <div key={opt.id} className="whitespace-nowrap">
                                          {opt.label}: <span className="font-mono">${opt.price.toFixed(2)}</span>
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                </td>
                                <td className="py-3 px-4 max-w-[260px]">
                                  {item.dietaryNotes && (
                                    <div className="font-semibold text-[#008b96] mb-0.5">
                                      {item.dietaryNotes}
                                    </div>
                                  )}
                                  <div className="text-slate-600">
                                    {item.description || <span className="text-slate-400">—</span>}
                                  </div>
                                </td>
                                <td className="py-3 px-4 whitespace-nowrap">
                                  <span
                                    className={`inline-flex items-center gap-1 font-semibold ${
                                      item.available ? 'text-emerald-700' : 'text-slate-400'
                                    }`}
                                  >
                                    {item.available && <Check className="w-3 h-3" />}
                                    {item.available ? 'Available' : 'Sold Out'}
                                  </span>
                                </td>
                                <td className="py-3 px-4 whitespace-nowrap">
                                  {item.featured ? (
                                    <span className="inline-flex items-center gap-1 font-semibold text-[#008b96]">
                                      <Star className="w-3 h-3 fill-[#00a8b5] text-[#00a8b5]" />
                                      House Favorite
                                    </span>
                                  ) : (
                                    <span className="text-slate-400">Standard</span>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* 4. Daily Specials Table */}
              {activeTab === 'specials' && (
                <div className="space-y-3">
                  {bundle.specials.length === 0 ? (
                    <div className="py-12 text-center text-xs text-slate-500 border border-dashed border-slate-200 bg-white rounded-[22px]">
                      No specials stored in <code className="font-mono">specials</code> table yet.
                    </div>
                  ) : (
                    <div className="overflow-x-auto border border-slate-200/80 bg-white rounded-[22px] shadow-[0_4px_18px_rgba(15,23,42,0.04)]">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-[#f8fafc] border-b border-slate-200/80 text-slate-500">
                            <th className="py-3 px-4 font-semibold">Preview</th>
                            <th className="py-3 px-4 font-semibold">Special Name</th>
                            <th className="py-3 px-4 font-semibold">Availability Window</th>
                            <th className="py-3 px-4 font-semibold">Return Timer</th>
                            <th className="py-3 px-4 font-semibold">Description</th>
                            <th className="py-3 px-4 font-semibold">Special Price</th>
                            <th className="py-3 px-4 font-semibold">Regular Price</th>
                            <th className="py-3 px-4 font-semibold">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {bundle.specials.map((special) => (
                            <tr key={special.id} className="align-top hover:bg-slate-50/70">
                              <td className="py-3 px-4 w-16">
                                {special.mediaUrl || special.mediaAssetId ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setLightboxMedia({
                                        url: special.mediaUrl,
                                        assetId: special.mediaAssetId,
                                        kind: special.mediaKind,
                                        title: special.title,
                                        subtitle: special.description,
                                        scheduleSummary: special.windowLabel,
                                      })
                                    }
                                    className="w-12 h-12 rounded-xl border border-slate-200/80 overflow-hidden block bg-slate-950"
                                  >
                                    <MediaAsset
                                      src={special.mediaUrl}
                                      assetId={special.mediaAssetId}
                                      kind={special.mediaKind}
                                      alt={special.title}
                                      fit="cover"
                                      autoPlay={false}
                                      className="w-full h-full object-cover"
                                    />
                                  </button>
                                ) : (
                                  <div className="w-12 h-12 rounded-xl border border-slate-200/80 bg-[#f8fafc] flex items-center justify-center text-slate-400">
                                    <Flame className="w-4 h-4" />
                                  </div>
                                )}
                              </td>
                              <td className="py-3 px-4 font-semibold text-slate-900 min-w-[150px]">
                                {special.title}
                              </td>
                              <td className="py-3 px-4 text-slate-700 min-w-[140px]">
                                {special.windowLabel || <span className="text-slate-400">—</span>}
                              </td>
                              <td className="py-3 px-4 font-mono text-slate-700 tabular-nums whitespace-nowrap">
                                {special.returnTimerSec ?? 15}s
                              </td>
                              <td className="py-3 px-4 text-slate-600 max-w-[260px]">
                                {special.description || <span className="text-slate-400">—</span>}
                              </td>
                              <td className="py-3 px-4 font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                                ${special.specialPrice.toFixed(2)}
                              </td>
                              <td className="py-3 px-4 font-mono text-slate-500 tabular-nums whitespace-nowrap">
                                {special.regularPrice > 0
                                  ? `$${special.regularPrice.toFixed(2)}`
                                  : '—'}
                              </td>
                              <td className="py-3 px-4 whitespace-nowrap">
                                <span
                                  className={`font-semibold ${
                                    special.active ? 'text-emerald-700' : 'text-slate-400'
                                  }`}
                                >
                                  {special.active ? 'Active' : 'Inactive'}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* 5. Google Review Connection, QR Code & Slideshow Promo */}
              {activeTab === 'google-review' && (
                <div>
                  {!googleReview?.connected || !googleReview.reviewUrl ? (
                    <div className="py-12 text-center border border-dashed border-slate-200 bg-white rounded-[22px] space-y-2.5">
                      <div className="w-11 h-11 rounded-2xl bg-[#ecfeff] text-[#008b96] flex items-center justify-center mx-auto">
                        <QrCode className="w-5 h-5" aria-hidden="true" />
                      </div>
                      <p className="text-sm font-display font-bold text-slate-900">
                        Google Review not configured for {businessName}
                      </p>
                      <p className="text-xs text-slate-500 max-w-md mx-auto">
                        The client can connect their Google Business account or enter a Google
                        review link under Google Review in the Client Portal to generate a QR code
                        and 9:16 promo slide.
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                      <div className="rounded-[22px] border border-white/90 bg-white p-5 space-y-3.5 shadow-[0_4px_18px_rgba(15,23,42,0.04)]">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                            Google Business Review Configuration
                          </h3>
                          <span className="text-xs font-semibold text-emerald-700">Connected</span>
                        </div>

                        <dl className="space-y-2 text-xs">
                          <div className="flex justify-between gap-4 py-1.5 border-b border-slate-100">
                            <dt className="text-slate-500">Poster Business Name</dt>
                            <dd className="font-semibold text-slate-900 text-right">
                              {googleReview.businessName || businessName}
                            </dd>
                          </div>
                          <div className="flex justify-between gap-4 py-1.5 border-b border-slate-100">
                            <dt className="text-slate-500">Connection Method</dt>
                            <dd className="text-slate-800 text-right">
                              {googleReview.sourceMode === 'google_oauth'
                                ? 'Google Business OAuth'
                                : 'Direct Review Link / Place ID'}
                            </dd>
                          </div>
                          {googleReview.connectedGoogleEmail && (
                            <div className="flex justify-between gap-4 py-1.5 border-b border-slate-100">
                              <dt className="text-slate-500">Google Account</dt>
                              <dd className="font-mono text-slate-800 text-right break-all">
                                {googleReview.connectedGoogleEmail}
                              </dd>
                            </div>
                          )}
                          {googleReview.placeId && (
                            <div className="flex justify-between gap-4 py-1.5 border-b border-slate-100">
                              <dt className="text-slate-500">Place ID</dt>
                              <dd className="font-mono text-slate-800 text-right break-all">
                                {googleReview.placeId}
                              </dd>
                            </div>
                          )}
                          {googleReview.formattedAddress && (
                            <div className="flex justify-between gap-4 py-1.5 border-b border-slate-100">
                              <dt className="text-slate-500">Storefront Address</dt>
                              <dd className="text-slate-800 text-right">
                                {googleReview.formattedAddress}
                              </dd>
                            </div>
                          )}
                          <div className="py-1.5 space-y-1.5">
                            <dt className="text-slate-500">Review URL</dt>
                            <dd className="flex items-start justify-between gap-2">
                              <a
                                href={googleReview.reviewUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 font-mono text-[11px] text-[#008b96] hover:underline break-all"
                              >
                                <span>{googleReview.reviewUrl}</span>
                                <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                              </a>
                              <button
                                type="button"
                                onClick={() => {
                                  void navigator.clipboard
                                    .writeText(googleReview.reviewUrl)
                                    .then(() => {
                                      setCopiedReviewLink(true);
                                      window.setTimeout(() => setCopiedReviewLink(false), 2000);
                                    })
                                    .catch(() => null);
                                }}
                                className="inline-flex items-center gap-1 rounded-xl border border-slate-200/90 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#008b96] hover:bg-[#ecfeff] shrink-0 transition-colors"
                              >
                                {copiedReviewLink ? (
                                  <>
                                    <Check className="w-3 h-3 text-emerald-600" aria-hidden="true" />
                                    Copied
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3 h-3" aria-hidden="true" />
                                    Copy
                                  </>
                                )}
                              </button>
                            </dd>
                          </div>
                        </dl>
                      </div>

                      <div className="rounded-[22px] border border-white/90 bg-white p-5 space-y-4 shadow-[0_4px_18px_rgba(15,23,42,0.04)]">
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                          QR Code & 9:16 Slideshow Poster
                        </h3>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
                          <div className="space-y-2.5">
                            <div className="aspect-square max-w-[160px] rounded-2xl border border-slate-200/80 bg-white p-2.5 flex items-center justify-center shadow-2xs">
                              {reviewQrDataUrl ? (
                                <img
                                  src={reviewQrDataUrl}
                                  alt={`Google Review QR code for ${businessName}`}
                                  className="w-full h-full object-contain"
                                />
                              ) : (
                                <QrCode className="w-8 h-8 text-slate-300" aria-hidden="true" />
                              )}
                            </div>
                            <button
                              type="button"
                              disabled={!reviewQrDataUrl}
                              onClick={() => {
                                if (!reviewQrDataUrl) return;
                                const link = document.createElement('a');
                                link.href = reviewQrDataUrl;
                                link.download = `${bundle.account.id}-google-review-qr.png`;
                                document.body.appendChild(link);
                                link.click();
                                document.body.removeChild(link);
                              }}
                              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white px-3 py-1.5 text-xs font-semibold text-[#008b96] hover:bg-[#ecfeff] disabled:opacity-50 transition-colors"
                            >
                              <Download className="w-3.5 h-3.5" aria-hidden="true" />
                              Download QR PNG
                            </button>
                          </div>

                          <div className="space-y-2.5">
                            <div className="text-xs font-medium text-slate-700">
                              Slideshow Poster Status:{' '}
                              <span
                                className={
                                  linkedReviewPromo
                                    ? 'text-emerald-700 font-semibold'
                                    : googleReview.posterMediaUrl
                                      ? 'text-[#008b96] font-semibold'
                                      : 'text-slate-500'
                                }
                              >
                                {linkedReviewPromo
                                  ? linkedReviewPromo.active
                                    ? 'Live in Promotions Slideshow'
                                    : 'Paused in Promotions'
                                  : googleReview.posterMediaUrl
                                    ? 'Poster Generated (Not in Slideshow)'
                                    : 'Poster Not Generated Yet'}
                              </span>
                            </div>

                            {(googleReview.posterMediaUrl || googleReview.posterMediaAssetId) && (
                              <button
                                type="button"
                                onClick={() =>
                                  setLightboxMedia({
                                    url: googleReview.posterMediaUrl,
                                    assetId: googleReview.posterMediaAssetId,
                                    kind: 'image',
                                    title: `${googleReview.businessName || businessName} · Google Review 9:16 Poster`,
                                    subtitle: googleReview.reviewUrl,
                                    scheduleSummary: linkedReviewPromo
                                      ? `In Promotions Slideshow (${linkedReviewPromo.durationSec}s hold)`
                                      : 'Generated 9:16 Review Poster',
                                  })
                                }
                                className="group relative w-28 aspect-[9/16] rounded-xl border border-slate-200/80 bg-slate-950 overflow-hidden block focus:outline-none focus:ring-2 focus:ring-[#00a8b5]"
                              >
                                <MediaAsset
                                  src={googleReview.posterMediaUrl}
                                  assetId={googleReview.posterMediaAssetId}
                                  kind="image"
                                  alt="Google Review 9:16 poster preview"
                                  fit="contain"
                                  className="w-full h-full object-contain"
                                />
                                <span className="absolute bottom-1.5 right-1.5 p-1 rounded-lg bg-slate-950/75 text-white opacity-0 group-hover:opacity-100 transition-opacity">
                                  <Maximize2 className="w-3 h-3" aria-hidden="true" />
                                </span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* 6. Business Profile & Billing Details */}
              {activeTab === 'profile' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  <div className="rounded-[22px] border border-white/90 bg-white p-5 space-y-3.5 shadow-[0_4px_18px_rgba(15,23,42,0.04)]">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                      Business Profile
                    </h3>
                    <dl className="space-y-2 text-xs">
                      <div className="flex justify-between gap-4 py-1.5 border-b border-slate-100">
                        <dt className="text-slate-500">Business Name</dt>
                        <dd className="font-semibold text-slate-900 text-right">
                          {bundle.account.businessName}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-4 py-1.5 border-b border-slate-100">
                        <dt className="text-slate-500">Tagline</dt>
                        <dd className="text-slate-800 text-right">
                          {bundle.account.tagline || '—'}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-4 py-1.5 border-b border-slate-100">
                        <dt className="text-slate-500">Contact Email</dt>
                        <dd className="font-mono text-slate-800 text-right">
                          {bundle.account.contactEmail || '—'}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-4 py-1.5 border-b border-slate-100">
                        <dt className="text-slate-500">Account Status</dt>
                        <dd className="font-semibold capitalize text-slate-900">
                          {bundle.account.status}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-4 py-1.5 border-b border-slate-100">
                        <dt className="text-slate-500">Client ID</dt>
                        <dd className="font-mono text-slate-700 text-right break-all">
                          {bundle.account.id}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-4 py-1.5 border-b border-slate-100">
                        <dt className="text-slate-500">Public Display Key</dt>
                        <dd className="font-mono text-slate-700 text-right break-all">
                          {bundle.account.publicDisplayKey || 'Not generated'}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-4 py-1.5 border-b border-slate-100">
                        <dt className="text-slate-500">Display Theme</dt>
                        <dd className="font-semibold capitalize text-slate-900">
                          {bundle.account.accentTheme || 'amber'}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-4 py-1.5">
                        <dt className="text-slate-500">Last Published</dt>
                        <dd className="font-mono text-slate-700 text-right">
                          {formatDateTime(bundle.account.lastPublishedAt)}
                        </dd>
                      </div>
                    </dl>
                  </div>

                  <div className="rounded-[22px] border border-white/90 bg-white p-5 space-y-3.5 shadow-[0_4px_18px_rgba(15,23,42,0.04)]">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                      Units, Billing & Ad Network
                    </h3>
                    <dl className="space-y-2 text-xs">
                      <div className="flex justify-between gap-4 py-1.5 border-b border-slate-100">
                        <dt className="text-slate-500">Active Table Top Units</dt>
                        <dd className="font-mono font-semibold text-slate-900 tabular-nums">
                          {bundle.account.activeUnits} units
                        </dd>
                      </div>
                      <div className="flex justify-between gap-4 py-1.5 border-b border-slate-100">
                        <dt className="text-slate-500">Base Fee / Unit</dt>
                        <dd className="font-mono text-slate-900 tabular-nums">
                          ${(bundle.account.monthlyBaseFeePerUnit ?? 15).toFixed(2)}/unit
                        </dd>
                      </div>
                      <div className="flex justify-between gap-4 py-1.5 border-b border-slate-100">
                        <dt className="text-slate-500">Ad Network Opt-In Status</dt>
                        <dd
                          className={`font-semibold ${
                            bundle.account.adProgramOptedIn
                              ? 'text-emerald-700'
                              : 'text-slate-600'
                          }`}
                        >
                          {bundle.account.adProgramOptedIn ? 'Opted In' : 'Opted Out'}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-4 py-1.5 border-b border-slate-100">
                        <dt className="text-slate-500">Credit / Unit</dt>
                        <dd className="font-mono text-slate-900 tabular-nums">
                          ${(bundle.account.creditPerUnitMonthly ?? 1).toFixed(2)}/unit
                        </dd>
                      </div>
                      <div className="flex justify-between gap-4 py-1.5 border-b border-slate-100">
                        <dt className="text-slate-500">Rotation Ratio</dt>
                        <dd className="text-slate-800 text-right">
                          {normalizeRotationRatioLabel(bundle.account.rotationRatioLabel)}
                        </dd>
                      </div>
                      {bundle.account.adActiveSince && (
                        <div className="flex justify-between gap-4 py-1.5 border-b border-slate-100">
                          <dt className="text-slate-500">Ad Network Active Since</dt>
                          <dd className="font-mono text-slate-700 text-right">
                            {bundle.account.adActiveSince}
                          </dd>
                        </div>
                      )}
                      <div className="flex justify-between gap-4 py-1.5 border-b border-slate-100">
                        <dt className="text-slate-500">Monthly Subscription Fee</dt>
                        <dd className="font-mono text-slate-900 tabular-nums">
                          ${bundle.account.monthlySubscriptionFee.toFixed(2)}/mo
                        </dd>
                      </div>
                      <div className="flex justify-between gap-4 py-1.5 border-b border-slate-100">
                        <dt className="text-slate-500">Monthly Credit (Ad Spend)</dt>
                        <dd className="font-mono font-semibold text-emerald-700 tabular-nums">
                          −${bundle.account.monthlyCredit.toFixed(2)}/mo
                        </dd>
                      </div>
                      <div className="flex justify-between gap-4 py-1.5">
                        <dt className="font-semibold text-slate-800">Total Monthly Bill</dt>
                        <dd className="font-mono font-bold text-slate-900 tabular-nums">
                          ${bundle.account.totalMonthlyBill.toFixed(2)}/mo
                        </dd>
                      </div>
                    </dl>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Full-Size Media Preview Lightbox */}
      {lightboxMedia && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/85 backdrop-blur-xs p-4"
          onClick={() => setLightboxMedia(null)}
        >
          <div
            className="w-full max-w-2xl rounded-[26px] border border-slate-700/80 bg-slate-900 text-white overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-sm font-display font-bold truncate">{lightboxMedia.title}</h3>
                {lightboxMedia.scheduleSummary && (
                  <p className="text-xs text-[#00d4e4] mt-0.5 truncate">
                    {lightboxMedia.scheduleSummary}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setLightboxMedia(null)}
                className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
                aria-label="Close preview"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <div className="bg-black flex items-center justify-center max-h-[70vh] p-4">
              <MediaAsset
                src={lightboxMedia.url}
                assetId={lightboxMedia.assetId}
                kind={lightboxMedia.kind}
                alt={lightboxMedia.title}
                fit="contain"
                autoPlay={lightboxMedia.kind === 'video'}
                loop={lightboxMedia.kind === 'video'}
                controls={lightboxMedia.kind === 'video'}
                className="max-h-[64vh] w-auto max-w-full object-contain rounded-xl"
              />
            </div>
            {lightboxMedia.subtitle && (
              <div className="px-5 py-3 border-t border-slate-800 text-xs text-slate-300">
                {lightboxMedia.subtitle}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
