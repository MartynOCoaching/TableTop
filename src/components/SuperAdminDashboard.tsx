import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Building2,
  Check,
  Database,
  ExternalLink,
  Gamepad2,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Monitor,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  User,
  UserPlus,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import {
  SEED_PORTAL_STATE,
  hasLegacyDefaultCategories,
  migrateLegacyDefaultCategories,
} from '../data/seedData';
import { BOOTSTRAP_SUPER_ADMIN_EMAIL } from '../firebase';
import {
  clientTablesToPortalState,
  fetchClientTablesFromFirestore,
  propagateClientContactEmail,
  slugifyClientId,
  syncClientTablesToFirestore,
} from '../services/clientTablesService';
import {
  deleteNetworkAd,
  isStockNetworkAd,
  migrateNetworkAdCloudMedia,
  networkAdNeedsCloudMigration,
  subscribeAdminNetworkAds,
  syncNetworkAdsToServer,
} from '../services/networkAdsService';
import {
  ensureClientPublicDisplayKey,
  publishClientToKiosks,
  syncKioskNetworkAdsSnapshot,
  syncPublicKioskDisplayToFirestore,
} from '../services/kioskService';
import {
  addAdminInvite,
  ClientAccountInput,
  computeClientBilling,
  createClientAccount,
  deleteClientAccount,
  removeAdminInvite,
  subscribeAdminInvites,
  subscribeClientAccounts,
  updateClientAccount,
} from '../services/superAdminService';
import {
  AdminInvite,
  AdminNetworkAd,
  ClientAccount,
  ClientAccountStatus,
  ClientPortalTablesBundle,
  PortalState,
} from '../types';
import { fetchPublishedState, publishPortalState } from '../utils/publishSync';
import { hasSavedPortalState, loadPortalState, savePortalState } from '../utils/storage';
import { ClientTablesModal } from './ClientTablesModal';
import { LandingAuthPage } from './LandingAuthPage';
import { SuperAdminAdNetworkPanel } from './SuperAdminAdNetworkPanel';
import { SuperAdminGamesPanel } from './SuperAdminGamesPanel';
import { SuperAdminProfilePanel } from './SuperAdminProfilePanel';

interface SuperAdminDashboardProps {
  onNavigateLanding: () => void;
  onNavigateClientPortal: () => void;
  onOpenClientInPortal?: (portalState: PortalState, clientId: string) => void;
}

const DEFAULT_FEE_PER_UNIT = 15;
const DEFAULT_CREDIT_PER_UNIT = 1;

const EMPTY_CLIENT_FORM: ClientAccountInput & { syncFeeFromUnits: boolean } = {
  businessName: '',
  contactEmail: '',
  status: 'active',
  activeUnits: 12,
  monthlySubscriptionFee: 12 * DEFAULT_FEE_PER_UNIT,
  adProgramOptedIn: true,
  creditPerUnitMonthly: DEFAULT_CREDIT_PER_UNIT,
  syncFeeFromUnits: true,
};

const STATUS_LABELS: Record<ClientAccountStatus, { label: string; colorClass: string }> = {
  active: { label: 'Active', colorClass: 'text-emerald-700' },
  onboarding: { label: 'Onboarding', colorClass: 'text-[#008b96]' },
  paused: { label: 'Paused', colorClass: 'text-slate-400' },
};

function normalizeVenueKey(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/^the\s+/, '')
    .replace(/[^a-z0-9]+/g, '');
}

export const SuperAdminDashboard: React.FC<SuperAdminDashboardProps> = ({
  onNavigateLanding,
  onNavigateClientPortal,
  onOpenClientInPortal,
}) => {
  const {
    user,
    authReady,
    isSuperAdmin,
    isBootstrapAdmin,
    authBusy,
    signOut,
  } = useAuth();

  const [adminView, setAdminView] = useState<'dashboard' | 'games' | 'ad-network' | 'profile'>('dashboard');
  const [accounts, setAccounts] = useState<ClientAccount[]>([]);
  const [invites, setInvites] = useState<AdminInvite[]>([]);
  const [networkAds, setNetworkAds] = useState<AdminNetworkAd[]>([]);
  const [loadingNetworkAds, setLoadingNetworkAds] = useState(true);
  const [loadingAccounts, setLoadingAccounts] = useState(true);
  const [dataError, setDataError] = useState<string | null>(null);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [syncingPortalVenue, setSyncingPortalVenue] = useState(false);
  const attemptedAdMigrationsRef = React.useRef<Set<string>>(new Set());

  const [portalSnapshot, setPortalSnapshot] = useState<PortalState>(() => loadPortalState());
  const [publishedSnapshot, setPublishedSnapshot] = useState<PortalState | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ClientAccountStatus>('all');

  const [clientModalOpen, setClientModalOpen] = useState(false);
  const [editingClientId, setEditingClientId] = useState<string | null>(null);
  const [formState, setFormState] = useState(EMPTY_CLIENT_FORM);
  const [savingClient, setSavingClient] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [selectedClient, setSelectedClient] = useState<ClientAccount | null>(null);
  const [tablesModalOpen, setTablesModalOpen] = useState(false);
  const [tablesLoading, setTablesLoading] = useState(false);
  const [tablesError, setTablesError] = useState<string | null>(null);
  const [tablesBundle, setTablesBundle] = useState<ClientPortalTablesBundle | null>(null);
  const [tablesClientName, setTablesClientName] = useState<string>('');

  useEffect(() => {
    let active = true;
    const local = loadPortalState();
    setPortalSnapshot(local);

    void fetchPublishedState().then((published) => {
      if (!active || !published?.state) return;
      setPublishedSnapshot(published.state);
      const localIsSeed =
        local.venue.name === SEED_PORTAL_STATE.venue.name &&
        local.promotions.length === SEED_PORTAL_STATE.promotions.length;
      const publishedIsCustom = published.state.venue.name !== SEED_PORTAL_STATE.venue.name;
      if (localIsSeed && publishedIsCustom) {
        setPortalSnapshot(published.state);
      }
    });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!authReady || !user || !isSuperAdmin) {
      setAccounts([]);
      setInvites([]);
      setNetworkAds([]);
      setLoadingAccounts(false);
      setLoadingNetworkAds(false);
      return;
    }

    setLoadingAccounts(true);
    setLoadingNetworkAds(true);
    setDataError(null);

    const unsubAccounts = subscribeClientAccounts(
      user.uid,
      isBootstrapAdmin,
      (rows) => {
        setAccounts(rows);
        setLoadingAccounts(false);
      },
      (err) => {
        setDataError(err.message);
        setLoadingAccounts(false);
      }
    );

    const unsubInvites = subscribeAdminInvites(
      user.uid,
      isBootstrapAdmin,
      (rows) => {
        setInvites(rows);
      },
      (err) => {
        setDataError(err.message);
      }
    );

    const unsubNetworkAds = subscribeAdminNetworkAds(
      user.uid,
      isBootstrapAdmin,
      (rows) => {
        const stockRows = rows.filter((ad) => isStockNetworkAd(ad));
        if (stockRows.length > 0) {
          stockRows.forEach((ad) => {
            void deleteNetworkAd(ad.id).catch(() => null);
          });
        }
        const uploadedRows = rows.filter((ad) => !isStockNetworkAd(ad));
        setNetworkAds(uploadedRows);
        setLoadingNetworkAds(false);
        void syncNetworkAdsToServer(uploadedRows);
        void syncKioskNetworkAdsSnapshot(user.uid, uploadedRows);

        uploadedRows.forEach((ad) => {
          if (
            networkAdNeedsCloudMigration(ad) &&
            !attemptedAdMigrationsRef.current.has(ad.id)
          ) {
            attemptedAdMigrationsRef.current.add(ad.id);
            void migrateNetworkAdCloudMedia(ad);
          }
        });
      },
      (err) => {
        setDataError(err.message);
        setLoadingNetworkAds(false);
      }
    );

    return () => {
      unsubAccounts();
      unsubInvites();
      unsubNetworkAds();
    };
  }, [authReady, user, isSuperAdmin, isBootstrapAdmin]);

  const filteredAccounts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return accounts.filter((acc) => {
      const matchesStatus = statusFilter === 'all' || acc.status === statusFilter;
      const matchesQuery =
        !q ||
        acc.businessName.toLowerCase().includes(q) ||
        acc.contactEmail.toLowerCase().includes(q);
      return matchesStatus && matchesQuery;
    });
  }, [accounts, searchQuery, statusFilter]);

  const totals = useMemo(() => {
    return accounts.reduce(
      (acc, client) => {
        acc.totalClients += 1;
        if (client.status === 'active') acc.activeClients += 1;
        acc.totalUnits += client.activeUnits || 0;
        acc.totalSubscription += client.monthlySubscriptionFee || 0;
        acc.totalCredit += client.monthlyCredit || 0;
        acc.totalBill += client.totalMonthlyBill || 0;
        return acc;
      },
      {
        totalClients: 0,
        activeClients: 0,
        totalUnits: 0,
        totalSubscription: 0,
        totalCredit: 0,
        totalBill: 0,
      }
    );
  }, [accounts]);

  const openCreateModal = () => {
    setEditingClientId(null);
    setFormState(EMPTY_CLIENT_FORM);
    setFormError(null);
    setClientModalOpen(true);
  };

  const openEditModal = (client: ClientAccount) => {
    setEditingClientId(client.id);
    setFormState({
      businessName: client.businessName,
      contactEmail: client.contactEmail,
      status: client.status,
      activeUnits: client.activeUnits,
      monthlySubscriptionFee: client.monthlySubscriptionFee,
      adProgramOptedIn: client.adProgramOptedIn,
      creditPerUnitMonthly: client.creditPerUnitMonthly ?? DEFAULT_CREDIT_PER_UNIT,
      syncFeeFromUnits:
        Math.abs(client.monthlySubscriptionFee - client.activeUnits * DEFAULT_FEE_PER_UNIT) < 0.01,
    });
    setFormError(null);
    setClientModalOpen(true);
  };

  const handleSaveClient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setFormError(null);
    setSavingClient(true);

    try {
      const payload: ClientAccountInput = {
        businessName: formState.businessName,
        contactEmail: formState.contactEmail,
        status: formState.status,
        activeUnits: formState.activeUnits,
        monthlySubscriptionFee: formState.monthlySubscriptionFee,
        adProgramOptedIn: formState.adProgramOptedIn,
        creditPerUnitMonthly: formState.creditPerUnitMonthly,
      };

      if (editingClientId) {
        await updateClientAccount(editingClientId, payload);
        await propagateClientContactEmail({
          clientId: editingClientId,
          contactEmail: payload.contactEmail,
          uid: user.uid,
          isBootstrapAdmin,
        });
      } else {
        await createClientAccount(user.uid, payload);
      }
      setClientModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save client account.');
    } finally {
      setSavingClient(false);
    }
  };

  const handleSetClientAdParticipation = async (
    client: ClientAccount,
    nextOptedIn: boolean
  ) => {
    setDataError(null);
    try {
      await updateClientAccount(client.id, {
        businessName: client.businessName,
        contactEmail: client.contactEmail,
        status: client.status,
        activeUnits: client.activeUnits,
        monthlySubscriptionFee: client.monthlySubscriptionFee,
        adProgramOptedIn: nextOptedIn,
        creditPerUnitMonthly: client.creditPerUnitMonthly || DEFAULT_CREDIT_PER_UNIT,
      });

      const clientKey = normalizeVenueKey(client.businessName);
      const latestLocal = loadPortalState();
      if (
        latestLocal.venue.clientId === client.id ||
        normalizeVenueKey(latestLocal.venue.name) === clientKey
      ) {
        const updatedLocal: PortalState = {
          ...latestLocal,
          venue: {
            ...latestLocal.venue,
            clientId: client.id,
          },
          adMonetization: {
            ...latestLocal.adMonetization,
            optedIn: nextOptedIn,
          },
        };
        savePortalState(updatedLocal);
        setPortalSnapshot(updatedLocal);
      }

      if (
        publishedSnapshot &&
        (publishedSnapshot.venue.clientId === client.id ||
          normalizeVenueKey(publishedSnapshot.venue.name) === clientKey)
      ) {
        const updatedPublished: PortalState = {
          ...publishedSnapshot,
          venue: {
            ...publishedSnapshot.venue,
            clientId: client.id,
          },
          adMonetization: {
            ...publishedSnapshot.adMonetization,
            optedIn: nextOptedIn,
          },
        };
        const res = await publishPortalState(updatedPublished);
        setPublishedSnapshot(res.resolvedState);
      }

      if (user) {
        try {
          const bundle = await fetchClientTablesFromFirestore({
            clientId: client.id,
            uid: user.uid,
            userEmail: user.email ?? '',
            isBootstrapAdmin,
          });
          const displayKey = await ensureClientPublicDisplayKey(
            client.id,
            bundle.account.publicDisplayKey ?? client.publicDisplayKey
          );
          const nextPortal = clientTablesToPortalState(bundle);
          nextPortal.adMonetization.optedIn = nextOptedIn;
          await syncPublicKioskDisplayToFirestore({
            uid: user.uid,
            clientId: client.id,
            displayKey,
            portalState: nextPortal,
          });
          await publishClientToKiosks({
            clientId: client.id,
            displayKey,
            state: nextPortal,
            devices: nextPortal.devices,
          });
        } catch {
          // Non-blocking kiosk push fallback
        }
      }
    } catch (err) {
      setDataError(err instanceof Error ? err.message : 'Failed to update client ad credit.');
    }
  };

  const handleQuickToggleAdCredit = async (client: ClientAccount) => {
    await handleSetClientAdParticipation(client, !client.adProgramOptedIn);
  };

  const handleDeleteClient = async (clientId: string) => {
    setDataError(null);
    try {
      await deleteClientAccount(clientId);
      setConfirmDeleteId(null);
    } catch (err) {
      setDataError(err instanceof Error ? err.message : 'Failed to delete client account.');
    }
  };

  const handleAddInvite = async (email: string, note: string) => {
    if (!user) return;
    await addAdminInvite(user.uid, email, note);
  };

  const portalVenueSlug = slugifyClientId(portalSnapshot.venue.name);
  const matchingPortalAccount = useMemo(() => {
    const targetKey = normalizeVenueKey(portalSnapshot.venue.name);
    return accounts.find(
      (acc) =>
        acc.id === portalVenueSlug || normalizeVenueKey(acc.businessName) === targetKey
    );
  }, [accounts, portalVenueSlug, portalSnapshot.venue.name]);

  const findMatchingPortalStateForClient = (client: ClientAccount): PortalState | null => {
    const clientKey = normalizeVenueKey(client.businessName);
    const matchesClient = (state: PortalState | null | undefined): state is PortalState => {
      if (!state) return false;
      return (
        state.venue.clientId === client.id ||
        normalizeVenueKey(state.venue.name) === clientKey
      );
    };

    if (hasSavedPortalState(client.id)) {
      const scopedLocal = loadPortalState(client.id);
      if (matchesClient(scopedLocal)) {
        return scopedLocal;
      }
    }

    const latestLocal = loadPortalState();
    if (matchesClient(latestLocal)) {
      return latestLocal;
    }
    if (matchesClient(portalSnapshot)) {
      return portalSnapshot;
    }
    if (matchesClient(publishedSnapshot)) {
      return publishedSnapshot;
    }
    return null;
  };

  const handleSyncPortalVenueToBackend = async (
    targetClientId?: string,
    overridePortalState?: PortalState,
    preserveExistingBilling = false
  ) => {
    if (!user) return;
    setDataError(null);
    setSyncNotice(null);
    setSyncingPortalVenue(true);
    try {
      const latestPortal = loadPortalState();
      const effectivePortal =
        overridePortalState ||
        (latestPortal.venue.name === SEED_PORTAL_STATE.venue.name &&
        portalSnapshot.venue.name !== SEED_PORTAL_STATE.venue.name
          ? portalSnapshot
          : latestPortal);

      const resolvedTargetId =
        targetClientId || matchingPortalAccount?.id || portalVenueSlug;
      const targetAccount = accounts.find((a) => a.id === resolvedTargetId);

      const result = await syncClientTablesToFirestore({
        uid: user.uid,
        userEmail: user.email ?? '',
        isAdmin: true,
        isBootstrapAdmin,
        clientId: resolvedTargetId,
        contactEmail: targetAccount?.contactEmail ?? matchingPortalAccount?.contactEmail ?? user.email ?? '',
        status: targetAccount?.status ?? matchingPortalAccount?.status ?? 'active',
        portalState: effectivePortal,
        preserveExistingBilling,
      });

      savePortalState(result.resolvedPortalState);
      savePortalState(result.resolvedPortalState, result.clientId);
      setPortalSnapshot(result.resolvedPortalState);
      setSyncNotice(
        `Synced "${result.resolvedPortalState.venue.name}" to Firestore: ${result.counts.promotions} promos, ${result.counts.mediaAssets} media assets, ${result.counts.menuItems} menu items, ${result.counts.specials} specials.`
      );

      if (tablesModalOpen && selectedClient?.id === result.clientId) {
        const refreshedBundle = await fetchClientTablesFromFirestore({
          clientId: result.clientId,
          uid: user.uid,
          userEmail: user.email ?? '',
          isBootstrapAdmin,
        });
        setTablesBundle(refreshedBundle);
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to sync venue tables to Firestore.';
      setDataError(msg);
      if (tablesModalOpen) {
        setTablesError(msg);
      }
    } finally {
      setSyncingPortalVenue(false);
    }
  };

  const handleOpenTablesModal = async (client: ClientAccount) => {
    if (!user) return;
    setSelectedClient(client);
    setTablesClientName(client.businessName);
    setTablesBundle(null);
    setTablesError(null);
    setTablesLoading(true);
    setTablesModalOpen(true);

    try {
      let bundle = await fetchClientTablesFromFirestore({
        clientId: client.id,
        uid: user.uid,
        userEmail: user.email ?? '',
        isBootstrapAdmin,
      });

      const isBundleEmpty =
        bundle.promotions.length === 0 &&
        bundle.mediaAssets.length === 0 &&
        bundle.menuItems.length === 0 &&
        bundle.specials.length === 0;

      const matchingPortal = findMatchingPortalStateForClient(client);
      const portalHasContent =
        matchingPortal &&
        (matchingPortal.promotions.length > 0 ||
          matchingPortal.menuItems.length > 0 ||
          matchingPortal.specials.length > 0);

      const bundleHasLegacyCategories = hasLegacyDefaultCategories(
        bundle.categories.map((c) => ({ id: c.id, name: c.name })),
        bundle.menuItems.map((m) => ({
          id: m.id,
          categoryId: m.categoryId,
          categoryIds: m.categoryIds,
          name: m.name,
          description: m.description,
          price: m.price,
          dietaryNotes: m.dietaryNotes,
          available: m.available,
          featured: m.featured,
        }))
      );

      if (isBundleEmpty && matchingPortal && portalHasContent) {
        const syncResult = await syncClientTablesToFirestore({
          uid: user.uid,
          userEmail: user.email ?? '',
          isAdmin: true,
          isBootstrapAdmin,
          clientId: client.id,
          contactEmail: client.contactEmail,
          status: client.status,
          portalState: migrateLegacyDefaultCategories(matchingPortal),
          preserveExistingBilling: true,
        });
        savePortalState(syncResult.resolvedPortalState);
        savePortalState(syncResult.resolvedPortalState, client.id);
        setPortalSnapshot(syncResult.resolvedPortalState);
        bundle = await fetchClientTablesFromFirestore({
          clientId: client.id,
          uid: user.uid,
          userEmail: user.email ?? '',
          isBootstrapAdmin,
        });
      } else if (bundleHasLegacyCategories) {
        const migratedPortal = migrateLegacyDefaultCategories(
          clientTablesToPortalState(bundle)
        );
        const syncResult = await syncClientTablesToFirestore({
          uid: user.uid,
          userEmail: user.email ?? '',
          isAdmin: true,
          isBootstrapAdmin,
          clientId: client.id,
          contactEmail: client.contactEmail,
          status: client.status,
          portalState: migratedPortal,
          preserveExistingBilling: true,
        });
        savePortalState(syncResult.resolvedPortalState, client.id);
        bundle = await fetchClientTablesFromFirestore({
          clientId: client.id,
          uid: user.uid,
          userEmail: user.email ?? '',
          isBootstrapAdmin,
        });
      }

      setTablesBundle(bundle);
    } catch (err) {
      setTablesError(
        err instanceof Error ? err.message : 'Unable to load client backend tables.'
      );
    } finally {
      setTablesLoading(false);
    }
  };

  const handleLoadBundleIntoPortal = (bundle: ClientPortalTablesBundle) => {
    const rawPortalState = clientTablesToPortalState(bundle);
    const nextPortalState: PortalState = {
      ...rawPortalState,
      venue: {
        ...rawPortalState.venue,
        clientId: bundle.account.id,
      },
    };
    savePortalState(nextPortalState, bundle.account.id);
    setTablesModalOpen(false);
    if (onOpenClientInPortal) {
      onOpenClientInPortal(nextPortalState, bundle.account.id);
    } else {
      onNavigateClientPortal();
    }
  };

  const liveModalBilling = computeClientBilling(formState);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#f8fafc] flex items-center justify-center p-6">
        <div className="rounded-[24px] border border-white/90 bg-white px-6 py-5 shadow-[0_10px_30px_rgba(15,23,42,0.06)] flex items-center gap-3 text-sm font-medium text-slate-600">
          <span className="w-8 h-8 rounded-xl bg-[#00a8b5] text-white flex items-center justify-center shadow-[0_4px_12px_rgba(0,168,181,0.28)]">
            <Monitor className="w-4 h-4" aria-hidden="true" />
          </span>
          Checking Super Admin session...
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <LandingAuthPage
        initialPortal="admin"
        noticeMessage="Sign in with an authorized Super Admin account to access the admin console."
      />
    );
  }

  if (!isSuperAdmin) {
    return (
      <div className="min-h-screen bg-[#f8fafc] flex flex-col">
        <header className="bg-white/95 backdrop-blur-md border-b border-slate-200/80 px-4 sm:px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onNavigateLanding}
              className="flex items-center gap-2.5 text-left"
            >
              <span className="w-8 h-8 rounded-xl bg-[#00a8b5] text-white flex items-center justify-center shadow-[0_4px_12px_rgba(0,168,181,0.28)]">
                <Monitor className="w-4 h-4" aria-hidden="true" />
              </span>
              <span className="text-lg font-display font-bold tracking-tight text-slate-900">
                Tabletop Studio
              </span>
            </button>
            <span className="text-xs font-semibold text-[#008b96]">Super Admin</span>
          </div>
          <button
            type="button"
            onClick={() => void signOut()}
            disabled={authBusy}
            className="inline-flex items-center gap-1.5 rounded-2xl border border-slate-200/90 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 shadow-2xs transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            Sign Out
          </button>
        </header>

        <main className="flex-1 flex items-center justify-center p-6">
          <div className="w-full max-w-md rounded-[28px] border border-white/90 bg-white p-7 sm:p-8 shadow-[0_14px_40px_rgba(15,23,42,0.08)] space-y-4">
            <div className="inline-flex items-center gap-2 rounded-xl bg-[#ecfeff] px-3 py-1.5 text-xs font-semibold text-[#008b96]">
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              Restricted Area
            </div>
            <h1 className="text-xl font-display font-bold text-slate-900">
              Super Admin Access Required
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              Signed in as <span className="font-semibold text-slate-900">{user.email}</span>. This account is registered for the Client Portal and is not authorized for the Super Admin console.
            </p>
            <p className="text-xs text-slate-500 leading-relaxed">
              Ask an existing Super Admin ({BOOTSTRAP_SUPER_ADMIN_EMAIL}) to invite your email under Super Admin Access, or switch to your Client Dashboard.
            </p>
            <div className="flex flex-wrap items-center gap-2.5 pt-2">
              <button
                type="button"
                onClick={onNavigateClientPortal}
                className="inline-flex items-center gap-1.5 rounded-2xl bg-[#00a8b5] hover:bg-[#0095a1] px-4 py-2.5 text-xs font-semibold text-white shadow-[0_6px_16px_rgba(0,168,181,0.28)] transition-all"
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                Open My Client Dashboard
              </button>
              <button
                type="button"
                onClick={() => void signOut()}
                disabled={authBusy}
                className="inline-flex items-center gap-1.5 rounded-2xl border border-slate-200/90 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                Switch Account
              </button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f8fafc] text-slate-900 flex flex-col">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200/80 px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-8 h-8 rounded-xl bg-[#00a8b5] text-white flex items-center justify-center shrink-0 shadow-[0_4px_12px_rgba(0,168,181,0.28)]">
            <Monitor className="w-4 h-4" aria-hidden="true" />
          </span>
          <span className="text-lg font-display font-bold tracking-tight text-slate-900 whitespace-nowrap">
            Tabletop Studio
          </span>
          <span className="hidden xs:inline text-xs font-semibold text-[#008b96] whitespace-nowrap">
            Super Admin Console
          </span>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setAdminView('profile')}
            className="inline-flex items-center gap-1.5 rounded-2xl border border-slate-200/90 bg-white px-3.5 py-2 text-xs font-semibold text-[#008b96] hover:bg-[#ecfeff] shadow-[0_2px_10px_rgba(15,23,42,0.04)] transition-colors whitespace-nowrap shrink-0"
          >
            <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Super Admin Access</span>
            <span className="sm:hidden">Admins</span>
          </button>

          <button
            type="button"
            onClick={() => {
              void signOut().then(() => onNavigateLanding());
            }}
            title={`Signed in as ${user.email}`}
            className="inline-flex items-center gap-1.5 rounded-2xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            Sign Out
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-7 pb-28 sm:pb-32 space-y-6">
        {/* Account Identity Line & Contextual Section Header */}
        <section className="rounded-[24px] border border-white/90 bg-white p-5 sm:p-6 shadow-[0_6px_24px_rgba(15,23,42,0.05)]">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h1 className="text-xl sm:text-2xl font-display font-bold text-slate-900">
                {adminView === 'dashboard'
                  ? 'Client Accounts & Billing'
                  : adminView === 'games'
                    ? 'Tabletop Games'
                    : adminView === 'ad-network'
                      ? 'Super Admin Ad Network'
                      : 'Super Admin Profile'}
              </h1>
              <p className="text-sm text-slate-500 mt-1">
                {adminView === 'dashboard'
                  ? 'Overview of all client venues you have provisioned, active tabletop units, subscription fees, and monthly ad spend credits.'
                  : adminView === 'games'
                    ? 'Manage games available on client tabletop screens and test 2-player on-device play.'
                    : adminView === 'ad-network'
                      ? 'Upload 9:16 sponsored creatives, link campaigns to specific or all client accounts, and control client Ad Network enrollment.'
                      : 'Manage your Super Admin identity, authorize team administrators, and switch between admin and client workspaces.'}
              </p>
            </div>
            <div className="text-xs text-slate-500 pt-0.5">
              <span>Signed in as </span>
              <span className="font-semibold text-slate-800">{user.email}</span>
            </div>
          </div>
        </section>

        {dataError && (
          <div className="rounded-2xl border border-red-200/90 bg-red-50/90 px-4 py-3 text-xs text-red-700 shadow-xs">
            {dataError}
          </div>
        )}

        {syncNotice && (
          <div className="rounded-2xl border border-emerald-200/90 bg-emerald-50/90 px-4 py-3 text-xs text-emerald-800 flex items-center justify-between gap-3 shadow-xs">
            <span>{syncNotice}</span>
            <button
              type="button"
              onClick={() => setSyncNotice(null)}
              className="text-emerald-700 hover:text-emerald-900 shrink-0"
              aria-label="Dismiss sync notification"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {adminView === 'ad-network' ? (
          <SuperAdminAdNetworkPanel
            uid={user.uid}
            ads={networkAds}
            loading={loadingNetworkAds}
            clients={accounts}
            onToggleClientJoin={handleSetClientAdParticipation}
          />
        ) : adminView === 'games' ? (
          <SuperAdminGamesPanel
            uid={user.uid}
            clients={accounts}
            isBootstrapAdmin={isBootstrapAdmin}
          />
        ) : adminView === 'profile' ? (
          <SuperAdminProfilePanel
            userEmail={user.email ?? ''}
            userDisplayName={user.displayName}
            userUid={user.uid}
            isBootstrapAdmin={isBootstrapAdmin}
            invites={invites}
            accountsCount={accounts.length}
            totalUnits={totals.totalUnits}
            networkAdsCount={networkAds.length}
            authBusy={authBusy}
            onAddInvite={handleAddInvite}
            onRemoveInvite={(email) => removeAdminInvite(email)}
            onNavigateClientPortal={onNavigateClientPortal}
            onNavigateLanding={onNavigateLanding}
            onSignOut={() => {
              void signOut().then(() => onNavigateLanding());
            }}
          />
        ) : (
          <>

        {!loadingAccounts && !matchingPortalAccount && (
          <div className="rounded-[22px] border border-[#00a8b5]/25 bg-[#ecfeff]/80 px-5 py-4 flex flex-wrap items-center justify-between gap-3 shadow-xs">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-900">
                Current Portal Venue Ready to Save: {portalSnapshot.venue.name}
              </p>
              <p className="text-xs text-slate-600 mt-0.5 tabular-nums">
                {portalSnapshot.promotions.length} promotions · {portalSnapshot.categories.length}{' '}
                menu categories · {portalSnapshot.menuItems.length} menu items ·{' '}
                {portalSnapshot.specials.length} daily specials ·{' '}
                {portalSnapshot.adMonetization.optedIn ? 'Ad Network Opted In' : 'Ad Network Opted Out'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleSyncPortalVenueToBackend()}
              disabled={syncingPortalVenue}
              className="inline-flex items-center gap-1.5 rounded-2xl bg-[#00a8b5] hover:bg-[#0095a1] px-4 py-2 text-xs font-semibold text-white shadow-[0_6px_16px_rgba(0,168,181,0.28)] transition-all whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              <Database className="w-3.5 h-3.5" aria-hidden="true" />
              {syncingPortalVenue
                ? 'Saving Tables...'
                : `Import ${portalSnapshot.venue.name} Tables`}
            </button>
          </div>
        )}

        {/* Quantitative Summary Ledger */}
        <section
          aria-label="Portfolio Billing Summary"
          className="rounded-[24px] border border-white/90 bg-white shadow-[0_6px_24px_rgba(15,23,42,0.05)] grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-slate-100 overflow-hidden"
        >
          <div className="p-5">
            <span className="text-xs font-medium text-slate-500">Client Accounts</span>
            <div className="mt-1.5 text-2xl font-display font-bold text-slate-900 tabular-nums">
              {totals.totalClients}
            </div>
            <p className="text-xs text-slate-400 mt-1 tabular-nums">
              {totals.activeClients} active venues
            </p>
          </div>

          <div className="p-5">
            <span className="text-xs font-medium text-slate-500">Active Tabletop Units</span>
            <div className="mt-1.5 text-2xl font-display font-bold text-slate-900 tabular-nums">
              {totals.totalUnits} units
            </div>
            <p className="text-xs text-slate-400 mt-1">Across all client tables</p>
          </div>

          <div className="p-5">
            <span className="text-xs font-medium text-slate-500">Monthly Subscription Fees</span>
            <div className="mt-1.5 text-2xl font-display font-bold text-slate-900 tabular-nums">
              ${totals.totalSubscription.toFixed(2)}
            </div>
            <p className="text-xs text-slate-400 mt-1">Gross monthly fees</p>
          </div>

          <div className="p-5">
            <span className="text-xs font-medium text-slate-500">Monthly Ad Spend Credits</span>
            <div className="mt-1.5 text-2xl font-display font-bold text-emerald-700 tabular-nums">
              −${totals.totalCredit.toFixed(2)}
            </div>
            <p className="text-xs text-slate-400 mt-1">Partner ad spend offset</p>
          </div>

          <div className="p-5 col-span-2 sm:col-span-1">
            <span className="text-xs font-medium text-slate-500">Total Monthly Billing</span>
            <div className="mt-1.5 text-2xl font-display font-bold text-slate-900 tabular-nums">
              ${totals.totalBill.toFixed(2)}
            </div>
            <p className="text-xs text-slate-400 mt-1">Net monthly bill</p>
          </div>
        </section>

        {/* Controls Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 flex-1">
            <div className="relative flex-1 min-w-[220px] max-w-sm">
              <Search
                className="w-4 h-4 text-[#008b96] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search business name or email..."
                className="w-full rounded-2xl border border-slate-200/80 bg-white pl-10 pr-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 shadow-[0_2px_10px_rgba(15,23,42,0.03)] focus:border-[#00a8b5] focus:ring-2 focus:ring-[#00a8b5]/15 focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-1 p-1 rounded-2xl bg-white border border-slate-200/80 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
              {(['all', 'active', 'onboarding', 'paused'] as const).map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => setStatusFilter(status)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-xl transition-all capitalize whitespace-nowrap ${
                    statusFilter === status
                      ? 'bg-[#00a8b5] text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {status}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => void handleSyncPortalVenueToBackend()}
              disabled={syncingPortalVenue}
              className="inline-flex items-center justify-center gap-1.5 rounded-2xl border border-slate-200/90 bg-white px-4 py-2.5 text-xs font-semibold text-[#008b96] hover:bg-[#ecfeff] shadow-[0_2px_10px_rgba(15,23,42,0.04)] transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${syncingPortalVenue ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              {syncingPortalVenue
                ? 'Syncing Venue...'
                : `Sync "${portalSnapshot.venue.name}"`}
            </button>

            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center justify-center gap-1.5 rounded-2xl bg-[#00a8b5] hover:bg-[#0095a1] px-4 py-2.5 text-xs font-semibold text-white shadow-[0_6px_16px_rgba(0,168,181,0.28)] transition-all whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              New Client Account
            </button>
          </div>
        </div>

        {/* Client Account Widgets */}
        {loadingAccounts ? (
          <div className="rounded-[24px] border border-white/90 bg-white px-6 py-14 text-center text-sm text-slate-500 shadow-[0_6px_24px_rgba(15,23,42,0.05)]">
            Loading client accounts...
          </div>
        ) : filteredAccounts.length === 0 ? (
          <div className="rounded-[24px] border border-white/90 bg-white px-6 py-14 text-center space-y-3 shadow-[0_6px_24px_rgba(15,23,42,0.05)]">
            <div className="w-12 h-12 rounded-2xl bg-[#ecfeff] text-[#008b96] flex items-center justify-center mx-auto">
              <Building2 className="w-6 h-6" aria-hidden="true" />
            </div>
            <div>
              <p className="text-sm font-display font-bold text-slate-900">
                {accounts.length === 0
                  ? 'No client accounts created yet'
                  : 'No client accounts match your filter'}
              </p>
              <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                {accounts.length === 0
                  ? 'Create your first client venue account to track active tabletop units, monthly subscription fees, ad spend credits, and total monthly billing.'
                  : 'Try clearing your search query or switching the status filter.'}
              </p>
            </div>
            {accounts.length === 0 && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={openCreateModal}
                  className="inline-flex items-center gap-1.5 rounded-2xl bg-[#00a8b5] hover:bg-[#0095a1] px-4 py-2.5 text-xs font-semibold text-white shadow-[0_6px_16px_rgba(0,168,181,0.28)]"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  Create First Client Account
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 sm:gap-5">
            {filteredAccounts.map((client) => {
              const statusMeta = STATUS_LABELS[client.status] ?? STATUS_LABELS.active;
              const isDeleting = confirmDeleteId === client.id;
              const isSelected = selectedClient?.id === client.id && tablesModalOpen;

              return (
                <article
                  key={client.id}
                  onClick={() => void handleOpenTablesModal(client)}
                  className={`rounded-[24px] border bg-white flex flex-col justify-between overflow-hidden cursor-pointer transition-all shadow-[0_6px_24px_rgba(15,23,42,0.05)] hover:border-[#00a8b5]/60 hover:shadow-[0_12px_30px_rgba(15,23,42,0.08)] ${
                    isSelected
                      ? 'border-[#00a8b5] ring-2 ring-[#00a8b5]/20'
                      : 'border-white/90'
                  }`}
                >
                  {/* Card Header: Business Name & Status */}
                  <div className="px-5 py-4 border-b border-slate-100 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="text-base font-display font-bold text-slate-900 truncate">
                        {client.businessName}
                      </h2>
                      <p className="text-xs text-slate-500 truncate mt-0.5">
                        {client.contactEmail || 'No contact email set'}
                      </p>
                    </div>
                    <span className={`text-xs font-semibold shrink-0 ${statusMeta.colorClass}`}>
                      {statusMeta.label}
                    </span>
                  </div>

                  {/* Required Client Billing & Unit Widget Metrics */}
                  <dl className="px-5 py-4 space-y-2.5 text-sm">
                    <div className="flex items-baseline justify-between gap-3">
                      <dt className="text-xs text-slate-500">Active Table Top Units</dt>
                      <dd className="font-mono font-semibold text-slate-900 tabular-nums">
                        {client.activeUnits} units
                      </dd>
                    </div>

                    <div className="flex items-baseline justify-between gap-3">
                      <dt className="text-xs text-slate-500">Monthly Subscription Fee</dt>
                      <dd className="font-mono font-medium text-slate-900 tabular-nums">
                        ${client.monthlySubscriptionFee.toFixed(2)}/mo
                      </dd>
                    </div>

                    <div className="flex items-baseline justify-between gap-3">
                      <dt className="text-xs text-slate-500">Monthly Credit (Ad Spend)</dt>
                      <dd
                        className={`font-mono font-semibold tabular-nums ${
                          client.adProgramOptedIn && client.monthlyCredit > 0
                            ? 'text-emerald-700'
                            : 'text-slate-400'
                        }`}
                      >
                        {client.adProgramOptedIn && client.monthlyCredit > 0
                          ? `−$${client.monthlyCredit.toFixed(2)}/mo`
                          : '$0.00/mo'}
                      </dd>
                    </div>

                    <div className="flex items-baseline justify-between gap-3">
                      <dt className="text-xs text-slate-500">Google Review</dt>
                      <dd className="flex items-center gap-1.5 text-xs font-semibold min-w-0">
                        <span
                          className={
                            client.googleReview?.connected && client.googleReview.reviewUrl
                              ? 'text-emerald-700'
                              : 'text-slate-400'
                          }
                        >
                          {client.googleReview?.connected && client.googleReview.reviewUrl
                            ? client.googleReview.linkedPromotionId
                              ? 'Connected · In Slideshow'
                              : 'Connected'
                            : 'Not Connected'}
                        </span>
                        {client.googleReview?.reviewUrl && (
                          <a
                            href={client.googleReview.reviewUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            title={client.googleReview.reviewUrl}
                            aria-label={`Open Google Review link for ${client.businessName}`}
                            className="text-[#008b96] hover:text-[#00a8b5] shrink-0"
                          >
                            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                          </a>
                        )}
                      </dd>
                    </div>

                    <div className="pt-2.5 border-t border-slate-100 flex items-baseline justify-between gap-3">
                      <dt className="text-xs font-semibold text-slate-800">Total Monthly Bill</dt>
                      <dd className="text-base font-mono font-bold text-slate-900 tabular-nums">
                        ${client.totalMonthlyBill.toFixed(2)}/mo
                      </dd>
                    </div>
                  </dl>

                  {/* Card Footer Actions */}
                  <div
                    className="px-5 py-3 bg-[#f8fafc] border-t border-slate-100 flex items-center justify-between gap-2"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => void handleQuickToggleAdCredit(client)}
                      className={`text-xs font-semibold whitespace-nowrap transition-colors ${
                        client.adProgramOptedIn
                          ? 'text-emerald-700 hover:text-emerald-800'
                          : 'text-slate-600 hover:text-[#008b96]'
                      }`}
                    >
                      {client.adProgramOptedIn ? 'Ad Credit Active' : 'Enable Ad Credit'}
                    </button>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void handleOpenTablesModal(client)}
                        title="View client images, promotions, schedule, and info"
                        className="inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-[#008b96] hover:bg-[#ecfeff] transition-colors whitespace-nowrap"
                      >
                        <Database className="w-3.5 h-3.5" aria-hidden="true" />
                        Images & Promos
                      </button>

                      <button
                        type="button"
                        onClick={() => openEditModal(client)}
                        title="Edit client account"
                        className="inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-200/60 transition-colors whitespace-nowrap"
                      >
                        <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                        Edit
                      </button>

                      {isDeleting ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => void handleDeleteClient(client.id)}
                            className="rounded-xl bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-700"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="rounded-xl px-2 py-1 text-xs font-medium text-slate-500 hover:text-slate-800"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(client.id)}
                          title="Delete client account"
                          className="p-1.5 rounded-xl text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
          </>
        )}
      </main>

      {/* Create / Edit Client Account Modal */}
      {clientModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="client-modal-title"
          onClick={() => setClientModalOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-[28px] border border-white/90 bg-[#f8fafc] shadow-[0_24px_64px_rgba(15,23,42,0.22)] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-6 py-4 bg-white border-b border-slate-200/80">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-2xl bg-[#ecfeff] text-[#008b96] flex items-center justify-center shrink-0">
                  <Building2 className="w-4 h-4" aria-hidden="true" />
                </div>
                <h2 id="client-modal-title" className="text-base font-display font-bold text-slate-900">
                  {editingClientId ? 'Edit Client Account' : 'New Client Account'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setClientModalOpen(false)}
                className="w-9 h-9 rounded-xl border border-slate-200/80 bg-slate-50 flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSaveClient(e)} className="p-6 space-y-4">
              {formError && (
                <div className="rounded-2xl border border-red-200/90 bg-red-50/90 px-3.5 py-2.5 text-xs text-red-700">
                  {formError}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  Business Name
                </label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={formState.businessName}
                  onChange={(e) => setFormState({ ...formState, businessName: e.target.value })}
                  placeholder="e.g. The Copper & Oak"
                  className="w-full rounded-2xl border border-slate-200/90 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#00a8b5] focus:ring-2 focus:ring-[#00a8b5]/15 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                    Contact Email (optional)
                  </label>
                  <input
                    type="email"
                    maxLength={200}
                    value={formState.contactEmail}
                    onChange={(e) => setFormState({ ...formState, contactEmail: e.target.value })}
                    placeholder="owner@venue.com"
                    className="w-full rounded-2xl border border-slate-200/90 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#00a8b5] focus:ring-2 focus:ring-[#00a8b5]/15 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                    Account Status
                  </label>
                  <select
                    value={formState.status}
                    onChange={(e) =>
                      setFormState({
                        ...formState,
                        status: e.target.value as ClientAccountStatus,
                      })
                    }
                    className="w-full rounded-2xl border border-slate-200/90 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#00a8b5] focus:ring-2 focus:ring-[#00a8b5]/15 focus:outline-none"
                  >
                    <option value="active">Active</option>
                    <option value="onboarding">Onboarding</option>
                    <option value="paused">Paused</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                    Active Table Top Units
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={5000}
                    required
                    value={formState.activeUnits}
                    onChange={(e) => {
                      const units = Math.max(0, Math.min(5000, Math.round(Number(e.target.value) || 0)));
                      setFormState((prev) => ({
                        ...prev,
                        activeUnits: units,
                        monthlySubscriptionFee: prev.syncFeeFromUnits
                          ? units * DEFAULT_FEE_PER_UNIT
                          : prev.monthlySubscriptionFee,
                      }));
                    }}
                    className="w-full rounded-2xl border border-slate-200/90 bg-white px-3.5 py-2.5 text-sm font-mono tabular-nums text-slate-900 focus:border-[#00a8b5] focus:ring-2 focus:ring-[#00a8b5]/15 focus:outline-none"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-semibold text-slate-600">
                      Monthly Subscription Fee ($)
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setFormState((prev) => ({
                          ...prev,
                          syncFeeFromUnits: true,
                          monthlySubscriptionFee: prev.activeUnits * DEFAULT_FEE_PER_UNIT,
                        }))
                      }
                      className="text-[11px] font-semibold text-[#008b96] hover:underline"
                    >
                      $15/unit
                    </button>
                  </div>
                  <input
                    type="number"
                    min={0}
                    max={1000000}
                    step="0.01"
                    required
                    value={formState.monthlySubscriptionFee}
                    onChange={(e) =>
                      setFormState({
                        ...formState,
                        syncFeeFromUnits: false,
                        monthlySubscriptionFee: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    className="w-full rounded-2xl border border-slate-200/90 bg-white px-3.5 py-2.5 text-sm font-mono tabular-nums text-slate-900 focus:border-[#00a8b5] focus:ring-2 focus:ring-[#00a8b5]/15 focus:outline-none"
                  />
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200/80 bg-white p-4 space-y-3 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <label className="inline-flex items-center gap-2.5 text-xs font-semibold text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formState.adProgramOptedIn}
                      onChange={(e) =>
                        setFormState({ ...formState, adProgramOptedIn: e.target.checked })
                      }
                      className="w-4 h-4 rounded border-slate-300 accent-[#00a8b5]"
                    />
                    Apply Monthly Ad Spend Credit
                  </label>

                  {formState.adProgramOptedIn && (
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-slate-500">Credit / Unit ($):</span>
                      <input
                        type="number"
                        min={0}
                        max={1000}
                        step="0.25"
                        value={formState.creditPerUnitMonthly}
                        onChange={(e) =>
                          setFormState({
                            ...formState,
                            creditPerUnitMonthly: Math.max(0, Number(e.target.value) || 0),
                          })
                        }
                        className="w-20 rounded-xl border border-slate-200/90 bg-[#f8fafc] px-2.5 py-1.5 text-xs font-mono tabular-nums text-slate-900 focus:border-[#00a8b5] focus:bg-white focus:outline-none"
                      />
                    </div>
                  )}
                </div>

                <div className="pt-2.5 border-t border-slate-100 space-y-1.5 text-xs">
                  <div className="flex justify-between text-slate-600">
                    <span>Monthly Subscription Fee</span>
                    <span className="font-mono tabular-nums">
                      ${liveModalBilling.monthlySubscriptionFee.toFixed(2)}
                    </span>
                  </div>
                  <div className="flex justify-between text-emerald-700 font-medium">
                    <span>Monthly Credit (Ad Spend)</span>
                    <span className="font-mono tabular-nums">
                      −${liveModalBilling.monthlyCredit.toFixed(2)}
                    </span>
                  </div>
                  <div className="flex justify-between font-bold text-slate-900 pt-1">
                    <span>Total Monthly Bill</span>
                    <span className="font-mono tabular-nums">
                      ${liveModalBilling.totalMonthlyBill.toFixed(2)}/mo
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setClientModalOpen(false)}
                  className="rounded-2xl border border-slate-200/90 bg-white px-4 py-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingClient}
                  className="inline-flex items-center gap-1.5 rounded-2xl bg-[#00a8b5] hover:bg-[#0095a1] px-4 py-2.5 text-xs font-semibold text-white shadow-[0_6px_16px_rgba(0,168,181,0.28)] transition-all disabled:opacity-60"
                >
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  {savingClient
                    ? 'Saving...'
                    : editingClientId
                      ? 'Save Client Account'
                      : 'Create Client Account'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Super Admin Bottom Navigation Bar */}
      <nav
        aria-label="Super Admin navigation"
        className="fixed bottom-0 inset-x-0 z-40 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pointer-events-none"
      >
        <div className="mx-auto max-w-md sm:max-w-lg pointer-events-auto rounded-[28px] border border-slate-200/80 bg-white/95 backdrop-blur-md shadow-[0_6px_22px_rgba(15,23,42,0.12)] h-16 px-2">
          <div className="grid grid-cols-4 items-center h-full gap-1">
            {(
              [
                { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
                { id: 'games', label: 'Games', icon: Gamepad2 },
                { id: 'ad-network', label: 'Ad Network', icon: Megaphone },
                { id: 'profile', label: 'Profile', icon: User },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const isActive = adminView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => {
                    setAdminView(item.id);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-[20px] px-1 text-[11px] font-medium transition-colors min-w-0 whitespace-nowrap ${
                    isActive
                      ? 'bg-[#ecfeff] text-[#008b96]'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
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
          </div>
        </div>
      </nav>

      {/* Client Backend Tables Inspector Modal */}
      {tablesModalOpen && (
        <ClientTablesModal
          bundle={tablesBundle}
          loading={tablesLoading}
          error={tablesError}
          clientNameFallback={tablesClientName}
          canSyncFromPortal={Boolean(
            selectedClient && findMatchingPortalStateForClient(selectedClient)
          )}
          syncingFromPortal={syncingPortalVenue}
          localPortalCounts={
            selectedClient
              ? (() => {
                  const matched = findMatchingPortalStateForClient(selectedClient);
                  return matched
                    ? {
                        promotions: matched.promotions.length,
                        menuItems: matched.menuItems.length,
                        specials: matched.specials.length,
                      }
                    : undefined;
                })()
              : undefined
          }
          onSyncFromPortal={() => {
            if (!selectedClient) return;
            const matched = findMatchingPortalStateForClient(selectedClient);
            if (matched) {
              void handleSyncPortalVenueToBackend(selectedClient.id, matched, true);
            }
          }}
          onClose={() => {
            setTablesModalOpen(false);
            setSelectedClient(null);
          }}
          onLoadIntoPortal={handleLoadBundleIntoPortal}
        />
      )}
    </div>
  );
};
