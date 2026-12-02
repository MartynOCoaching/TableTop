import React, { useEffect, useState } from 'react';
import {
  AlignLeft,
  Check,
  Copy,
  Download,
  ExternalLink,
  Info,
  Link2,
  MapPin,
  MonitorPlay,
  QrCode,
  RefreshCw,
  Sparkles,
  Star,
  Store,
  Type,
  Unlink,
  X,
} from 'lucide-react';
import {
  AccentTheme,
  GoogleReviewConfig,
  PromotionItem,
  VenueProfile,
} from '../types';
import {
  getCachedGoogleBusinessSession,
  GoogleBusinessLocationOption,
  GoogleBusinessLookupResult,
  signInAndFetchGoogleBusinessLocations,
  fetchGoogleBusinessLocationsWithToken,
  clearGoogleBusinessToken,
} from '../services/googleBusinessService';
import {
  createEmptyGoogleReviewConfig,
  DEFAULT_GOOGLE_REVIEW_HEADLINE,
  DEFAULT_GOOGLE_REVIEW_SUBHEADLINE,
  generateQrDataUrl,
  parseGoogleReviewInput,
  renderGoogleReviewPosterBlob,
} from '../utils/googleReview';
import { saveMediaFile } from '../utils/storage';

interface GoogleReviewManagerProps {
  venue: VenueProfile;
  config?: GoogleReviewConfig;
  promotions: PromotionItem[];
  onChangeConfig: (next: GoogleReviewConfig) => void;
  onUpsertPromotionSlide: (
    promo: PromotionItem,
    nextConfig: GoogleReviewConfig,
    openEmulator: boolean
  ) => void;
}

const PREVIEW_ACCENTS: Record<AccentTheme, { badge: string; border: string }> = {
  amber: { badge: 'text-amber-400', border: 'border-amber-500/30' },
  emerald: { badge: 'text-emerald-400', border: 'border-emerald-500/30' },
  crimson: { badge: 'text-rose-400', border: 'border-rose-500/30' },
  slate: { badge: 'text-slate-200', border: 'border-slate-400/30' },
};

export const GoogleReviewManager: React.FC<GoogleReviewManagerProps> = ({
  venue,
  config,
  promotions,
  onChangeConfig,
  onUpsertPromotionSlide,
}) => {
  const current = config ?? createEmptyGoogleReviewConfig(venue.name);

  const [showInfo, setShowInfo] = useState(false);
  const [oauthBusy, setOauthBusy] = useState(false);
  const [oauthNotice, setOauthNotice] = useState<{
    tone: 'info' | 'warning' | 'error' | 'success';
    text: string;
  } | null>(null);
  const [locations, setLocations] = useState<GoogleBusinessLocationOption[]>([]);

  const [manualInput, setManualInput] = useState(current.reviewUrl || current.placeId || '');
  const [manualError, setManualError] = useState<string | null>(null);
  const [businessNameDraft, setBusinessNameDraft] = useState(
    current.businessName || venue.name || ''
  );
  const [headlineDraft, setHeadlineDraft] = useState(
    current.headline || DEFAULT_GOOGLE_REVIEW_HEADLINE
  );
  const [subheadlineDraft, setSubheadlineDraft] = useState(
    current.subheadline || DEFAULT_GOOGLE_REVIEW_SUBHEADLINE
  );

  const [qrDataUrl, setQrDataUrl] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);
  const [generatingPoster, setGeneratingPoster] = useState(false);
  const [posterFeedback, setPosterFeedback] = useState<string | null>(null);

  useEffect(() => {
    setManualInput(current.reviewUrl || current.placeId || '');
    setBusinessNameDraft(current.businessName || venue.name || '');
    setHeadlineDraft(current.headline || DEFAULT_GOOGLE_REVIEW_HEADLINE);
    setSubheadlineDraft(current.subheadline || DEFAULT_GOOGLE_REVIEW_SUBHEADLINE);
  }, [
    current.reviewUrl,
    current.placeId,
    current.businessName,
    current.headline,
    current.subheadline,
    venue.name,
  ]);

  useEffect(() => {
    let active = true;
    if (!current.reviewUrl) {
      setQrDataUrl('');
      return () => {
        active = false;
      };
    }

    void generateQrDataUrl(current.reviewUrl, 360)
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });

    return () => {
      active = false;
    };
  }, [current.reviewUrl]);

  const linkedPromotion = current.linkedPromotionId
    ? promotions.find((p) => p.id === current.linkedPromotionId) ?? null
    : null;

  const applyLocationSelection = (
    loc: GoogleBusinessLocationOption,
    googleEmail: string
  ) => {
    const nextConfig: GoogleReviewConfig = {
      ...current,
      connected: true,
      sourceMode: 'google_oauth',
      businessName: (loc.title || businessNameDraft || venue.name).slice(0, 140),
      placeId: loc.placeId.slice(0, 160),
      formattedAddress: loc.formattedAddress.slice(0, 240),
      reviewUrl: loc.reviewUrl.slice(0, 500),
      connectedGoogleEmail: googleEmail.slice(0, 200),
      headline: (headlineDraft || DEFAULT_GOOGLE_REVIEW_HEADLINE).slice(0, 120),
      subheadline: (subheadlineDraft || DEFAULT_GOOGLE_REVIEW_SUBHEADLINE).slice(0, 200),
      updatedAt: new Date().toISOString(),
    };
    setManualError(null);
    setPosterFeedback(null);
    onChangeConfig(nextConfig);
    setOauthNotice({
      tone: 'success',
      text: `Loaded review link and QR code for ${nextConfig.businessName}.`,
    });
  };

  const handleLookupOutcome = (result: GoogleBusinessLookupResult) => {
    setLocations(result.locations);
    if (result.status === 'ok') {
      if (result.locations.length === 1) {
        applyLocationSelection(result.locations[0], result.googleEmail);
      } else {
        onChangeConfig({
          ...current,
          connectedGoogleEmail: result.googleEmail.slice(0, 200),
          updatedAt: new Date().toISOString(),
        });
        setOauthNotice({
          tone: 'info',
          text: `Signed in as ${result.googleEmail}. Select your business location below to populate the QR code.`,
        });
      }
      return;
    }

    if (result.googleEmail) {
      onChangeConfig({
        ...current,
        connectedGoogleEmail: result.googleEmail.slice(0, 200),
        updatedAt: new Date().toISOString(),
      });
    }

    setOauthNotice({
      tone: result.status === 'api_approval_required' ? 'warning' : 'error',
      text:
        result.message ||
        'Could not automatically retrieve locations. Paste your Google Review link or Place ID below.',
    });
  };

  const handleConnectGoogleBusiness = async () => {
    setOauthBusy(true);
    setOauthNotice(null);
    setManualError(null);
    try {
      const result = await signInAndFetchGoogleBusinessLocations();
      handleLookupOutcome(result);
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
        setOauthNotice({
          tone: 'error',
          text:
            err instanceof Error
              ? err.message
              : 'Google Business sign-in failed. Paste your Google Review link or Place ID below.',
        });
      }
    } finally {
      setOauthBusy(false);
    }
  };

  const handleRefreshLocations = async () => {
    const session = getCachedGoogleBusinessSession();
    if (!session.accessToken) {
      await handleConnectGoogleBusiness();
      return;
    }
    setOauthBusy(true);
    setOauthNotice(null);
    try {
      const result = await fetchGoogleBusinessLocationsWithToken(
        session.accessToken,
        session.email || current.connectedGoogleEmail || ''
      );
      handleLookupOutcome(result);
    } finally {
      setOauthBusy(false);
    }
  };

  const handleApplyManualLink = (e: React.FormEvent) => {
    e.preventDefault();
    setManualError(null);
    setPosterFeedback(null);

    const parsed = parseGoogleReviewInput(manualInput);
    if (!parsed.ok) {
      setManualError(parsed.error || 'Enter a valid Google review link or Place ID.');
      return;
    }

    const nextConfig: GoogleReviewConfig = {
      ...current,
      connected: true,
      sourceMode:
        current.sourceMode === 'google_oauth' && current.connectedGoogleEmail
          ? 'google_oauth'
          : 'manual',
      businessName: (businessNameDraft.trim() || venue.name || 'Our Venue').slice(0, 140),
      placeId: parsed.placeId.slice(0, 160),
      reviewUrl: parsed.reviewUrl.slice(0, 500),
      headline: (headlineDraft.trim() || DEFAULT_GOOGLE_REVIEW_HEADLINE).slice(0, 120),
      subheadline: (subheadlineDraft.trim() || DEFAULT_GOOGLE_REVIEW_SUBHEADLINE).slice(0, 200),
      updatedAt: new Date().toISOString(),
    };
    onChangeConfig(nextConfig);
  };

  const handleCopyLink = async () => {
    if (!current.reviewUrl) return;
    try {
      await navigator.clipboard.writeText(current.reviewUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleDownloadQrPng = () => {
    if (!qrDataUrl) return;
    const link = document.createElement('a');
    link.href = qrDataUrl;
    const slug = (businessNameDraft || venue.name || 'venue')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    link.download = `${slug || 'venue'}-google-review-qr.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleGenerateAndAddPromo = async (openEmulator = true) => {
    if (!current.reviewUrl) return;
    setGeneratingPoster(true);
    setPosterFeedback(null);
    setManualError(null);

    try {
      const cleanName = (businessNameDraft.trim() || venue.name || 'Our Venue').slice(0, 140);
      const cleanHeadline = (headlineDraft.trim() || DEFAULT_GOOGLE_REVIEW_HEADLINE).slice(
        0,
        120
      );
      const cleanSubheadline = (
        subheadlineDraft.trim() || DEFAULT_GOOGLE_REVIEW_SUBHEADLINE
      ).slice(0, 200);

      const blob = await renderGoogleReviewPosterBlob({
        businessName: cleanName,
        reviewUrl: current.reviewUrl,
        headline: cleanHeadline,
        subheadline: cleanSubheadline,
        accentTheme: venue.accentTheme,
      });

      const slug = cleanName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
      const file = new File([blob], `${slug || 'venue'}-google-review-poster.png`, {
        type: 'image/png',
      });

      const saved = await saveMediaFile(file);
      const resolvedUrl = saved.objectUrl;

      const existingPromo = current.linkedPromotionId
        ? promotions.find((p) => p.id === current.linkedPromotionId)
        : undefined;
      const promoId = existingPromo?.id || `promo-google-review-${Date.now()}`;

      const nextPromo: PromotionItem = {
        id: promoId,
        title: '',
        subtitle: '',
        scheduleLabel: '',
        ctaLabel: '',
        durationSec: existingPromo?.durationSec ?? 10,
        mediaUrl: resolvedUrl,
        mediaKind: 'image',
        mediaAssetId: saved.assetId,
        active: true,
        schedule: existingPromo?.schedule ?? {
          mode: 'always',
          startDate: '',
          endDate: '',
          startTime: '',
          endTime: '',
        },
      };

      const nextConfig: GoogleReviewConfig = {
        ...current,
        connected: true,
        businessName: cleanName,
        headline: cleanHeadline,
        subheadline: cleanSubheadline,
        posterMediaUrl: resolvedUrl,
        posterMediaAssetId: saved.assetId,
        linkedPromotionId: promoId,
        updatedAt: new Date().toISOString(),
      };

      onUpsertPromotionSlide(nextPromo, nextConfig, openEmulator);
      setPosterFeedback(
        existingPromo
          ? 'Updated the 9:16 Google Review slide in your Promotions slideshow.'
          : 'Added the 9:16 Google Review poster to your Promotions slideshow.'
      );
    } catch (err) {
      setManualError(
        err instanceof Error ? err.message : 'Unable to generate the Google Review poster.'
      );
    } finally {
      setGeneratingPoster(false);
    }
  };

  const handleDisconnect = () => {
    clearGoogleBusinessToken();
    setLocations([]);
    setOauthNotice(null);
    setManualError(null);
    setPosterFeedback(null);
    onChangeConfig(createEmptyGoogleReviewConfig(venue.name));
  };

  const previewAccent = PREVIEW_ACCENTS[venue.accentTheme] ?? PREVIEW_ACCENTS.amber;
  const cachedSession = getCachedGoogleBusinessSession();

  return (
    <div className="space-y-5">
      {/* Header Card */}
      <div className="rounded-[24px] border border-white/90 bg-white px-5 py-4.5 shadow-[0_6px_24px_rgba(15,23,42,0.05)] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 relative">
          <h2 className="text-lg sm:text-xl font-display font-semibold tracking-tight text-slate-900">
            Google Review &amp; QR Promo
          </h2>

          <button
            type="button"
            onClick={() => setShowInfo((prev) => !prev)}
            aria-expanded={showInfo}
            aria-label="How Google Review QR promotions work"
            className="min-w-[32px] min-h-[32px] flex items-center justify-center rounded-xl text-slate-400 hover:text-[#008b96] hover:bg-[#ecfeff] transition-colors"
          >
            <Info className="w-[17px] h-[17px]" aria-hidden="true" />
          </button>

          {showInfo && (
            <div className="absolute top-full left-0 mt-2.5 z-50 w-80 max-w-[calc(100vw-3rem)] bg-white border border-slate-200/80 rounded-2xl shadow-[0_14px_38px_rgba(15,23,42,0.12)] p-4">
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-sm font-display font-semibold text-slate-900">
                  Turn Table Time into Reviews
                </h3>
                <button
                  type="button"
                  onClick={() => setShowInfo(false)}
                  className="min-w-[28px] min-h-[28px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
                  aria-label="Close information"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Sign in with Google Business or paste your Google Review link / Place ID to
                generate a scannable QR code and a 9:16 portrait promotion slide for your tabletop
                displays.
              </p>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          <span
            className={`font-semibold ${
              current.connected && current.reviewUrl ? 'text-emerald-700' : 'text-slate-400'
            }`}
          >
            {current.connected && current.reviewUrl
              ? linkedPromotion
                ? 'Connected · In Slideshow'
                : 'Connected · Ready for Slideshow'
              : 'Not Connected'}
          </span>

          {(current.connected || current.reviewUrl) && (
            <button
              type="button"
              onClick={handleDisconnect}
              className="min-h-[36px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200/80 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-red-700 hover:bg-red-50 hover:border-red-200 transition-colors"
            >
              <Unlink className="w-3.5 h-3.5" aria-hidden="true" />
              Disconnect
            </button>
          )}
        </div>
      </div>

      {/* Step 1: Google Business Account Sign-In */}
      <section className="rounded-[24px] border border-white/90 bg-white p-5 shadow-[0_6px_24px_rgba(15,23,42,0.05)] space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h3 className="text-[15px] font-display font-semibold text-slate-900">
              1. Connect Google Business Account
            </h3>
            <p className="text-xs text-slate-500 max-w-lg leading-relaxed">
              Sign in with the Google account managing your venue profile to pull your verified
              Google review link and Place ID directly into Tabletop Studio.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {cachedSession.accessToken && (
              <button
                type="button"
                onClick={() => void handleRefreshLocations()}
                disabled={oauthBusy}
                className="min-h-[42px] inline-flex items-center gap-1.5 rounded-2xl border border-slate-200/90 bg-white px-4 py-2 text-xs font-semibold text-[#008b96] shadow-[0_2px_10px_rgba(15,23,42,0.05)] hover:bg-slate-50 disabled:opacity-60 transition-colors"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${oauthBusy ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                Refresh Locations
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleConnectGoogleBusiness()}
              disabled={oauthBusy}
              className="min-h-[42px] inline-flex items-center gap-2.5 rounded-2xl border border-slate-200/90 bg-white px-4.5 py-2 text-xs font-semibold text-slate-800 shadow-[0_2px_10px_rgba(15,23,42,0.05)] hover:bg-slate-50 hover:border-[#00a8b5]/40 transition-all disabled:opacity-60"
            >
              <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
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
              {oauthBusy
                ? 'Connecting Google Business...'
                : current.connectedGoogleEmail
                  ? 'Switch Google Business Account'
                  : 'Sign in with Google Business'}
            </button>
          </div>
        </div>

        {current.connectedGoogleEmail && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200/80 bg-[#f8fafc] px-4 py-2.5 text-xs">
            <span className="text-slate-600">
              Google Business Account:{' '}
              <span className="font-mono font-semibold text-slate-900">
                {current.connectedGoogleEmail}
              </span>
            </span>
            {current.formattedAddress && (
              <span className="inline-flex items-center gap-1.5 text-slate-500">
                <MapPin className="w-3.5 h-3.5 text-[#008b96] shrink-0" aria-hidden="true" />
                {current.formattedAddress}
              </span>
            )}
          </div>
        )}

        {oauthNotice && (
          <div
            className={`rounded-2xl border px-4 py-3 text-xs leading-relaxed ${
              oauthNotice.tone === 'success'
                ? 'border-emerald-200 bg-emerald-50/90 text-emerald-800'
                : oauthNotice.tone === 'warning'
                  ? 'border-amber-200 bg-amber-50/90 text-amber-900'
                  : oauthNotice.tone === 'error'
                    ? 'border-red-200 bg-red-50/90 text-red-700'
                    : 'border-slate-200/80 bg-[#f8fafc] text-slate-700'
            }`}
          >
            {oauthNotice.text}
          </div>
        )}

        {locations.length > 0 && (
          <div className="space-y-2.5 pt-1">
            <div className="text-xs font-semibold text-slate-700">
              Select a Business Location ({locations.length})
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {locations.map((loc) => {
                const isSelected =
                  Boolean(current.reviewUrl) && current.reviewUrl === loc.reviewUrl;
                return (
                  <button
                    key={loc.resourceName || loc.reviewUrl}
                    type="button"
                    onClick={() =>
                      applyLocationSelection(
                        loc,
                        current.connectedGoogleEmail || cachedSession.email || ''
                      )
                    }
                    className={`text-left rounded-2xl border p-3.5 transition-all ${
                      isSelected
                        ? 'border-[1.5px] border-[#00a8b5] bg-[#ecfeff] shadow-[0_2px_8px_rgba(0,168,181,0.14)]'
                        : 'border-slate-200/80 bg-white hover:border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900">{loc.title}</span>
                      {isSelected && (
                        <Check className="w-4 h-4 text-[#008b96] shrink-0" aria-hidden="true" />
                      )}
                    </div>
                    {loc.formattedAddress && (
                      <p className="text-[11px] text-slate-500 mt-0.5">{loc.formattedAddress}</p>
                    )}
                    {loc.placeId && (
                      <p className="text-[11px] font-mono text-slate-400 mt-1 truncate">
                        Place ID: {loc.placeId}
                      </p>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Step 2: Direct Google Review Link / Place ID & Poster Copy */}
      <form
        onSubmit={handleApplyManualLink}
        className="rounded-[24px] border border-white/90 bg-white p-5 shadow-[0_6px_24px_rgba(15,23,42,0.05)] space-y-4"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h3 className="text-[15px] font-display font-semibold text-slate-900">
              2. Google Review Link &amp; Poster Details
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Paste your <code className="font-mono">g.page/r/.../review</code> link, Google Maps
              URL, or Place ID (<code className="font-mono">ChIJ...</code>).
            </p>
          </div>
          <a
            href="https://developers.google.com/maps/documentation/places/web-service/place-id"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs font-semibold text-[#008b96] hover:underline whitespace-nowrap"
          >
            Find Place ID
            <ExternalLink className="w-3 h-3" aria-hidden="true" />
          </a>
        </div>

        {manualError && (
          <div className="rounded-2xl border border-red-200 bg-red-50/90 px-4 py-3 text-xs font-medium text-red-700">
            {manualError}
          </div>
        )}

        <div>
          <label className="block text-[13px] font-medium text-slate-600 mb-1.5">
            Google Review URL or Place ID
          </label>
          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="flex-1 flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-[#f8fafc] px-3.5 py-2.5 focus-within:border-[#00a8b5] focus-within:bg-white focus-within:ring-2 focus-within:ring-[#00a8b5]/15 transition-all">
              <Link2 className="w-[18px] h-[18px] text-[#008b96] shrink-0" aria-hidden="true" />
              <input
                type="text"
                value={manualInput}
                onChange={(e) => setManualInput(e.target.value)}
                placeholder="https://g.page/r/your-venue/review or ChIJ..."
                className="w-full bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="min-h-[44px] rounded-2xl bg-[#00a8b5] hover:bg-[#0095a1] px-5 py-2.5 text-[13px] font-semibold text-white shadow-[0_6px_16px_rgba(0,168,181,0.28)] whitespace-nowrap shrink-0 transition-all"
            >
              Populate Link &amp; QR
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-1">
          <div>
            <label className="block text-[13px] font-medium text-slate-600 mb-1.5">
              Poster Business Name
            </label>
            <div className="flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-[#f8fafc] px-3.5 py-2.5 focus-within:border-[#00a8b5] focus-within:bg-white focus-within:ring-2 focus-within:ring-[#00a8b5]/15 transition-all">
              <Store className="w-[18px] h-[18px] text-[#008b96] shrink-0" aria-hidden="true" />
              <input
                type="text"
                maxLength={140}
                value={businessNameDraft}
                onChange={(e) => {
                  const val = e.target.value;
                  setBusinessNameDraft(val);
                  if (current.connected) {
                    onChangeConfig({
                      ...current,
                      businessName: val.slice(0, 140),
                      updatedAt: new Date().toISOString(),
                    });
                  }
                }}
                placeholder={venue.name || 'Venue display name'}
                className="w-full bg-transparent text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-[13px] font-medium text-slate-600 mb-1.5">
              Poster Headline
            </label>
            <div className="flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-[#f8fafc] px-3.5 py-2.5 focus-within:border-[#00a8b5] focus-within:bg-white focus-within:ring-2 focus-within:ring-[#00a8b5]/15 transition-all">
              <Type className="w-[18px] h-[18px] text-[#008b96] shrink-0" aria-hidden="true" />
              <input
                type="text"
                maxLength={120}
                value={headlineDraft}
                onChange={(e) => {
                  const val = e.target.value;
                  setHeadlineDraft(val);
                  if (current.connected) {
                    onChangeConfig({
                      ...current,
                      headline: val.slice(0, 120),
                      updatedAt: new Date().toISOString(),
                    });
                  }
                }}
                placeholder={DEFAULT_GOOGLE_REVIEW_HEADLINE}
                className="w-full bg-transparent text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none"
              />
            </div>
          </div>
        </div>

        <div>
          <label className="block text-[13px] font-medium text-slate-600 mb-1.5">
            Poster Call-to-Action Subheadline
          </label>
          <div className="flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-[#f8fafc] px-3.5 py-2.5 focus-within:border-[#00a8b5] focus-within:bg-white focus-within:ring-2 focus-within:ring-[#00a8b5]/15 transition-all">
            <AlignLeft className="w-[18px] h-[18px] text-[#008b96] shrink-0" aria-hidden="true" />
            <input
              type="text"
              maxLength={200}
              value={subheadlineDraft}
              onChange={(e) => {
                const val = e.target.value;
                setSubheadlineDraft(val);
                if (current.connected) {
                  onChangeConfig({
                    ...current,
                    subheadline: val.slice(0, 200),
                    updatedAt: new Date().toISOString(),
                  });
                }
              }}
              placeholder={DEFAULT_GOOGLE_REVIEW_SUBHEADLINE}
              className="w-full bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
            />
          </div>
        </div>
      </form>

      {/* Step 3: Live Scannable QR Code & 9:16 Promotion Poster Builder */}
      <section className="rounded-[24px] border border-white/90 bg-white p-5 shadow-[0_6px_24px_rgba(15,23,42,0.05)] space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h3 className="text-[15px] font-display font-semibold text-slate-900">
              3. QR Code &amp; Promotions Slideshow Poster
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Preview your scannable QR code and push a branded 9:16 review slide into your
              Promotions rotation.
            </p>
          </div>
          {current.placeId && (
            <span className="text-[11px] font-mono text-slate-500 tabular-nums">
              Place ID: {current.placeId}
            </span>
          )}
        </div>

        {!current.reviewUrl ? (
          <div className="rounded-2xl border border-dashed border-slate-300/90 bg-[#f8fafc] px-6 py-10 text-center space-y-2.5">
            <div className="w-12 h-12 rounded-2xl bg-[#ecfeff] border border-[#00a8b5]/20 flex items-center justify-center mx-auto">
              <QrCode className="w-6 h-6 text-[#008b96]" aria-hidden="true" />
            </div>
            <p className="text-sm font-display font-semibold text-slate-900">
              Connect Google Business or paste a review link to populate your QR code
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
              Once your Google review URL is loaded, Tabletop Studio will render your scannable QR
              code and generate a 9:16 promotion poster ready for your tabletop screens.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
            {/* QR Details & Actions */}
            <div className="md:col-span-7 space-y-4">
              <div className="rounded-2xl border border-slate-200/80 bg-[#f8fafc] p-4 flex flex-col sm:flex-row items-center gap-4">
                <div className="w-32 h-32 rounded-2xl border border-slate-200/80 bg-white p-2.5 shadow-[0_2px_10px_rgba(15,23,42,0.04)] flex items-center justify-center shrink-0">
                  {qrDataUrl ? (
                    <img
                      src={qrDataUrl}
                      alt={`Google Review QR Code for ${businessNameDraft || venue.name}`}
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <QrCode className="w-8 h-8 text-slate-300" aria-hidden="true" />
                  )}
                </div>

                <div className="flex-1 min-w-0 space-y-2.5 w-full">
                  <div>
                    <div className="text-xs font-display font-semibold text-slate-900">
                      Verified Review Link
                    </div>
                    <a
                      href={current.reviewUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs font-mono text-[#008b96] hover:underline break-all line-clamp-2 mt-0.5 block"
                    >
                      {current.reviewUrl}
                    </a>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => void handleCopyLink()}
                      className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:text-[#008b96] hover:border-[#00a8b5]/40 hover:bg-[#ecfeff]/40 shadow-xs transition-all"
                    >
                      {copiedLink ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5 text-[#008b96]" aria-hidden="true" />
                          Copy Link
                        </>
                      )}
                    </button>

                    <a
                      href={current.reviewUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:text-[#008b96] hover:border-[#00a8b5]/40 hover:bg-[#ecfeff]/40 shadow-xs transition-all"
                    >
                      <ExternalLink className="w-3.5 h-3.5 text-[#008b96]" aria-hidden="true" />
                      Open Review Page
                    </a>

                    <button
                      type="button"
                      onClick={handleDownloadQrPng}
                      disabled={!qrDataUrl}
                      className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:text-[#008b96] hover:border-[#00a8b5]/40 hover:bg-[#ecfeff]/40 shadow-xs transition-all disabled:opacity-50"
                    >
                      <Download className="w-3.5 h-3.5 text-[#008b96]" aria-hidden="true" />
                      Download QR PNG
                    </button>
                  </div>
                </div>
              </div>

              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={() => void handleGenerateAndAddPromo(true)}
                  disabled={generatingPoster}
                  className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-2xl bg-[#00a8b5] hover:bg-[#0095a1] px-5 py-3 text-[13px] font-semibold text-white shadow-[0_6px_16px_rgba(0,168,181,0.3)] transition-all disabled:opacity-60"
                >
                  <Sparkles className="w-4 h-4" aria-hidden="true" />
                  {generatingPoster
                    ? 'Generating 9:16 Review Poster...'
                    : linkedPromotion
                      ? 'Update Review Slide in Promotions Slideshow'
                      : 'Generate & Add to Promotions Slideshow'}
                </button>

                {linkedPromotion && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-200 bg-emerald-50/90 px-4 py-2.5 text-xs text-emerald-800">
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      Active in Promotions Slideshow ({linkedPromotion.durationSec}s hold)
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onUpsertPromotionSlide(linkedPromotion, current, true)
                      }
                      className="inline-flex items-center gap-1 font-semibold text-emerald-900 hover:underline"
                    >
                      <MonitorPlay className="w-3.5 h-3.5" aria-hidden="true" />
                      Preview on Emulator
                    </button>
                  </div>
                )}

                {posterFeedback && !linkedPromotion && (
                  <p className="text-xs font-medium text-emerald-700">{posterFeedback}</p>
                )}
              </div>
            </div>

            {/* Live 9:16 Poster Card Preview */}
            <div className="md:col-span-5 flex flex-col items-center">
              <div className="w-full max-w-[230px] aspect-[9/16] rounded-2xl bg-[#141210] border border-slate-200/90 shadow-[0_12px_30px_rgba(15,23,42,0.16)] p-4 flex flex-col items-center justify-between text-center overflow-hidden relative">
                <div className="space-y-1.5 w-full pt-1">
                  <div className={`text-[9px] font-semibold tracking-[0.2em] ${previewAccent.badge}`}>
                    GOOGLE REVIEW
                  </div>
                  <div className="text-xs font-bold text-white leading-tight line-clamp-2">
                    {businessNameDraft || venue.name || 'Our Venue'}
                  </div>
                  <div className="flex items-center justify-center gap-1 pt-0.5">
                    {Array.from({ length: 5 }).map((_, idx) => (
                      <Star
                        key={idx}
                        className="w-3 h-3 fill-amber-400 text-amber-400"
                        aria-hidden="true"
                      />
                    ))}
                  </div>
                  <div className="text-sm font-bold text-stone-100 leading-snug line-clamp-2 pt-1">
                    {headlineDraft || DEFAULT_GOOGLE_REVIEW_HEADLINE}
                  </div>
                </div>

                <div
                  className={`w-[72%] aspect-square rounded-xl bg-white p-2 border ${previewAccent.border} shadow-lg flex items-center justify-center`}
                >
                  {qrDataUrl ? (
                    <img
                      src={qrDataUrl}
                      alt="9:16 Poster QR Preview"
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <QrCode className="w-10 h-10 text-slate-300" aria-hidden="true" />
                  )}
                </div>

                <div className="space-y-1.5 pb-1 w-full">
                  <p className="text-[10px] text-stone-200 leading-snug line-clamp-2 px-1">
                    {subheadlineDraft || DEFAULT_GOOGLE_REVIEW_SUBHEADLINE}
                  </p>
                  <p className="text-[8px] text-stone-400">
                    Open your phone camera and point at the code
                  </p>
                </div>
              </div>
              <span className="text-[11px] text-slate-400 mt-2.5 tabular-nums">
                9:16 Portrait Poster Preview (1080×1920 PNG)
              </span>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
