import { GoogleAuthProvider, signInWithPopup } from 'firebase/auth';
import { auth } from '../firebase';
import { buildWriteReviewUrl } from '../utils/googleReview';

export const BUSINESS_MANAGE_SCOPE = 'https://www.googleapis.com/auth/business.manage';

// Strictly in-memory OAuth token (never written to localStorage or sessionStorage)
let cachedBusinessAccessToken: string | null = null;
let cachedBusinessEmail: string | null = null;

export interface GoogleBusinessLocationOption {
  resourceName: string;
  accountName: string;
  title: string;
  formattedAddress: string;
  placeId: string;
  reviewUrl: string;
}

export interface GoogleBusinessLookupResult {
  status: 'ok' | 'api_approval_required' | 'no_locations' | 'error';
  googleEmail: string;
  locations: GoogleBusinessLocationOption[];
  message?: string;
}

export function clearGoogleBusinessToken(): void {
  cachedBusinessAccessToken = null;
  cachedBusinessEmail = null;
}

export function getCachedGoogleBusinessSession(): {
  accessToken: string | null;
  email: string | null;
} {
  return {
    accessToken: cachedBusinessAccessToken,
    email: cachedBusinessEmail,
  };
}

function formatStorefrontAddress(addr?: {
  addressLines?: string[];
  locality?: string;
  administrativeArea?: string;
  postalCode?: string;
}): string {
  if (!addr) return '';
  const parts = [
    ...(Array.isArray(addr.addressLines) ? addr.addressLines : []),
    addr.locality,
    [addr.administrativeArea, addr.postalCode].filter(Boolean).join(' '),
  ]
    .map((p) => (p ?? '').trim())
    .filter(Boolean);
  return parts.join(', ');
}

export async function signInAndFetchGoogleBusinessLocations(): Promise<GoogleBusinessLookupResult> {
  const provider = new GoogleAuthProvider();
  provider.addScope(BUSINESS_MANAGE_SCOPE);
  provider.setCustomParameters({ prompt: 'select_account' });

  const result = await signInWithPopup(auth, provider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  const accessToken = credential?.accessToken ?? null;
  const googleEmail = (result.user.email ?? '').trim().toLowerCase();

  if (!accessToken) {
    return {
      status: 'error',
      googleEmail,
      locations: [],
      message:
        'Google sign-in completed, but an OAuth access token was not returned. Paste your Google review link or Place ID below.',
    };
  }

  cachedBusinessAccessToken = accessToken;
  cachedBusinessEmail = googleEmail;

  return fetchGoogleBusinessLocationsWithToken(accessToken, googleEmail);
}

export async function fetchGoogleBusinessLocationsWithToken(
  accessToken: string,
  googleEmail: string
): Promise<GoogleBusinessLookupResult> {
  try {
    const accountsRes = await fetch(
      'https://mybusinessaccountmanagement.googleapis.com/v1/accounts',
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      }
    );

    if (accountsRes.status === 403 || accountsRes.status === 429) {
      return {
        status: 'api_approval_required',
        googleEmail,
        locations: [],
        message:
          'Google sign-in succeeded, but Google Business Profile API access requires Google project approval before locations load automatically. Paste your Google review link or Place ID below to generate your QR code and 9:16 promo immediately.',
      };
    }

    if (!accountsRes.ok) {
      return {
        status: 'error',
        googleEmail,
        locations: [],
        message:
          'Could not retrieve Google Business Profile accounts automatically. Paste your Google review link or Place ID below.',
      };
    }

    const accountsData = (await accountsRes.json()) as {
      accounts?: Array<{ name?: string; accountName?: string }>;
    };
    const accounts = Array.isArray(accountsData.accounts) ? accountsData.accounts : [];

    if (accounts.length === 0) {
      return {
        status: 'no_locations',
        googleEmail,
        locations: [],
        message:
          'Signed in with Google, but no managed Google Business Profile accounts were found for this email. Paste your Google review link or Place ID below.',
      };
    }

    const collected: GoogleBusinessLocationOption[] = [];

    for (const acc of accounts.slice(0, 5)) {
      if (!acc.name) continue;
      const locRes = await fetch(
        `https://mybusinessbusinessinformation.googleapis.com/v1/${acc.name}/locations?readMask=name,title,storefrontAddress,metadata&pageSize=20`,
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
        }
      );

      if (locRes.status === 403 || locRes.status === 429) {
        return {
          status: 'api_approval_required',
          googleEmail,
          locations: [],
          message:
            'Google sign-in succeeded, but Google Business Profile API quota is pending Google project approval. Paste your Google review link or Place ID below to populate your QR code immediately.',
        };
      }

      if (!locRes.ok) continue;

      const locData = (await locRes.json()) as {
        locations?: Array<{
          name?: string;
          title?: string;
          storefrontAddress?: {
            addressLines?: string[];
            locality?: string;
            administrativeArea?: string;
            postalCode?: string;
          };
          metadata?: {
            placeId?: string;
            newReviewUri?: string;
          };
        }>;
      };

      const locs = Array.isArray(locData.locations) ? locData.locations : [];
      for (const loc of locs) {
        const placeId = (loc.metadata?.placeId ?? '').trim();
        const reviewUrl =
          (loc.metadata?.newReviewUri ?? '').trim() ||
          (placeId ? buildWriteReviewUrl(placeId) : '');
        if (!reviewUrl && !placeId) continue;
        collected.push({
          resourceName: loc.name ?? '',
          accountName: acc.accountName || acc.name,
          title: loc.title || acc.accountName || 'Google Business Location',
          formattedAddress: formatStorefrontAddress(loc.storefrontAddress),
          placeId,
          reviewUrl,
        });
      }
    }

    if (collected.length === 0) {
      return {
        status: 'no_locations',
        googleEmail,
        locations: [],
        message:
          'Signed in with Google, but no verified locations with a review link were returned. Paste your Google review link or Place ID below.',
      };
    }

    return {
      status: 'ok',
      googleEmail,
      locations: collected,
    };
  } catch {
    return {
      status: 'error',
      googleEmail,
      locations: [],
      message:
        'Unable to reach Google Business Profile API right now. Paste your Google review link or Place ID below.',
    };
  }
}
