import React, { useEffect, useState } from 'react';
import { LogOut, MapPin, Monitor, RotateCcw, ShieldCheck, Tag, X } from 'lucide-react';
import { AccentTheme, VenueProfile } from '../types';

interface VenueSettingsModalProps {
  venue: VenueProfile;
  deviceCount?: number;
  userEmail?: string | null;
  onManageDevices?: () => void;
  onClose: () => void;
  onSave: (next: VenueProfile) => void;
  onResetDemo: () => void;
  onSignOut?: () => void;
  onOpenSuperAdmin?: () => void;
}

const ACCENT_OPTIONS: { id: AccentTheme; label: string; swatchClass: string }[] = [
  { id: 'amber', label: 'Warm Brass', swatchClass: 'bg-[#d97706]' },
  { id: 'emerald', label: 'Forest Sage', swatchClass: 'bg-[#059669]' },
  { id: 'crimson', label: 'Cellar Red', swatchClass: 'bg-[#be123c]' },
  { id: 'slate', label: 'Monochrome', swatchClass: 'bg-[#475569]' },
];

export const VenueSettingsModal: React.FC<VenueSettingsModalProps> = ({
  venue,
  deviceCount,
  userEmail,
  onManageDevices,
  onClose,
  onSave,
  onResetDemo,
  onSignOut,
  onOpenSuperAdmin,
}) => {
  const [name, setName] = useState(venue.name);
  const [tagline, setTagline] = useState(venue.tagline);
  const [unitCount, setUnitCount] = useState(venue.unitCount);
  const [accentTheme, setAccentTheme] = useState<AccentTheme>(venue.accentTheme);
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({
      ...venue,
      name: name.trim() || venue.name,
      tagline: tagline.trim() || venue.tagline,
      unitCount: Math.max(1, Math.min(500, Number(unitCount) || 1)),
      accentTheme,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 backdrop-blur-xs p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="venue-settings-title"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[440px] sm:max-w-[480px] max-h-[92dvh] flex flex-col rounded-[28px] border border-white/90 bg-[#f8fafc] shadow-[0_24px_60px_rgba(15,23,42,0.16)] overflow-hidden"
      >
        {/* Crisp Elevated Header */}
        <div className="shrink-0 flex items-center justify-between px-6 py-4.5 bg-white border-b border-slate-100 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
          <h2
            id="venue-settings-title"
            className="text-lg sm:text-xl font-display font-semibold tracking-tight text-slate-900"
          >
            Venue & Device Settings
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[40px] min-h-[40px] -mr-2 flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
            aria-label="Close settings"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          className="flex-1 overflow-y-auto studio-scroll px-6 py-5 space-y-4.5"
        >
          <div>
            <label
              htmlFor="venue-settings-name"
              className="block text-[13px] font-medium text-slate-600 mb-1.5"
            >
              Venue Name
            </label>
            <div className="flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-white px-3.5 py-2.5 shadow-[0_2px_10px_rgba(15,23,42,0.04)] focus-within:border-[#00a8b5] focus-within:ring-2 focus-within:ring-[#00a8b5]/15 transition-all">
              <MapPin className="w-[18px] h-[18px] text-[#008b96] shrink-0" aria-hidden="true" />
              <input
                id="venue-settings-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full bg-transparent text-[15px] font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="venue-settings-subtitle"
              className="block text-[13px] font-medium text-slate-600 mb-1.5"
            >
              Venue Subtitle
            </label>
            <div className="flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-white px-3.5 py-2.5 shadow-[0_2px_10px_rgba(15,23,42,0.04)] focus-within:border-[#00a8b5] focus-within:ring-2 focus-within:ring-[#00a8b5]/15 transition-all">
              <Tag className="w-[18px] h-[18px] text-[#008b96] shrink-0" aria-hidden="true" />
              <input
                id="venue-settings-subtitle"
                type="text"
                value={tagline}
                onChange={(e) => setTagline(e.target.value)}
                className="w-full bg-transparent text-[15px] text-slate-900 placeholder:text-slate-400 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="venue-settings-units"
              className="block text-[13px] font-medium text-slate-600 mb-1.5"
            >
              Active Tabletop Units
            </label>
            <div className="flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-white px-3.5 py-2.5 shadow-[0_2px_10px_rgba(15,23,42,0.04)] focus-within:border-[#00a8b5] focus-within:ring-2 focus-within:ring-[#00a8b5]/15 transition-all">
              <Monitor className="w-[18px] h-[18px] text-[#008b96] shrink-0" aria-hidden="true" />
              <input
                id="venue-settings-units"
                type="number"
                min={1}
                max={500}
                value={unitCount}
                onChange={(e) => setUnitCount(Number(e.target.value))}
                className="w-full bg-transparent text-[15px] font-mono tabular-nums text-slate-900 focus:outline-none"
              />
            </div>
            <p className="text-xs text-slate-500 mt-2 leading-relaxed">
              Used to calculate your $1.00/unit/month partner ad credit.
            </p>
          </div>

          <div>
            <div className="text-[13px] font-semibold text-slate-900 mb-2.5">
              Device Screen Accent Theme
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {ACCENT_OPTIONS.map((opt) => {
                const isSelected = accentTheme === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setAccentTheme(opt.id)}
                    aria-pressed={isSelected}
                    className={`min-h-[44px] flex items-center gap-2.5 rounded-2xl px-3.5 py-2.5 text-[13px] font-medium transition-all ${
                      isSelected
                        ? 'border-[1.5px] border-[#00a8b5] bg-[#ecfeff] text-slate-900 shadow-[0_2px_8px_rgba(0,168,181,0.14)]'
                        : 'border border-slate-200/80 bg-white text-slate-800 shadow-[0_2px_8px_rgba(15,23,42,0.04)] hover:border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <span
                      className={`w-4 h-4 rounded-[5px] shrink-0 ${opt.swatchClass}`}
                      aria-hidden="true"
                    />
                    <span className="truncate">{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {(onManageDevices || onSignOut || onOpenSuperAdmin) && (
            <div className="pt-1 divide-y divide-slate-200/80 border-t border-slate-200/80">
              {onManageDevices && (
                <div className="py-3 flex items-center justify-between gap-3">
                  <span className="text-[13px] text-slate-600">Assigned Screens</span>
                  <button
                    type="button"
                    onClick={onManageDevices}
                    className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#008b96] hover:text-[#00737d] transition-colors whitespace-nowrap"
                  >
                    <Monitor className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>
                      Add / Manage Screens
                      {typeof deviceCount === 'number' ? ` (${deviceCount})` : ''}
                    </span>
                  </button>
                </div>
              )}

              {onSignOut && (
                <div className="py-3 flex items-center justify-between gap-3">
                  <span className="text-[13px] text-slate-600 truncate">
                    {userEmail ? `Signed in as ${userEmail}` : 'Account Session'}
                  </span>
                  <button
                    type="button"
                    onClick={onSignOut}
                    className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#008b96] hover:text-[#00737d] transition-colors whitespace-nowrap shrink-0"
                  >
                    <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>Sign Out</span>
                  </button>
                </div>
              )}

              {onOpenSuperAdmin && (
                <div className="py-3 flex items-center justify-between gap-3">
                  <span className="text-[13px] text-slate-600">Admin Console</span>
                  <button
                    type="button"
                    onClick={onOpenSuperAdmin}
                    className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#008b96] hover:text-[#00737d] transition-colors whitespace-nowrap shrink-0"
                  >
                    <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>Return to Super Admin</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Action Footer */}
          <div className="pt-3.5 border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-3">
            {confirmReset ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onResetDemo();
                    onClose();
                  }}
                  className="min-h-[40px] rounded-xl bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 transition-colors"
                >
                  Confirm Reset
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="min-h-[40px] px-2 text-xs font-medium text-slate-600 hover:text-slate-900"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="min-h-[44px] inline-flex items-center gap-2 text-[13px] font-semibold text-[#008b96] hover:text-[#00737d] transition-colors text-left leading-tight"
              >
                <RotateCcw className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Clear Draft Data</span>
              </button>
            )}

            <div className="flex items-center gap-2.5 ml-auto">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] rounded-2xl border border-slate-200/90 bg-white px-5 py-2.5 text-[13px] font-semibold text-[#008b96] shadow-[0_2px_10px_rgba(15,23,42,0.06)] hover:bg-slate-50 transition-colors whitespace-nowrap"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[44px] rounded-2xl bg-[#00a8b5] hover:bg-[#0095a1] px-5 py-2.5 text-[13px] font-semibold text-white shadow-[0_6px_16px_rgba(0,168,181,0.32)] transition-colors whitespace-nowrap"
              >
                Save Settings
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
