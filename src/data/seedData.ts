import type { AdminNetworkAd, MenuCategory, MenuItem, PortalState } from '../types.ts';

export const MOCK_PROMOTION_IDS = new Set(['promo-1', 'promo-2']);
export const MOCK_MENU_ITEM_IDS = new Set([
  'item-1',
  'item-2',
  'item-3',
  'item-4',
  'item-5',
  'item-6',
  'item-7',
  'item-8',
]);
export const MOCK_SPECIAL_IDS = new Set(['spec-1', 'spec-2']);

export const LEGACY_DEFAULT_CATEGORY_IDS = new Set([
  'cat-cocktails',
  'cat-beer',
  'cat-plates',
  'cat-mains',
  'cat-pizza',
  'cat-desserts',
]);

export const DEFAULT_MENU_CATEGORIES: MenuCategory[] = [
  { id: 'cat-appetizers', name: 'Appetizers/Shareables' },
  { id: 'cat-soups-salads', name: 'Soups & Salads' },
  { id: 'cat-entrees-mains', name: 'Entrees/Mains' },
  { id: 'cat-burgers-handhelds', name: 'Burgers and Handhelds' },
  { id: 'cat-pizza-flatbreads', name: 'Pizza & Flatbreads' },
  { id: 'cat-sides', name: 'Sides' },
  { id: 'cat-kids', name: 'Kids' },
  { id: 'cat-dessert', name: 'Dessert' },
  { id: 'cat-bowls', name: 'Bowls' },
  { id: 'cat-brunch', name: 'Brunch' },
  { id: 'cat-drinks', name: 'Drinks' },
];

const LEGACY_CATEGORY_ID_REMAP: Record<string, string> = {
  'cat-cocktails': 'cat-drinks',
  'cat-beer': 'cat-drinks',
  'cat-plates': 'cat-appetizers',
  'cat-mains': 'cat-entrees-mains',
  'cat-pizza': 'cat-pizza-flatbreads',
  'cat-desserts': 'cat-dessert',
};

export function hasLegacyDefaultCategories(
  categories: MenuCategory[] = [],
  menuItems: MenuItem[] = []
): boolean {
  if (categories.some((cat) => LEGACY_DEFAULT_CATEGORY_IDS.has(cat.id))) {
    return true;
  }
  return menuItems.some(
    (item) =>
      LEGACY_DEFAULT_CATEGORY_IDS.has(item.categoryId) ||
      (Array.isArray(item.categoryIds) &&
        item.categoryIds.some((id) => LEGACY_DEFAULT_CATEGORY_IDS.has(id)))
  );
}

export function migrateLegacyDefaultCategories(state: PortalState): PortalState {
  const existingCategories = Array.isArray(state.categories) ? state.categories : [];
  const existingItems = Array.isArray(state.menuItems) ? state.menuItems : [];
  if (!hasLegacyDefaultCategories(existingCategories, existingItems)) {
    return state;
  }

  const defaultIds = new Set(DEFAULT_MENU_CATEGORIES.map((c) => c.id));
  const defaultNames = new Set(DEFAULT_MENU_CATEGORIES.map((c) => c.name.trim().toLowerCase()));
  const customCategories = existingCategories.filter(
    (cat) =>
      !LEGACY_DEFAULT_CATEGORY_IDS.has(cat.id) &&
      !defaultIds.has(cat.id) &&
      !defaultNames.has((cat.name ?? '').trim().toLowerCase())
  );
  const nextCategories = [
    ...DEFAULT_MENU_CATEGORIES.map((c) => ({ ...c })),
    ...customCategories,
  ];

  const nextMenuItems = existingItems.map((item) => {
    const rawIds =
      Array.isArray(item.categoryIds) && item.categoryIds.length > 0
        ? item.categoryIds
        : item.categoryId
          ? [item.categoryId]
          : [];
    const remappedIds = Array.from(
      new Set(rawIds.map((id) => LEGACY_CATEGORY_ID_REMAP[id] ?? id).filter(Boolean))
    );
    const nextPrimaryId =
      remappedIds[0] ?? LEGACY_CATEGORY_ID_REMAP[item.categoryId] ?? item.categoryId;
    return {
      ...item,
      categoryId: nextPrimaryId,
      ...(remappedIds.length > 0 ? { categoryIds: remappedIds } : {}),
    };
  });

  return {
    ...state,
    categories: nextCategories,
    menuItems: nextMenuItems,
  };
}

export function isStockAssetUrl(url?: string | null): boolean {
  return (url ?? '').trim().startsWith('/src/assets/images/');
}

export const AD_NETWORK_HIGHLIGHT_INTERVAL = 4;
export const AD_NETWORK_ROTATION_RATIO_LABEL = '1 ad after every 4 highlight slides';
const LEGACY_ROTATION_RATIO_LABELS = new Set([
  '1 partner slot every 3 client slides',
  '1 partner slot per 3 venue promos',
]);

export function normalizeRotationRatioLabel(label?: string | null): string {
  const trimmed = (label ?? '').trim();
  if (!trimmed || LEGACY_ROTATION_RATIO_LABELS.has(trimmed)) {
    return AD_NETWORK_ROTATION_RATIO_LABEL;
  }
  return trimmed;
}

export function stripLegacyMockPortalState(state: PortalState): PortalState {
  const promotions = (state.promotions ?? []).filter(
    (p) => !MOCK_PROMOTION_IDS.has(p.id) && !isStockAssetUrl(p.mediaUrl)
  );
  const menuItems = (state.menuItems ?? []).filter(
    (m) => !MOCK_MENU_ITEM_IDS.has(m.id) && !isStockAssetUrl(m.mediaUrl)
  );
  const specials = (state.specials ?? []).filter(
    (s) => !MOCK_SPECIAL_IDS.has(s.id) && !isStockAssetUrl(s.mediaUrl)
  );
  const devices = Array.isArray(state.devices) ? state.devices : [];
  const adMonetization = state.adMonetization
    ? {
        ...state.adMonetization,
        rotationRatioLabel: normalizeRotationRatioLabel(
          state.adMonetization.rotationRatioLabel
        ),
      }
    : undefined;

  return migrateLegacyDefaultCategories({
    ...state,
    promotions,
    menuItems,
    specials,
    devices,
    ...(adMonetization ? { adMonetization } : {}),
  });
}

export const SEED_PORTAL_STATE: PortalState = {
  venue: {
    name: 'Grit City Distillery',
    tagline: 'Speakeasy & Craft Cocktail Bar',
    unitCount: 0,
    monthlyBaseFeePerUnit: 15,
    accentTheme: 'amber',
    lastPublishedAt: '2026-11-20T07:30:00.000Z',
  },
  devices: [],
  promotions: [],
  categories: DEFAULT_MENU_CATEGORIES.map((cat) => ({ ...cat })),
  menuItems: [],
  specials: [],
  adMonetization: {
    optedIn: true,
    creditPerUnitMonthly: 1.0,
    rotationRatioLabel: AD_NETWORK_ROTATION_RATIO_LABEL,
    activeSince: 'November 2026',
  },
};

/**
 * Network ads are supplied exclusively by Super Admin uploads.
 * Stock partner ads are intentionally omitted.
 */
export const ADMIN_NETWORK_ADS: AdminNetworkAd[] = [];
