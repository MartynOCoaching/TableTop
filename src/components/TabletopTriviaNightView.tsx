import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Clock,
  Coffee,
  Crown,
  Gamepad2,
  Minus,
  Plus,
  Trophy,
  Users,
} from 'lucide-react';
import { TRIVIA_ANSWER_LABELS, TRIVIA_DIFFICULTY_LABELS } from '../data/triviaCatalog';
import {
  formatCategoryLabel,
  formatDifficultyLabel,
  formatDurationLabel,
  joinTriviaNightTeam,
  PLAYER_AGE_RANGES,
  PLAYER_GENDERS,
  submitTriviaNightAnswer,
  subscribeTriviaNightLive,
} from '../services/triviaNightService';
import {
  AccentTheme,
  AdminNetworkAd,
  PlayerAgeRange,
  PlayerGender,
  TriviaNightLiveSnapshot,
  TriviaNightPlayer,
} from '../types';
import { MediaAsset } from './MediaAsset';

interface TabletopTriviaNightViewProps {
  clientId: string;
  kioskToken?: string;
  deviceId?: string;
  deviceName?: string;
  accentTheme: AccentTheme;
  networkAds: AdminNetworkAd[];
  onBackToMenu: () => void;
  onExitToAttract: () => void;
}

interface StoredTeamSession {
  challengeId: string;
  teamId: string;
  teamSecret: string;
  teamName: string;
}

function getTeamStorageKey(clientId: string, deviceId?: string): string {
  return `tabletop_trivia_night_session:${clientId}:${deviceId || 'default'}`;
}

function loadStoredTeamSession(clientId: string, deviceId?: string): StoredTeamSession | null {
  try {
    const raw = localStorage.getItem(getTeamStorageKey(clientId, deviceId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredTeamSession>;
    if (parsed.challengeId && parsed.teamId && parsed.teamSecret && parsed.teamName) {
      return {
        challengeId: parsed.challengeId,
        teamId: parsed.teamId,
        teamSecret: parsed.teamSecret,
        teamName: parsed.teamName,
      };
    }
  } catch {
    // Ignore storage read failure
  }
  return null;
}

function saveStoredTeamSession(
  clientId: string,
  deviceId: string | undefined,
  session: StoredTeamSession | null
): void {
  try {
    const key = getTeamStorageKey(clientId, deviceId);
    if (!session) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, JSON.stringify(session));
    }
  } catch {
    // Ignore storage write failure
  }
}

function formatClockMmSs(seconds: number): string {
  const clamped = Math.max(0, Math.ceil(seconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const TabletopTriviaNightView: React.FC<TabletopTriviaNightViewProps> = ({
  clientId,
  kioskToken,
  deviceId = 'table-device',
  deviceName = 'Table Screen',
  networkAds,
  onBackToMenu,
  onExitToAttract,
}) => {
  const [snapshot, setSnapshot] = useState<TriviaNightLiveSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [teamSession, setTeamSession] = useState<StoredTeamSession | null>(() =>
    loadStoredTeamSession(clientId, deviceId)
  );

  // Team registration state
  const [teamName, setTeamName] = useState('');
  const [players, setPlayers] = useState<TriviaNightPlayer[]>([
    { gender: 'male', ageRange: '25-30' },
    { gender: 'female', ageRange: '25-30' },
  ]);
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);

  // Per-question local submission feedback
  const [submittedAnswers, setSubmittedAnswers] = useState<Record<string, 0 | 1 | 2 | 3>>({});
  const [answering, setAnswering] = useState(false);
  const [answerError, setAnswerError] = useState<string | null>(null);

  // Real-time room subscription (WebSocket primary + SSE/poll fallback)
  useEffect(() => {
    setLoading(true);
    const unsub = subscribeTriviaNightLive({
      clientId,
      kioskToken,
      onSnapshot: (snap) => {
        setSnapshot(snap);
        setClockOffsetMs(snap.serverNowMs - Date.now());
        setLoading(false);
      },
    });
    const loadTimeout = window.setTimeout(() => setLoading(false), 2500);
    return () => {
      window.clearTimeout(loadTimeout);
      unsub();
    };
  }, [clientId, kioskToken]);

  // Smooth local clock ticker for countdown timers
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 200);
    return () => window.clearInterval(timer);
  }, []);

  // Reset stored team session if the venue launched a new challenge or reset the room
  useEffect(() => {
    if (!snapshot) return;
    const currentChallengeId = snapshot.challenge?.id ?? null;
    if (!currentChallengeId) {
      if (teamSession) {
        setTeamSession(null);
        saveStoredTeamSession(clientId, deviceId, null);
      }
      return;
    }

    if (teamSession && teamSession.challengeId !== currentChallengeId) {
      setTeamSession(null);
      setSubmittedAnswers({});
      saveStoredTeamSession(clientId, deviceId, null);
      return;
    }

    // Verify team still exists in snapshot leaderboard if already registered
    if (
      teamSession &&
      teamSession.challengeId === currentChallengeId &&
      snapshot.leaderboard.length >= 0 &&
      !snapshot.leaderboard.some((entry) => entry.teamId === teamSession.teamId)
    ) {
      setTeamSession(null);
      setSubmittedAnswers({});
      saveStoredTeamSession(clientId, deviceId, null);
    }
  }, [snapshot, teamSession, clientId, deviceId]);

  const syncedNowMs = nowMs + clockOffsetMs;

  const remainingMs = useMemo(() => {
    if (!snapshot?.phaseEndsAtMs) return 0;
    return Math.max(0, snapshot.phaseEndsAtMs - syncedNowMs);
  }, [snapshot?.phaseEndsAtMs, syncedNowMs]);

  const remainingSeconds = Math.max(0, Math.ceil(remainingMs / 1000));

  const eligibleAds = useMemo(() => {
    return networkAds.filter((ad) => ad.active !== false && Boolean(ad.mediaUrl?.trim()));
  }, [networkAds]);

  const activeAdForBreak = useMemo(() => {
    if (eligibleAds.length === 0) return null;
    const idx = Math.max(0, snapshot?.adBreakIndex ?? 0);
    return eligibleAds[idx % eligibleAds.length];
  }, [eligibleAds, snapshot?.adBreakIndex]);

  const handlePlayerCountChange = (nextCount: number) => {
    const clamped = Math.max(1, Math.min(12, nextCount));
    setPlayers((prev) => {
      if (clamped === prev.length) return prev;
      if (clamped < prev.length) {
        return prev.slice(0, clamped);
      }
      const additions: TriviaNightPlayer[] = [];
      for (let i = prev.length; i < clamped; i += 1) {
        additions.push({ gender: 'male', ageRange: '25-30' });
      }
      return [...prev, ...additions];
    });
  };

  const handleUpdatePlayer = (
    idx: number,
    patch: Partial<{ gender: PlayerGender; ageRange: PlayerAgeRange }>
  ) => {
    setPlayers((prev) => prev.map((p, i) => (i === idx ? { ...p, ...patch } : p)));
  };

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!snapshot?.challenge) return;
    const trimmed = teamName.trim();
    if (!trimmed) {
      setJoinError('Please enter your team name.');
      return;
    }

    setJoining(true);
    setJoinError(null);

    try {
      const res = await joinTriviaNightTeam({
        clientId,
        kioskToken,
        challengeId: snapshot.challenge.id,
        teamName: trimmed,
        players,
        deviceId,
        deviceName,
      });

      const session: StoredTeamSession = {
        challengeId: snapshot.challenge.id,
        teamId: res.teamId,
        teamSecret: res.teamSecret,
        teamName: res.teamName,
      };
      setTeamSession(session);
      saveStoredTeamSession(clientId, deviceId, session);
      setSnapshot(res.snapshot);
      setClockOffsetMs(res.snapshot.serverNowMs - Date.now());
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : 'Unable to enter Trivia Night.');
    } finally {
      setJoining(false);
    }
  };

  const handleSelectOption = async (selectedIndex: 0 | 1 | 2 | 3) => {
    if (!snapshot?.currentQuestion || !teamSession || snapshot.phase !== 'question') return;
    const qId = snapshot.currentQuestion.id;
    if (submittedAnswers[qId] !== undefined || answering) return;

    setAnswering(true);
    setAnswerError(null);
    setSubmittedAnswers((prev) => ({ ...prev, [qId]: selectedIndex }));

    try {
      const res = await submitTriviaNightAnswer({
        clientId,
        kioskToken,
        teamId: teamSession.teamId,
        teamSecret: teamSession.teamSecret,
        questionId: qId,
        selectedIndex,
      });
      setSnapshot(res.snapshot);
      setClockOffsetMs(res.snapshot.serverNowMs - Date.now());
    } catch (err) {
      setAnswerError(err instanceof Error ? err.message : 'Could not submit answer.');
    } finally {
      setAnswering(false);
    }
  };

  const myLeaderboardEntry = useMemo(() => {
    if (!teamSession || !snapshot) return null;
    return snapshot.leaderboard.find((e) => e.teamId === teamSession.teamId) ?? null;
  }, [snapshot, teamSession]);

  const topHeaderBar = (
    <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-stone-800/90 shrink-0">
      <button
        type="button"
        onClick={onBackToMenu}
        className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-stone-700 bg-stone-900 px-3 py-1.5 text-xs font-semibold text-stone-200 hover:bg-stone-800 transition-colors"
      >
        <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
        <span>Games</span>
      </button>

      <div className="min-w-0 text-center">
        <div className="text-xs font-semibold text-white truncate">
          {snapshot?.challenge?.title || 'Trivia Night'}
        </div>
        <div className="text-[10px] text-cyan-300 font-medium truncate">
          {teamSession ? `${teamSession.teamName} · ${myLeaderboardEntry?.score ?? 0} pts` : 'Venue Challenge'}
        </div>
      </div>

      <button
        type="button"
        onClick={onExitToAttract}
        className="min-h-[38px] inline-flex items-center gap-1 rounded-xl border border-stone-700 bg-stone-900 px-2.5 py-1.5 text-xs font-medium text-stone-300 hover:text-white transition-colors"
      >
        <span>Highlights</span>
      </button>
    </div>
  );

  // 1. LOADING STATE
  if (loading && !snapshot) {
    return (
      <div className="w-full h-full flex flex-col justify-between p-4 bg-stone-950 text-white">
        {topHeaderBar}
        <div className="flex-1 flex flex-col items-center justify-center text-center space-y-2">
          <Trophy className="w-8 h-8 text-amber-400 animate-pulse" aria-hidden="true" />
          <p className="text-sm font-semibold text-white">Connecting to Venue Trivia Night...</p>
          <p className="text-xs text-stone-400">Syncing challenge schedule and scoreboard</p>
        </div>
      </div>
    );
  }

  // 2. NO ACTIVE CHALLENGE
  if (!snapshot?.challenge) {
    return (
      <div className="w-full h-full flex flex-col justify-between p-4 bg-stone-950 text-white">
        {topHeaderBar}
        <div className="flex-1 flex flex-col items-center justify-center text-center px-3 space-y-3">
          <div className="w-14 h-14 rounded-2xl bg-stone-900 border border-stone-800 flex items-center justify-center text-amber-400">
            <Trophy className="w-7 h-7" aria-hidden="true" />
          </div>
          <h2 className="text-lg font-display font-bold text-white">
            No Live Trivia Night Right Now
          </h2>
          <p className="text-xs text-stone-400 max-w-xs leading-relaxed">
            Ask your server or wait for the host to launch the next venue-wide Trivia Night
            challenge. When scheduled, all tables can join right here.
          </p>
          <button
            type="button"
            onClick={onBackToMenu}
            className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 px-5 py-2.5 text-xs font-bold text-stone-950 transition-colors"
          >
            <Gamepad2 className="w-4 h-4" aria-hidden="true" />
            <span>Back to Games Menu</span>
          </button>
        </div>
      </div>
    );
  }

  const challenge = snapshot.challenge;

  // 3. CHALLENGE FINISHED (Show final podium + full leaderboard)
  if (snapshot.phase === 'finished') {
    return (
      <div className="w-full h-full flex flex-col p-4 bg-stone-950 text-white overflow-hidden">
        {topHeaderBar}

        <div className="flex-1 overflow-y-auto studio-scroll py-3 space-y-3">
          <div className="rounded-2xl border border-amber-400/30 bg-gradient-to-br from-amber-500/15 via-stone-900 to-stone-950 p-4 text-center space-y-1.5">
            <Crown className="w-7 h-7 text-amber-400 mx-auto" aria-hidden="true" />
            <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-300">
              Trivia Night Complete
            </div>
            <h2 className="text-lg font-display font-bold text-white">{challenge.title}</h2>
            {myLeaderboardEntry && (
              <p className="text-xs text-cyan-300 font-semibold tabular-nums">
                Your Team Placed #{myLeaderboardEntry.rank} · {myLeaderboardEntry.score} pts (
                {myLeaderboardEntry.correctCount}/{snapshot.totalQuestions} correct)
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-stone-400 px-1">
              Final Venue Standings
            </div>
            {snapshot.leaderboard.length === 0 ? (
              <div className="rounded-xl border border-stone-800 bg-stone-900/70 p-4 text-center text-xs text-stone-400">
                No teams participated in this challenge.
              </div>
            ) : (
              snapshot.leaderboard.map((entry) => {
                const isMe = teamSession?.teamId === entry.teamId;
                return (
                  <div
                    key={entry.teamId}
                    className={`rounded-xl border px-3.5 py-2.5 flex items-center justify-between gap-2 ${
                      isMe
                        ? 'border-cyan-400 bg-cyan-500/15'
                        : entry.rank === 1
                          ? 'border-amber-400/40 bg-amber-500/10'
                          : 'border-stone-800 bg-stone-900/80'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`w-7 h-7 rounded-lg text-xs font-mono font-bold flex items-center justify-center shrink-0 ${
                          entry.rank === 1
                            ? 'bg-amber-400 text-stone-950'
                            : entry.rank === 2
                              ? 'bg-stone-300 text-stone-950'
                              : entry.rank === 3
                                ? 'bg-orange-400 text-stone-950'
                                : 'bg-stone-800 text-stone-300'
                        }`}
                      >
                        {entry.rank}
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-white truncate">
                          {entry.teamName} {isMe && <span className="text-cyan-300">(You)</span>}
                        </div>
                        <div className="text-[10px] text-stone-400 truncate">
                          {entry.deviceName} · {entry.playerCount} players
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-xs font-mono font-bold text-cyan-300 tabular-nums">
                        {entry.score} pts
                      </div>
                      <div className="text-[10px] text-stone-400 tabular-nums">
                        {entry.correctCount}/{snapshot.totalQuestions}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        <div className="pt-2 border-t border-stone-800/90 flex items-center justify-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onBackToMenu}
            className="min-h-[42px] flex-1 rounded-xl bg-cyan-500 hover:bg-cyan-400 px-4 py-2 text-xs font-bold text-stone-950 transition-colors"
          >
            Back to Games
          </button>
          <button
            type="button"
            onClick={onExitToAttract}
            className="min-h-[42px] rounded-xl border border-stone-700 bg-stone-900 hover:bg-stone-800 px-4 py-2 text-xs font-semibold text-stone-200 transition-colors"
          >
            Exit to Highlights
          </button>
        </div>
      </div>
    );
  }

  // 4. TEAM REGISTRATION GATE (Shows current venue challenge details + Team Name + Player Demographics)
  if (!teamSession) {
    return (
      <div className="w-full h-full flex flex-col p-3.5 sm:p-4 bg-stone-950 text-white overflow-hidden">
        {topHeaderBar}

        <form
          onSubmit={(e) => void handleJoinSubmit(e)}
          className="flex-1 overflow-y-auto studio-scroll py-3 space-y-3"
        >
          {/* Current Venue Challenge Overview Card */}
          <div className="rounded-2xl border border-cyan-500/30 bg-gradient-to-br from-cyan-500/10 via-stone-900 to-stone-950 p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-cyan-300">
                <Trophy className="w-3.5 h-3.5" aria-hidden="true" />
                {snapshot.phase === 'waiting' ? 'Upcoming Trivia Night' : 'Trivia Night Live Now'}
              </span>
              {snapshot.phase === 'waiting' && snapshot.phaseEndsAtMs !== null && (
                <span className="rounded-md bg-stone-900 border border-stone-700 px-2 py-0.5 text-[11px] font-mono font-bold text-amber-300 tabular-nums">
                  Starts {formatClockMmSs(remainingSeconds)}
                </span>
              )}
            </div>

            <h2 className="text-base font-display font-bold text-white leading-tight">
              {challenge.title}
            </h2>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-stone-300 tabular-nums">
              <span>{formatCategoryLabel(challenge.categoryId)}</span>
              <span>·</span>
              <span>{formatDifficultyLabel(challenge.difficulty)}</span>
              <span>·</span>
              <span>{challenge.questionCount} Qs</span>
              <span>·</span>
              <span>{challenge.answerTimeSec}s / Q</span>
              {challenge.breakAfterQuestions > 0 && (
                <>
                  <span>·</span>
                  <span>
                    Break after Q{challenge.breakAfterQuestions} (
                    {formatDurationLabel(challenge.breakDurationSec)})
                  </span>
                </>
              )}
            </div>
          </div>

          {joinError && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs text-rose-200">
              {joinError}
            </div>
          )}

          {/* Team Name */}
          <div className="space-y-1.5">
            <label htmlFor="device-tn-team-name" className="block text-xs font-semibold text-stone-200">
              Team Name
            </label>
            <input
              id="device-tn-team-name"
              type="text"
              required
              maxLength={80}
              value={teamName}
              onChange={(e) => setTeamName(e.target.value)}
              placeholder="Enter your team name..."
              className="w-full min-h-[44px] rounded-xl border border-stone-700 bg-stone-900 px-3.5 py-2 text-sm text-white placeholder:text-stone-500 focus:border-cyan-400 focus:outline-none"
            />
          </div>

          {/* Number of Players Stepper */}
          <div className="rounded-xl border border-stone-800 bg-stone-900/90 p-3 flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold text-stone-100">Number of Players</div>
              <div className="text-[11px] text-stone-400">
                Select gender & age range for each player
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                aria-label="Remove player"
                disabled={players.length <= 1}
                onClick={() => handlePlayerCountChange(players.length - 1)}
                className="w-10 h-10 rounded-xl border border-stone-700 bg-stone-800 hover:bg-stone-700 flex items-center justify-center text-white disabled:opacity-40"
              >
                <Minus className="w-4 h-4" aria-hidden="true" />
              </button>
              <span className="w-8 text-center font-mono text-sm font-bold text-cyan-300 tabular-nums">
                {players.length}
              </span>
              <button
                type="button"
                aria-label="Add player"
                disabled={players.length >= 12}
                onClick={() => handlePlayerCountChange(players.length + 1)}
                className="w-10 h-10 rounded-xl border border-stone-700 bg-stone-800 hover:bg-stone-700 flex items-center justify-center text-white disabled:opacity-40"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Per-Player Gender & Age Range Rows */}
          <div className="space-y-2">
            {players.map((player, idx) => (
              <div
                key={idx}
                className="rounded-xl border border-stone-800 bg-stone-900/70 p-2.5 space-y-2"
              >
                <div className="flex items-center justify-between text-[11px] font-semibold text-stone-300">
                  <span>Player {idx + 1}</span>
                  {players.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setPlayers((prev) => prev.filter((_, pIdx) => pIdx !== idx))
                      }
                      className="text-stone-500 hover:text-rose-400 text-[10px]"
                    >
                      Remove
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {/* Gender */}
                  <div className="grid grid-cols-3 gap-1">
                    {PLAYER_GENDERS.map((g) => {
                      const active = player.gender === g.id;
                      return (
                        <button
                          key={g.id}
                          type="button"
                          onClick={() => handleUpdatePlayer(idx, { gender: g.id })}
                          className={`min-h-[38px] rounded-lg text-[11px] font-semibold transition-colors ${
                            active
                              ? 'bg-cyan-500 text-stone-950'
                              : 'bg-stone-800 text-stone-300 hover:bg-stone-700'
                          }`}
                        >
                          {g.label}
                        </button>
                      );
                    })}
                  </div>

                  {/* Age Range */}
                  <select
                    aria-label={`Player ${idx + 1} age range`}
                    value={player.ageRange}
                    onChange={(e) =>
                      handleUpdatePlayer(idx, {
                        ageRange: e.target.value as PlayerAgeRange,
                      })
                    }
                    className="min-h-[38px] w-full rounded-lg border border-stone-700 bg-stone-800 px-2.5 text-xs font-mono text-white focus:border-cyan-400 focus:outline-none"
                  >
                    {PLAYER_AGE_RANGES.map((range) => (
                      <option key={range} value={range}>
                        Age {range}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            ))}
          </div>

          <button
            type="submit"
            disabled={joining}
            className="w-full min-h-[48px] rounded-xl bg-cyan-500 hover:bg-cyan-400 px-4 py-3 text-sm font-bold text-stone-950 shadow-lg transition-colors disabled:opacity-60"
          >
            {joining ? 'Entering Game...' : 'Enter Trivia Night'}
          </button>
        </form>
      </div>
    );
  }

  // 5. PHASE: 3-SECOND AD NETWORK BREAK (Triggered after every 5 questions)
  if (snapshot.phase === 'ad-break') {
    const adProgressPct = Math.max(0, Math.min(100, (remainingMs / 3000) * 100));
    return (
      <div className="w-full h-full flex flex-col justify-between bg-stone-950 text-white relative overflow-hidden">
        {activeAdForBreak ? (
          <div className="absolute inset-0">
            <MediaAsset
              src={activeAdForBreak.mediaUrl}
              kind={activeAdForBreak.mediaKind}
              alt={
                activeAdForBreak.headline ||
                activeAdForBreak.sponsorName ||
                'Sponsored partner ad'
              }
              fit="smart"
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/60" />
          </div>
        ) : (
          <div className="absolute inset-0 bg-gradient-to-br from-stone-900 via-stone-950 to-cyan-950" />
        )}

        <div className="relative z-10 p-4 flex items-center justify-between gap-2">
          <span className="rounded-lg bg-black/70 border border-white/15 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-cyan-300">
            {activeAdForBreak ? `Sponsored · ${activeAdForBreak.sponsorName}` : 'Ad Network Break'}
          </span>
          <span className="rounded-lg bg-black/70 border border-white/15 px-2.5 py-1 text-xs font-mono font-bold text-white tabular-nums">
            Resuming in {remainingSeconds}s
          </span>
        </div>

        <div className="relative z-10 p-4 space-y-2.5">
          {activeAdForBreak ? (
            <div>
              <div className="text-base font-display font-bold text-white">
                {activeAdForBreak.headline}
              </div>
              {activeAdForBreak.bodyCopy && (
                <p className="text-xs text-stone-200 line-clamp-2">{activeAdForBreak.bodyCopy}</p>
              )}
            </div>
          ) : (
            <div className="text-center py-6">
              <div className="text-base font-display font-bold text-white">
                Trivia Night Short Break
              </div>
              <p className="text-xs text-stone-300 mt-1">Next round starting immediately</p>
            </div>
          )}

          <div className="h-1.5 w-full rounded-full bg-white/20 overflow-hidden">
            <div
              className="h-full bg-cyan-400 transition-all duration-200"
              style={{ width: `${adProgressPct}%` }}
            />
          </div>
        </div>
      </div>
    );
  }

  // 6. PHASE: DRINKS & WASHROOM BREAK
  if (snapshot.phase === 'washroom-break') {
    return (
      <div className="w-full h-full flex flex-col p-4 bg-stone-950 text-white">
        {topHeaderBar}
        <div className="flex-1 flex flex-col items-center justify-center text-center px-3 space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-amber-500/15 border border-amber-400/30 flex items-center justify-center text-amber-300">
            <Coffee className="w-7 h-7" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <div className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
              Trivia Intermission
            </div>
            <h2 className="text-xl font-display font-bold text-white">
              Drinks & Washroom Break
            </h2>
            <p className="text-xs text-stone-400 max-w-xs mx-auto">
              Question {snapshot.currentQuestionIndex + 2} of {snapshot.totalQuestions} resumes
              automatically when the timer hits 00:00.
            </p>
          </div>

          <div className="rounded-2xl border border-stone-800 bg-stone-900 px-6 py-3 font-mono text-3xl font-bold text-cyan-300 tabular-nums">
            {formatClockMmSs(remainingSeconds)}
          </div>

          {snapshot.leaderboard.length > 0 && (
            <div className="w-full max-w-sm rounded-xl border border-stone-800 bg-stone-900/70 p-3 text-left space-y-1.5">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-stone-400">
                Current Top Teams
              </div>
              {snapshot.leaderboard.slice(0, 3).map((entry) => (
                <div
                  key={entry.teamId}
                  className="flex items-center justify-between text-xs tabular-nums"
                >
                  <span className="font-semibold text-white truncate">
                    #{entry.rank} {entry.teamName}
                  </span>
                  <span className="font-mono font-bold text-cyan-300">{entry.score} pts</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  // 7. PHASE: WAITING LOBBY (Countdown to Start Time + Joined Teams Roster)
  if (snapshot.phase === 'waiting') {
    return (
      <div className="w-full h-full flex flex-col p-4 bg-stone-950 text-white overflow-hidden">
        {topHeaderBar}
        <div className="flex-1 overflow-y-auto studio-scroll py-3 space-y-4">
          <div className="rounded-2xl border border-cyan-500/30 bg-stone-900 p-4 text-center space-y-2">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-cyan-300">
              <Clock className="w-3.5 h-3.5" aria-hidden="true" />
              Waiting for Challenge Start
            </div>
            <div className="font-mono text-3xl font-bold text-white tabular-nums">
              {snapshot.phaseEndsAtMs !== null ? formatClockMmSs(remainingSeconds) : 'Starting Soon'}
            </div>
            <p className="text-xs text-stone-400">
              Registered as <strong className="text-white">{teamSession.teamName}</strong> ·{' '}
              {challenge.questionCount} questions ({challenge.answerTimeSec}s each)
            </p>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs px-1">
              <span className="font-semibold text-stone-300 flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-cyan-400" aria-hidden="true" />
                Teams Checked In ({snapshot.teamsCount})
              </span>
              <span className="text-[11px] text-stone-500">All venue screens</span>
            </div>

            <div className="space-y-1.5">
              {snapshot.leaderboard.map((entry) => (
                <div
                  key={entry.teamId}
                  className={`rounded-xl border px-3 py-2 flex items-center justify-between gap-2 text-xs ${
                    entry.teamId === teamSession.teamId
                      ? 'border-cyan-400 bg-cyan-500/15'
                      : 'border-stone-800 bg-stone-900/70'
                  }`}
                >
                  <span className="font-semibold text-white truncate">
                    {entry.teamName}{' '}
                    {entry.teamId === teamSession.teamId && (
                      <span className="text-cyan-300">(This Table)</span>
                    )}
                  </span>
                  <span className="text-[11px] text-stone-400 shrink-0 tabular-nums">
                    {entry.deviceName} · {entry.playerCount}p
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 8. PHASE: BETWEEN-QUESTION LEADERBOARD & ANSWER REVEAL
  if (snapshot.phase === 'leaderboard') {
    const q = snapshot.currentQuestion;
    const correctIdx = snapshot.revealedCorrectIndex;
    const localPick = q ? submittedAnswers[q.id] : undefined;
    const gotItRight =
      correctIdx !== null && localPick !== undefined
        ? localPick === correctIdx
        : myLeaderboardEntry?.lastQuestionCorrect ?? null;

    return (
      <div className="w-full h-full flex flex-col p-3.5 sm:p-4 bg-stone-950 text-white overflow-hidden">
        {topHeaderBar}

        <div className="flex-1 overflow-y-auto studio-scroll py-3 space-y-3">
          {q && correctIdx !== null && (
            <div
              className={`rounded-2xl border p-3.5 space-y-1 ${
                gotItRight === true
                  ? 'border-emerald-400/50 bg-emerald-500/15'
                  : gotItRight === false
                    ? 'border-rose-400/40 bg-rose-500/15'
                    : 'border-stone-700 bg-stone-900'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-[11px] font-bold uppercase tracking-wider">
                <span
                  className={
                    gotItRight === true
                      ? 'text-emerald-300'
                      : gotItRight === false
                        ? 'text-rose-300'
                        : 'text-stone-300'
                  }
                >
                  {gotItRight === true
                    ? 'Correct Answer!'
                    : gotItRight === false
                      ? 'Incorrect'
                      : 'Time Up'}
                </span>
                <span className="font-mono text-stone-300 tabular-nums">
                  Next in {remainingSeconds}s
                </span>
              </div>
              <div className="text-xs font-semibold text-white">
                Correct: {TRIVIA_ANSWER_LABELS[correctIdx]}. {q.answers[correctIdx]}
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <div className="flex items-center justify-between px-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                <Trophy className="w-3.5 h-3.5" aria-hidden="true" />
                Live Leaderboard · After Q{snapshot.currentQuestionIndex + 1}/
                {snapshot.totalQuestions}
              </span>
            </div>

            {snapshot.leaderboard.map((entry) => {
              const isMe = entry.teamId === teamSession.teamId;
              return (
                <div
                  key={entry.teamId}
                  className={`rounded-xl border px-3 py-2 flex items-center justify-between gap-2 ${
                    isMe
                      ? 'border-cyan-400 bg-cyan-500/15'
                      : 'border-stone-800 bg-stone-900/80'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`w-6 h-6 rounded-lg text-[11px] font-mono font-bold flex items-center justify-center shrink-0 ${
                        entry.rank === 1
                          ? 'bg-amber-400 text-stone-950'
                          : 'bg-stone-800 text-stone-300'
                      }`}
                    >
                      {entry.rank}
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white truncate">
                        {entry.teamName} {isMe && <span className="text-cyan-300">(You)</span>}
                      </div>
                      <div className="text-[10px] text-stone-400 truncate">
                        {entry.deviceName} · {entry.correctCount} right
                      </div>
                    </div>
                  </div>
                  <span className="text-xs font-mono font-bold text-cyan-300 tabular-nums shrink-0">
                    {entry.score} pts
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // 9. PHASE: QUESTION SCREEN
  const activeQ = snapshot.currentQuestion;
  const totalWindowMs = challenge.answerTimeSec * 1000;
  const timerPct = Math.max(0, Math.min(100, (remainingMs / Math.max(1000, totalWindowMs)) * 100));
  const selectedForQ = activeQ ? submittedAnswers[activeQ.id] : undefined;
  const hasLockedAnswer =
    selectedForQ !== undefined || Boolean(myLeaderboardEntry?.answeredCurrentQuestion);
  const answeredCount = snapshot.leaderboard.filter((e) => e.answeredCurrentQuestion).length;

  return (
    <div className="w-full h-full flex flex-col p-3.5 sm:p-4 bg-stone-950 text-white overflow-hidden">
      {topHeaderBar}

      {activeQ ? (
        <div className="flex-1 flex flex-col justify-between py-2.5 gap-2.5 overflow-y-auto studio-scroll">
          {/* Timer + Question Counter */}
          <div className="rounded-xl border border-stone-800 bg-stone-900 p-3 space-y-2 shrink-0">
            <div className="flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <span className="font-mono font-bold text-stone-200 tabular-nums">
                  Q{activeQ.index + 1} / {snapshot.totalQuestions}
                </span>
                <span className="rounded-md border border-stone-700 bg-stone-800 px-2 py-0.5 text-[10px] font-semibold text-stone-300">
                  {TRIVIA_DIFFICULTY_LABELS[activeQ.difficulty]}
                </span>
              </div>

              <span
                className={`inline-flex items-center gap-1 font-mono text-sm font-bold tabular-nums ${
                  remainingSeconds <= 5 ? 'text-rose-400' : 'text-cyan-300'
                }`}
              >
                <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                {remainingSeconds}s
              </span>
            </div>

            <div className="h-2 w-full rounded-full bg-stone-800 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-200 ${
                  remainingSeconds <= 5 ? 'bg-rose-500' : 'bg-cyan-400'
                }`}
                style={{ width: `${timerPct}%` }}
              />
            </div>
          </div>

          {/* Prompt */}
          <div className="rounded-2xl border border-stone-800 bg-stone-900/90 p-4 text-center flex items-center justify-center min-h-[84px]">
            <p className="text-sm sm:text-base font-display font-bold text-white leading-snug">
              {activeQ.prompt}
            </p>
          </div>

          {answerError && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs text-rose-200">
              {answerError}
            </div>
          )}

          {/* 4 Answer Buttons */}
          <div className="grid grid-cols-1 gap-2">
            {TRIVIA_ANSWER_LABELS.map((letter, idx) => {
              const optionIdx = idx as 0 | 1 | 2 | 3;
              const isSelected = selectedForQ === optionIdx;
              return (
                <button
                  key={letter}
                  type="button"
                  disabled={hasLockedAnswer || answering}
                  onClick={() => void handleSelectOption(optionIdx)}
                  className={`min-h-[48px] rounded-xl border px-3.5 py-2.5 flex items-center justify-between gap-3 text-left transition-all ${
                    isSelected
                      ? 'border-cyan-400 bg-cyan-500/20 text-white'
                      : hasLockedAnswer
                        ? 'border-stone-800/80 bg-stone-900/40 text-stone-500'
                        : 'border-stone-700 bg-stone-900 hover:border-cyan-400/70 hover:bg-stone-800 text-stone-100 active:scale-[0.99]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`w-7 h-7 rounded-lg text-xs font-mono font-bold flex items-center justify-center shrink-0 ${
                        isSelected
                          ? 'bg-cyan-400 text-stone-950'
                          : 'bg-stone-800 text-stone-300'
                      }`}
                    >
                      {letter}
                    </span>
                    <span className="text-xs font-semibold leading-snug">
                      {activeQ.answers[optionIdx]}
                    </span>
                  </div>
                  {isSelected && <Check className="w-4 h-4 text-cyan-300 shrink-0" aria-hidden="true" />}
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between text-[11px] text-stone-400 px-1 pt-0.5 tabular-nums">
            <span>
              {hasLockedAnswer
                ? 'Answer locked — leaderboard up next'
                : 'Tap 1 answer to lock your pick'}
            </span>
            <span>
              {answeredCount}/{snapshot.teamsCount} answered
            </span>
          </div>
        </div>
      ) : (
        <div className="flex-1 flex items-center justify-center text-xs text-stone-400">
          Syncing question...
        </div>
      )}
    </div>
  );
};
