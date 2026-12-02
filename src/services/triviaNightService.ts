import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db } from '../firebase';
import {
  PlayerAgeRange,
  PlayerGender,
  TriviaCategoryId,
  TriviaNightCategoryFilter,
  TriviaNightChallengeRecord,
  TriviaNightDifficultyFilter,
  TriviaNightLiveSnapshot,
  TriviaNightPlayer,
  TriviaNightTeamRecord,
} from '../types';
import { sanitizeFirestoreId } from './clientTablesService';

export const PLAYER_GENDERS: { id: PlayerGender; label: string }[] = [
  { id: 'male', label: 'Male' },
  { id: 'female', label: 'Female' },
  { id: 'x', label: 'X' },
];

export const PLAYER_AGE_RANGES: PlayerAgeRange[] = [
  '18-24',
  '25-30',
  '31-35',
  '36-40',
  '41-45',
  '46-50',
  '50+',
];

export const TRIVIA_NIGHT_CATEGORY_OPTIONS: {
  id: TriviaNightCategoryFilter;
  label: string;
}[] = [
  { id: 'all', label: 'All Categories (Mixed)' },
  { id: 'general-knowledge', label: 'General Knowledge' },
  { id: 'movies-entertainment', label: 'Movies & Entertainment' },
  { id: 'sports-recreation', label: 'Sports & Recreation' },
  { id: 'music-pop-culture', label: 'Music & Pop Culture' },
  { id: 'food-drink', label: 'Food & Drink' },
];

export const TRIVIA_NIGHT_DIFFICULTY_OPTIONS: {
  id: TriviaNightDifficultyFilter;
  label: string;
}[] = [
  { id: 'all', label: 'All Difficulties (Mixed)' },
  { id: 'easy', label: 'Easy' },
  { id: 'medium', label: 'Medium' },
  { id: 'hard', label: 'Hard' },
];

export function formatCategoryLabel(categoryId: TriviaNightCategoryFilter | TriviaCategoryId): string {
  const match = TRIVIA_NIGHT_CATEGORY_OPTIONS.find((c) => c.id === categoryId);
  return match ? match.label : categoryId;
}

export function formatDifficultyLabel(diff: TriviaNightDifficultyFilter): string {
  const match = TRIVIA_NIGHT_DIFFICULTY_OPTIONS.find((d) => d.id === diff);
  return match ? match.label : diff;
}

export function formatDurationLabel(totalSeconds: number): string {
  const clamped = Math.max(0, Math.round(totalSeconds));
  if (clamped < 60) return `${clamped}s`;
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return secs === 0 ? `${mins}m` : `${mins}m ${secs}s`;
}

async function getFirebaseAuthHeaders(): Promise<Record<string, string>> {
  const currentUser = auth.currentUser;
  if (!currentUser) return {};
  try {
    const token = await currentUser.getIdToken();
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

export interface CreateTriviaNightPayload {
  clientId: string;
  title: string;
  categoryId: TriviaNightCategoryFilter;
  difficulty: TriviaNightDifficultyFilter;
  answerTimeSec: number;
  questionCount: number;
  breakAfterQuestions: number;
  breakDurationSec: number;
  startTimeIso: string;
  startImmediately?: boolean;
}

export async function createServerTriviaNightChallenge(
  payload: CreateTriviaNightPayload
): Promise<{
  challenge: TriviaNightChallengeRecord;
  snapshot: TriviaNightLiveSnapshot;
}> {
  const authHeaders = await getFirebaseAuthHeaders();
  const res = await fetch('/api/trivia-night/challenge', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders,
    },
    body: JSON.stringify(payload),
  });

  const data = (await res.json()) as {
    ok?: boolean;
    error?: string;
    challenge?: TriviaNightChallengeRecord;
    snapshot?: TriviaNightLiveSnapshot;
  };

  if (!res.ok || !data.snapshot || !data.challenge) {
    throw new Error(data.error || 'Failed to schedule Trivia Night challenge.');
  }

  // Mirror challenge record to Firestore cleanly when signed in
  const currentUser = auth.currentUser;
  if (currentUser) {
    try {
      const challengeId = sanitizeFirestoreId(data.challenge.id, 'tnc');
      const clientId = sanitizeFirestoreId(payload.clientId, 'client');
      const ref = doc(db, 'clientAccounts', clientId, 'triviaNightChallenges', challengeId);
      const record: Record<string, unknown> = {
        id: challengeId,
        clientId,
        createdByUid: currentUser.uid,
        clientContactEmail: (currentUser.email || '').slice(0, 200),
        title: String(data.challenge.title || payload.title).slice(0, 140),
        categoryId: data.challenge.categoryId,
        difficulty: data.challenge.difficulty,
        answerTimeSec: Number(data.challenge.answerTimeSec),
        questionCount: Number(data.challenge.questionCount),
        breakAfterQuestions: Number(data.challenge.breakAfterQuestions),
        breakDurationSec: Number(data.challenge.breakDurationSec),
        startTimeIso: String(data.challenge.startTimeIso).slice(0, 60),
        status: data.challenge.status,
        questionIds: Array.isArray(data.challenge.questionIds)
          ? data.challenge.questionIds.slice(0, 100)
          : [],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(ref, record);
    } catch {
      // Non-blocking Firestore persistence fallback; server state stays authoritative
    }
  }

  return {
    challenge: data.challenge,
    snapshot: data.snapshot,
  };
}

export async function sendTriviaNightHostAction(
  clientId: string,
  action: 'start-now' | 'end' | 'reset',
  activeChallengeId?: string
): Promise<TriviaNightLiveSnapshot> {
  const authHeaders = await getFirebaseAuthHeaders();
  const res = await fetch('/api/trivia-night/challenge/action', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders,
    },
    body: JSON.stringify({ clientId, action }),
  });

  const data = (await res.json()) as {
    ok?: boolean;
    error?: string;
    snapshot?: TriviaNightLiveSnapshot;
  };
  if (!res.ok || !data.snapshot) {
    throw new Error(data.error || 'Failed to update Trivia Night challenge.');
  }

  if (auth.currentUser && activeChallengeId && (action === 'start-now' || action === 'end')) {
    try {
      const safeClientId = sanitizeFirestoreId(clientId, 'client');
      const safeChallengeId = sanitizeFirestoreId(activeChallengeId, 'tnc');
      const ref = doc(db, 'clientAccounts', safeClientId, 'triviaNightChallenges', safeChallengeId);
      const snap = await getDoc(ref);
      if (snap.exists()) {
        await updateDoc(ref, {
          status: action === 'start-now' ? 'live' : 'completed',
          ...(action === 'start-now' && data.snapshot.challenge?.startTimeIso
            ? { startTimeIso: data.snapshot.challenge.startTimeIso }
            : {}),
          updatedAt: serverTimestamp(),
        });
      }
    } catch {
      // Ignore non-blocking Firestore sync
    }
  }

  return data.snapshot;
}

export async function fetchTriviaNightAnalytics(clientId: string): Promise<{
  snapshot: TriviaNightLiveSnapshot;
  teams: TriviaNightTeamRecord[];
}> {
  const authHeaders = await getFirebaseAuthHeaders();
  const res = await fetch(
    `/api/trivia-night/analytics?clientId=${encodeURIComponent(clientId)}`,
    {
      cache: 'no-store',
      headers: authHeaders,
    }
  );
  if (!res.ok) {
    throw new Error('Failed to load Trivia Night analytics.');
  }
  const data = (await res.json()) as {
    snapshot: TriviaNightLiveSnapshot;
    teams?: TriviaNightTeamRecord[];
  };
  return {
    snapshot: data.snapshot,
    teams: Array.isArray(data.teams) ? data.teams : [],
  };
}

export async function loadPersistedTriviaNightTeams(params: {
  clientId: string;
  uid: string;
  userEmail: string;
  isBootstrapAdmin: boolean;
}): Promise<TriviaNightTeamRecord[]> {
  const { clientId, uid, userEmail, isBootstrapAdmin } = params;
  const safeClientId = sanitizeFirestoreId(clientId, 'client');
  const colRef = collection(db, 'clientAccounts', safeClientId, 'triviaNightTeams');
  const map = new Map<string, TriviaNightTeamRecord>();

  try {
    if (isBootstrapAdmin) {
      const snap = await getDocs(query(colRef));
      snap.forEach((d) => {
        map.set(d.id, d.data() as TriviaNightTeamRecord);
      });
    } else {
      const queries = [getDocs(query(colRef, where('createdByUid', '==', uid)))];
      if (userEmail) {
        queries.push(getDocs(query(colRef, where('clientContactEmail', '==', userEmail))));
      }
      const results = await Promise.allSettled(queries);
      results.forEach((r) => {
        if (r.status === 'fulfilled') {
          r.value.forEach((d) => {
            map.set(d.id, d.data() as TriviaNightTeamRecord);
          });
        }
      });
    }
  } catch {
    // Return any loaded rows cleanly
  }

  return Array.from(map.values()).sort((a, b) =>
    String(b.joinedAt || '').localeCompare(String(a.joinedAt || ''))
  );
}

export async function mirrorTriviaNightTeamsToFirestore(params: {
  clientId: string;
  uid: string;
  userEmail: string;
  teams: TriviaNightTeamRecord[];
}): Promise<void> {
  const { clientId, uid, userEmail, teams } = params;
  if (!uid || teams.length === 0) return;

  const safeClientId = sanitizeFirestoreId(clientId, 'client');
  for (const team of teams) {
    try {
      const safeTeamId = sanitizeFirestoreId(team.id, 'tnt');
      const safeChallengeId = sanitizeFirestoreId(team.challengeId, 'tnc');
      const ref = doc(db, 'clientAccounts', safeClientId, 'triviaNightTeams', safeTeamId);
      const existing = await getDoc(ref);
      const sanitizedPlayers = team.players
        .slice(0, 20)
        .filter(
          (p) =>
            p &&
            (p.gender === 'male' || p.gender === 'female' || p.gender === 'x') &&
            PLAYER_AGE_RANGES.includes(p.ageRange)
        );
      if (sanitizedPlayers.length === 0) continue;

      if (!existing.exists()) {
        await setDoc(ref, {
          id: safeTeamId,
          challengeId: safeChallengeId,
          challengeTitle: String(team.challengeTitle || 'Trivia Night').slice(0, 140),
          clientId: safeClientId,
          createdByUid: team.createdByUid || uid,
          clientContactEmail: (team.clientContactEmail || userEmail || '').slice(0, 200),
          teamName: String(team.teamName || 'Team').slice(0, 80),
          playerCount: sanitizedPlayers.length,
          players: sanitizedPlayers,
          deviceId: String(team.deviceId || '').slice(0, 128),
          deviceName: String(team.deviceName || '').slice(0, 100),
          score: Math.max(0, Math.round(Number(team.score) || 0)),
          correctCount: Math.max(0, Math.round(Number(team.correctCount) || 0)),
          answeredCount: Math.max(0, Math.round(Number(team.answeredCount) || 0)),
          joinedAt: String(team.joinedAt || new Date().toISOString()).slice(0, 60),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        const existingData = existing.data() as Partial<TriviaNightTeamRecord>;
        if (
          existingData.score !== team.score ||
          existingData.correctCount !== team.correctCount ||
          existingData.answeredCount !== team.answeredCount
        ) {
          await updateDoc(ref, {
            score: Math.max(0, Math.round(Number(team.score) || 0)),
            correctCount: Math.max(0, Math.round(Number(team.correctCount) || 0)),
            answeredCount: Math.max(0, Math.round(Number(team.answeredCount) || 0)),
            updatedAt: serverTimestamp(),
          });
        }
      }
    } catch {
      // Non-blocking per-row sync
    }
  }
}

export async function fetchTriviaNightSnapshot(params: {
  clientId: string;
  kioskToken?: string;
}): Promise<TriviaNightLiveSnapshot | null> {
  const { clientId, kioskToken } = params;
  if (!clientId) return null;

  const headers: Record<string, string> = {
    ...(await getFirebaseAuthHeaders()),
    ...(kioskToken ? { 'x-kiosk-token': kioskToken } : {}),
  };

  const qs = new URLSearchParams({ clientId });
  if (kioskToken) qs.set('kioskToken', kioskToken);

  try {
    const res = await fetch(`/api/trivia-night/state?${qs.toString()}`, {
      cache: 'no-store',
      headers,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { snapshot?: TriviaNightLiveSnapshot };
    return data.snapshot ?? null;
  } catch {
    return null;
  }
}

export async function joinTriviaNightTeam(params: {
  clientId: string;
  kioskToken?: string;
  challengeId: string;
  teamName: string;
  players: TriviaNightPlayer[];
  deviceId: string;
  deviceName: string;
}): Promise<{
  teamId: string;
  teamSecret: string;
  teamName: string;
  snapshot: TriviaNightLiveSnapshot;
}> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(await getFirebaseAuthHeaders()),
    ...(params.kioskToken ? { 'x-kiosk-token': params.kioskToken } : {}),
  };

  const res = await fetch('/api/trivia-night/join', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  const data = (await res.json()) as {
    ok?: boolean;
    error?: string;
    teamId?: string;
    teamSecret?: string;
    teamName?: string;
    snapshot?: TriviaNightLiveSnapshot;
  };
  if (!res.ok || !data.teamId || !data.teamSecret || !data.snapshot) {
    throw new Error(data.error || 'Could not enter Trivia Night.');
  }
  return {
    teamId: data.teamId,
    teamSecret: data.teamSecret,
    teamName: data.teamName || params.teamName,
    snapshot: data.snapshot,
  };
}

export async function submitTriviaNightAnswer(params: {
  clientId: string;
  kioskToken?: string;
  teamId: string;
  teamSecret: string;
  questionId: string;
  selectedIndex: 0 | 1 | 2 | 3;
}): Promise<{
  accepted: boolean;
  alreadyAnswered: boolean;
  snapshot: TriviaNightLiveSnapshot;
}> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(await getFirebaseAuthHeaders()),
    ...(params.kioskToken ? { 'x-kiosk-token': params.kioskToken } : {}),
  };

  const res = await fetch('/api/trivia-night/answer', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  const data = (await res.json()) as {
    ok?: boolean;
    error?: string;
    accepted?: boolean;
    alreadyAnswered?: boolean;
    snapshot?: TriviaNightLiveSnapshot;
  };
  if (!res.ok || !data.snapshot) {
    throw new Error(data.error || 'Unable to submit answer.');
  }
  return {
    accepted: Boolean(data.accepted),
    alreadyAnswered: Boolean(data.alreadyAnswered),
    snapshot: data.snapshot,
  };
}

export function subscribeTriviaNightLive(params: {
  clientId: string;
  kioskToken?: string;
  onSnapshot: (snapshot: TriviaNightLiveSnapshot) => void;
}): () => void {
  const { clientId, kioskToken, onSnapshot } = params;
  if (!clientId || typeof window === 'undefined') {
    return () => undefined;
  }

  let disposed = false;
  let ws: WebSocket | null = null;
  let sse: EventSource | null = null;
  let pollTimer: number | null = null;
  let wsReconnectTimer: number | null = null;
  let wsConnected = false;

  const stopPolling = () => {
    if (pollTimer !== null) {
      window.clearInterval(pollTimer);
      pollTimer = null;
    }
  };

  const startPollingFallback = () => {
    if (disposed || pollTimer !== null) return;
    void fetchTriviaNightSnapshot({ clientId, kioskToken }).then((snap) => {
      if (!disposed && snap) onSnapshot(snap);
    });
    pollTimer = window.setInterval(() => {
      if (disposed) return;
      void fetchTriviaNightSnapshot({ clientId, kioskToken }).then((snap) => {
        if (!disposed && snap) onSnapshot(snap);
      });
    }, 1500);
  };

  const startSseOrPollFallback = () => {
    if (disposed) return;
    if (kioskToken && typeof EventSource !== 'undefined' && !sse) {
      try {
        const qs = new URLSearchParams({ clientId, kioskToken });
        sse = new EventSource(`/api/trivia-night/stream?${qs.toString()}`);
        sse.addEventListener('snapshot', (evt) => {
          if (disposed) return;
          try {
            const parsed = JSON.parse((evt as MessageEvent<string>).data) as TriviaNightLiveSnapshot;
            onSnapshot(parsed);
          } catch {
            // Ignore malformed SSE payload
          }
        });
        sse.onerror = () => {
          startPollingFallback();
        };
        return;
      } catch {
        // Fallback to HTTP polling below
      }
    }
    startPollingFallback();
  };

  // Immediate initial fetch for crisp first frame
  void fetchTriviaNightSnapshot({ clientId, kioskToken }).then((snap) => {
    if (!disposed && snap) onSnapshot(snap);
  });

  const connectWs = () => {
    if (disposed) return;
    try {
      const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const qs = new URLSearchParams({ clientId });
      if (kioskToken) qs.set('kioskToken', kioskToken);
      ws = new WebSocket(`${wsProto}//${window.location.host}/ws/trivia-night?${qs.toString()}`);

      const connectTimeout = window.setTimeout(() => {
        if (!wsConnected && !disposed) {
          startSseOrPollFallback();
        }
      }, 1500);

      ws.onopen = () => {
        window.clearTimeout(connectTimeout);
        wsConnected = true;
        stopPolling();
        if (sse) {
          sse.close();
          sse = null;
        }
      };

      ws.onmessage = (event) => {
        if (disposed) return;
        try {
          const payload = JSON.parse(String(event.data)) as {
            type?: string;
            snapshot?: TriviaNightLiveSnapshot;
          };
          if (payload.type === 'snapshot' && payload.snapshot) {
            onSnapshot(payload.snapshot);
          }
        } catch {
          // Ignore malformed WS message
        }
      };

      ws.onerror = () => {
        wsConnected = false;
        startSseOrPollFallback();
      };

      ws.onclose = () => {
        window.clearTimeout(connectTimeout);
        wsConnected = false;
        if (disposed) return;
        startSseOrPollFallback();
        wsReconnectTimer = window.setTimeout(connectWs, 4000);
      };
    } catch {
      startSseOrPollFallback();
    }
  };

  connectWs();

  return () => {
    disposed = true;
    stopPolling();
    if (wsReconnectTimer !== null) {
      window.clearTimeout(wsReconnectTimer);
    }
    if (sse) {
      sse.close();
    }
    if (ws) {
      ws.close();
    }
  };
}
