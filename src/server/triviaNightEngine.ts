import crypto from 'node:crypto';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import type {
  PlayerAgeRange,
  PlayerGender,
  TriviaCategoryId,
  TriviaCorrectLetter,
  TriviaDifficulty,
  TriviaNightCategoryFilter,
  TriviaNightChallengeConfig,
  TriviaNightChallengeRecord,
  TriviaNightDifficultyFilter,
  TriviaNightLeaderboardEntry,
  TriviaNightLiveSnapshot,
  TriviaNightPhase,
  TriviaNightPlayer,
  TriviaNightPublicQuestion,
  TriviaNightTeamRecord,
  TriviaQuestionRecord,
} from '../types.ts';

export const TRIVIA_NIGHT_LEADERBOARD_WINDOW_MS = 5000;
export const TRIVIA_NIGHT_AD_BREAK_MS = 3000;

export const VALID_GENDERS: ReadonlySet<PlayerGender> = new Set(['male', 'female', 'x']);
export const VALID_AGE_RANGES: ReadonlySet<PlayerAgeRange> = new Set([
  '18-24',
  '25-30',
  '31-35',
  '36-40',
  '41-45',
  '46-50',
  '50+',
]);

const VALID_CATEGORY_FILTERS: ReadonlySet<TriviaNightCategoryFilter> = new Set([
  'all',
  'general-knowledge',
  'movies-entertainment',
  'sports-recreation',
  'music-pop-culture',
  'food-drink',
]);

const VALID_DIFFICULTY_FILTERS: ReadonlySet<TriviaNightDifficultyFilter> = new Set([
  'all',
  'easy',
  'medium',
  'hard',
]);

function letterToIndex(letter: TriviaCorrectLetter): 0 | 1 | 2 | 3 {
  if (letter === 'B') return 1;
  if (letter === 'C') return 2;
  if (letter === 'D') return 3;
  return 0;
}

export interface StoredTriviaNightQuestionSnapshot {
  id: string;
  categoryId: TriviaCategoryId;
  difficulty: TriviaDifficulty;
  prompt: string;
  answers: [string, string, string, string];
  correctIndex: 0 | 1 | 2 | 3;
}

export interface StoredTriviaNightAnswer {
  questionIndex: number;
  questionId: string;
  selectedIndex: 0 | 1 | 2 | 3;
  isCorrect: boolean;
  pointsAwarded: number;
  answeredAtMs: number;
}

export interface StoredTriviaNightTeam {
  id: string;
  teamSecret: string;
  challengeId: string;
  challengeTitle: string;
  clientId: string;
  createdByUid: string;
  clientContactEmail: string;
  teamName: string;
  playerCount: number;
  players: TriviaNightPlayer[];
  deviceId: string;
  deviceName: string;
  score: number;
  correctCount: number;
  answeredCount: number;
  joinedAt: string;
  createdAtIso: string;
  updatedAtIso: string;
  answers: Record<string, StoredTriviaNightAnswer>;
}

export interface StoredTriviaNightChallenge extends TriviaNightChallengeConfig {
  id: string;
  clientId: string;
  createdByUid: string;
  clientContactEmail: string;
  status: 'scheduled' | 'live' | 'completed';
  questionIds: string[];
  questions: StoredTriviaNightQuestionSnapshot[];
  createdAtIso: string;
  updatedAtIso: string;
}

export interface TriviaNightRoomState {
  clientId: string;
  challenge: StoredTriviaNightChallenge | null;
  phase: TriviaNightPhase;
  phaseStartedAtMs: number;
  phaseEndsAtMs: number | null;
  currentQuestionIndex: number;
  adBreakIndex: number;
  teams: StoredTriviaNightTeam[];
}

export interface PersistedTriviaNightData {
  rooms: Record<string, TriviaNightRoomState>;
  teamHistory: StoredTriviaNightTeam[];
}

export class TriviaNightEngine {
  private readonly storageFile: string;
  private readonly getQuestionsBank: () => TriviaQuestionRecord[];
  private readonly onRoomChanged: (clientId: string, snapshot: TriviaNightLiveSnapshot) => void;
  private rooms = new Map<string, TriviaNightRoomState>();
  private teamHistory: StoredTriviaNightTeam[] = [];
  private persistChain: Promise<void> = Promise.resolve();

  constructor(options: {
    storageFile: string;
    getQuestionsBank: () => TriviaQuestionRecord[];
    onRoomChanged: (clientId: string, snapshot: TriviaNightLiveSnapshot) => void;
  }) {
    this.storageFile = options.storageFile;
    this.getQuestionsBank = options.getQuestionsBank;
    this.onRoomChanged = options.onRoomChanged;
  }

  async init(): Promise<void> {
    if (!existsSync(this.storageFile)) return;
    try {
      const raw = await fs.readFile(this.storageFile, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedTriviaNightData>;
      if (parsed.rooms && typeof parsed.rooms === 'object') {
        for (const [clientId, room] of Object.entries(parsed.rooms)) {
          if (room && typeof room === 'object' && room.clientId) {
            this.rooms.set(clientId, {
              clientId: room.clientId,
              challenge: room.challenge ?? null,
              phase: room.phase || 'waiting',
              phaseStartedAtMs: Number(room.phaseStartedAtMs) || Date.now(),
              phaseEndsAtMs:
                typeof room.phaseEndsAtMs === 'number' ? room.phaseEndsAtMs : null,
              currentQuestionIndex: Number(room.currentQuestionIndex) || 0,
              adBreakIndex: Number(room.adBreakIndex) || 0,
              teams: Array.isArray(room.teams) ? room.teams : [],
            });
          }
        }
      }
      if (Array.isArray(parsed.teamHistory)) {
        this.teamHistory = parsed.teamHistory.slice(-1000);
      }
      this.tick(Date.now());
    } catch {
      // Ignore corrupt trivia-night storage on boot
    }
  }

  private schedulePersist(): void {
    const payload: PersistedTriviaNightData = {
      rooms: Object.fromEntries(this.rooms.entries()),
      teamHistory: this.teamHistory.slice(-1000),
    };
    this.persistChain = this.persistChain
      .then(() => fs.writeFile(this.storageFile, JSON.stringify(payload, null, 2), 'utf8'))
      .catch(() => {
        // Non-fatal persistence warning
      });
  }

  private getOrCreateRoom(clientId: string): TriviaNightRoomState {
    const existing = this.rooms.get(clientId);
    if (existing) return existing;
    const empty: TriviaNightRoomState = {
      clientId,
      challenge: null,
      phase: 'waiting',
      phaseStartedAtMs: Date.now(),
      phaseEndsAtMs: null,
      currentQuestionIndex: 0,
      adBreakIndex: 0,
      teams: [],
    };
    this.rooms.set(clientId, empty);
    return empty;
  }

  private buildPublicQuestion(
    q: StoredTriviaNightQuestionSnapshot,
    index: number
  ): TriviaNightPublicQuestion {
    return {
      id: q.id,
      index,
      categoryId: q.categoryId,
      difficulty: q.difficulty,
      prompt: q.prompt,
      answers: q.answers,
    };
  }

  public buildSnapshot(clientId: string, nowMs = Date.now()): TriviaNightLiveSnapshot {
    const room = this.rooms.get(clientId);
    if (!room || !room.challenge) {
      return {
        clientId,
        serverNowMs: nowMs,
        challenge: null,
        phase: 'waiting',
        phaseStartedAtMs: nowMs,
        phaseEndsAtMs: null,
        currentQuestionIndex: 0,
        totalQuestions: 0,
        currentQuestion: null,
        revealedCorrectIndex: null,
        adBreakIndex: 0,
        leaderboard: [],
        teamsCount: 0,
      };
    }

    const challenge = room.challenge;
    const activeQuestion =
      challenge.questions[room.currentQuestionIndex] ?? null;

    const sortedTeams = [...room.teams].sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (b.correctCount !== a.correctCount) return b.correctCount - a.correctCount;
      return a.joinedAt.localeCompare(b.joinedAt);
    });

    const qKey = String(room.currentQuestionIndex);
    const leaderboard: TriviaNightLeaderboardEntry[] = sortedTeams.map((team, idx) => {
      const currentAns = team.answers[qKey];
      return {
        rank: idx + 1,
        teamId: team.id,
        teamName: team.teamName,
        playerCount: team.playerCount,
        deviceId: team.deviceId,
        deviceName: team.deviceName,
        score: team.score,
        correctCount: team.correctCount,
        answeredCount: team.answeredCount,
        answeredCurrentQuestion: Boolean(currentAns),
        lastQuestionCorrect: currentAns ? currentAns.isCorrect : null,
      };
    });

    // Security/fairness rule: Never reveal correctIndex during the active 'question' phase!
    const canRevealCorrect =
      room.phase === 'leaderboard' ||
      room.phase === 'ad-break' ||
      room.phase === 'washroom-break' ||
      room.phase === 'finished';

    return {
      clientId,
      serverNowMs: nowMs,
      challenge: {
        id: challenge.id,
        title: challenge.title,
        categoryId: challenge.categoryId,
        difficulty: challenge.difficulty,
        answerTimeSec: challenge.answerTimeSec,
        questionCount: challenge.questions.length,
        breakAfterQuestions: challenge.breakAfterQuestions,
        breakDurationSec: challenge.breakDurationSec,
        startTimeIso: challenge.startTimeIso,
        status: challenge.status,
      },
      phase: room.phase,
      phaseStartedAtMs: room.phaseStartedAtMs,
      phaseEndsAtMs: room.phaseEndsAtMs,
      currentQuestionIndex: room.currentQuestionIndex,
      totalQuestions: challenge.questions.length,
      currentQuestion: activeQuestion
        ? this.buildPublicQuestion(activeQuestion, room.currentQuestionIndex)
        : null,
      revealedCorrectIndex:
        canRevealCorrect && activeQuestion ? activeQuestion.correctIndex : null,
      adBreakIndex: room.adBreakIndex,
      leaderboard,
      teamsCount: room.teams.length,
    };
  }

  public createOrUpdateChallenge(params: {
    clientId: string;
    createdByUid: string;
    clientContactEmail: string;
    title: string;
    categoryId: string;
    difficulty: string;
    answerTimeSec: number;
    questionCount: number;
    breakAfterQuestions: number;
    breakDurationSec: number;
    startTimeIso: string;
    startImmediately?: boolean;
  }): { challenge: StoredTriviaNightChallenge; snapshot: TriviaNightLiveSnapshot } {
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    const categoryId: TriviaNightCategoryFilter = VALID_CATEGORY_FILTERS.has(
      params.categoryId as TriviaNightCategoryFilter
    )
      ? (params.categoryId as TriviaNightCategoryFilter)
      : 'all';

    const difficulty: TriviaNightDifficultyFilter = VALID_DIFFICULTY_FILTERS.has(
      params.difficulty as TriviaNightDifficultyFilter
    )
      ? (params.difficulty as TriviaNightDifficultyFilter)
      : 'all';

    const answerTimeSec = Math.max(5, Math.min(120, Math.round(Number(params.answerTimeSec) || 15)));
    const requestedCount = Math.max(1, Math.min(100, Math.round(Number(params.questionCount) || 10)));
    const breakAfterQuestions = Math.max(
      0,
      Math.min(100, Math.round(Number(params.breakAfterQuestions) || 0))
    );
    const breakDurationSec =
      breakAfterQuestions > 0
        ? Math.max(5, Math.min(1800, Math.round(Number(params.breakDurationSec) || 120)))
        : 0;

    const title = String(params.title || 'Venue Trivia Night').trim().slice(0, 140) || 'Venue Trivia Night';

    const parsedStartMs = Date.parse(params.startTimeIso || '');
    const effectiveStartMs = params.startImmediately
      ? nowMs
      : Number.isFinite(parsedStartMs)
        ? parsedStartMs
        : nowMs;
    const startTimeIso = new Date(effectiveStartMs).toISOString();

    const allQuestions = this.getQuestionsBank();
    const filtered = allQuestions.filter((q) => {
      if (categoryId !== 'all' && q.categoryId !== categoryId) return false;
      if (difficulty !== 'all' && q.difficulty !== difficulty) return false;
      return true;
    });

    if (filtered.length === 0) {
      throw new Error(
        'No trivia questions match that category and difficulty combination. Adjust filters or add questions first.'
      );
    }

    // Shuffle deterministically using Fisher-Yates so repeated challenges vary order
    const pool = [...filtered];
    for (let i = pool.length - 1; i > 0; i -= 1) {
      const j = crypto.randomInt(0, i + 1);
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    const selectedQuestions: StoredTriviaNightQuestionSnapshot[] = pool
      .slice(0, requestedCount)
      .map((q) => ({
        id: q.id,
        categoryId: q.categoryId,
        difficulty: q.difficulty,
        prompt: q.question,
        answers: [q.answerA, q.answerB, q.answerC, q.answerD],
        correctIndex: letterToIndex(q.correctAnswer),
      }));

    const challengeId = `tnc_${nowMs}_${crypto.randomBytes(4).toString('hex')}`;
    const shouldStartLiveNow = effectiveStartMs <= nowMs;

    const challenge: StoredTriviaNightChallenge = {
      id: challengeId,
      clientId: params.clientId,
      createdByUid: params.createdByUid,
      clientContactEmail: params.clientContactEmail.slice(0, 200),
      title,
      categoryId,
      difficulty,
      answerTimeSec,
      questionCount: selectedQuestions.length,
      breakAfterQuestions,
      breakDurationSec,
      startTimeIso,
      status: shouldStartLiveNow ? 'live' : 'scheduled',
      questionIds: selectedQuestions.map((q) => q.id),
      questions: selectedQuestions,
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    };

    const room: TriviaNightRoomState = {
      clientId: params.clientId,
      challenge,
      phase: shouldStartLiveNow ? 'question' : 'waiting',
      phaseStartedAtMs: nowMs,
      phaseEndsAtMs: shouldStartLiveNow
        ? nowMs + answerTimeSec * 1000
        : effectiveStartMs,
      currentQuestionIndex: 0,
      adBreakIndex: 0,
      teams: [],
    };

    this.rooms.set(params.clientId, room);
    this.schedulePersist();
    const snapshot = this.buildSnapshot(params.clientId, nowMs);
    this.onRoomChanged(params.clientId, snapshot);
    return { challenge, snapshot };
  }

  public performHostAction(
    clientId: string,
    action: 'start-now' | 'end' | 'reset'
  ): TriviaNightLiveSnapshot {
    const nowMs = Date.now();
    const room = this.getOrCreateRoom(clientId);

    if (action === 'reset') {
      room.challenge = null;
      room.phase = 'waiting';
      room.phaseStartedAtMs = nowMs;
      room.phaseEndsAtMs = null;
      room.currentQuestionIndex = 0;
      room.adBreakIndex = 0;
      room.teams = [];
      this.schedulePersist();
      const snap = this.buildSnapshot(clientId, nowMs);
      this.onRoomChanged(clientId, snap);
      return snap;
    }

    if (!room.challenge) {
      throw new Error('No active Trivia Night challenge found for this venue.');
    }

    if (action === 'start-now') {
      room.challenge.status = 'live';
      room.challenge.startTimeIso = new Date(nowMs).toISOString();
      room.challenge.updatedAtIso = new Date(nowMs).toISOString();
      room.phase = 'question';
      room.currentQuestionIndex = 0;
      room.adBreakIndex = 0;
      room.phaseStartedAtMs = nowMs;
      room.phaseEndsAtMs = nowMs + room.challenge.answerTimeSec * 1000;
    } else if (action === 'end') {
      room.challenge.status = 'completed';
      room.challenge.updatedAtIso = new Date(nowMs).toISOString();
      room.phase = 'finished';
      room.phaseStartedAtMs = nowMs;
      room.phaseEndsAtMs = null;
    }

    this.schedulePersist();
    const snap = this.buildSnapshot(clientId, nowMs);
    this.onRoomChanged(clientId, snap);
    return snap;
  }

  public joinTeam(params: {
    clientId: string;
    challengeId?: string;
    teamName: string;
    players: TriviaNightPlayer[];
    deviceId: string;
    deviceName: string;
  }): { team: StoredTriviaNightTeam; snapshot: TriviaNightLiveSnapshot } {
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const room = this.rooms.get(params.clientId);

    if (!room || !room.challenge) {
      throw new Error('No Trivia Night challenge is currently scheduled or live at this venue.');
    }
    if (params.challengeId && room.challenge.id !== params.challengeId) {
      throw new Error('That Trivia Night challenge is no longer active.');
    }
    if (room.phase === 'finished' || room.challenge.status === 'completed') {
      throw new Error('This Trivia Night challenge has already finished.');
    }

    const cleanName = params.teamName.trim().slice(0, 80);
    if (!cleanName) {
      throw new Error('Team name is required.');
    }
    if (!Array.isArray(params.players) || params.players.length < 1 || params.players.length > 20) {
      throw new Error('Enter between 1 and 20 players.');
    }

    const sanitizedPlayers: TriviaNightPlayer[] = params.players.map((p, idx) => {
      if (!p || !VALID_GENDERS.has(p.gender) || !VALID_AGE_RANGES.has(p.ageRange)) {
        throw new Error(`Invalid gender or age range for Player ${idx + 1}.`);
      }
      return {
        gender: p.gender,
        ageRange: p.ageRange,
      };
    });

    const teamId = `tnt_${nowMs}_${crypto.randomBytes(4).toString('hex')}`;
    const teamSecret = crypto.randomBytes(16).toString('hex');

    const team: StoredTriviaNightTeam = {
      id: teamId,
      teamSecret,
      challengeId: room.challenge.id,
      challengeTitle: room.challenge.title,
      clientId: params.clientId,
      createdByUid: room.challenge.createdByUid,
      clientContactEmail: room.challenge.clientContactEmail,
      teamName: cleanName,
      playerCount: sanitizedPlayers.length,
      players: sanitizedPlayers,
      deviceId: (params.deviceId || 'table-device').slice(0, 128),
      deviceName: (params.deviceName || 'Table Screen').slice(0, 100),
      score: 0,
      correctCount: 0,
      answeredCount: 0,
      joinedAt: nowIso,
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
      answers: {},
    };

    room.teams.push(team);
    this.teamHistory.push(team);
    if (this.teamHistory.length > 1000) {
      this.teamHistory = this.teamHistory.slice(-1000);
    }

    this.schedulePersist();
    const snapshot = this.buildSnapshot(params.clientId, nowMs);
    this.onRoomChanged(params.clientId, snapshot);
    return { team, snapshot };
  }

  public submitAnswer(params: {
    clientId: string;
    teamId: string;
    teamSecret?: string;
    questionId: string;
    selectedIndex: number;
  }): {
    accepted: boolean;
    alreadyAnswered: boolean;
    snapshot: TriviaNightLiveSnapshot;
  } {
    const nowMs = Date.now();
    const room = this.rooms.get(params.clientId);
    if (!room || !room.challenge) {
      throw new Error('No active Trivia Night challenge.');
    }
    if (room.phase !== 'question') {
      throw new Error('Answer window is not open right now.');
    }

    const activeQuestion = room.challenge.questions[room.currentQuestionIndex];
    if (!activeQuestion || activeQuestion.id !== params.questionId) {
      throw new Error('Question has already advanced.');
    }

    const team = room.teams.find((t) => t.id === params.teamId);
    if (!team) {
      throw new Error('Team is not registered in this challenge.');
    }
    if (params.teamSecret && team.teamSecret !== params.teamSecret) {
      throw new Error('Invalid team session credentials.');
    }

    const idxVal = Number(params.selectedIndex);
    if (!Number.isInteger(idxVal) || idxVal < 0 || idxVal > 3) {
      throw new Error('Invalid answer option.');
    }

    const qKey = String(room.currentQuestionIndex);
    if (team.answers[qKey]) {
      return {
        accepted: false,
        alreadyAnswered: true,
        snapshot: this.buildSnapshot(params.clientId, nowMs),
      };
    }

    const choice = idxVal as 0 | 1 | 2 | 3;
    const isCorrect = choice === activeQuestion.correctIndex;
    const totalWindowMs = room.challenge.answerTimeSec * 1000;
    const remainingMs = Math.max(0, (room.phaseEndsAtMs ?? nowMs) - nowMs);
    const speedRatio = totalWindowMs > 0 ? Math.max(0, Math.min(1, remainingMs / totalWindowMs)) : 0;
    const pointsAwarded = isCorrect ? 100 + Math.round(speedRatio * 50) : 0;

    team.answers[qKey] = {
      questionIndex: room.currentQuestionIndex,
      questionId: activeQuestion.id,
      selectedIndex: choice,
      isCorrect,
      pointsAwarded,
      answeredAtMs: nowMs,
    };
    team.score += pointsAwarded;
    if (isCorrect) {
      team.correctCount += 1;
    }
    team.answeredCount += 1;
    team.updatedAtIso = new Date(nowMs).toISOString();

    // Update mirror in teamHistory
    const histIdx = this.teamHistory.findIndex((h) => h.id === team.id);
    if (histIdx !== -1) {
      this.teamHistory[histIdx] = { ...team };
    }

    this.schedulePersist();
    const snapshot = this.buildSnapshot(params.clientId, nowMs);
    this.onRoomChanged(params.clientId, snapshot);
    return { accepted: true, alreadyAnswered: false, snapshot };
  }

  public getAnalyticsForClient(clientId: string): {
    challenges: Omit<StoredTriviaNightChallenge, 'questions'>[];
    teams: TriviaNightTeamRecord[];
  } {
    const room = this.rooms.get(clientId);
    const matchingTeams = this.teamHistory
      .filter((t) => t.clientId === clientId)
      .map((t): TriviaNightTeamRecord => ({
        id: t.id,
        challengeId: t.challengeId,
        challengeTitle: t.challengeTitle,
        clientId: t.clientId,
        createdByUid: t.createdByUid,
        clientContactEmail: t.clientContactEmail,
        teamName: t.teamName,
        playerCount: t.playerCount,
        players: t.players,
        deviceId: t.deviceId,
        deviceName: t.deviceName,
        score: t.score,
        correctCount: t.correctCount,
        answeredCount: t.answeredCount,
        joinedAt: t.joinedAt,
      }))
      .sort((a, b) => b.joinedAt.localeCompare(a.joinedAt));

    const challenges: Omit<StoredTriviaNightChallenge, 'questions'>[] = [];
    if (room?.challenge) {
      const { questions: _ignored, ...rest } = room.challenge;
      challenges.push(rest);
    }

    return {
      challenges,
      teams: matchingTeams,
    };
  }

  public tick(nowMs = Date.now()): void {
    let anyPersisted = false;

    for (const [clientId, room] of this.rooms.entries()) {
      const challenge = room.challenge;
      if (!challenge || room.phase === 'finished') continue;

      let changed = false;

      if (room.phase === 'waiting') {
        const startMs = Date.parse(challenge.startTimeIso);
        if (Number.isFinite(startMs) && nowMs >= startMs) {
          challenge.status = 'live';
          challenge.updatedAtIso = new Date(nowMs).toISOString();
          room.phase = 'question';
          room.currentQuestionIndex = 0;
          room.phaseStartedAtMs = nowMs;
          room.phaseEndsAtMs = nowMs + challenge.answerTimeSec * 1000;
          changed = true;
        }
      } else if (room.phaseEndsAtMs !== null && nowMs >= room.phaseEndsAtMs) {
        if (room.phase === 'question') {
          room.phase = 'leaderboard';
          room.phaseStartedAtMs = nowMs;
          room.phaseEndsAtMs = nowMs + TRIVIA_NIGHT_LEADERBOARD_WINDOW_MS;
          changed = true;
        } else if (room.phase === 'leaderboard') {
          const completedQuestions = room.currentQuestionIndex + 1;
          const totalQuestions = challenge.questions.length;
          const isAdDue = completedQuestions % 5 === 0;
          const isWashroomDue =
            challenge.breakAfterQuestions > 0 &&
            challenge.breakDurationSec > 0 &&
            completedQuestions === challenge.breakAfterQuestions &&
            completedQuestions < totalQuestions;

          if (isAdDue) {
            room.phase = 'ad-break';
            room.adBreakIndex = Math.max(0, Math.floor(completedQuestions / 5) - 1);
            room.phaseStartedAtMs = nowMs;
            room.phaseEndsAtMs = nowMs + TRIVIA_NIGHT_AD_BREAK_MS;
          } else if (isWashroomDue) {
            room.phase = 'washroom-break';
            room.phaseStartedAtMs = nowMs;
            room.phaseEndsAtMs = nowMs + challenge.breakDurationSec * 1000;
          } else if (completedQuestions >= totalQuestions) {
            challenge.status = 'completed';
            challenge.updatedAtIso = new Date(nowMs).toISOString();
            room.phase = 'finished';
            room.phaseStartedAtMs = nowMs;
            room.phaseEndsAtMs = null;
          } else {
            room.currentQuestionIndex += 1;
            room.phase = 'question';
            room.phaseStartedAtMs = nowMs;
            room.phaseEndsAtMs = nowMs + challenge.answerTimeSec * 1000;
          }
          changed = true;
        } else if (room.phase === 'ad-break') {
          const completedQuestions = room.currentQuestionIndex + 1;
          const totalQuestions = challenge.questions.length;
          const isWashroomDue =
            challenge.breakAfterQuestions > 0 &&
            challenge.breakDurationSec > 0 &&
            completedQuestions === challenge.breakAfterQuestions &&
            completedQuestions < totalQuestions;

          if (isWashroomDue) {
            room.phase = 'washroom-break';
            room.phaseStartedAtMs = nowMs;
            room.phaseEndsAtMs = nowMs + challenge.breakDurationSec * 1000;
          } else if (completedQuestions >= totalQuestions) {
            challenge.status = 'completed';
            challenge.updatedAtIso = new Date(nowMs).toISOString();
            room.phase = 'finished';
            room.phaseStartedAtMs = nowMs;
            room.phaseEndsAtMs = null;
          } else {
            room.currentQuestionIndex += 1;
            room.phase = 'question';
            room.phaseStartedAtMs = nowMs;
            room.phaseEndsAtMs = nowMs + challenge.answerTimeSec * 1000;
          }
          changed = true;
        } else if (room.phase === 'washroom-break') {
          const completedQuestions = room.currentQuestionIndex + 1;
          const totalQuestions = challenge.questions.length;
          if (completedQuestions >= totalQuestions) {
            challenge.status = 'completed';
            challenge.updatedAtIso = new Date(nowMs).toISOString();
            room.phase = 'finished';
            room.phaseStartedAtMs = nowMs;
            room.phaseEndsAtMs = null;
          } else {
            room.currentQuestionIndex += 1;
            room.phase = 'question';
            room.phaseStartedAtMs = nowMs;
            room.phaseEndsAtMs = nowMs + challenge.answerTimeSec * 1000;
          }
          changed = true;
        }
      }

      if (changed) {
        anyPersisted = true;
        const snapshot = this.buildSnapshot(clientId, nowMs);
        this.onRoomChanged(clientId, snapshot);
      }
    }

    if (anyPersisted) {
      this.schedulePersist();
    }
  }
}
