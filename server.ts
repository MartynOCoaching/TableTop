import crypto from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import { createServer as createHttpServer, type IncomingMessage } from 'node:http';
import path from 'node:path';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import { WebSocketServer, type WebSocket } from 'ws';
import { SEED_PORTAL_STATE, stripLegacyMockPortalState } from './src/data/seedData.ts';
import {
  INITIAL_TRIVIA_QUESTIONS,
  TRIVIA_SEED_VERSION,
} from './src/data/triviaCatalog.ts';
import { TriviaNightEngine } from './src/server/triviaNightEngine.ts';
import type {
  AdminNetworkAd,
  KioskBinding,
  PortalState,
  ScreenOrientation,
  ScreenStatus,
  StoreGameRecord,
  TriviaCategoryId,
  TriviaCorrectLetter,
  TriviaDifficulty,
  TriviaNightLiveSnapshot,
  TriviaNightPlayer,
  TriviaQuestionRecord,
} from './src/types.ts';

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(process.cwd(), '.data');
const MEDIA_DIR = path.join(DATA_DIR, 'media');
const STATE_FILE = path.join(DATA_DIR, 'published-state.json');
const NETWORK_ADS_FILE = path.join(DATA_DIR, 'network-ads.json');
const STORE_GAMES_FILE = path.join(DATA_DIR, 'store-games.json');
const TRIVIA_QUESTIONS_FILE = path.join(DATA_DIR, 'trivia-questions.json');
const KIOSK_SESSIONS_FILE = path.join(DATA_DIR, 'kiosk-sessions.json');
const KIOSK_LINKS_FILE = path.join(DATA_DIR, 'kiosk-links.json');
const KIOSK_DISPLAYS_FILE = path.join(DATA_DIR, 'kiosk-displays.json');
const TRIVIA_NIGHT_FILE = path.join(DATA_DIR, 'trivia-night.json');

const PAIR_PIN_TTL_MS = 15 * 60 * 1000;
const CLAIM_RATE_WINDOW_MS = 5 * 60 * 1000;
const MAX_CLAIM_FAILURES = 12;

interface FirebaseAppletConfig {
  projectId?: string;
}

function loadFirebaseProjectId(): string {
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    const raw = readFileSync(configPath, 'utf8');
    const parsed = JSON.parse(raw) as FirebaseAppletConfig;
    return typeof parsed.projectId === 'string' ? parsed.projectId : '';
  } catch {
    return '';
  }
}

const firebaseProjectId = loadFirebaseProjectId();
const adminApp =
  getApps().length > 0
    ? getApp()
    : initializeApp(firebaseProjectId ? { projectId: firebaseProjectId } : undefined);
const adminAuth = getAuth(adminApp);

interface AuthenticatedRequest extends Request {
  authUser?: DecodedIdToken;
}

async function requireFirebaseAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const header = req.headers.authorization || '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  const idToken = match?.[1]?.trim();
  if (!idToken) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  try {
    const decoded = await adminAuth.verifyIdToken(idToken);
    req.authUser = decoded;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired authentication token' });
  }
}

interface PendingPairingSession {
  hardwareId: string;
  pin: string;
  status: 'waiting' | 'paired';
  expiresAt: number;
  createdAt: number;
  binding?: KioskBinding;
}

interface ServerKioskLink extends KioskBinding {
  status: ScreenStatus;
  updatedAt: string;
}

interface ServerKioskDisplay {
  displayKey: string;
  clientId: string;
  state: PortalState;
  version: number;
  updatedAt: string;
}

interface SseClient {
  id: string;
  hardwareId?: string;
  kioskToken?: string;
  res: Response;
}

const DEFAULT_STORE_GAMES: StoreGameRecord[] = [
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

let publishedState: PortalState = structuredClone(SEED_PORTAL_STATE);
let stateVersion = 1;
let networkAdsState: AdminNetworkAd[] = [];
let networkAdsVersion = 1;
let storeGamesState: StoreGameRecord[] = structuredClone(DEFAULT_STORE_GAMES);
let storeGamesVersion = 1;
let triviaQuestionsState: TriviaQuestionRecord[] = structuredClone(INITIAL_TRIVIA_QUESTIONS);
let triviaQuestionsVersion = 1;

const pairingSessions = new Map<string, PendingPairingSession>();
const kioskLinks = new Map<string, ServerKioskLink>();
const kioskDisplays = new Map<string, ServerKioskDisplay>();
const claimFailureTracker = new Map<string, { count: number; resetAt: number }>();
const sseClients = new Map<string, SseClient>();
const triviaWsClients = new Map<string, Set<WebSocket>>();
const triviaSseClients = new Map<
  string,
  { id: string; clientId: string; res: Response }
>();

const VALID_TRIVIA_CATEGORIES: ReadonlySet<TriviaCategoryId> = new Set([
  'general-knowledge',
  'movies-entertainment',
  'sports-recreation',
  'music-pop-culture',
  'food-drink',
]);
const VALID_TRIVIA_LETTERS: ReadonlySet<TriviaCorrectLetter> = new Set(['A', 'B', 'C', 'D']);
const VALID_TRIVIA_DIFFICULTIES: ReadonlySet<TriviaDifficulty> = new Set([
  'easy',
  'medium',
  'hard',
]);

function sanitizeServerTriviaQuestions(input: unknown): TriviaQuestionRecord[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const result: TriviaQuestionRecord[] = [];

  input.forEach((raw, idx) => {
    if (!raw || typeof raw !== 'object') return;
    const item = raw as Partial<TriviaQuestionRecord>;
    const question = String(item.question ?? '').trim().slice(0, 400);
    const answerA = String(item.answerA ?? '').trim().slice(0, 200);
    const answerB = String(item.answerB ?? '').trim().slice(0, 200);
    const answerC = String(item.answerC ?? '').trim().slice(0, 200);
    const answerD = String(item.answerD ?? '').trim().slice(0, 200);
    if (!question || !answerA || !answerB || !answerC || !answerD) return;

    const rawId = String(item.id ?? `tq_${idx + 1}`).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
    const id = rawId || `tq_${idx + 1}`;
    if (seen.has(id)) return;
    seen.add(id);

    const categoryId: TriviaCategoryId = VALID_TRIVIA_CATEGORIES.has(
      item.categoryId as TriviaCategoryId
    )
      ? (item.categoryId as TriviaCategoryId)
      : 'general-knowledge';
    const correctAnswer: TriviaCorrectLetter = VALID_TRIVIA_LETTERS.has(
      item.correctAnswer as TriviaCorrectLetter
    )
      ? (item.correctAnswer as TriviaCorrectLetter)
      : 'A';
    const difficulty: TriviaDifficulty = VALID_TRIVIA_DIFFICULTIES.has(
      item.difficulty as TriviaDifficulty
    )
      ? (item.difficulty as TriviaDifficulty)
      : 'medium';
    const rawSort = Number(item.sortOrder);
    const sortOrder = Number.isFinite(rawSort)
      ? Math.max(0, Math.min(10000, Math.round(rawSort)))
      : Math.max(0, Math.min(10000, idx + 1));

    result.push({
      id,
      categoryId,
      question,
      answerA,
      answerB,
      answerC,
      answerD,
      correctAnswer,
      difficulty,
      sortOrder,
    });
  });

  result.sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.id.localeCompare(b.id));
  return result.slice(0, 500);
}

function isValidOpaqueId(value: unknown, minLen = 1, maxLen = 128): value is string {
  return (
    typeof value === 'string' &&
    value.length >= minLen &&
    value.length <= maxLen &&
    /^[a-zA-Z0-9_-]+$/.test(value)
  );
}

function isStockNetworkAd(ad: Partial<AdminNetworkAd>): boolean {
  const url = (ad.mediaUrl ?? '').trim();
  return ad.id === 'net-ad-1' || ad.id === 'net-ad-2' || url.startsWith('/src/assets/images/');
}

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
};

const EXT_TO_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
};

async function ensureStorage(): Promise<void> {
  try {
    await fs.mkdir(MEDIA_DIR, { recursive: true });
    try {
      const raw = await fs.readFile(STATE_FILE, 'utf8');
      const parsed = JSON.parse(raw) as { state?: PortalState; version?: number };
      if (parsed?.state) {
        const cleaned = stripLegacyMockPortalState(parsed.state);
        publishedState = cleaned;
        stateVersion = typeof parsed.version === 'number' ? parsed.version : 1;
        if (
          cleaned.promotions.length !== parsed.state.promotions.length ||
          cleaned.menuItems.length !== parsed.state.menuItems.length ||
          cleaned.specials.length !== parsed.state.specials.length ||
          JSON.stringify(cleaned.categories) !== JSON.stringify(parsed.state.categories) ||
          cleaned.adMonetization?.rotationRatioLabel !==
            parsed.state.adMonetization?.rotationRatioLabel
        ) {
          await persistState();
        }
      }
    } catch {
      await persistState();
    }

    try {
      const rawAds = await fs.readFile(NETWORK_ADS_FILE, 'utf8');
      const parsedAds = JSON.parse(rawAds) as { ads?: AdminNetworkAd[]; version?: number };
      if (Array.isArray(parsedAds?.ads)) {
        const cleaned = parsedAds.ads.filter((ad) => !isStockNetworkAd(ad));
        networkAdsState = cleaned;
        networkAdsVersion = typeof parsedAds.version === 'number' ? parsedAds.version : 1;
        if (cleaned.length !== parsedAds.ads.length) {
          await persistNetworkAds();
        }
      }
    } catch {
      await persistNetworkAds();
    }

    try {
      const rawGames = await fs.readFile(STORE_GAMES_FILE, 'utf8');
      const parsedGames = JSON.parse(rawGames) as { games?: StoreGameRecord[]; version?: number };
      if (Array.isArray(parsedGames?.games) && parsedGames.games.length > 0) {
        storeGamesState = DEFAULT_STORE_GAMES.map((fallback) => {
          const existing = parsedGames.games!.find((g) => g && g.id === fallback.id);
          return existing ? { ...fallback, ...existing, id: fallback.id } : structuredClone(fallback);
        });
        storeGamesVersion = typeof parsedGames.version === 'number' ? parsedGames.version : 1;
        if (storeGamesState.length !== parsedGames.games.length) {
          await persistStoreGames();
        }
      }
    } catch {
      await persistStoreGames();
    }

    try {
      const rawTrivia = await fs.readFile(TRIVIA_QUESTIONS_FILE, 'utf8');
      const parsedTrivia = JSON.parse(rawTrivia) as {
        questions?: unknown;
        version?: number;
        seeded?: boolean;
        seedVersion?: number;
      };
      if (Array.isArray(parsedTrivia?.questions)) {
        const sanitized = sanitizeServerTriviaQuestions(parsedTrivia.questions);
        const currentSeedVersion =
          typeof parsedTrivia.seedVersion === 'number' ? parsedTrivia.seedVersion : 1;

        if (sanitized.length === 0 && !parsedTrivia.seeded) {
          triviaQuestionsState = structuredClone(INITIAL_TRIVIA_QUESTIONS);
          await persistTriviaQuestions();
        } else if (currentSeedVersion < TRIVIA_SEED_VERSION) {
          const existingIds = new Set(sanitized.map((q) => q.id));
          const additions = INITIAL_TRIVIA_QUESTIONS.filter((q) => !existingIds.has(q.id));
          triviaQuestionsState = sanitizeServerTriviaQuestions([...sanitized, ...additions]);
          triviaQuestionsVersion =
            (typeof parsedTrivia.version === 'number' ? parsedTrivia.version : 1) + 1;
          await persistTriviaQuestions();
        } else {
          triviaQuestionsState = sanitized;
          triviaQuestionsVersion =
            typeof parsedTrivia.version === 'number' ? parsedTrivia.version : 1;
        }
      }
    } catch {
      await persistTriviaQuestions();
    }

    try {
      const rawSessions = await fs.readFile(KIOSK_SESSIONS_FILE, 'utf8');
      const list = JSON.parse(rawSessions) as PendingPairingSession[];
      if (Array.isArray(list)) {
        const now = Date.now();
        list.forEach((s) => {
          if (s && isValidOpaqueId(s.hardwareId, 8, 128) && s.expiresAt > now) {
            pairingSessions.set(s.hardwareId, s);
          }
        });
      }
    } catch {
      // No saved pairing sessions yet
    }

    try {
      const rawLinks = await fs.readFile(KIOSK_LINKS_FILE, 'utf8');
      const list = JSON.parse(rawLinks) as ServerKioskLink[];
      if (Array.isArray(list)) {
        list.forEach((link) => {
          if (link && isValidOpaqueId(link.kioskToken, 16, 128)) {
            kioskLinks.set(link.kioskToken, link);
          }
        });
      }
    } catch {
      // No saved kiosk links yet
    }

    try {
      const rawDisplays = await fs.readFile(KIOSK_DISPLAYS_FILE, 'utf8');
      const list = JSON.parse(rawDisplays) as ServerKioskDisplay[];
      if (Array.isArray(list)) {
        list.forEach((disp) => {
          if (disp && isValidOpaqueId(disp.displayKey, 16, 128)) {
            kioskDisplays.set(disp.displayKey, disp);
          }
        });
      }
    } catch {
      // No saved kiosk displays yet
    }
  } catch (err) {
    console.warn('Persistent disk storage unavailable, using in-memory state:', err);
  }
}

async function persistState(): Promise<void> {
  try {
    await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.writeFile(
      STATE_FILE,
      JSON.stringify({ state: publishedState, version: stateVersion }, null, 2),
      'utf8'
    );
  } catch (err) {
    console.error('Failed to persist published state:', err);
  }
}

async function persistNetworkAds(): Promise<void> {
  try {
    await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.writeFile(
      NETWORK_ADS_FILE,
      JSON.stringify({ ads: networkAdsState, version: networkAdsVersion }, null, 2),
      'utf8'
    );
  } catch (err) {
    console.error('Failed to persist network ads:', err);
  }
}

async function persistStoreGames(): Promise<void> {
  try {
    await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.writeFile(
      STORE_GAMES_FILE,
      JSON.stringify({ games: storeGamesState, version: storeGamesVersion }, null, 2),
      'utf8'
    );
  } catch (err) {
    console.error('Failed to persist store games:', err);
  }
}

async function persistTriviaQuestions(): Promise<void> {
  try {
    await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.writeFile(
      TRIVIA_QUESTIONS_FILE,
      JSON.stringify(
        {
          questions: triviaQuestionsState,
          version: triviaQuestionsVersion,
          seeded: true,
          seedVersion: TRIVIA_SEED_VERSION,
        },
        null,
        2
      ),
      'utf8'
    );
  } catch (err) {
    console.error('Failed to persist trivia questions:', err);
  }
}

async function persistKioskSessions(): Promise<void> {
  try {
    await fs.mkdir(DATA_DIR, { recursive: true });
    const now = Date.now();
    const active = Array.from(pairingSessions.values()).filter((s) => s.expiresAt > now);
    await fs.writeFile(KIOSK_SESSIONS_FILE, JSON.stringify(active, null, 2), 'utf8');
  } catch (err) {
    console.error('Failed to persist kiosk pairing sessions:', err);
  }
}

async function persistKioskLinks(): Promise<void> {
  try {
    await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.writeFile(
      KIOSK_LINKS_FILE,
      JSON.stringify(Array.from(kioskLinks.values()), null, 2),
      'utf8'
    );
  } catch (err) {
    console.error('Failed to persist kiosk links:', err);
  }
}

async function persistKioskDisplays(): Promise<void> {
  try {
    await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.writeFile(
      KIOSK_DISPLAYS_FILE,
      JSON.stringify(Array.from(kioskDisplays.values()), null, 2),
      'utf8'
    );
  } catch (err) {
    console.error('Failed to persist kiosk displays:', err);
  }
}

function generateUniqueSixDigitPin(): string {
  const usedPins = new Set(
    Array.from(pairingSessions.values())
      .filter((s) => s.status === 'waiting' && s.expiresAt > Date.now())
      .map((s) => s.pin)
  );
  for (let i = 0; i < 40; i++) {
    const candidate = String(crypto.randomInt(100000, 1000000));
    if (!usedPins.has(candidate)) {
      return candidate;
    }
  }
  return String(crypto.randomInt(100000, 1000000));
}

function sanitizePublicDisplayState(incoming: PortalState, clientId: string): PortalState {
  const cleaned = stripLegacyMockPortalState(incoming);
  const safeGoogleReview = cleaned.googleReview
    ? {
        ...cleaned.googleReview,
        connectedGoogleEmail: '',
      }
    : undefined;
  return {
    venue: {
      clientId,
      name: (cleaned.venue.name || 'Venue').slice(0, 120),
      tagline: (cleaned.venue.tagline || '').slice(0, 160),
      unitCount: Math.max(0, Math.round(cleaned.venue.unitCount || 0)),
      monthlyBaseFeePerUnit: cleaned.venue.monthlyBaseFeePerUnit || 15,
      accentTheme: cleaned.venue.accentTheme || 'amber',
      lastPublishedAt: cleaned.venue.lastPublishedAt || new Date().toISOString(),
    },
    devices: [],
    promotions: cleaned.promotions,
    categories: cleaned.categories,
    menuItems: cleaned.menuItems,
    specials: cleaned.specials,
    ...(safeGoogleReview ? { googleReview: safeGoogleReview } : {}),
    adMonetization: cleaned.adMonetization,
  };
}

function broadcastEvent(eventName: string, payload: unknown): void {
  const data = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const [id, client] of sseClients.entries()) {
    try {
      client.res.write(data);
    } catch {
      sseClients.delete(id);
    }
  }
}

function sendKioskEventToHardware(hardwareId: string, eventName: string, payload: unknown): void {
  const data = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const [id, client] of sseClients.entries()) {
    if (client.hardwareId === hardwareId) {
      try {
        client.res.write(data);
      } catch {
        sseClients.delete(id);
      }
    }
  }
}

function sendKioskEventToToken(kioskToken: string, eventName: string, payload: unknown): void {
  const data = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const [id, client] of sseClients.entries()) {
    if (client.kioskToken === kioskToken) {
      try {
        client.res.write(data);
      } catch {
        sseClients.delete(id);
      }
    }
  }
}

function sendKioskEventToDisplayKey(displayKey: string, eventName: string, payload: unknown): void {
  const data = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const [id, client] of sseClients.entries()) {
    if (!client.kioskToken) continue;
    const link = kioskLinks.get(client.kioskToken);
    if (link && link.displayKey === displayKey) {
      try {
        client.res.write(data);
      } catch {
        sseClients.delete(id);
      }
    }
  }
}

function checkAndRecordClaimFailure(actorKey: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const entry = claimFailureTracker.get(actorKey);
  if (!entry || entry.resetAt <= now) {
    return { allowed: true, retryAfterSec: 0 };
  }
  if (entry.count >= MAX_CLAIM_FAILURES) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
    };
  }
  return { allowed: true, retryAfterSec: 0 };
}

function recordClaimFailure(actorKey: string): void {
  const now = Date.now();
  const entry = claimFailureTracker.get(actorKey);
  if (!entry || entry.resetAt <= now) {
    claimFailureTracker.set(actorKey, { count: 1, resetAt: now + CLAIM_RATE_WINDOW_MS });
  } else {
    entry.count += 1;
  }
}

function broadcastTriviaNightSnapshot(
  clientId: string,
  snapshot: TriviaNightLiveSnapshot
): void {
  const wsPayload = JSON.stringify({ type: 'snapshot', snapshot });
  const wsSubs = triviaWsClients.get(clientId);
  if (wsSubs) {
    for (const socket of wsSubs) {
      if (socket.readyState === 1) {
        try {
          socket.send(wsPayload);
        } catch {
          wsSubs.delete(socket);
        }
      }
    }
  }

  const ssePayload = `event: snapshot\ndata: ${JSON.stringify(snapshot)}\n\n`;
  for (const [id, client] of triviaSseClients.entries()) {
    if (client.clientId === clientId) {
      try {
        client.res.write(ssePayload);
      } catch {
        triviaSseClients.delete(id);
      }
    }
  }
}

const triviaNightEngine = new TriviaNightEngine({
  storageFile: TRIVIA_NIGHT_FILE,
  getQuestionsBank: () => triviaQuestionsState,
  onRoomChanged: (clientId, snapshot) => {
    broadcastTriviaNightSnapshot(clientId, snapshot);
  },
});

async function authorizeDeviceOrFirebase(
  req: Request,
  clientId: string
): Promise<{ authorized: boolean; uid?: string; email?: string }> {
  const kioskTokenRaw =
    req.headers['x-kiosk-token'] ||
    req.query?.kioskToken ||
    (req.body && typeof req.body === 'object' ? (req.body as { kioskToken?: unknown }).kioskToken : '');

  if (typeof kioskTokenRaw === 'string' && isValidOpaqueId(kioskTokenRaw, 16, 128)) {
    const link = kioskLinks.get(kioskTokenRaw);
    if (link && link.clientId === clientId && link.status === 'active') {
      return { authorized: true };
    }
  }

  const header = req.headers.authorization || '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  const idToken = match?.[1]?.trim();
  if (idToken) {
    try {
      const decoded = await adminAuth.verifyIdToken(idToken);
      return {
        authorized: true,
        uid: decoded.uid,
        email: typeof decoded.email === 'string' ? decoded.email : '',
      };
    } catch {
      return { authorized: false };
    }
  }

  return { authorized: false };
}

function canManageClientTriviaNight(
  clientId: string,
  authUser: DecodedIdToken
): boolean {
  const email = typeof authUser.email === 'string' ? authUser.email.toLowerCase() : '';
  if (email === 'martynocoaching@gmail.com') return true;
  const analytics = triviaNightEngine.getAnalyticsForClient(clientId);
  const activeChallenge = analytics.challenges[0];
  if (!activeChallenge) return true;
  if (!activeChallenge.createdByUid || activeChallenge.createdByUid === authUser.uid) {
    return true;
  }
  if (
    activeChallenge.clientContactEmail &&
    email &&
    activeChallenge.clientContactEmail.toLowerCase() === email
  ) {
    return true;
  }
  return false;
}

async function startServer(): Promise<void> {
  await ensureStorage();
  await triviaNightEngine.init();

  const tickInterval = setInterval(() => {
    triviaNightEngine.tick(Date.now());
  }, 500);
  tickInterval.unref?.();

  const app = express();
  const httpServer = createHttpServer(app);
  const triviaWss = new WebSocketServer({ noServer: true });

  triviaWss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
    try {
      const parsed = new URL(req.url || '/', 'http://localhost');
      const clientId = parsed.searchParams.get('clientId') || '';
      const kioskToken = parsed.searchParams.get('kioskToken') || '';
      if (!isValidOpaqueId(clientId, 1, 128)) {
        ws.close(4001, 'Invalid clientId');
        return;
      }
      if (kioskToken) {
        const link = kioskLinks.get(kioskToken);
        if (!link || link.clientId !== clientId || link.status !== 'active') {
          ws.close(4003, 'Invalid or paused kiosk token');
          return;
        }
      }

      let subs = triviaWsClients.get(clientId);
      if (!subs) {
        subs = new Set();
        triviaWsClients.set(clientId, subs);
      }
      subs.add(ws);

      const snapshot = triviaNightEngine.buildSnapshot(clientId);
      if (ws.readyState === 1) {
        ws.send(JSON.stringify({ type: 'snapshot', snapshot }));
      }

      ws.on('close', () => {
        subs?.delete(ws);
        if (subs && subs.size === 0) {
          triviaWsClients.delete(clientId);
        }
      });
      ws.on('error', () => {
        subs?.delete(ws);
      });
    } catch {
      ws.close(4000, 'Connection error');
    }
  });

  httpServer.on('upgrade', (request, socket, head) => {
    try {
      const pathname = new URL(request.url || '/', 'http://localhost').pathname;
      if (pathname === '/ws/trivia-night') {
        triviaWss.handleUpgrade(request, socket, head, (ws) => {
          triviaWss.emit('connection', ws, request);
        });
      }
    } catch {
      // Ignore malformed upgrade URLs
    }
  });

  // Raw binary media upload endpoint (supports images and videos up to 50MB)
  app.post(
    '/api/media',
    express.raw({ type: '*/*', limit: '50mb' }),
    async (req: Request, res: Response) => {
      try {
        const buffer = req.body;
        if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
          res.status(400).json({ error: 'Empty media payload' });
          return;
        }

        const contentType = String(req.headers['content-type'] || 'application/octet-stream')
          .split(';')[0]
          .trim()
          .toLowerCase();
        const ext = MIME_TO_EXT[contentType] || 'bin';
        const filename = `media_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`;
        const filePath = path.join(MEDIA_DIR, filename);

        await fs.writeFile(filePath, buffer);
        res.json({
          filename,
          url: `/api/media/${filename}`,
          size: buffer.length,
        });
      } catch (err) {
        console.error('Media upload failed:', err);
        res.status(500).json({ error: 'Failed to store uploaded media' });
      }
    }
  );

  // List uploaded media files stored on disk for client media management
  app.get('/api/media', async (_req: Request, res: Response) => {
    try {
      await fs.mkdir(MEDIA_DIR, { recursive: true });
      const entries = await fs.readdir(MEDIA_DIR, { withFileTypes: true });
      const files = await Promise.all(
        entries
          .filter((entry) => entry.isFile() && !entry.name.startsWith('.'))
          .map(async (entry) => {
            const filePath = path.join(MEDIA_DIR, entry.name);
            const stat = await fs.stat(filePath);
            const ext = path.extname(entry.name).slice(1).toLowerCase();
            const isVideo = ext === 'mp4' || ext === 'webm' || ext === 'mov';
            return {
              filename: entry.name,
              url: `/api/media/${entry.name}`,
              kind: isVideo ? ('video' as const) : ('image' as const),
              mimeType: EXT_TO_MIME[ext] || 'application/octet-stream',
              size: stat.size,
              createdAt: stat.birthtimeMs || stat.mtimeMs,
              updatedAt: stat.mtimeMs,
            };
          })
      );
      files.sort((a, b) => b.createdAt - a.createdAt);
      res.json({ files });
    } catch (err) {
      console.error('Failed to list stored media:', err);
      res.status(500).json({ error: 'Failed to list stored media' });
    }
  });

  // Serve uploaded media assets cleanly across tabs and devices
  app.get('/api/media/:filename', async (req: Request, res: Response) => {
    const safeName = path.basename(req.params.filename);
    const filePath = path.resolve(MEDIA_DIR, safeName);
    if (!filePath.startsWith(path.resolve(MEDIA_DIR) + path.sep)) {
      res.status(400).json({ error: 'Invalid media path' });
      return;
    }
    try {
      const data = await fs.readFile(filePath);
      const ext = path.extname(safeName).slice(1).toLowerCase();
      const mime = EXT_TO_MIME[ext] || 'application/octet-stream';
      res.setHeader('Content-Type', mime);
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.send(data);
    } catch {
      res.status(404).json({ error: 'Media asset not found' });
    }
  });

  // Delete an uploaded media asset stored on disk
  app.delete('/api/media/:filename', async (req: Request, res: Response) => {
    const safeName = path.basename(req.params.filename || '');
    if (!safeName || safeName === '.' || safeName === '..') {
      res.status(400).json({ error: 'Invalid media filename' });
      return;
    }
    const filePath = path.resolve(MEDIA_DIR, safeName);
    if (!filePath.startsWith(path.resolve(MEDIA_DIR) + path.sep)) {
      res.status(400).json({ error: 'Invalid media path' });
      return;
    }
    try {
      await fs.unlink(filePath);
      res.json({ ok: true, filename: safeName });
    } catch {
      res.status(404).json({ error: 'Media asset not found' });
    }
  });

  app.use(express.json({ limit: '15mb' }));

  // --- Kiosk Device Pairing & Multi-Tenant Live Sync API ---

  // Public (tablet setup only): Create or refresh a 6-digit pairing session for this hardware device
  app.post('/api/kiosk/pair-session', async (req: Request, res: Response) => {
    const hardwareId = req.body?.hardwareId;
    const forceRefresh = Boolean(req.body?.forceRefresh);
    if (!isValidOpaqueId(hardwareId, 8, 128)) {
      res.status(400).json({ error: 'Invalid hardware identifier' });
      return;
    }

    const now = Date.now();
    const existingSession = pairingSessions.get(hardwareId);
    if (
      !forceRefresh &&
      existingSession &&
      existingSession.expiresAt > now + 15000 &&
      existingSession.status === 'waiting'
    ) {
      res.json({
        hardwareId: existingSession.hardwareId,
        pin: existingSession.pin,
        expiresAt: existingSession.expiresAt,
      });
      return;
    }

    const nextSession: PendingPairingSession = {
      hardwareId,
      pin: generateUniqueSixDigitPin(),
      status: 'waiting',
      createdAt: now,
      expiresAt: now + PAIR_PIN_TTL_MS,
    };
    pairingSessions.set(hardwareId, nextSession);
    await persistKioskSessions();

    res.json({
      hardwareId: nextSession.hardwareId,
      pin: nextSession.pin,
      expiresAt: nextSession.expiresAt,
    });
  });

  // Public (tablet status poll): Inspect pairing or paired display state for a single hardwareId or kioskToken
  app.get('/api/kiosk/session-status', (req: Request, res: Response) => {
    const kioskToken = typeof req.query.kioskToken === 'string' ? req.query.kioskToken : '';
    const hardwareId = typeof req.query.hardwareId === 'string' ? req.query.hardwareId : '';

    if (kioskToken) {
      if (!isValidOpaqueId(kioskToken, 16, 128)) {
        res.status(400).json({ error: 'Invalid device token' });
        return;
      }
      const link = kioskLinks.get(kioskToken);
      if (!link) {
        res.json({ status: 'unpaired' });
        return;
      }
      const display = kioskDisplays.get(link.displayKey);
      res.json({
        status: link.status,
        link,
        state: display?.state ?? null,
        networkAds: display?.state.adMonetization.optedIn ? networkAdsState : [],
        storeGames: storeGamesState,
        triviaQuestions: triviaQuestionsState,
      });
      return;
    }

    if (hardwareId) {
      if (!isValidOpaqueId(hardwareId, 8, 128)) {
        res.status(400).json({ error: 'Invalid hardware identifier' });
        return;
      }
      const session = pairingSessions.get(hardwareId);
      if (!session) {
        res.json({ status: 'expired' });
        return;
      }
      if (session.status === 'paired' && session.binding) {
        res.json({
          status: 'paired',
          binding: session.binding,
        });
        return;
      }
      if (session.expiresAt <= Date.now()) {
        res.json({ status: 'expired' });
        return;
      }
      res.json({
        status: 'waiting',
        pin: session.pin,
        expiresAt: session.expiresAt,
      });
      return;
    }

    res.status(400).json({ error: 'Missing device query parameter' });
  });

  // Authenticated (Client Dashboard): Claim an unpaired tabletop screen by 6-digit PIN
  app.post(
    '/api/kiosk/claim',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser?.uid || req.ip || 'unknown';
      const rateCheck = checkAndRecordClaimFailure(uid);
      if (!rateCheck.allowed) {
        res.status(429).json({
          error: `Too many pairing attempts. Try again in ${rateCheck.retryAfterSec}s.`,
        });
        return;
      }

      const rawPin = String(req.body?.pin ?? '').replace(/\D/g, '');
      const clientId = req.body?.clientId;
      const publicDisplayKey = req.body?.publicDisplayKey;
      const deviceName = String(req.body?.deviceName ?? '').trim().slice(0, 100);
      const locationZone = String(req.body?.locationZone ?? 'Main Dining').trim().slice(0, 80);
      const orientation: ScreenOrientation =
        req.body?.orientation === 'landscape-10' ? 'landscape-10' : 'portrait-9-16';
      const venueName = String(req.body?.venueName ?? 'Venue').trim().slice(0, 120);

      if (!/^\d{6}$/.test(rawPin)) {
        recordClaimFailure(uid);
        res.status(400).json({ error: 'Enter the 6-digit PIN displayed on the tabletop screen.' });
        return;
      }

      if (!isValidOpaqueId(clientId, 1, 128) || !isValidOpaqueId(publicDisplayKey, 16, 128)) {
        res.status(400).json({ error: 'Missing venue workspace identifiers.' });
        return;
      }

      const now = Date.now();
      let matchedSession: PendingPairingSession | null = null;
      for (const session of pairingSessions.values()) {
        if (session.status === 'waiting' && session.expiresAt > now && session.pin === rawPin) {
          matchedSession = session;
          break;
        }
      }

      if (!matchedSession) {
        recordClaimFailure(uid);
        res.status(404).json({
          error:
            'No active tabletop screen matched that 6-digit PIN. Confirm the screen is on and refresh the code if expired.',
        });
        return;
      }

      claimFailureTracker.delete(uid);

      const deviceId = `dev_${crypto.randomBytes(6).toString('hex')}`;
      const kioskToken = `ktok_${crypto.randomBytes(16).toString('hex')}`;
      const assignedName = deviceName || 'Table Screen';
      const binding: KioskBinding = {
        kioskToken,
        displayKey: publicDisplayKey,
        clientId,
        deviceId,
        deviceName: assignedName,
        locationZone: locationZone || 'Main Dining',
        orientation,
        venueName: venueName || 'Venue',
      };

      const linkRecord: ServerKioskLink = {
        ...binding,
        status: 'active',
        updatedAt: new Date().toISOString(),
      };

      kioskLinks.set(kioskToken, linkRecord);
      matchedSession.status = 'paired';
      matchedSession.binding = binding;
      matchedSession.expiresAt = now + 5 * 60 * 1000;

      await Promise.all([persistKioskLinks(), persistKioskSessions()]);

      const display = kioskDisplays.get(publicDisplayKey);
      sendKioskEventToHardware(matchedSession.hardwareId, 'paired', {
        binding,
        link: linkRecord,
        state: display?.state ?? null,
        networkAds: display?.state.adMonetization.optedIn ? networkAdsState : [],
        storeGames: storeGamesState,
        triviaQuestions: triviaQuestionsState,
      });

      res.json({
        ok: true,
        deviceId,
        kioskToken,
        displayKey: publicDisplayKey,
        pairingCode: rawPin,
        binding,
      });
    }
  );

  // Authenticated (Client Dashboard): Push live edits to paired screens for this client
  app.post(
    '/api/kiosk/publish-client',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const clientId = req.body?.clientId;
      const displayKey = req.body?.displayKey;
      const incomingState = req.body?.state as PortalState | undefined;
      const devicesMeta = Array.isArray(req.body?.devices)
        ? (req.body.devices as Array<{
            id: string;
            kioskToken?: string;
            name?: string;
            locationZone?: string;
            orientation?: ScreenOrientation;
            status?: ScreenStatus;
          }>)
        : [];

      if (
        !isValidOpaqueId(clientId, 1, 128) ||
        !isValidOpaqueId(displayKey, 16, 128) ||
        !incomingState ||
        !incomingState.venue
      ) {
        res.status(400).json({ error: 'Invalid client display sync payload' });
        return;
      }

      const sanitized = sanitizePublicDisplayState(incomingState, clientId);
      const prevDisplay = kioskDisplays.get(displayKey);
      const nextVersion = (prevDisplay?.version ?? 0) + 1;
      const nextDisplay: ServerKioskDisplay = {
        displayKey,
        clientId,
        state: sanitized,
        version: nextVersion,
        updatedAt: new Date().toISOString(),
      };
      kioskDisplays.set(displayKey, nextDisplay);

      let linksChanged = false;
      for (const dev of devicesMeta) {
        if (!dev.kioskToken || !isValidOpaqueId(dev.kioskToken, 16, 128)) continue;
        const existingLink = kioskLinks.get(dev.kioskToken);
        const nextLink: ServerKioskLink = {
          kioskToken: dev.kioskToken,
          displayKey,
          clientId,
          deviceId: dev.id || existingLink?.deviceId || 'device',
          deviceName: (dev.name || existingLink?.deviceName || 'Screen').slice(0, 100),
          locationZone: (dev.locationZone || existingLink?.locationZone || 'Main Dining').slice(0, 80),
          orientation: dev.orientation === 'landscape-10' ? 'landscape-10' : 'portrait-9-16',
          status: dev.status === 'paused' ? 'paused' : 'active',
          venueName: sanitized.venue.name,
          updatedAt: new Date().toISOString(),
        };
        kioskLinks.set(dev.kioskToken, nextLink);
        linksChanged = true;
        sendKioskEventToToken(dev.kioskToken, 'link-updated', { link: nextLink });
      }

      await Promise.all([
        persistKioskDisplays(),
        linksChanged ? persistKioskLinks() : Promise.resolve(),
      ]);

      sendKioskEventToDisplayKey(displayKey, 'display-updated', {
        state: sanitized,
        version: nextVersion,
        networkAds: sanitized.adMonetization.optedIn ? networkAdsState : [],
      });

      res.json({
        ok: true,
        displayKey,
        version: nextVersion,
      });
    }
  );

  // Authenticated (Client Dashboard): Unpair a hardware screen remotely
  app.post(
    '/api/kiosk/unpair',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const clientId = req.body?.clientId;
      const kioskToken = req.body?.kioskToken;
      const deviceId = req.body?.deviceId;

      if (!isValidOpaqueId(clientId, 1, 128)) {
        res.status(400).json({ error: 'Invalid clientId' });
        return;
      }

      const tokensToRemove: string[] = [];
      if (isValidOpaqueId(kioskToken, 16, 128)) {
        const existingLink = kioskLinks.get(kioskToken);
        if (!existingLink || existingLink.clientId === clientId) {
          tokensToRemove.push(kioskToken);
        }
      } else if (isValidOpaqueId(deviceId, 1, 128)) {
        for (const [token, link] of kioskLinks.entries()) {
          if (link.clientId === clientId && link.deviceId === deviceId) {
            tokensToRemove.push(token);
          }
        }
      }

      for (const token of tokensToRemove) {
        kioskLinks.delete(token);
        for (const [hwId, session] of pairingSessions.entries()) {
          if (session.binding?.kioskToken === token) {
            pairingSessions.delete(hwId);
          }
        }
        sendKioskEventToToken(token, 'unpaired', { reason: 'dashboard_removed' });
      }

      await Promise.all([persistKioskLinks(), persistKioskSessions()]);
      res.json({ ok: true, unpairedCount: tokensToRemove.length });
    }
  );

  // Targeted real-time SSE stream for /emulator displays (by hardwareId and/or kioskToken)
  app.get('/api/kiosk/stream', (req: Request, res: Response) => {
    const hardwareId =
      typeof req.query.hardwareId === 'string' && isValidOpaqueId(req.query.hardwareId, 8, 128)
        ? req.query.hardwareId
        : undefined;
    const kioskToken =
      typeof req.query.kioskToken === 'string' && isValidOpaqueId(req.query.kioskToken, 16, 128)
        ? req.query.kioskToken
        : undefined;

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const connId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    sseClients.set(connId, { id: connId, hardwareId, kioskToken, res });

    const link = kioskToken ? kioskLinks.get(kioskToken) : undefined;
    const display = link ? kioskDisplays.get(link.displayKey) : undefined;
    const session = hardwareId ? pairingSessions.get(hardwareId) : undefined;

    res.write(
      `event: init\ndata: ${JSON.stringify({
        link: link ?? null,
        state: display?.state ?? null,
        session:
          session && session.status === 'paired' && session.binding
            ? { status: 'paired', binding: session.binding }
            : null,
        networkAds:
          display?.state.adMonetization.optedIn || !kioskToken ? networkAdsState : [],
        storeGames: storeGamesState,
        triviaQuestions: triviaQuestionsState,
      })}\n\n`
    );

    const heartbeat = setInterval(() => {
      try {
        res.write(`: heartbeat ${Date.now()}\n\n`);
      } catch {
        clearInterval(heartbeat);
        sseClients.delete(connId);
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(heartbeat);
      sseClients.delete(connId);
    });
  });

  // Authoritative published device state (legacy / preview compatibility)
  app.get('/api/emulator/state', (_req: Request, res: Response) => {
    res.json({
      state: publishedState,
      version: stateVersion,
      networkAds: networkAdsState,
      networkAdsVersion,
      storeGames: storeGamesState,
      storeGamesVersion,
      triviaQuestions: triviaQuestionsState,
      triviaQuestionsVersion,
    });
  });

  // Super Admin sponsored ad network feed
  app.get('/api/network-ads', (_req: Request, res: Response) => {
    res.json({
      ads: networkAdsState,
      version: networkAdsVersion,
    });
  });

  app.post('/api/network-ads', async (req: Request, res: Response) => {
    const incomingAds = req.body?.ads as AdminNetworkAd[] | undefined;
    if (!Array.isArray(incomingAds)) {
      res.status(400).json({ error: 'Invalid network ads payload' });
      return;
    }

    networkAdsState = incomingAds.filter((ad) => !isStockNetworkAd(ad));
    networkAdsVersion += 1;

    await persistNetworkAds();
    broadcastEvent('network-ads', { ads: networkAdsState, version: networkAdsVersion });

    res.json({
      ok: true,
      version: networkAdsVersion,
      count: networkAdsState.length,
    });
  });

  // Super Admin Game Store feed
  app.get('/api/games', (_req: Request, res: Response) => {
    res.json({
      games: storeGamesState,
      version: storeGamesVersion,
    });
  });

  app.post('/api/games', async (req: Request, res: Response) => {
    const incomingGames = req.body?.games as StoreGameRecord[] | undefined;
    if (!Array.isArray(incomingGames)) {
      res.status(400).json({ error: 'Invalid games store payload' });
      return;
    }

    const sanitized: StoreGameRecord[] = DEFAULT_STORE_GAMES.map((fallback) => {
      const g = incomingGames.find(
        (item) =>
          item &&
          (item.id === 'tic-tac-toe' ||
            item.id === 'connect-4' ||
            item.id === 'trivia' ||
            item.id === 'trivia-night') &&
          item.id === fallback.id
      );
      if (!g) return structuredClone(fallback);
      return {
        id: fallback.id,
        title: String(g.title || fallback.title).slice(0, 80),
        subtitle: String(g.subtitle || fallback.subtitle).slice(0, 120),
        description: String(g.description || fallback.description).slice(0, 400),
        playersLabel: String(g.playersLabel || fallback.playersLabel).slice(0, 40),
        enabled: g.enabled !== false,
        targetScope: g.targetScope === 'selected' ? 'selected' : 'all',
        targetClientIds: Array.isArray(g.targetClientIds)
          ? g.targetClientIds.map((id) => String(id).slice(0, 128)).slice(0, 100)
          : [],
      };
    });

    storeGamesState = sanitized.length > 0 ? sanitized : structuredClone(DEFAULT_STORE_GAMES);
    storeGamesVersion += 1;

    await persistStoreGames();
    broadcastEvent('store-games', { games: storeGamesState, version: storeGamesVersion });

    res.json({
      ok: true,
      version: storeGamesVersion,
      count: storeGamesState.length,
    });
  });

  // Super Admin Trivia Questions table feed
  app.get('/api/trivia-questions', (_req: Request, res: Response) => {
    res.json({
      questions: triviaQuestionsState,
      version: triviaQuestionsVersion,
    });
  });

  app.post('/api/trivia-questions', async (req: Request, res: Response) => {
    const incomingQuestions = req.body?.questions as unknown;
    if (!Array.isArray(incomingQuestions)) {
      res.status(400).json({ error: 'Invalid trivia questions payload' });
      return;
    }

    triviaQuestionsState = sanitizeServerTriviaQuestions(incomingQuestions);
    triviaQuestionsVersion += 1;

    await persistTriviaQuestions();
    broadcastEvent('trivia-questions', {
      questions: triviaQuestionsState,
      version: triviaQuestionsVersion,
    });

    res.json({
      ok: true,
      version: triviaQuestionsVersion,
      count: triviaQuestionsState.length,
    });
  });

  // --- Synchronized Multi-Device Trivia Night API ---

  // Host (Client Portal / Admin): Create or launch a venue Trivia Night challenge
  app.post(
    '/api/trivia-night/challenge',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const authUser = req.authUser;
      const clientId = req.body?.clientId;
      if (!authUser || !isValidOpaqueId(clientId, 1, 128)) {
        res.status(400).json({ error: 'Invalid clientId for Trivia Night challenge' });
        return;
      }
      if (!canManageClientTriviaNight(clientId, authUser)) {
        res.status(403).json({ error: 'Not authorized to configure Trivia Night for this venue' });
        return;
      }

      try {
        const result = triviaNightEngine.createOrUpdateChallenge({
          clientId,
          createdByUid: authUser.uid,
          clientContactEmail: typeof authUser.email === 'string' ? authUser.email : '',
          title: String(req.body?.title || 'Trivia Night'),
          categoryId: String(req.body?.categoryId || 'all'),
          difficulty: String(req.body?.difficulty || 'all'),
          answerTimeSec: Number(req.body?.answerTimeSec ?? 15),
          questionCount: Number(req.body?.questionCount ?? 10),
          breakAfterQuestions: Number(req.body?.breakAfterQuestions ?? 0),
          breakDurationSec: Number(req.body?.breakDurationSec ?? 0),
          startTimeIso: String(req.body?.startTimeIso || new Date().toISOString()),
          startImmediately: Boolean(req.body?.startImmediately),
        });
        res.json({
          ok: true,
          challenge: {
            ...result.challenge,
            questions: undefined,
          },
          snapshot: result.snapshot,
        });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Unable to create Trivia Night challenge',
        });
      }
    }
  );

  // Host (Client Portal / Admin): Control active challenge ('start-now' | 'end' | 'reset')
  app.post(
    '/api/trivia-night/challenge/action',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const authUser = req.authUser;
      const clientId = req.body?.clientId;
      const action = req.body?.action;
      if (
        !authUser ||
        !isValidOpaqueId(clientId, 1, 128) ||
        (action !== 'start-now' && action !== 'end' && action !== 'reset')
      ) {
        res.status(400).json({ error: 'Invalid Trivia Night action payload' });
        return;
      }
      if (!canManageClientTriviaNight(clientId, authUser)) {
        res.status(403).json({ error: 'Not authorized to control Trivia Night for this venue' });
        return;
      }

      try {
        const snapshot = triviaNightEngine.performHostAction(clientId, action);
        res.json({ ok: true, snapshot });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Unable to execute Trivia Night action',
        });
      }
    }
  );

  // Host (Client Portal / Admin): Fetch team demographics & scores analytics for this client
  app.get(
    '/api/trivia-night/analytics',
    requireFirebaseAuth,
    (req: AuthenticatedRequest, res: Response) => {
      const authUser = req.authUser;
      const clientId = typeof req.query.clientId === 'string' ? req.query.clientId : '';
      if (!authUser || !isValidOpaqueId(clientId, 1, 128)) {
        res.status(400).json({ error: 'Invalid clientId' });
        return;
      }
      if (!canManageClientTriviaNight(clientId, authUser)) {
        res.status(403).json({ error: 'Not authorized to view Trivia Night analytics' });
        return;
      }

      const analytics = triviaNightEngine.getAnalyticsForClient(clientId);
      res.json({
        snapshot: triviaNightEngine.buildSnapshot(clientId),
        ...analytics,
      });
    }
  );

  // Device or Host Preview: Fetch current Trivia Night room snapshot
  app.get('/api/trivia-night/state', async (req: Request, res: Response) => {
    const clientId = typeof req.query.clientId === 'string' ? req.query.clientId : '';
    if (!isValidOpaqueId(clientId, 1, 128)) {
      res.status(400).json({ error: 'Invalid clientId' });
      return;
    }

    const auth = await authorizeDeviceOrFirebase(req, clientId);
    if (!auth.authorized) {
      res.status(401).json({ error: 'Device pairing or authentication required' });
      return;
    }

    res.json({
      snapshot: triviaNightEngine.buildSnapshot(clientId),
    });
  });

  // Device or Host Preview: SSE stream fallback alongside /ws/trivia-night
  app.get('/api/trivia-night/stream', async (req: Request, res: Response) => {
    const clientId = typeof req.query.clientId === 'string' ? req.query.clientId : '';
    if (!isValidOpaqueId(clientId, 1, 128)) {
      res.status(400).json({ error: 'Invalid clientId' });
      return;
    }

    const auth = await authorizeDeviceOrFirebase(req, clientId);
    if (!auth.authorized) {
      res.status(401).json({ error: 'Device pairing or authentication required' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const connId = `tnsse_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    triviaSseClients.set(connId, { id: connId, clientId, res });

    const initialSnapshot = triviaNightEngine.buildSnapshot(clientId);
    res.write(`event: snapshot\ndata: ${JSON.stringify(initialSnapshot)}\n\n`);

    const heartbeat = setInterval(() => {
      try {
        res.write(`: heartbeat ${Date.now()}\n\n`);
      } catch {
        clearInterval(heartbeat);
        triviaSseClients.delete(connId);
      }
    }, 20000);

    req.on('close', () => {
      clearInterval(heartbeat);
      triviaSseClients.delete(connId);
    });
  });

  // Device or Host Preview: Register a team with player genders & age ranges
  app.post('/api/trivia-night/join', async (req: Request, res: Response) => {
    const clientId = typeof req.body?.clientId === 'string' ? req.body.clientId : '';
    if (!isValidOpaqueId(clientId, 1, 128)) {
      res.status(400).json({ error: 'Invalid clientId' });
      return;
    }

    const auth = await authorizeDeviceOrFirebase(req, clientId);
    if (!auth.authorized) {
      res.status(401).json({ error: 'Device pairing or authentication required' });
      return;
    }

    try {
      const kioskTokenRaw =
        (typeof req.headers['x-kiosk-token'] === 'string' && req.headers['x-kiosk-token']) ||
        (typeof req.body?.kioskToken === 'string' ? req.body.kioskToken : '');
      const linkedDevice =
        kioskTokenRaw && isValidOpaqueId(kioskTokenRaw, 16, 128)
          ? kioskLinks.get(kioskTokenRaw)
          : undefined;

      const deviceId =
        linkedDevice?.deviceId ||
        (typeof req.body?.deviceId === 'string' && req.body.deviceId.trim()) ||
        'table-device';
      const deviceName =
        linkedDevice?.deviceName ||
        (typeof req.body?.deviceName === 'string' && req.body.deviceName.trim()) ||
        'Table Screen';

      const players = Array.isArray(req.body?.players)
        ? (req.body.players as TriviaNightPlayer[])
        : [];

      const { team, snapshot } = triviaNightEngine.joinTeam({
        clientId,
        challengeId:
          typeof req.body?.challengeId === 'string' ? req.body.challengeId : undefined,
        teamName: String(req.body?.teamName || ''),
        players,
        deviceId,
        deviceName,
      });

      res.json({
        ok: true,
        teamId: team.id,
        teamSecret: team.teamSecret,
        teamName: team.teamName,
        snapshot,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to register team for Trivia Night',
      });
    }
  });

  // Device or Host Preview: Submit a team's answer to the current question
  app.post('/api/trivia-night/answer', async (req: Request, res: Response) => {
    const clientId = typeof req.body?.clientId === 'string' ? req.body.clientId : '';
    const teamId = typeof req.body?.teamId === 'string' ? req.body.teamId : '';
    const questionId = typeof req.body?.questionId === 'string' ? req.body.questionId : '';
    if (
      !isValidOpaqueId(clientId, 1, 128) ||
      !isValidOpaqueId(teamId, 1, 128) ||
      !isValidOpaqueId(questionId, 1, 128)
    ) {
      res.status(400).json({ error: 'Invalid Trivia Night answer payload' });
      return;
    }

    const auth = await authorizeDeviceOrFirebase(req, clientId);
    if (!auth.authorized) {
      res.status(401).json({ error: 'Device pairing or authentication required' });
      return;
    }

    try {
      const result = triviaNightEngine.submitAnswer({
        clientId,
        teamId,
        teamSecret:
          typeof req.body?.teamSecret === 'string' ? req.body.teamSecret : undefined,
        questionId,
        selectedIndex: Number(req.body?.selectedIndex),
      });
      res.json({
        ok: true,
        accepted: result.accepted,
        alreadyAnswered: result.alreadyAnswered,
        snapshot: result.snapshot,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to submit Trivia Night answer',
      });
    }
  });

  // Legacy real-time SSE stream
  app.get('/api/emulator/stream', (req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const clientId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    sseClients.set(clientId, { id: clientId, res });

    res.write(
      `event: init\ndata: ${JSON.stringify({
        state: publishedState,
        version: stateVersion,
        networkAds: networkAdsState,
        networkAdsVersion,
        storeGames: storeGamesState,
        storeGamesVersion,
        triviaQuestions: triviaQuestionsState,
        triviaQuestionsVersion,
      })}\n\n`
    );

    const heartbeat = setInterval(() => {
      try {
        res.write(`: heartbeat ${Date.now()}\n\n`);
      } catch {
        clearInterval(heartbeat);
        sseClients.delete(clientId);
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(heartbeat);
      sseClients.delete(clientId);
    });
  });

  // Publish dashboard changes to connected legacy preview displays
  app.post('/api/publish', async (req: Request, res: Response) => {
    const incoming = req.body?.state as PortalState | undefined;
    if (!incoming || !incoming.venue || !Array.isArray(incoming.promotions)) {
      res.status(400).json({ error: 'Invalid portal state payload' });
      return;
    }

    const cleanedIncoming = stripLegacyMockPortalState(incoming);
    const nowIso = new Date().toISOString();
    publishedState = {
      ...cleanedIncoming,
      venue: {
        ...cleanedIncoming.venue,
        lastPublishedAt: nowIso,
      },
    };
    stateVersion += 1;

    await persistState();
    broadcastEvent('published', { state: publishedState, version: stateVersion });

    res.json({
      ok: true,
      version: stateVersion,
      lastPublishedAt: nowIso,
      connectedDisplays: sseClients.size,
    });
  });

  // Reset published state to default seed
  app.post('/api/reset', async (_req: Request, res: Response) => {
    publishedState = structuredClone(SEED_PORTAL_STATE);
    publishedState.venue.lastPublishedAt = new Date().toISOString();
    stateVersion += 1;
    await persistState();
    broadcastEvent('published', { state: publishedState, version: stateVersion });
    res.json({ ok: true, state: publishedState, version: stateVersion });
  });

  const distDir = path.resolve(process.cwd(), 'dist');
  const distIndexPath = path.join(distDir, 'index.html');
  const distEmulatorPath = path.join(distDir, 'emulator.html');
  const hasDistBuild = existsSync(distIndexPath);
  const isDevMode = process.env.npm_lifecycle_event === 'dev';
  const isProduction =
    hasDistBuild &&
    !isDevMode &&
    (process.env.NODE_ENV === 'production' ||
      Boolean(process.env.K_SERVICE) ||
      Boolean(process.env.CLOUD_RUN_JOB) ||
      process.env.npm_lifecycle_event === 'start');

  if (isProduction) {
    app.use(express.static(distDir));
    app.get(['/emulator', '/emulator/*'], (_req: Request, res: Response) => {
      res.sendFile(existsSync(distEmulatorPath) ? distEmulatorPath : distIndexPath);
    });
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(distIndexPath);
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
        allowedHosts: true,
      },
      appType: 'spa',
    });

    app.get(['/emulator', '/emulator/*'], async (req: Request, res: Response, next: NextFunction) => {
      try {
        const emulatorHtmlPath = path.resolve(process.cwd(), 'emulator.html');
        const template = await fs.readFile(emulatorHtmlPath, 'utf8');
        const transformed = await vite.transformIndexHtml(req.originalUrl, template);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(transformed);
      } catch (err) {
        next(err);
      }
    });

    app.use(vite.middlewares);
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Tabletop Studio server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
