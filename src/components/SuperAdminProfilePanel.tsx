import React, { useState } from 'react';
import {
  ArrowLeft,
  Building2,
  LogOut,
  Mail,
  Monitor,
  ShieldCheck,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { BOOTSTRAP_SUPER_ADMIN_EMAIL } from '../firebase';
import { AdminInvite } from '../types';

interface SuperAdminProfilePanelProps {
  userEmail: string;
  userDisplayName?: string | null;
  userUid: string;
  isBootstrapAdmin: boolean;
  invites: AdminInvite[];
  accountsCount: number;
  totalUnits: number;
  networkAdsCount: number;
  authBusy: boolean;
  onAddInvite: (email: string, note: string) => Promise<void>;
  onRemoveInvite: (email: string) => Promise<void>;
  onNavigateClientPortal: () => void;
  onNavigateLanding: () => void;
  onSignOut: () => void;
}

export const SuperAdminProfilePanel: React.FC<SuperAdminProfilePanelProps> = ({
  userEmail,
  userDisplayName,
  userUid,
  isBootstrapAdmin,
  invites,
  accountsCount,
  totalUnits,
  networkAdsCount,
  authBusy,
  onAddInvite,
  onRemoveInvite,
  onNavigateClientPortal,
  onNavigateLanding,
  onSignOut,
}) => {
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteNote, setInviteNote] = useState('');
  const [savingInvite, setSavingInvite] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [inviteSuccess, setInviteSuccess] = useState<string | null>(null);

  const handleSubmitInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setInviteError(null);
    setInviteSuccess(null);
    setSavingInvite(true);
    try {
      const normalized = inviteEmail.trim().toLowerCase();
      await onAddInvite(inviteEmail, inviteNote);
      setInviteEmail('');
      setInviteNote('');
      setInviteSuccess(`Granted Super Admin access to ${normalized}.`);
    } catch (err) {
      setInviteError(
        err instanceof Error ? err.message : 'Unable to authorize Super Admin.'
      );
    } finally {
      setSavingInvite(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* Left Column: Super Admin Identity & Workspace Switcher */}
      <div className="lg:col-span-5 space-y-5">
        <section className="rounded-[24px] border border-white/90 bg-white p-5 sm:p-6 shadow-[0_6px_24px_rgba(15,23,42,0.05)] space-y-4">
          <div className="flex items-start gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-[#ecfeff] text-[#008b96] flex items-center justify-center shrink-0">
              <ShieldCheck className="w-6 h-6" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-display font-bold text-slate-900 truncate">
                {userDisplayName || 'Super Administrator'}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 truncate">{userEmail}</p>
              <p className="text-xs font-semibold text-[#008b96] mt-1">
                {isBootstrapAdmin ? 'Primary Super Admin' : 'Authorized Super Admin'}
              </p>
            </div>
          </div>

          <dl className="pt-2 border-t border-slate-100 space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-3 py-1">
              <dt className="text-slate-500">Account Email</dt>
              <dd className="font-mono text-slate-800 truncate max-w-[210px]">{userEmail}</dd>
            </div>
            <div className="flex items-center justify-between gap-3 py-1 border-t border-slate-100">
              <dt className="text-slate-500">Managed Client Venues</dt>
              <dd className="font-mono font-semibold text-slate-900 tabular-nums">
                {accountsCount}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3 py-1 border-t border-slate-100">
              <dt className="text-slate-500">Active Tabletop Units</dt>
              <dd className="font-mono font-semibold text-slate-900 tabular-nums">
                {totalUnits} units
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3 py-1 border-t border-slate-100">
              <dt className="text-slate-500">Ad Network Creatives</dt>
              <dd className="font-mono font-semibold text-slate-900 tabular-nums">
                {networkAdsCount}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3 py-1 border-t border-slate-100">
              <dt className="text-slate-500">Admin ID</dt>
              <dd className="font-mono text-[11px] text-slate-500 truncate max-w-[180px]">
                {userUid}
              </dd>
            </div>
          </dl>
        </section>

        <section className="rounded-[24px] border border-white/90 bg-white p-5 sm:p-6 shadow-[0_6px_24px_rgba(15,23,42,0.05)] space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Workspace & Session
          </h3>

          <div className="divide-y divide-slate-100">
            <div className="py-3 flex items-center justify-between gap-3">
              <span className="text-xs sm:text-sm text-slate-600">Client Portal Editor</span>
              <button
                type="button"
                onClick={onNavigateClientPortal}
                className="min-h-[40px] inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-[#008b96] hover:text-[#00737d] transition-colors whitespace-nowrap"
              >
                <Building2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Open Client Portal</span>
              </button>
            </div>

            <div className="py-3 flex items-center justify-between gap-3">
              <span className="text-xs sm:text-sm text-slate-600">Public Landing Page</span>
              <button
                type="button"
                onClick={onNavigateLanding}
                className="min-h-[40px] inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-[#008b96] hover:text-[#00737d] transition-colors whitespace-nowrap"
              >
                <ArrowLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>View Landing</span>
              </button>
            </div>

            <div className="pt-3 flex items-center justify-between gap-3">
              <span className="text-xs sm:text-sm text-slate-600">Account Session</span>
              <button
                type="button"
                onClick={onSignOut}
                disabled={authBusy}
                className="min-h-[44px] inline-flex items-center gap-1.5 rounded-2xl bg-slate-900 hover:bg-slate-800 px-4 py-2 text-xs font-semibold text-white transition-colors whitespace-nowrap disabled:opacity-60"
              >
                <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                Sign Out
              </button>
            </div>
          </div>
        </section>
      </div>

      {/* Right Column: Authorized Super Admins Management */}
      <section className="lg:col-span-7 rounded-[24px] border border-white/90 bg-white p-5 sm:p-6 shadow-[0_6px_24px_rgba(15,23,42,0.05)] space-y-5">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-2xl bg-[#ecfeff] text-[#008b96] flex items-center justify-center shrink-0">
            <UserPlus className="w-5 h-5" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-base font-display font-bold text-slate-900">
              Authorized Super Admins
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5 leading-relaxed">
              Authorize another Google account to sign in and manage client venue accounts, tabletop games, and the Ad Network.
            </p>
          </div>
        </div>

        <form onSubmit={(e) => void handleSubmitInvite(e)} className="space-y-3">
          {inviteError && (
            <div className="rounded-2xl border border-red-200/90 bg-red-50/90 px-3.5 py-2.5 text-xs text-red-700">
              {inviteError}
            </div>
          )}
          {inviteSuccess && (
            <div className="rounded-2xl border border-emerald-200/90 bg-emerald-50/90 px-3.5 py-2.5 text-xs text-emerald-800">
              {inviteSuccess}
            </div>
          )}

          <div className="flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-[#f8fafc] px-3.5 py-2.5 focus-within:bg-white focus-within:border-[#00a8b5] focus-within:ring-2 focus-within:ring-[#00a8b5]/15 transition-all">
            <Mail className="w-4 h-4 text-[#008b96] shrink-0" aria-hidden="true" />
            <input
              type="email"
              required
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              placeholder="partner@gmail.com"
              className="w-full bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
            />
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="text"
              maxLength={160}
              value={inviteNote}
              onChange={(e) => setInviteNote(e.target.value)}
              placeholder="Role / note (optional)"
              className="flex-1 rounded-2xl border border-slate-200/80 bg-[#f8fafc] px-3.5 py-2.5 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-[#00a8b5] focus:ring-2 focus:ring-[#00a8b5]/15 focus:outline-none"
            />
            <button
              type="submit"
              disabled={savingInvite}
              className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-2xl bg-[#00a8b5] hover:bg-[#0095a1] px-5 py-2.5 text-xs font-semibold text-white shadow-[0_6px_16px_rgba(0,168,181,0.28)] transition-all whitespace-nowrap disabled:opacity-60"
            >
              <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
              {savingInvite ? 'Granting...' : 'Grant Super Admin Access'}
            </button>
          </div>
        </form>

        <div className="rounded-2xl border border-slate-200/80 bg-[#f8fafc] divide-y divide-slate-200/70 overflow-hidden">
          <div className="px-4 py-3.5 flex items-center justify-between gap-3 bg-white">
            <div className="flex items-center gap-2.5 min-w-0">
              <Monitor className="w-4 h-4 text-[#008b96] shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <div className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
                  {BOOTSTRAP_SUPER_ADMIN_EMAIL}
                </div>
                <div className="text-[11px] text-[#008b96] font-medium">
                  Primary Super Admin
                </div>
              </div>
            </div>
          </div>

          {invites.length === 0 ? (
            <div className="px-4 py-4 text-xs text-slate-500">
              No additional Super Admin invites configured yet.
            </div>
          ) : (
            invites.map((inv) => (
              <div
                key={inv.email}
                className="px-4 py-3.5 flex items-center justify-between gap-3 bg-white"
              >
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
                    {inv.email}
                  </div>
                  {inv.note && (
                    <div className="text-[11px] text-slate-500 truncate mt-0.5">
                      {inv.note}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => void onRemoveInvite(inv.email)}
                  className="min-h-[36px] inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50 transition-colors shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  Revoke
                </button>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
};
