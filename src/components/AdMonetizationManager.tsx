import React from 'react';
import { Lock, MonitorPlay, CheckCircle2, MinusCircle } from 'lucide-react';
import { AdMonetizationConfig, AdminNetworkAd, VenueProfile } from '../types';
import { MediaAsset } from './MediaAsset';

interface AdMonetizationManagerProps {
  venue: VenueProfile;
  config: AdMonetizationConfig;
  networkAds: AdminNetworkAd[];
  onToggleOptIn: (optedIn: boolean) => void;
  onUpdateUnitCount: (count: number) => void;
  onPreviewAdSlot: () => void;
}

export const AdMonetizationManager: React.FC<AdMonetizationManagerProps> = ({
  venue,
  config,
  networkAds,
  onToggleOptIn,
  onUpdateUnitCount,
  onPreviewAdSlot,
}) => {
  const grossMonthly = venue.unitCount * venue.monthlyBaseFeePerUnit;
  const monthlyCredit = config.optedIn ? venue.unitCount * config.creditPerUnitMonthly : 0;
  const netMonthly = Math.max(0, grossMonthly - monthlyCredit);
  const annualSavings = monthlyCredit * 12;

  return (
    <div className="space-y-5">
      {/* Header Card */}
      <div className="rounded-[24px] border border-white/90 bg-white px-5 py-4.5 shadow-[0_6px_24px_rgba(15,23,42,0.05)] flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg sm:text-xl font-display font-semibold tracking-tight text-slate-900">
            Partner Ad Monetization
          </h2>
          <p className="text-xs text-slate-500 mt-1 leading-relaxed">
            Offset your monthly hardware fee by $1.00 per tabletop unit when participating in the vetted partner network.
          </p>
        </div>
        <button
          type="button"
          onClick={onPreviewAdSlot}
          className="min-h-[42px] inline-flex items-center gap-2 rounded-2xl border border-slate-200/90 bg-white px-4 py-2 text-xs font-semibold text-[#008b96] shadow-[0_2px_10px_rgba(15,23,42,0.05)] hover:bg-[#ecfeff] hover:border-[#00a8b5]/40 transition-all whitespace-nowrap shrink-0"
        >
          <MonitorPlay className="w-4 h-4" aria-hidden="true" />
          Preview Ad Slot in Emulator
        </button>
      </div>

      {/* Participation Toggle & Real-Time Credit Breakdown */}
      <div className="rounded-[24px] border border-white/90 bg-white shadow-[0_6px_24px_rgba(15,23,42,0.05)] overflow-hidden">
        <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100">
          <div className="flex items-start gap-3.5 min-w-0">
            <div
              className={`w-10 h-10 rounded-2xl border flex items-center justify-center shrink-0 ${
                config.optedIn
                  ? 'border-[#00a8b5]/25 bg-[#ecfeff] text-[#008b96]'
                  : 'border-slate-200 bg-slate-100 text-slate-400'
              }`}
            >
              {config.optedIn ? (
                <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
              ) : (
                <MinusCircle className="w-5 h-5" aria-hidden="true" />
              )}
            </div>
            <div className="space-y-1 min-w-0">
              <h3 className="text-[15px] font-display font-semibold text-slate-900">
                {config.optedIn
                  ? 'Ad Network Participation Active'
                  : 'Ad Network Participation Paused'}
              </h3>
              <p className="text-xs text-slate-500 max-w-lg leading-relaxed">
                {config.optedIn
                  ? `Receiving $${config.creditPerUnitMonthly.toFixed(2)}/unit/month off your invoice. Partner slots appear automatically in the idle screen rotation (${config.rotationRatioLabel}).`
                  : 'Your tabletop displays show only your venue promotions, menu, and daily specials. Opt in anytime to earn $1.00/unit monthly hardware credits.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 p-1 rounded-2xl bg-slate-100/90 border border-slate-200/60 shrink-0 self-start sm:self-center">
            <button
              type="button"
              onClick={() => onToggleOptIn(true)}
              className={`min-h-[36px] px-3.5 py-1.5 text-xs font-semibold rounded-xl transition-all whitespace-nowrap shrink-0 ${
                config.optedIn
                  ? 'bg-[#00a8b5] text-white shadow-[0_4px_12px_rgba(0,168,181,0.28)]'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Opted In
            </button>
            <button
              type="button"
              onClick={() => onToggleOptIn(false)}
              className={`min-h-[36px] px-3.5 py-1.5 text-xs font-semibold rounded-xl transition-all whitespace-nowrap shrink-0 ${
                !config.optedIn
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Opted Out
            </button>
          </div>
        </div>

        {/* Quantitative Credit Ledger */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-100 bg-[#f8fafc]/40">
          <div className="p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-500">Active Fleet Units</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onUpdateUnitCount(Math.max(1, venue.unitCount - 1))}
                  className="w-7 h-7 rounded-xl border border-slate-200/90 bg-white text-xs font-semibold text-slate-700 hover:text-[#008b96] hover:border-[#00a8b5]/40 hover:bg-[#ecfeff]/50 shadow-xs transition-colors"
                  aria-label="Decrease unit count"
                >
                  −
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateUnitCount(Math.min(250, venue.unitCount + 1))}
                  className="w-7 h-7 rounded-xl border border-slate-200/90 bg-white text-xs font-semibold text-slate-700 hover:text-[#008b96] hover:border-[#00a8b5]/40 hover:bg-[#ecfeff]/50 shadow-xs transition-colors"
                  aria-label="Increase unit count"
                >
                  +
                </button>
              </div>
            </div>
            <div className="mt-2 text-xl font-display font-semibold font-mono text-slate-900 tabular-nums">
              {venue.unitCount} units
            </div>
            <p className="text-xs text-slate-400 mt-0.5 tabular-nums">
              ${venue.monthlyBaseFeePerUnit.toFixed(2)}/unit base plan
            </p>
          </div>

          <div className="p-4 sm:p-5">
            <span className="text-xs font-medium text-slate-500">Monthly Ad Credit</span>
            <div
              className={`mt-2 text-xl font-display font-semibold font-mono tabular-nums ${
                config.optedIn ? 'text-emerald-700' : 'text-slate-400'
              }`}
            >
              −${monthlyCredit.toFixed(2)}
            </div>
            <p className="text-xs text-slate-400 mt-0.5 tabular-nums">
              $1.00 × {venue.unitCount} active units
            </p>
          </div>

          <div className="p-4 sm:p-5">
            <span className="text-xs font-medium text-slate-500">Net Monthly Bill</span>
            <div className="mt-2 text-xl font-display font-semibold font-mono text-slate-900 tabular-nums">
              ${netMonthly.toFixed(2)}
            </div>
            <p className="text-xs text-slate-400 mt-0.5 tabular-nums">
              Gross ${grossMonthly.toFixed(2)}/mo
            </p>
          </div>

          <div className="p-4 sm:p-5">
            <span className="text-xs font-medium text-slate-500">Projected 12-Mo Savings</span>
            <div
              className={`mt-2 text-xl font-display font-semibold font-mono tabular-nums ${
                config.optedIn ? 'text-[#008b96]' : 'text-slate-400'
              }`}
            >
              ${annualSavings.toFixed(2)}
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              {config.optedIn ? 'Applied automatically' : 'If opted in'}
            </p>
          </div>
        </div>
      </div>

      {/* Admin-Only Ad Source Policy */}
      <div className="rounded-2xl border border-slate-200/80 bg-white px-4 py-3.5 shadow-[0_2px_10px_rgba(15,23,42,0.04)] flex items-start gap-3">
        <div className="w-8 h-8 rounded-xl bg-[#ecfeff] border border-[#00a8b5]/20 flex items-center justify-center shrink-0 mt-0.5">
          <Lock className="w-4 h-4 text-[#008b96]" aria-hidden="true" />
        </div>
        <div className="text-xs text-slate-600 leading-relaxed">
          <span className="font-semibold text-slate-900">Admin-Managed Ad Inventory: </span>
          All external partner advertisements are scheduled and vetted exclusively from the central Admin Dashboard. Client venues cannot upload or inject custom third-party ads directly into the monetization module — use the{' '}
          <span className="font-semibold text-slate-900">Promotions</span> tab for your own house offers and events.
        </div>
      </div>

      {/* Read-Only Preview of Admin-Supplied Campaigns */}
      <div className="space-y-3">
        <div className="flex items-baseline justify-between gap-2 px-1">
          <h3 className="text-[15px] font-display font-semibold text-slate-900">
            Scheduled Network Campaigns
          </h3>
          <span className="text-xs text-slate-500">
            Admin-Managed · Read-Only
          </span>
        </div>

        {networkAds.length === 0 ? (
          <div className="rounded-[24px] border border-white/90 bg-white px-6 py-10 text-center shadow-[0_6px_24px_rgba(15,23,42,0.05)]">
            <div className="w-12 h-12 rounded-2xl bg-[#ecfeff] border border-[#00a8b5]/20 flex items-center justify-center mx-auto mb-3">
              <MonitorPlay className="w-6 h-6 text-[#008b96]" aria-hidden="true" />
            </div>
            <p className="text-sm font-display font-semibold text-slate-900">
              No active network campaigns
            </p>
            <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
              No active Super Admin 9:16 network ads are currently linked to your venue.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {networkAds.map((ad) => {
              const displayTitle =
                ad.headline?.trim() || ad.sponsorName?.trim() || '9:16 Sponsored Placement';
              return (
                <div
                  key={ad.id}
                  className={`rounded-2xl border p-4 flex gap-4 items-start transition-all ${
                    config.optedIn
                      ? 'border-slate-200/80 bg-white shadow-[0_2px_12px_rgba(15,23,42,0.04)] hover:border-slate-300/90'
                      : 'border-slate-200/70 bg-slate-50/90 opacity-65'
                  }`}
                >
                  <div className="w-16 sm:w-20 aspect-[9/16] rounded-2xl overflow-hidden bg-slate-950 border border-slate-200/80 shrink-0 flex items-center justify-center">
                    <MediaAsset
                      src={ad.mediaUrl}
                      kind={ad.mediaKind}
                      alt={displayTitle}
                      fit="contain"
                    />
                  </div>

                  <div className="flex-1 min-w-0 flex flex-col justify-between gap-2.5">
                    <div>
                      <div className="flex items-start justify-between gap-3">
                        <h4 className="text-[15px] font-display font-semibold text-slate-900 leading-snug truncate">
                          {displayTitle}
                        </h4>
                        <span
                          className={`text-xs font-semibold shrink-0 ${
                            config.optedIn ? 'text-emerald-700' : 'text-slate-400'
                          }`}
                        >
                          {config.optedIn ? 'In Rotation' : 'Disabled'}
                        </span>
                      </div>
                      {ad.bodyCopy?.trim() && (
                        <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                          {ad.bodyCopy}
                        </p>
                      )}
                    </div>

                    <div className="text-xs text-slate-500 tabular-nums flex flex-wrap items-center gap-x-1.5">
                      {ad.sponsorName?.trim() && (
                        <>
                          <span>{ad.sponsorName}</span>
                          <span aria-hidden="true">·</span>
                        </>
                      )}
                      {ad.categoryTag?.trim() && (
                        <>
                          <span>{ad.categoryTag}</span>
                          <span aria-hidden="true">·</span>
                        </>
                      )}
                      <span>{ad.durationSec}s slot</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
