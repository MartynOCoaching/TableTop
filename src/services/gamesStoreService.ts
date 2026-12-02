import {
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
  getDoc,
} from 'firebase/firestore';
import connectFourThumb from '../assets/images/connect_four_thumb_1795910433895.jpg';
import ticTacToeThumb from '../assets/images/tic_tac_toe_thumb_1795909786360.jpg';
import triviaThumb from '../assets/images/trivia_game_thumb_1795972319151.jpg';
import triviaNightThumb from '../assets/images/trivia_night_thumb_1796161998599.jpg';
import { db } from '../firebase';
import { StoreGameId, StoreGameRecord } from '../types';
import { sanitizeFirestoreId, slugifyClientId } from './clientTablesService';

export const TIC_TAC_TOE_THUMBNAIL_URL = ticTacToeThumb;
export const CONNECT_FOUR_THUMBNAIL_URL = connectFourThumb;
export const TRIVIA_THUMBNAIL_URL = triviaThumb;
export const TRIVIA_NIGHT_THUMBNAIL_URL = triviaNightThumb;

export function getGameThumbnailUrl(gameId: StoreGameId): string {
  if (gameId === 'connect-4') return CONNECT_FOUR_THUMBNAIL_URL;
  if (gameId === 'trivia') return TRIVIA_THUMBNAIL_URL;
  if (gameId === 'trivia-night') return TRIVIA_NIGHT_THUMBNAIL_URL;
  return TIC_TAC_TOE_THUMBNAIL_URL;
}

const GLOBAL_GAMES_STORAGE_KEY = 'tabletop_studio_store_games_v1';
export const STORE_GAMES_UPDATED_EVENT = 'tabletop:store-games-updated';

export const DEFAULT_STORE_GAMES: StoreGameRecord[] = [
  {
    id: 'tic-tac-toe',
    title: 'Tic Tac Toe',
    subtitle: '2 Players · On-Device · 3×3 Grid',
    description:
      'Classic two-player pass-and-play Tic Tac Toe directly on the tabletop screen. Guests take turns tapping the same display with instant round restarts.',
    playersLabel: '2 Players',
    enabled: true,
    targetScope: 'all',
    targetClientIds: [],
  },
  {
    id: 'connect-4',
    title: 'Connect 4',
    subtitle: '2 Players · On-Device · 7×6 Grid',
    description:
      'Drop alternating cyan and amber discs down the columns to link 4 in a row horizontally, vertically, or diagonally.',
    playersLabel: '2 Players',
    enabled: true,
    targetScope: 'all',
    targetClientIds: [],
  },
  {
    id: 'trivia',
    title: 'Trivia',
    subtitle: '5 Categories · 15s Timer · 4 Answers',
    description:
      'Choose from five themed trivia categories with four answer choices per question and a 15-second response countdown.',
    playersLabel: '1+ Players',
    enabled: true,
    targetScope: 'all',
    targetClientIds: [],
  },
  {
    id: 'trivia-night',
    title: 'Trivia Night',
    subtitle: 'Live Multi-Device · Team Leaderboard · Scheduled',
    description:
      'Synchronized venue-wide trivia challenge across every connected table device with live team leaderboards, scheduled breaks, and team demographics.',
    playersLabel: 'Multi-Table',
    enabled: true,
    targetScope: 'all',
    targetClientIds: [],
  },
];

function getLegacyAdminTttKey(uid?: string): string {
  return `tabletop_studio_admin_ttt_v1:${uid || 'default'}`;
}

function normalizeSingleGame(
  fallback: StoreGameRecord,
  raw: Partial<StoreGameRecord> | undefined
): StoreGameRecord {
  if (!raw) return structuredClone(fallback);

  const targetClientIds = Array.isArray(raw.targetClientIds)
    ? Array.from(
        new Set(
          raw.targetClientIds
            .map((id) => sanitizeFirestoreId(String(id || ''), 'client'))
            .filter(Boolean)
        )
      ).slice(0, 100)
    : [];

  return {
    id: fallback.id,
    title: String(raw.title || fallback.title).slice(0, 80) || fallback.title,
    subtitle: String(raw.subtitle || fallback.subtitle).slice(0, 120) || fallback.subtitle,
    description:
      String(raw.description || fallback.description).slice(0, 400) || fallback.description,
    playersLabel:
      String(raw.playersLabel || fallback.playersLabel).slice(0, 40) || fallback.playersLabel,
    enabled: raw.enabled !== false,
    targetScope: raw.targetScope === 'selected' ? 'selected' : 'all',
    targetClientIds,
    ...(typeof raw.updatedAt === 'string' && raw.updatedAt
      ? { updatedAt: raw.updatedAt.slice(0, 60) }
      : {}),
  };
}

export function normalizeStoreGames(input: unknown): StoreGameRecord[] {
  if (!Array.isArray(input) || input.length === 0) {
    return structuredClone(DEFAULT_STORE_GAMES);
  }

  return DEFAULT_STORE_GAMES.map((fallback) => {
    const matched = input.find(
      (g): g is Partial<StoreGameRecord> =>
        Boolean(g && typeof g === 'object' && (g as Partial<StoreGameRecord>).id === fallback.id)
    );
    return normalizeSingleGame(fallback, matched);
  });
}

export function loadCachedStoreGames(uid?: string): StoreGameRecord[] {
  try {
    const globalRaw = localStorage.getItem(GLOBAL_GAMES_STORAGE_KEY);
    if (globalRaw) {
      return normalizeStoreGames(JSON.parse(globalRaw));
    }

    if (uid) {
      const legacyRaw = localStorage.getItem(getLegacyAdminTttKey(uid));
      if (legacyRaw) {
        const parsed = JSON.parse(legacyRaw) as Partial<StoreGameRecord>;
        return normalizeStoreGames([
          {
            ...DEFAULT_STORE_GAMES[0],
            enabled: parsed.enabled !== false,
            targetScope: parsed.targetScope === 'selected' ? 'selected' : 'all',
            targetClientIds: Array.isArray(parsed.targetClientIds)
              ? parsed.targetClientIds
              : [],
          },
          DEFAULT_STORE_GAMES[1],
        ]);
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return structuredClone(DEFAULT_STORE_GAMES);
}

export function saveCachedStoreGames(games: StoreGameRecord[], uid?: string): void {
  const normalized = normalizeStoreGames(games);
  try {
    localStorage.setItem(GLOBAL_GAMES_STORAGE_KEY, JSON.stringify(normalized));
    const ttt = normalized.find((g) => g.id === 'tic-tac-toe');
    if (uid && ttt) {
      localStorage.setItem(
        getLegacyAdminTttKey(uid),
        JSON.stringify({
          id: 'tic-tac-toe',
          enabled: ttt.enabled,
          targetScope: ttt.targetScope,
          targetClientIds: ttt.targetClientIds,
        })
      );
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent<StoreGameRecord[]>(STORE_GAMES_UPDATED_EVENT, {
          detail: normalized,
        })
      );
    }
  } catch {
    // Ignore storage quota errors
  }
}

export async function syncStoreGamesToServer(games: StoreGameRecord[]): Promise<void> {
  const normalized = normalizeStoreGames(games);
  try {
    await fetch('/api/games', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ games: normalized }),
    });
  } catch {
    // Non-blocking sync; Firestore & local cache remain available
  }
}

export async function fetchServerStoreGames(): Promise<StoreGameRecord[] | null> {
  try {
    const res = await fetch('/api/games', { cache: 'no-store' });
    if (!res.ok) return null;
    const data = (await res.json()) as { games?: unknown };
    if (!Array.isArray(data.games)) return null;
    const normalized = normalizeStoreGames(data.games);
    saveCachedStoreGames(normalized);
    return normalized;
  } catch {
    return null;
  }
}

export async function syncKioskGamesSnapshot(
  uid: string,
  games: StoreGameRecord[]
): Promise<void> {
  if (!uid) return;
  const normalized = normalizeStoreGames(games).map((g) => ({
    id: g.id,
    title: g.title,
    subtitle: g.subtitle,
    description: g.description,
    playersLabel: g.playersLabel,
    enabled: Boolean(g.enabled),
    targetScope: g.targetScope === 'selected' ? ('selected' as const) : ('all' as const),
    targetClientIds: Array.isArray(g.targetClientIds) ? g.targetClientIds.slice(0, 100) : [],
  }));

  const ref = doc(db, 'kioskGames', 'active');
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        id: 'active',
        games: normalized,
        updatedByUid: uid,
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        games: normalized,
        updatedByUid: uid,
        updatedAt: serverTimestamp(),
      });
    }
  } catch {
    // Non-blocking snapshot sync; server SSE & local cache remain active
  }
}

export function subscribeKioskGamesSnapshot(
  onData: (games: StoreGameRecord[]) => void,
  onError?: (err: Error) => void
): () => void {
  return onSnapshot(
    doc(db, 'kioskGames', 'active'),
    (snap) => {
      if (!snap.exists()) return;
      const data = snap.data() as { games?: unknown };
      if (Array.isArray(data?.games)) {
        const normalized = normalizeStoreGames(data.games);
        saveCachedStoreGames(normalized);
        onData(normalized);
      }
    },
    (error) => {
      if (onError) {
        onError(error instanceof Error ? error : new Error(String(error)));
      }
    }
  );
}

export function filterGamesForClient(
  games: StoreGameRecord[],
  clientId?: string | null,
  venueName?: string
): StoreGameRecord[] {
  const candidateIds = new Set<string>();
  if (clientId) {
    candidateIds.add(clientId);
    candidateIds.add(sanitizeFirestoreId(clientId, 'client'));
  }
  if (venueName) {
    candidateIds.add(slugifyClientId(venueName));
  }

  return games.filter((game) => {
    if (game.enabled === false) return false;
    if (game.targetScope !== 'selected') return true;
    if (candidateIds.size === 0) return false;
    const targets = game.targetClientIds ?? [];
    return targets.some((targetId) => candidateIds.has(targetId));
  });
}
