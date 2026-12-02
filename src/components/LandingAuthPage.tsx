import React, { useRef, useState } from 'react';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  Lock,
  Mail,
  Monitor,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { AuthPortalIntent, useAuth } from '../contexts/AuthContext';

interface LandingAuthPageProps {
  initialPortal?: AuthPortalIntent;
  initialMode?: 'signin' | 'signup';
  noticeMessage?: string | null;
  pendingPairPin?: string | null;
}

const HERO_IMAGE_PATH = '/src/assets/images/hero_tabletop_venue_1795535646125.jpg';

export const LandingAuthPage: React.FC<LandingAuthPageProps> = ({
  initialPortal = 'client',
  initialMode = 'signin',
  noticeMessage = null,
  pendingPairPin = null,
}) => {
  const {
    authBusy,
    authError,
    clearAuthError,
    signInWithGoogle,
    signInWithEmail,
    signUpWithEmail,
    sendPasswordReset,
  } = useAuth();

  const [portalArea, setPortalArea] = useState<AuthPortalIntent>(initialPortal);
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>(initialMode);
  const [venueName, setVenueName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [heroImageFailed, setHeroImageFailed] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const authCardRef = useRef<HTMLDivElement>(null);

  const switchPortalArea = (nextArea: AuthPortalIntent) => {
    setPortalArea(nextArea);
    if (nextArea === 'admin') {
      setAuthMode('signin');
    }
    setStatusMessage(null);
    clearAuthError();
  };

  const switchAuthMode = (nextMode: 'signin' | 'signup') => {
    setAuthMode(nextMode);
    setStatusMessage(null);
    clearAuthError();
  };

  const focusAuthCard = (targetArea?: AuthPortalIntent) => {
    if (targetArea) {
      switchPortalArea(targetArea);
    }
    authCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const handleGoogleContinue = async () => {
    setStatusMessage(null);
    await signInWithGoogle({
      intent: portalArea,
      pendingVenueName: portalArea === 'client' && authMode === 'signup' ? venueName : undefined,
    });
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMessage(null);

    if (portalArea === 'client' && authMode === 'signup') {
      await signUpWithEmail({
        email,
        password,
        venueName: venueName.trim() || undefined,
      });
      return;
    }

    await signInWithEmail({
      email,
      password,
      intent: portalArea,
    });
  };

  const handleResetPassword = async () => {
    if (!email.trim()) {
      setStatusMessage('Enter your email address above first so we can send a reset link.');
      return;
    }
    setStatusMessage(null);
    try {
      await sendPasswordReset(email);
      setStatusMessage(`Password reset instructions sent to ${email.trim().toLowerCase()}.`);
    } catch {
      // authError displays the specific reason
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#f8fafc] text-slate-900">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200/80 shadow-[0_2px_12px_rgba(15,23,42,0.03)] px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
        <a
          href="/"
          className="inline-flex items-center gap-2.5 text-lg font-display font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          <span className="w-8 h-8 rounded-xl bg-[#00a8b5] text-white flex items-center justify-center shadow-[0_4px_12px_rgba(0,168,181,0.28)]">
            <Monitor className="w-4 h-4" aria-hidden="true" />
          </span>
          Tabletop Studio
        </a>

        <nav
          aria-label="Landing navigation"
          className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600"
        >
          <a
            href="#capabilities"
            className="hover:text-[#008b96] transition-colors whitespace-nowrap shrink-0"
          >
            Capabilities
          </a>
          <a
            href="#workflow"
            className="hover:text-[#008b96] transition-colors whitespace-nowrap shrink-0"
          >
            Portals
          </a>
          <a
            href="/emulator"
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-[#008b96] transition-colors whitespace-nowrap shrink-0"
          >
            Tabletop Setup
          </a>
        </nav>

        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={() => focusAuthCard('client')}
            className="min-h-[40px] rounded-2xl bg-[#00a8b5] hover:bg-[#0095a1] px-4.5 py-2 text-xs font-semibold text-white shadow-[0_6px_16px_rgba(0,168,181,0.28)] transition-all whitespace-nowrap shrink-0"
          >
            Sign In
          </button>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero & Authentication Split */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-10 pb-14 lg:py-14">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
            {/* Left Column: Value Proposition + Editorial Hospitality Photo */}
            <div className="lg:col-span-7 flex flex-col justify-between gap-6">
              <div className="space-y-4">
                <h1
                  className="font-display font-bold tracking-tight text-slate-900 leading-[1.08] max-w-2xl"
                  style={{ fontSize: 'clamp(2.15rem, 3.6vw, 3.25rem)', textWrap: 'balance' }}
                >
                  Tabletop menus, daily specials, and partner ad credits in one venue workspace.
                </h1>
                <p className="text-base text-slate-600 leading-relaxed max-w-xl">
                  Venue owners manage their own menus, scheduled promotions, Google Review QR posters, and tabletop screens. Platform administrators oversee billing, hardware units, and partner ad campaigns from a separate Super Admin console.
                </p>
              </div>

              <div className="relative rounded-[24px] overflow-hidden border border-white/90 bg-slate-900 aspect-video shadow-[0_14px_38px_rgba(15,23,42,0.1)]">
                {!heroImageFailed ? (
                  <img
                    src={HERO_IMAGE_PATH}
                    alt="Tabletop digital display standing beside a brass lamp on a walnut bar table"
                    referrerPolicy="no-referrer"
                    onError={() => setHeroImageFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 text-slate-200 p-8 text-center">
                    <div className="w-12 h-12 rounded-2xl bg-[#00a8b5]/20 border border-[#00a8b5]/40 flex items-center justify-center mb-3">
                      <Building2 className="w-6 h-6 text-[#00d4e4]" aria-hidden="true" />
                    </div>
                    <p className="text-sm font-display font-semibold">Tabletop Studio Venue Display</p>
                    <p className="text-xs text-slate-400 mt-1 max-w-sm">
                      Dedicated client dashboards paired with real-time tabletop display sync.
                    </p>
                  </div>
                )}
              </div>
            </div>

            {/* Right Column: Authenticated Entry Card */}
            <div className="lg:col-span-5 flex flex-col justify-center">
              <div
                ref={authCardRef}
                className="rounded-[28px] border border-white/90 bg-white p-6 sm:p-7 shadow-[0_18px_50px_rgba(15,23,42,0.09)] space-y-5"
              >
                {/* Portal Area Switcher: Client Portal vs Super Admin */}
                <div className="space-y-3.5">
                  <div
                    role="tablist"
                    aria-label="Select portal type"
                    className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-slate-100/90 border border-slate-200/60"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={portalArea === 'client'}
                      onClick={() => switchPortalArea('client')}
                      className={`min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition-all whitespace-nowrap ${
                        portalArea === 'client'
                          ? 'bg-white text-[#008b96] shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <Building2 className="w-3.5 h-3.5" aria-hidden="true" />
                      Client Portal
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={portalArea === 'admin'}
                      onClick={() => switchPortalArea('admin')}
                      className={`min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition-all whitespace-nowrap ${
                        portalArea === 'admin'
                          ? 'bg-white text-[#008b96] shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <ShieldCheck className="w-3.5 h-3.5 text-[#008b96]" aria-hidden="true" />
                      Super Admin
                    </button>
                  </div>

                  <div className="space-y-1">
                    <h2 className="text-xl font-display font-bold tracking-tight text-slate-900">
                      {portalArea === 'admin'
                        ? 'Super Admin Sign In'
                        : authMode === 'signup'
                          ? 'Create your Client Venue Account'
                          : 'Sign in to your Client Dashboard'}
                    </h2>
                    <p className="text-xs text-slate-500 leading-relaxed">
                      {portalArea === 'admin'
                        ? 'Restricted to authorized Tabletop Studio administrators for managing all client venues and network ads.'
                        : authMode === 'signup'
                          ? 'Register your restaurant or bar to launch your private tabletop signage workspace.'
                          : 'Access your venue promotions, digital menu, daily specials, and screen pairing.'}
                    </p>
                  </div>
                </div>

                {portalArea === 'client' && (
                  <div className="flex items-center gap-5 border-b border-slate-100 text-xs font-semibold">
                    <button
                      type="button"
                      onClick={() => switchAuthMode('signin')}
                      className={`pb-2.5 border-b-2 transition-colors whitespace-nowrap ${
                        authMode === 'signin'
                          ? 'border-[#00a8b5] text-[#008b96]'
                          : 'border-transparent text-slate-500 hover:text-slate-900'
                      }`}
                    >
                      Sign In
                    </button>
                    <button
                      type="button"
                      onClick={() => switchAuthMode('signup')}
                      className={`pb-2.5 border-b-2 transition-colors whitespace-nowrap ${
                        authMode === 'signup'
                          ? 'border-[#00a8b5] text-[#008b96]'
                          : 'border-transparent text-slate-500 hover:text-slate-900'
                      }`}
                    >
                      Sign Up (New Client)
                    </button>
                  </div>
                )}

                {(pendingPairPin || noticeMessage || authError || statusMessage) && (
                  <div className="space-y-2">
                    {pendingPairPin && !authError && (
                      <div className="rounded-2xl border border-[#00a8b5]/30 bg-[#ecfeff] px-4 py-3 text-xs text-slate-800 leading-relaxed">
                        Sign in to finish linking tabletop screen PIN{' '}
                        <span className="font-mono font-bold text-[#008b96] tabular-nums">
                          {pendingPairPin}
                        </span>
                        .
                      </div>
                    )}
                    {noticeMessage && !authError && (
                      <div className="rounded-2xl border border-amber-200 bg-amber-50/90 px-4 py-3 text-xs font-medium text-amber-900">
                        {noticeMessage}
                      </div>
                    )}
                    {authError && (
                      <div className="rounded-2xl border border-red-200 bg-red-50/90 px-4 py-3 text-xs font-medium text-red-700 leading-relaxed">
                        {authError}
                      </div>
                    )}
                    {statusMessage && (
                      <div className="rounded-2xl border border-emerald-200 bg-emerald-50/90 px-4 py-3 text-xs font-medium text-emerald-800 leading-relaxed flex items-start gap-2">
                        <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" aria-hidden="true" />
                        <span>{statusMessage}</span>
                      </div>
                    )}
                  </div>
                )}

                {/* Primary Google Sign-In / Sign-Up Action */}
                <button
                  type="button"
                  onClick={() => void handleGoogleContinue()}
                  disabled={authBusy}
                  className="w-full min-h-[46px] inline-flex items-center justify-center gap-2.5 rounded-2xl border border-slate-200/90 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 shadow-[0_2px_10px_rgba(15,23,42,0.05)] hover:bg-slate-50 hover:border-[#00a8b5]/40 transition-all disabled:opacity-60"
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
                  {authBusy
                    ? 'Connecting...'
                    : portalArea === 'admin'
                      ? 'Sign in with Google (Super Admin)'
                      : authMode === 'signup'
                        ? 'Sign up with Google'
                        : 'Continue with Google'}
                </button>

                <div className="relative flex items-center py-0.5">
                  <div className="flex-grow border-t border-slate-100" />
                  <span className="shrink mx-3 text-[11px] font-medium text-slate-400">
                    or use email &amp; password
                  </span>
                  <div className="flex-grow border-t border-slate-100" />
                </div>

                <form onSubmit={handleEmailSubmit} className="space-y-3.5">
                  {portalArea === 'client' && authMode === 'signup' && (
                    <div>
                      <label
                        htmlFor="auth-venue-name"
                        className="block text-[13px] font-medium text-slate-600 mb-1.5"
                      >
                        Venue / Business Name
                      </label>
                      <div className="flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-[#f8fafc] px-3.5 py-2.5 focus-within:border-[#00a8b5] focus-within:bg-white focus-within:ring-2 focus-within:ring-[#00a8b5]/15 transition-all">
                        <Building2 className="w-[18px] h-[18px] text-[#008b96] shrink-0" aria-hidden="true" />
                        <input
                          id="auth-venue-name"
                          type="text"
                          required
                          maxLength={120}
                          value={venueName}
                          onChange={(e) => setVenueName(e.target.value)}
                          placeholder="e.g. Harbor Grill & Tap"
                          className="w-full bg-transparent text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none"
                        />
                      </div>
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="auth-email"
                      className="block text-[13px] font-medium text-slate-600 mb-1.5"
                    >
                      Email Address
                    </label>
                    <div className="flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-[#f8fafc] px-3.5 py-2.5 focus-within:border-[#00a8b5] focus-within:bg-white focus-within:ring-2 focus-within:ring-[#00a8b5]/15 transition-all">
                      <Mail className="w-[18px] h-[18px] text-[#008b96] shrink-0" aria-hidden="true" />
                      <input
                        id="auth-email"
                        type="email"
                        required
                        autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder={
                          portalArea === 'admin' ? 'admin@company.com' : 'owner@yourvenue.com'
                        }
                        className="w-full bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label
                        htmlFor="auth-password"
                        className="block text-[13px] font-medium text-slate-600"
                      >
                        Password
                      </label>
                      {authMode === 'signin' && (
                        <button
                          type="button"
                          onClick={() => void handleResetPassword()}
                          className="text-xs font-medium text-[#008b96] hover:underline"
                        >
                          Forgot password?
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-[#f8fafc] px-3.5 py-2.5 focus-within:border-[#00a8b5] focus-within:bg-white focus-within:ring-2 focus-within:ring-[#00a8b5]/15 transition-all">
                      <Lock className="w-[18px] h-[18px] text-[#008b96] shrink-0" aria-hidden="true" />
                      <input
                        id="auth-password"
                        type="password"
                        required
                        minLength={6}
                        autoComplete={
                          authMode === 'signup' ? 'new-password' : 'current-password'
                        }
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="At least 6 characters"
                        className="w-full bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={authBusy}
                    className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-2xl bg-[#00a8b5] hover:bg-[#0095a1] px-5 py-2.5 text-sm font-semibold text-white shadow-[0_6px_16px_rgba(0,168,181,0.3)] transition-all disabled:opacity-60"
                  >
                    {portalArea === 'client' && authMode === 'signup' ? (
                      <>
                        <UserPlus className="w-4 h-4" aria-hidden="true" />
                        Create Client Account
                      </>
                    ) : (
                      <>
                        <ArrowRight className="w-4 h-4" aria-hidden="true" />
                        {portalArea === 'admin'
                          ? 'Sign In to Super Admin'
                          : 'Sign In to Client Portal'}
                      </>
                    )}
                  </button>
                </form>
              </div>
            </div>
          </div>
        </section>

        {/* Capabilities Overview */}
        <section
          id="capabilities"
          className="border-t border-slate-200/70 bg-white/80 py-14 px-4 sm:px-6 lg:px-8"
        >
          <div className="max-w-7xl mx-auto space-y-8">
            <div className="max-w-2xl space-y-2">
              <h2 className="text-2xl font-display font-bold tracking-tight text-slate-900">
                Two dedicated portals backed by isolated venue records
              </h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                Every restaurant or hospitality group signs into its own private workspace, while platform administrators manage multi-venue billing and partner ad inventory separately.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="rounded-[24px] border border-slate-200/80 bg-white p-6 shadow-[0_6px_24px_rgba(15,23,42,0.05)] space-y-3">
                <div className="w-10 h-10 rounded-2xl bg-[#ecfeff] border border-[#00a8b5]/20 flex items-center justify-center text-xs font-mono font-bold text-[#008b96] tabular-nums">
                  01
                </div>
                <h3 className="text-base font-display font-semibold text-slate-900">
                  Client Venue Dashboard
                </h3>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Upload 9:16 attract slides, organize category menus, configure full-screen daily specials with custom return timers, and generate Google Review QR posters.
                </p>
              </div>

              <div className="rounded-[24px] border border-slate-200/80 bg-white p-6 shadow-[0_6px_24px_rgba(15,23,42,0.05)] space-y-3">
                <div className="w-10 h-10 rounded-2xl bg-[#ecfeff] border border-[#00a8b5]/20 flex items-center justify-center text-xs font-mono font-bold text-[#008b96] tabular-nums">
                  02
                </div>
                <h3 className="text-base font-display font-semibold text-slate-900">
                  Super Admin Control Console
                </h3>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Provision client accounts, inspect venue tables across promotions and specials, assign partner ads, and reconcile monthly per-unit credits.
                </p>
              </div>

              <div className="rounded-[24px] border border-slate-200/80 bg-white p-6 shadow-[0_6px_24px_rgba(15,23,42,0.05)] space-y-3">
                <div className="w-10 h-10 rounded-2xl bg-[#ecfeff] border border-[#00a8b5]/20 flex items-center justify-center text-xs font-mono font-bold text-[#008b96] tabular-nums">
                  03
                </div>
                <h3 className="text-base font-display font-semibold text-slate-900">
                  Real-Time Tabletop Display
                </h3>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Preview live interactions inside the split-screen emulator before pushing updates directly to connected 9:16 and 10-inch tabletop hardware.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Portal Separation Summary */}
        <section
          id="workflow"
          className="border-t border-slate-200/70 bg-[#f8fafc] py-14 px-4 sm:px-6 lg:px-8"
        >
          <div className="max-w-7xl mx-auto grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="rounded-[24px] border border-white/90 bg-white p-6 shadow-[0_6px_24px_rgba(15,23,42,0.05)] space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-[#ecfeff] border border-[#00a8b5]/20 flex items-center justify-center shrink-0">
                    <Building2 className="w-5 h-5 text-[#008b96]" aria-hidden="true" />
                  </div>
                  <h3 className="text-lg font-display font-semibold text-slate-900">
                    Client Portal
                  </h3>
                </div>
                <span className="text-xs font-medium text-slate-500">Venue Owners &amp; Staff</span>
              </div>
              <p className="text-sm text-slate-600 leading-relaxed">
                Sign in with your venue email or Google account to load only your business&apos;s promotions, menu categories, daily specials, paired screens, and ad credit status.
              </p>
              <button
                type="button"
                onClick={() => focusAuthCard('client')}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#008b96] hover:text-[#007480] transition-colors"
              >
                <span>Open Client Sign In</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>

            <div className="rounded-[24px] border border-white/90 bg-white p-6 shadow-[0_6px_24px_rgba(15,23,42,0.05)] space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-[#ecfeff] border border-[#00a8b5]/20 flex items-center justify-center shrink-0">
                    <ShieldCheck className="w-5 h-5 text-[#008b96]" aria-hidden="true" />
                  </div>
                  <h3 className="text-lg font-display font-semibold text-slate-900">
                    Super Admin Portal
                  </h3>
                </div>
                <span className="text-xs font-semibold text-[#008b96]">Authorized Admins Only</span>
              </div>
              <p className="text-sm text-slate-600 leading-relaxed">
                Dedicated administrative area for onboarding hospitality clients, delegating admin invites, auditing client subcollections, and publishing partner network ads.
              </p>
              <button
                type="button"
                onClick={() => focusAuthCard('admin')}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#008b96] hover:text-[#007480] transition-colors"
              >
                <span>Open Admin Sign In</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200/80 bg-white px-4 sm:px-6 lg:px-8 py-6">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500">
          <span className="font-display font-semibold text-slate-900">Tabletop Studio</span>
          <div className="flex items-center gap-5">
            <a href="/admin" className="hover:text-[#008b96] transition-colors">
              Super Admin
            </a>
            <a
              href="/emulator"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-[#008b96] transition-colors"
            >
              Tabletop Setup
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
};
