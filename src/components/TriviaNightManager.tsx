import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarClock,
  Clock,
  Coffee,
  Download,
  Flag,
  Play,
  RotateCcw,
  Search,
  Trophy,
  Tv,
  Users,
} from 'lucide-react';
import {
  formatCategoryLabel,
  formatDifficultyLabel,
  formatDurationLabel,
  createServerTriviaNightChallenge,
  fetchTriviaNightAnalytics,
  loadPersistedTriviaNightTeams,
  mirrorTriviaNightTeamsToFirestore,
  PLAYER_AGE_RANGES,
  sendTriviaNightHostAction,
  subscribeTriviaNightLive,
  TRIVIA_NIGHT_CATEGORY_OPTIONS,
  TRIVIA_NIGHT_DIFFICULTY_OPTIONS,
} from '../services/triviaNightService';
import {
  PlayerAgeRange,
  PlayerGender,
  TriviaNightCategoryFilter,
  TriviaNightDifficultyFilter,
  TriviaNightLiveSnapshot,
  TriviaNightTeamRecord,
  TriviaQuestionRecord,
} from '../types';

interface TriviaNightManagerProps {
  clientId: string;
  uid: string;
  userEmail: string;
  isBootstrapAdmin: boolean;
  triviaQuestions: TriviaQuestionRecord[];
}

function toLocalDateTimeInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const yyyy = date.getFullYear();
  const mm = pad(date.getMonth() + 1);
  const dd = pad(date.getDate());
  const hh = pad(date.getHours());
  const min = pad(date.getMinutes());
  return `${yyyy}-${mm}-${dd}T${hh}:${min}`;
}

function formatShortTimestamp(iso: string): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function summarizeGenders(players: TriviaNightTeamRecord['players']): Record<PlayerGender, number> {
  const counts: Record<PlayerGender, number> = { male: 0, female: 0, x: 0 };
  players.forEach((p) => {
    if (p.gender === 'male' || p.gender === 'female' || p.gender === 'x') {
      counts[p.gender] += 1;
    }
  });
  return counts;
}

function summarizeAges(players: TriviaNightTeamRecord['players']): Array<[PlayerAgeRange, number]> {
  const counts = new Map<PlayerAgeRange, number>();
  players.forEach((p) => {
    if (PLAYER_AGE_RANGES.includes(p.ageRange)) {
      counts.set(p.ageRange, (counts.get(p.ageRange) ?? 0) + 1);
    }
  });
  return PLAYER_AGE_RANGES.map((range) => [range, counts.get(range) ?? 0] as [PlayerAgeRange, number]).filter(
    ([, count]) => count > 0
  );
}

export const TriviaNightManager: React.FC<TriviaNightManagerProps> = ({
  clientId,
  uid,
  userEmail,
  isBootstrapAdmin,
  triviaQuestions,
}) => {
  const [title, setTitle] = useState('Venue Trivia Night');
  const [categoryId, setCategoryId] = useState<TriviaNightCategoryFilter>('all');
  const [difficulty, setDifficulty] = useState<TriviaNightDifficultyFilter>('all');
  const [answerTimeSec, setAnswerTimeSec] = useState(20);
  const [questionCount, setQuestionCount] = useState(10);
  const [breakAfterQuestions, setBreakAfterQuestions] = useState(5);
  const [breakDurationSec, setBreakDurationSec] = useState(180);
  const [startTimeLocal, setStartTimeLocal] = useState(() =>
    toLocalDateTimeInputValue(new Date(Date.now() + 5 * 60 * 1000))
  );

  const [submitting, setSubmitting] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [liveSnapshot, setLiveSnapshot] = useState<TriviaNightLiveSnapshot | null>(null);
  const [teamsAnalytics, setTeamsAnalytics] = useState<TriviaNightTeamRecord[]>([]);
  const [loadingAnalytics, setLoadingAnalytics] = useState(true);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [searchTerm, setSearchTerm] = useState('');
  const [challengeFilter, setChallengeFilter] = useState<string>('all');

  const availablePoolCount = useMemo(() => {
    return triviaQuestions.filter((q) => {
      if (categoryId !== 'all' && q.categoryId !== categoryId) return false;
      if (difficulty !== 'all' && q.difficulty !== difficulty) return false;
      return true;
    }).length;
  }, [triviaQuestions, categoryId, difficulty]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 250);
    return () => window.clearInterval(timer);
  }, []);

  const refreshAnalytics = useCallback(async () => {
    if (!clientId) return;
    try {
      const [serverData, persistedTeams] = await Promise.all([
        fetchTriviaNightAnalytics(clientId).catch(() => null),
        loadPersistedTriviaNightTeams({
          clientId,
          uid,
          userEmail,
          isBootstrapAdmin,
        }),
      ]);

      const merged = new Map<string, TriviaNightTeamRecord>();
      persistedTeams.forEach((team) => merged.set(team.id, team));
      if (serverData?.teams) {
        serverData.teams.forEach((team) => merged.set(team.id, team));
      }

      const combined = Array.from(merged.values()).sort((a, b) =>
        String(b.joinedAt || '').localeCompare(String(a.joinedAt || ''))
      );
      setTeamsAnalytics(combined);

      if (serverData?.snapshot) {
        setLiveSnapshot(serverData.snapshot);
        setClockOffsetMs(serverData.snapshot.serverNowMs - Date.now());
      }

      if (serverData?.teams && serverData.teams.length > 0) {
        void mirrorTriviaNightTeamsToFirestore({
          clientId,
          uid,
          userEmail,
          teams: serverData.teams,
        });
      }
    } catch {
      // Keep current state cleanly
    } finally {
      setLoadingAnalytics(false);
    }
  }, [clientId, uid, userEmail, isBootstrapAdmin]);

  useEffect(() => {
    setLoadingAnalytics(true);
    void refreshAnalytics();
  }, [refreshAnalytics]);

  useEffect(() => {
    if (!clientId) return;
    const unsubscribe = subscribeTriviaNightLive({
      clientId,
      onSnapshot: (snap) => {
        setLiveSnapshot(snap);
        setClockOffsetMs(snap.serverNowMs - Date.now());
      },
    });
    return () => unsubscribe();
  }, [clientId]);

  // Keep Analytics table fresh whenever teams join or finish rounds
  useEffect(() => {
    if (!liveSnapshot) return;
    const timer = window.setTimeout(() => {
      void refreshAnalytics();
    }, 600);
    return () => window.clearTimeout(timer);
  }, [liveSnapshot?.teamsCount, liveSnapshot?.phase, liveSnapshot?.currentQuestionIndex, refreshAnalytics]);

  const syncedNowMs = nowMs + clockOffsetMs;
  const remainingPhaseSeconds = useMemo(() => {
    if (!liveSnapshot?.phaseEndsAtMs) return 0;
    return Math.max(0, Math.ceil((liveSnapshot.phaseEndsAtMs - syncedNowMs) / 1000));
  }, [liveSnapshot?.phaseEndsAtMs, syncedNowMs]);

  const handleSubmitChallenge = async (startImmediately: boolean) => {
    if (availablePoolCount === 0) {
      setErrorMessage('No trivia questions match your selected Category and Difficulty.');
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      const startIso = startImmediately
        ? new Date().toISOString()
        : new Date(startTimeLocal).toISOString();

      const { challenge, snapshot } = await createServerTriviaNightChallenge({
        clientId,
        title: title.trim() || 'Venue Trivia Night',
        categoryId,
        difficulty,
        answerTimeSec,
        questionCount: Math.min(questionCount, availablePoolCount),
        breakAfterQuestions,
        breakDurationSec: breakAfterQuestions > 0 ? breakDurationSec : 0,
        startTimeIso: startIso,
        startImmediately,
      });

      setLiveSnapshot(snapshot);
      setClockOffsetMs(snapshot.serverNowMs - Date.now());
      setStatusMessage(
        startImmediately
          ? `"${challenge.title}" launched live across all venue devices (${challenge.questionCount} questions).`
          : `"${challenge.title}" scheduled for ${formatShortTimestamp(challenge.startTimeIso)} across all venue devices.`
      );
      void refreshAnalytics();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to create Trivia Night challenge.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleHostAction = async (action: 'start-now' | 'end' | 'reset') => {
    setActionBusy(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const snapshot = await sendTriviaNightHostAction(
        clientId,
        action,
        liveSnapshot?.challenge?.id
      );
      setLiveSnapshot(snapshot);
      setClockOffsetMs(snapshot.serverNowMs - Date.now());
      if (action === 'start-now') {
        setStatusMessage('Trivia Night started immediately on all connected devices.');
      } else if (action === 'end') {
        setStatusMessage('Trivia Night ended and final standings published to devices.');
      } else {
        setStatusMessage('Trivia Night room cleared.');
      }
      void refreshAnalytics();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Host action failed.');
    } finally {
      setActionBusy(false);
    }
  };

  const uniqueChallenges = useMemo(() => {
    const map = new Map<string, string>();
    teamsAnalytics.forEach((t) => {
      map.set(t.challengeId, t.challengeTitle || t.challengeId);
    });
    return Array.from(map.entries());
  }, [teamsAnalytics]);

  const filteredTeams = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return teamsAnalytics.filter((team) => {
      if (challengeFilter !== 'all' && team.challengeId !== challengeFilter) return false;
      if (!q) return true;
      return (
        team.teamName.toLowerCase().includes(q) ||
        team.challengeTitle.toLowerCase().includes(q) ||
        team.deviceName.toLowerCase().includes(q)
      );
    });
  }, [teamsAnalytics, challengeFilter, searchTerm]);

  const aggregateStats = useMemo(() => {
    let totalPlayers = 0;
    const genderTotals: Record<PlayerGender, number> = { male: 0, female: 0, x: 0 };
    const ageTotals = new Map<PlayerAgeRange, number>();

    filteredTeams.forEach((team) => {
      totalPlayers += team.playerCount;
      team.players.forEach((p) => {
        if (p.gender === 'male' || p.gender === 'female' || p.gender === 'x') {
          genderTotals[p.gender] += 1;
        }
        if (PLAYER_AGE_RANGES.includes(p.ageRange)) {
          ageTotals.set(p.ageRange, (ageTotals.get(p.ageRange) ?? 0) + 1);
        }
      });
    });

    let topAge: PlayerAgeRange | '—' = '—';
    let topAgeCount = 0;
    for (const [age, count] of ageTotals.entries()) {
      if (count > topAgeCount) {
        topAgeCount = count;
        topAge = age;
      }
    }

    return {
      totalTeams: filteredTeams.length,
      totalPlayers,
      genderTotals,
      topAge,
    };
  }, [filteredTeams]);

  const handleExportCsv = () => {
    if (filteredTeams.length === 0) return;
    const headers = [
      'Team Name',
      'Challenge',
      'Device',
      'Players',
      'Male',
      'Female',
      'X',
      ...PLAYER_AGE_RANGES,
      'Score',
      'Correct',
      'Answered',
      'Joined At',
    ];
    const rows = filteredTeams.map((team) => {
      const g = summarizeGenders(team.players);
      const ageMap = new Map<PlayerAgeRange, number>();
      team.players.forEach((p) => {
        ageMap.set(p.ageRange, (ageMap.get(p.ageRange) ?? 0) + 1);
      });
      return [
        team.teamName,
        team.challengeTitle,
        team.deviceName,
        team.playerCount,
        g.male,
        g.female,
        g.x,
        ...PLAYER_AGE_RANGES.map((range) => ageMap.get(range) ?? 0),
        team.score,
        team.correctCount,
        team.answeredCount,
        team.joinedAt,
      ]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(',');
    });
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `trivia-night-analytics-${clientId}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const activeChallenge = liveSnapshot?.challenge ?? null;

  const phaseLabel = (() => {
    if (!activeChallenge || !liveSnapshot) return 'Idle';
    switch (liveSnapshot.phase) {
      case 'waiting':
        return 'Waiting Lobby';
      case 'question':
        return `Question ${liveSnapshot.currentQuestionIndex + 1} of ${liveSnapshot.totalQuestions}`;
      case 'leaderboard':
        return 'Between-Question Leaderboard';
      case 'ad-break':
        return '3s Ad Network Break';
      case 'washroom-break':
        return 'Drinks & Washroom Break';
      case 'finished':
        return 'Final Standings';
      default:
        return 'Live';
    }
  })();

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-display font-bold text-slate-900 tracking-tight">
            Trivia Night Challenge
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Host synchronized multi-device trivia across all paired screens in your venue and review
            registered team demographics.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void refreshAnalytics()}
          className="min-h-[42px] inline-flex items-center gap-2 rounded-2xl border border-slate-200/90 bg-white hover:bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-700 transition-colors self-start sm:self-auto"
        >
          <RotateCcw className="w-3.5 h-3.5 text-[#008b96]" aria-hidden="true" />
          <span>Refresh Live Room</span>
        </button>
      </div>

      {statusMessage && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800">
          {statusMessage}
        </div>
      )}
      {errorMessage && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800">
          {errorMessage}
        </div>
      )}

      {/* LIVE ROOM STATUS CARD */}
      {activeChallenge && liveSnapshot && (
        <section className="rounded-[24px] border border-[#00a8b5]/30 bg-gradient-to-br from-[#f8feff] via-white to-[#f0fdff] p-5 sm:p-6 shadow-[0_8px_24px_rgba(0,168,181,0.08)]">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide ${
                    liveSnapshot.phase === 'finished'
                      ? 'bg-slate-100 text-slate-700'
                      : liveSnapshot.phase === 'waiting'
                        ? 'bg-amber-50 text-amber-800 border border-amber-200/80'
                        : 'bg-emerald-50 text-emerald-700 border border-emerald-200/80'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      liveSnapshot.phase === 'finished'
                        ? 'bg-slate-500'
                        : liveSnapshot.phase === 'waiting'
                          ? 'bg-amber-500'
                          : 'bg-emerald-500 animate-pulse'
                    }`}
                  />
                  {phaseLabel}
                </span>

                {liveSnapshot.phaseEndsAtMs !== null && liveSnapshot.phase !== 'finished' && (
                  <span className="inline-flex items-center gap-1 rounded-lg bg-slate-900 text-white px-2.5 py-1 text-[11px] font-mono font-semibold tabular-nums">
                    <Clock className="w-3 h-3 text-[#22d3ee]" aria-hidden="true" />
                    {formatDurationLabel(remainingPhaseSeconds)}
                  </span>
                )}
              </div>

              <h2 className="text-lg font-display font-bold text-slate-900">
                {activeChallenge.title}
              </h2>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 tabular-nums">
                <span>{formatCategoryLabel(activeChallenge.categoryId)}</span>
                <span>·</span>
                <span>{formatDifficultyLabel(activeChallenge.difficulty)}</span>
                <span>·</span>
                <span>{activeChallenge.questionCount} Questions</span>
                <span>·</span>
                <span>{activeChallenge.answerTimeSec}s / question</span>
                {activeChallenge.breakAfterQuestions > 0 && (
                  <>
                    <span>·</span>
                    <span>
                      Break after Q{activeChallenge.breakAfterQuestions} (
                      {formatDurationLabel(activeChallenge.breakDurationSec)})
                    </span>
                  </>
                )}
                <span>·</span>
                <span className="font-semibold text-[#008b96]">
                  {liveSnapshot.teamsCount}{' '}
                  {liveSnapshot.teamsCount === 1 ? 'Team Joined' : 'Teams Joined'}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              {liveSnapshot.phase === 'waiting' && (
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => void handleHostAction('start-now')}
                  className="min-h-[42px] inline-flex items-center gap-1.5 rounded-2xl bg-[#00a8b5] hover:bg-[#0095a1] px-4 py-2 text-xs font-semibold text-white shadow-[0_6px_16px_rgba(0,168,181,0.28)] transition-all disabled:opacity-60"
                >
                  <Play className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Start Challenge Now</span>
                </button>
              )}

              {liveSnapshot.phase !== 'finished' && (
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => void handleHostAction('end')}
                  className="min-h-[42px] inline-flex items-center gap-1.5 rounded-2xl border border-slate-200 bg-white hover:bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-700 transition-colors disabled:opacity-60"
                >
                  <Flag className="w-3.5 h-3.5 text-rose-600" aria-hidden="true" />
                  <span>End Challenge</span>
                </button>
              )}

              <button
                type="button"
                disabled={actionBusy}
                onClick={() => void handleHostAction('reset')}
                className="min-h-[42px] inline-flex items-center gap-1.5 rounded-2xl border border-slate-200 bg-white hover:bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-600 transition-colors disabled:opacity-60"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Clear Room</span>
              </button>
            </div>
          </div>

          {/* Live Multi-Device Standings Strip */}
          {liveSnapshot.leaderboard.length > 0 && (
            <div className="mt-5 pt-4 border-t border-slate-200/70">
              <div className="flex items-center justify-between mb-2.5">
                <span className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <Trophy className="w-3.5 h-3.5 text-[#008b96]" aria-hidden="true" />
                  Live Team Standings
                </span>
                <span className="text-[11px] text-slate-500">
                  Auto-updates between questions across all devices
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {liveSnapshot.leaderboard.slice(0, 8).map((entry) => (
                  <div
                    key={entry.teamId}
                    className="rounded-xl border border-slate-200/80 bg-white px-3.5 py-2.5 flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`w-6 h-6 rounded-lg text-[11px] font-mono font-bold flex items-center justify-center shrink-0 ${
                          entry.rank === 1
                            ? 'bg-amber-100 text-amber-800'
                            : entry.rank === 2
                              ? 'bg-slate-200 text-slate-700'
                              : entry.rank === 3
                                ? 'bg-orange-100 text-orange-800'
                                : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        #{entry.rank}
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-900 truncate">
                          {entry.teamName}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {entry.deviceName} · {entry.playerCount}p
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-xs font-mono font-bold text-[#008b96] tabular-nums">
                        {entry.score}
                      </div>
                      <div className="text-[10px] text-slate-400 tabular-nums">
                        {entry.correctCount}/{entry.answeredCount}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* SETUP FORM + RULES OVERVIEW */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-7 rounded-[24px] border border-white/90 bg-white p-5 sm:p-6 shadow-[0_6px_24px_rgba(15,23,42,0.05)] space-y-5">
          <div>
            <h2 className="text-base font-display font-bold text-slate-900">
              Setup Trivia Night Challenge
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Configure questions, timer, scheduled drinks & washroom break, and start time for all
              tables.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label
                htmlFor="tn-title"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Challenge Name
              </label>
              <input
                id="tn-title"
                type="text"
                maxLength={140}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Thursday Night Pub Trivia"
                className="w-full rounded-xl border border-slate-200 bg-[#f8fafc] px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#00a8b5] focus:bg-white focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="tn-category"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Category
              </label>
              <select
                id="tn-category"
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value as TriviaNightCategoryFilter)}
                className="w-full rounded-xl border border-slate-200 bg-[#f8fafc] px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#00a8b5] focus:bg-white focus:outline-none"
              >
                {TRIVIA_NIGHT_CATEGORY_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="tn-difficulty"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Difficulty
              </label>
              <select
                id="tn-difficulty"
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value as TriviaNightDifficultyFilter)}
                className="w-full rounded-xl border border-slate-200 bg-[#f8fafc] px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#00a8b5] focus:bg-white focus:outline-none"
              >
                {TRIVIA_NIGHT_DIFFICULTY_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="tn-question-count"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Number of Questions ({availablePoolCount} available)
              </label>
              <input
                id="tn-question-count"
                type="number"
                min={1}
                max={Math.max(1, Math.min(100, availablePoolCount || 100))}
                value={questionCount}
                onChange={(e) => setQuestionCount(Math.max(1, Number(e.target.value) || 1))}
                className="w-full rounded-xl border border-slate-200 bg-[#f8fafc] px-3.5 py-2.5 text-sm font-mono tabular-nums text-slate-900 focus:border-[#00a8b5] focus:bg-white focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="tn-answer-time"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Time to Answer (seconds)
              </label>
              <input
                id="tn-answer-time"
                type="number"
                min={5}
                max={120}
                value={answerTimeSec}
                onChange={(e) => setAnswerTimeSec(Math.max(5, Math.min(120, Number(e.target.value) || 15)))}
                className="w-full rounded-xl border border-slate-200 bg-[#f8fafc] px-3.5 py-2.5 text-sm font-mono tabular-nums text-slate-900 focus:border-[#00a8b5] focus:bg-white focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="tn-break-after"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Drinks & Washroom Break After Question #
              </label>
              <input
                id="tn-break-after"
                type="number"
                min={0}
                max={100}
                value={breakAfterQuestions}
                onChange={(e) => setBreakAfterQuestions(Math.max(0, Number(e.target.value) || 0))}
                className="w-full rounded-xl border border-slate-200 bg-[#f8fafc] px-3.5 py-2.5 text-sm font-mono tabular-nums text-slate-900 focus:border-[#00a8b5] focus:bg-white focus:outline-none"
              />
              <span className="text-[11px] text-slate-400 mt-1 block">
                Set to 0 to disable mid-game break
              </span>
            </div>

            <div>
              <label
                htmlFor="tn-break-duration"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Break Length (seconds)
              </label>
              <input
                id="tn-break-duration"
                type="number"
                min={0}
                max={1800}
                disabled={breakAfterQuestions === 0}
                value={breakDurationSec}
                onChange={(e) =>
                  setBreakDurationSec(Math.max(0, Math.min(1800, Number(e.target.value) || 0)))
                }
                className="w-full rounded-xl border border-slate-200 bg-[#f8fafc] px-3.5 py-2.5 text-sm font-mono tabular-nums text-slate-900 focus:border-[#00a8b5] focus:bg-white focus:outline-none disabled:opacity-50"
              />
              <span className="text-[11px] text-slate-400 mt-1 block">
                {breakAfterQuestions > 0
                  ? `${formatDurationLabel(breakDurationSec)} break after question ${breakAfterQuestions}`
                  : 'Break disabled'}
              </span>
            </div>

            <div className="sm:col-span-2">
              <label
                htmlFor="tn-start-time"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Scheduled Start Time
              </label>
              <input
                id="tn-start-time"
                type="datetime-local"
                value={startTimeLocal}
                onChange={(e) => setStartTimeLocal(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-[#f8fafc] px-3.5 py-2.5 text-sm font-mono text-slate-900 focus:border-[#00a8b5] focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          <div className="pt-2 flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={submitting || availablePoolCount === 0}
              onClick={() => void handleSubmitChallenge(false)}
              className="min-h-[44px] inline-flex items-center gap-2 rounded-2xl bg-[#00a8b5] hover:bg-[#0095a1] px-5 py-2.5 text-xs font-semibold text-white shadow-[0_6px_16px_rgba(0,168,181,0.28)] transition-all disabled:opacity-60"
            >
              <CalendarClock className="w-4 h-4" aria-hidden="true" />
              <span>{submitting ? 'Publishing...' : 'Schedule Trivia Night'}</span>
            </button>

            <button
              type="button"
              disabled={submitting || availablePoolCount === 0}
              onClick={() => void handleSubmitChallenge(true)}
              className="min-h-[44px] inline-flex items-center gap-2 rounded-2xl border border-slate-200 bg-slate-900 hover:bg-slate-800 px-5 py-2.5 text-xs font-semibold text-white transition-colors disabled:opacity-60"
            >
              <Play className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Launch Live Now</span>
            </button>
          </div>
        </section>

        {/* SYNCHRONIZED FLOW SUMMARY CARD */}
        <section className="lg:col-span-5 rounded-[24px] border border-white/90 bg-white p-5 sm:p-6 shadow-[0_6px_24px_rgba(15,23,42,0.05)] space-y-4">
          <h2 className="text-base font-display font-bold text-slate-900">
            How Multi-Device Trivia Night Runs
          </h2>
          <div className="space-y-3 text-xs text-slate-600 leading-relaxed">
            <div className="flex items-start gap-3 rounded-2xl bg-[#f8fafc] p-3.5 border border-slate-200/70">
              <Users className="w-4 h-4 text-[#008b96] shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <div className="font-semibold text-slate-900">Team Entry & Demographics</div>
                <p className="mt-0.5">
                  Guests on any paired table select Trivia Night, enter their team name, player
                  count, gender (Male, Female, X), and age bracket before entering the lobby.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3 rounded-2xl bg-[#f8fafc] p-3.5 border border-slate-200/70">
              <Trophy className="w-4 h-4 text-[#008b96] shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <div className="font-semibold text-slate-900">Synchronized Timer & Leaderboard</div>
                <p className="mt-0.5">
                  Every table receives the same question countdown simultaneously, followed by a
                  live multi-table leaderboard between every question.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3 rounded-2xl bg-[#f8fafc] p-3.5 border border-slate-200/70">
              <Tv className="w-4 h-4 text-[#008b96] shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <div className="font-semibold text-slate-900">Ad Network Every 5 Questions</div>
                <p className="mt-0.5">
                  After every 5 questions (Q5, Q10, Q15…), a 3-second Ad Network creative plays
                  automatically across all screens.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3 rounded-2xl bg-[#f8fafc] p-3.5 border border-slate-200/70">
              <Coffee className="w-4 h-4 text-[#008b96] shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <div className="font-semibold text-slate-900">Scheduled Drinks & Washroom Break</div>
                <p className="mt-0.5">
                  After your chosen question count, screens display a synchronized break timer so
                  tables can reorder drinks before resuming together.
                </p>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* STORED TEAM ANALYTICS TABLE */}
      <section className="rounded-[24px] border border-white/90 bg-white p-5 sm:p-6 shadow-[0_6px_24px_rgba(15,23,42,0.05)] space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <h2 className="text-base font-display font-bold text-slate-900">
              Team & Player Demographics Analytics
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Persisted team entries submitted from venue tablets including player counts, gender
              distribution, age brackets, and final scores.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search
                className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search team or device..."
                className="pl-8 pr-3 py-2 rounded-xl border border-slate-200 bg-[#f8fafc] text-xs text-slate-900 focus:border-[#00a8b5] focus:bg-white focus:outline-none w-48"
              />
            </div>

            <select
              value={challengeFilter}
              onChange={(e) => setChallengeFilter(e.target.value)}
              aria-label="Filter by challenge"
              className="rounded-xl border border-slate-200 bg-[#f8fafc] px-3 py-2 text-xs text-slate-700 focus:border-[#00a8b5] focus:bg-white focus:outline-none"
            >
              <option value="all">All Challenges</option>
              {uniqueChallenges.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>

            <button
              type="button"
              disabled={filteredTeams.length === 0}
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 transition-colors disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5 text-[#008b96]" aria-hidden="true" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-2xl border border-slate-200/80 bg-[#f8fafc] p-3.5">
            <div className="text-[11px] font-medium text-slate-500">Teams Entered</div>
            <div className="text-xl font-display font-bold text-slate-900 tabular-nums mt-0.5">
              {aggregateStats.totalTeams}
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200/80 bg-[#f8fafc] p-3.5">
            <div className="text-[11px] font-medium text-slate-500">Total Players</div>
            <div className="text-xl font-display font-bold text-slate-900 tabular-nums mt-0.5">
              {aggregateStats.totalPlayers}
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200/80 bg-[#f8fafc] p-3.5">
            <div className="text-[11px] font-medium text-slate-500">Gender Split (M / F / X)</div>
            <div className="text-base font-display font-bold text-slate-900 tabular-nums mt-1">
              {aggregateStats.genderTotals.male} / {aggregateStats.genderTotals.female} /{' '}
              {aggregateStats.genderTotals.x}
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200/80 bg-[#f8fafc] p-3.5">
            <div className="text-[11px] font-medium text-slate-500">Top Age Group</div>
            <div className="text-xl font-display font-bold text-[#008b96] tabular-nums mt-0.5">
              {aggregateStats.topAge}
            </div>
          </div>
        </div>

        {loadingAnalytics ? (
          <div className="py-12 text-center text-xs text-slate-500">
            Loading team demographics analytics...
          </div>
        ) : filteredTeams.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-200 bg-[#f8fafc] py-12 px-4 text-center space-y-1.5">
            <Users className="w-7 h-7 text-slate-400 mx-auto" aria-hidden="true" />
            <div className="text-sm font-semibold text-slate-800">
              No Trivia Night teams recorded yet
            </div>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Once teams open Trivia Night on your paired displays and enter their team details,
              every team, player gender, age range, and score appears here.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-slate-200/80">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#f8fafc] border-b border-slate-200/80 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <th className="py-3 px-4">Team / Device</th>
                  <th className="py-3 px-3 text-right">Players</th>
                  <th className="py-3 px-4">Gender (M / F / X)</th>
                  <th className="py-3 px-4">Age Ranges</th>
                  <th className="py-3 px-3 text-right">Score</th>
                  <th className="py-3 px-4">Challenge & Joined</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredTeams.map((team) => {
                  const genders = summarizeGenders(team.players);
                  const ages = summarizeAges(team.players);
                  return (
                    <tr key={team.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 px-4 align-top">
                        <div className="font-semibold text-slate-900">{team.teamName}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">{team.deviceName}</div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-semibold text-slate-900 tabular-nums align-top">
                        {team.playerCount}
                      </td>
                      <td className="py-3 px-4 align-top font-mono tabular-nums text-slate-700">
                        {genders.male} / {genders.female} / {genders.x}
                      </td>
                      <td className="py-3 px-4 align-top">
                        <div className="flex flex-wrap gap-1">
                          {ages.map(([range, count]) => (
                            <span
                              key={range}
                              className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-mono text-slate-700 tabular-nums"
                            >
                              {range} ×{count}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right align-top">
                        <div className="font-mono font-bold text-[#008b96] tabular-nums">
                          {team.score} pts
                        </div>
                        <div className="text-[11px] text-slate-400 tabular-nums">
                          {team.correctCount}/{team.answeredCount} correct
                        </div>
                      </td>
                      <td className="py-3 px-4 align-top">
                        <div className="font-medium text-slate-800">{team.challengeTitle}</div>
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          {formatShortTimestamp(team.joinedAt)}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
