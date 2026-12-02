import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Circle,
  Clock,
  Film,
  Gamepad2,
  Globe,
  Music,
  Play,
  RotateCcw,
  Timer,
  Trophy,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import {
  buildTriviaCategoriesFromRecords,
  TRIVIA_ANSWER_LABELS,
  TRIVIA_DIFFICULTY_LABELS,
  TRIVIA_QUESTION_SECONDS,
} from '../data/triviaCatalog';
import { getGameThumbnailUrl } from '../services/gamesStoreService';
import { loadCachedTriviaQuestions } from '../services/triviaQuestionsService';
import {
  AccentTheme,
  AdminNetworkAd,
  StoreGameId,
  StoreGameRecord,
  TriviaCategoryId,
  TriviaDifficulty,
  TriviaQuestionRecord,
} from '../types';
import { MediaAsset } from './MediaAsset';
import { TabletopTriviaNightView } from './TabletopTriviaNightView';

type TicTacToeCell = 'X' | 'O' | null;
type Connect4Player = 1 | 2;
type Connect4Cell = Connect4Player | null;

const GAME_IDLE_TIMEOUT_SEC = 30;
const PRE_GAME_AD_SECONDS = 3;
const C4_ROWS = 6;
const C4_COLS = 7;

const TTT_WINNING_LINES: [number, number, number][] = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];

const THEME_CLASSES: Record<
  AccentTheme,
  { buttonBg: string; buttonText: string; highlightText: string; ringAccent: string }
> = {
  amber: {
    buttonBg: 'bg-amber-500 hover:bg-amber-400',
    buttonText: 'text-stone-950',
    highlightText: 'text-amber-400',
    ringAccent: 'focus-visible:ring-amber-400',
  },
  emerald: {
    buttonBg: 'bg-emerald-500 hover:bg-emerald-400',
    buttonText: 'text-stone-950',
    highlightText: 'text-emerald-400',
    ringAccent: 'focus-visible:ring-emerald-400',
  },
  crimson: {
    buttonBg: 'bg-rose-500 hover:bg-rose-400',
    buttonText: 'text-white',
    highlightText: 'text-rose-400',
    ringAccent: 'focus-visible:ring-rose-400',
  },
  slate: {
    buttonBg: 'bg-stone-100 hover:bg-white',
    buttonText: 'text-stone-950',
    highlightText: 'text-stone-200',
    ringAccent: 'focus-visible:ring-stone-300',
  },
};

function getTicTacToeWinner(board: TicTacToeCell[]): {
  winner: 'X' | 'O' | null;
  line: number[] | null;
  isDraw: boolean;
} {
  for (const [a, b, c] of TTT_WINNING_LINES) {
    if (board[a] && board[a] === board[b] && board[a] === board[c]) {
      return { winner: board[a], line: [a, b, c], isDraw: false };
    }
  }
  const isDraw = board.every((cell) => cell !== null);
  return { winner: null, line: null, isDraw };
}

function createEmptyConnect4Board(): Connect4Cell[][] {
  return Array.from({ length: C4_ROWS }, () => Array<Connect4Cell>(C4_COLS).fill(null));
}

function getConnect4Winner(board: Connect4Cell[][]): {
  winner: Connect4Player | null;
  line: [number, number][] | null;
  isDraw: boolean;
} {
  const directions: [number, number][] = [
    [0, 1],
    [1, 0],
    [1, 1],
    [1, -1],
  ];

  for (let r = 0; r < C4_ROWS; r++) {
    for (let c = 0; c < C4_COLS; c++) {
      const player = board[r][c];
      if (!player) continue;

      for (const [dr, dc] of directions) {
        const coords: [number, number][] = [[r, c]];
        for (let step = 1; step < 4; step++) {
          const nr = r + dr * step;
          const nc = c + dc * step;
          if (
            nr < 0 ||
            nr >= C4_ROWS ||
            nc < 0 ||
            nc >= C4_COLS ||
            board[nr][nc] !== player
          ) {
            break;
          }
          coords.push([nr, nc]);
        }
        if (coords.length === 4) {
          return { winner: player, line: coords, isDraw: false };
        }
      }
    }
  }

  const isDraw = board[0].every((cell) => cell !== null);
  return { winner: null, line: null, isDraw };
}

function playFeedbackTone(kind: 'p1' | 'p2' | 'win' | 'draw') {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const scheduleBeep = (freq: number, start: number, duration: number, gainPeak = 0.05) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(gainPeak, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + duration);
    };

    if (kind === 'p1') {
      scheduleBeep(523.25, now, 0.09);
    } else if (kind === 'p2') {
      scheduleBeep(392.0, now, 0.09);
    } else if (kind === 'win') {
      scheduleBeep(523.25, now, 0.11);
      scheduleBeep(659.25, now + 0.09, 0.11);
      scheduleBeep(783.99, now + 0.18, 0.18);
    } else {
      scheduleBeep(349.23, now, 0.1);
      scheduleBeep(329.63, now + 0.09, 0.12);
    }

    window.setTimeout(() => {
      void ctx.close().catch(() => null);
    }, 500);
  } catch {
    // Ignore audio context restrictions
  }
}

function getTriviaCategoryIcon(categoryId: TriviaCategoryId) {
  switch (categoryId) {
    case 'general-knowledge':
      return Globe;
    case 'movies-entertainment':
      return Film;
    case 'sports-recreation':
      return Trophy;
    case 'music-pop-culture':
      return Music;
    case 'food-drink':
      return UtensilsCrossed;
  }
}

function getDifficultyBadgeStyle(difficulty: TriviaDifficulty): string {
  if (difficulty === 'easy') {
    return 'border-emerald-400/35 bg-emerald-500/15 text-emerald-300';
  }
  if (difficulty === 'hard') {
    return 'border-rose-400/35 bg-rose-500/15 text-rose-300';
  }
  return 'border-amber-400/35 bg-amber-500/15 text-amber-200';
}

interface TabletopGamesViewProps {
  games: StoreGameRecord[];
  networkAds?: AdminNetworkAd[];
  triviaNetworkAds?: AdminNetworkAd[];
  triviaQuestions?: TriviaQuestionRecord[];
  activeGameId: StoreGameId | null;
  onSelectGame: (gameId: StoreGameId) => void;
  onExitToGamesMenu: () => void;
  onExitToHighlights: () => void;
  onAdPopupOpenChange?: (open: boolean) => void;
  accentTheme: AccentTheme;
  venueName: string;
  clientId?: string;
  kioskToken?: string;
  deviceId?: string;
  deviceName?: string;
  nativeDevice?: boolean;
}

export const TabletopGamesView: React.FC<TabletopGamesViewProps> = ({
  games,
  networkAds = [],
  triviaNetworkAds,
  triviaQuestions,
  activeGameId,
  onSelectGame,
  onExitToGamesMenu,
  onExitToHighlights,
  onAdPopupOpenChange,
  accentTheme,
  venueName,
  clientId = 'demo_venue',
  kioskToken,
  deviceId,
  deviceName,
  nativeDevice = false,
}) => {
  const theme = THEME_CLASSES[accentTheme];
  const eligibleNetworkAds = useMemo(
    () => networkAds.filter((ad) => ad.active !== false && Boolean(ad.mediaUrl?.trim())),
    [networkAds]
  );
  const resolvedTriviaQuestions = useMemo(
    () => (triviaQuestions !== undefined ? triviaQuestions : loadCachedTriviaQuestions()),
    [triviaQuestions]
  );
  const triviaCategories = useMemo(
    () => buildTriviaCategoriesFromRecords(resolvedTriviaQuestions),
    [resolvedTriviaQuestions]
  );

  // Tic Tac Toe state
  const [tttBoard, setTttBoard] = useState<TicTacToeCell[]>(() => Array(9).fill(null));
  const [tttTurn, setTttTurn] = useState<'X' | 'O'>('X');
  const [tttStarter, setTttStarter] = useState<'X' | 'O'>('X');
  const [tttScores, setTttScores] = useState({ X: 0, O: 0, ties: 0 });

  // Connect 4 state
  const [c4Board, setC4Board] = useState<Connect4Cell[][]>(() => createEmptyConnect4Board());
  const [c4Turn, setC4Turn] = useState<Connect4Player>(1);
  const [c4Starter, setC4Starter] = useState<Connect4Player>(1);
  const [c4Scores, setC4Scores] = useState({ p1: 0, p2: 0, ties: 0 });
  const [c4LastMove, setC4LastMove] = useState<{ row: number; col: number } | null>(null);

  // Trivia state
  const [triviaCategoryId, setTriviaCategoryId] = useState<TriviaCategoryId | null>(null);
  const [triviaQuestionIndex, setTriviaQuestionIndex] = useState(0);
  const [triviaSelectedAnswer, setTriviaSelectedAnswer] = useState<number | null>(null);
  const [triviaTimeLeft, setTriviaTimeLeft] = useState<number>(TRIVIA_QUESTION_SECONDS);
  const [triviaTimerRunning, setTriviaTimerRunning] = useState(false);
  const [triviaScore, setTriviaScore] = useState(0);
  const [triviaFinished, setTriviaFinished] = useState(false);

  // Pre-game 3-second Ad Network interstitial (only on Games Menu thumbnail launch)
  const [pendingGameLaunch, setPendingGameLaunch] = useState<{
    gameId: StoreGameId;
    ad: AdminNetworkAd;
  } | null>(null);
  const [adCountdownSec, setAdCountdownSec] = useState<number>(PRE_GAME_AD_SECONDS);
  const [adProgressDepleting, setAdProgressDepleting] = useState(false);
  const [isPendingAdNineSixteen, setIsPendingAdNineSixteen] = useState(false);
  const adCursorRef = useRef(0);
  const onSelectGameRef = useRef(onSelectGame);
  onSelectGameRef.current = onSelectGame;
  const onAdPopupOpenChangeRef = useRef(onAdPopupOpenChange);
  onAdPopupOpenChangeRef.current = onAdPopupOpenChange;

  // Shared 30-second game inactivity timer
  const [secondsLeft, setSecondsLeft] = useState<number>(GAME_IDLE_TIMEOUT_SEC);
  const gameContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    return () => {
      onAdPopupOpenChangeRef.current?.(false);
    };
  }, []);

  useEffect(() => {
    if (activeGameId !== null && pendingGameLaunch !== null) {
      setPendingGameLaunch(null);
      onAdPopupOpenChangeRef.current?.(false);
    }
  }, [activeGameId, pendingGameLaunch]);

  useEffect(() => {
    if (!pendingGameLaunch) {
      setAdProgressDepleting(false);
      onAdPopupOpenChangeRef.current?.(false);
      return;
    }

    onAdPopupOpenChangeRef.current?.(true);
    setAdCountdownSec(PRE_GAME_AD_SECONDS);
    setAdProgressDepleting(false);
    setIsPendingAdNineSixteen(false);

    let innerRafId = 0;
    const outerRafId = window.requestAnimationFrame(() => {
      innerRafId = window.requestAnimationFrame(() => {
        setAdProgressDepleting(true);
      });
    });

    const countdownInterval = window.setInterval(() => {
      setAdCountdownSec((prev) => (prev <= 1 ? 1 : prev - 1));
    }, 1000);

    const targetGameId = pendingGameLaunch.gameId;
    const launchTimeout = window.setTimeout(() => {
      setPendingGameLaunch(null);
      onAdPopupOpenChangeRef.current?.(false);
      onSelectGameRef.current(targetGameId);
    }, PRE_GAME_AD_SECONDS * 1000);

    return () => {
      window.cancelAnimationFrame(outerRafId);
      if (innerRafId) {
        window.cancelAnimationFrame(innerRafId);
      }
      window.clearInterval(countdownInterval);
      window.clearTimeout(launchTimeout);
    };
  }, [pendingGameLaunch]);

  const handleLaunchGameFromMenu = useCallback(
    (gameId: StoreGameId) => {
      if (pendingGameLaunch) return;
      if (eligibleNetworkAds.length === 0) {
        onSelectGameRef.current(gameId);
        return;
      }
      const nextAd = eligibleNetworkAds[adCursorRef.current % eligibleNetworkAds.length];
      adCursorRef.current += 1;
      setPendingGameLaunch({ gameId, ad: nextAd });
    },
    [eligibleNetworkAds, pendingGameLaunch]
  );

  const resetTicTacToeAll = useCallback(() => {
    setTttStarter('X');
    setTttTurn('X');
    setTttBoard(Array(9).fill(null));
    setTttScores({ X: 0, O: 0, ties: 0 });
    setSecondsLeft(GAME_IDLE_TIMEOUT_SEC);
  }, []);

  const resetConnect4All = useCallback(() => {
    setC4Starter(1);
    setC4Turn(1);
    setC4Board(createEmptyConnect4Board());
    setC4Scores({ p1: 0, p2: 0, ties: 0 });
    setC4LastMove(null);
    setSecondsLeft(GAME_IDLE_TIMEOUT_SEC);
  }, []);

  const resetTriviaAll = useCallback(() => {
    setTriviaCategoryId(null);
    setTriviaQuestionIndex(0);
    setTriviaSelectedAnswer(null);
    setTriviaTimeLeft(TRIVIA_QUESTION_SECONDS);
    setTriviaTimerRunning(false);
    setTriviaScore(0);
    setTriviaFinished(false);
    setSecondsLeft(GAME_IDLE_TIMEOUT_SEC);
  }, []);

  // Reset board & 30s inactivity timer whenever a game session opens
  useEffect(() => {
    if (activeGameId === 'tic-tac-toe') {
      resetTicTacToeAll();
    } else if (activeGameId === 'connect-4') {
      resetConnect4All();
    } else if (activeGameId === 'trivia') {
      resetTriviaAll();
    }
  }, [activeGameId, resetTicTacToeAll, resetConnect4All, resetTriviaAll]);

  // 30-second inactivity/delay auto-close timer while inside an active single-device game
  useEffect(() => {
    if (!activeGameId || activeGameId === 'trivia-night') return;

    const resetTimer = () => {
      setSecondsLeft(GAME_IDLE_TIMEOUT_SEC);
    };

    const target: Window | HTMLDivElement = nativeDevice
      ? window
      : gameContainerRef.current ?? window;

    const events = [
      'pointerdown',
      'mousedown',
      'touchstart',
      'click',
      'keydown',
    ];

    events.forEach((evt) => {
      target.addEventListener(evt, resetTimer, { capture: true, passive: true });
    });

    const interval = window.setInterval(() => {
      setSecondsLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);

    return () => {
      window.clearInterval(interval);
      events.forEach((evt) => {
        target.removeEventListener(evt, resetTimer, { capture: true });
      });
    };
  }, [activeGameId, nativeDevice]);

  useEffect(() => {
    if (activeGameId && activeGameId !== 'trivia-night' && secondsLeft <= 0) {
      onExitToHighlights();
    }
  }, [activeGameId, secondsLeft, onExitToHighlights]);

  // Trivia 15-second question countdown timer
  const selectedTriviaCategory =
    triviaCategories.find((cat) => cat.id === triviaCategoryId) ?? null;
  const activeTriviaQuestion =
    selectedTriviaCategory?.questions[triviaQuestionIndex] ?? null;

  useEffect(() => {
    if (activeGameId !== 'trivia' || !selectedTriviaCategory || !triviaTimerRunning || triviaFinished) {
      return;
    }
    if (triviaSelectedAnswer !== null || triviaTimeLeft <= 0) {
      setTriviaTimerRunning(false);
      return;
    }

    const timer = window.setInterval(() => {
      setTriviaTimeLeft((prev) => {
        if (prev <= 1) {
          setTriviaTimerRunning(false);
          if (activeTriviaQuestion) {
            playFeedbackTone('draw');
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [
    activeGameId,
    selectedTriviaCategory,
    triviaTimerRunning,
    triviaFinished,
    triviaSelectedAnswer,
    triviaTimeLeft,
    activeTriviaQuestion,
  ]);

  // Tic Tac Toe handlers
  const { winner: tttWinner, line: tttWinningLine, isDraw: tttIsDraw } =
    getTicTacToeWinner(tttBoard);
  const tttRoundOver = Boolean(tttWinner || tttIsDraw);

  const handleTttCellClick = (index: number) => {
    setSecondsLeft(GAME_IDLE_TIMEOUT_SEC);
    if (tttRoundOver || tttBoard[index] !== null) return;
    const nextBoard = [...tttBoard];
    nextBoard[index] = tttTurn;
    setTttBoard(nextBoard);

    const result = getTicTacToeWinner(nextBoard);
    if (result.winner === 'X') {
      setTttScores((prev) => ({ ...prev, X: prev.X + 1 }));
      playFeedbackTone('win');
    } else if (result.winner === 'O') {
      setTttScores((prev) => ({ ...prev, O: prev.O + 1 }));
      playFeedbackTone('win');
    } else if (result.isDraw) {
      setTttScores((prev) => ({ ...prev, ties: prev.ties + 1 }));
      playFeedbackTone('draw');
    } else {
      playFeedbackTone(tttTurn === 'X' ? 'p1' : 'p2');
      setTttTurn((prev) => (prev === 'X' ? 'O' : 'X'));
    }
  };

  const handleTttNewRound = () => {
    setSecondsLeft(GAME_IDLE_TIMEOUT_SEC);
    const nextStarter: 'X' | 'O' = tttStarter === 'X' ? 'O' : 'X';
    setTttStarter(nextStarter);
    setTttTurn(nextStarter);
    setTttBoard(Array(9).fill(null));
  };

  // Connect 4 handlers
  const { winner: c4Winner, line: c4WinningLine, isDraw: c4IsDraw } =
    getConnect4Winner(c4Board);
  const c4RoundOver = Boolean(c4Winner || c4IsDraw);

  const handleC4ColumnDrop = (colIndex: number) => {
    setSecondsLeft(GAME_IDLE_TIMEOUT_SEC);
    if (c4RoundOver) return;

    let targetRow = -1;
    for (let r = C4_ROWS - 1; r >= 0; r--) {
      if (c4Board[r][colIndex] === null) {
        targetRow = r;
        break;
      }
    }
    if (targetRow === -1) return;

    const nextBoard = c4Board.map((row, rIdx) =>
      rIdx === targetRow
        ? row.map((cell, cIdx) => (cIdx === colIndex ? c4Turn : cell))
        : row
    );
    setC4Board(nextBoard);
    setC4LastMove({ row: targetRow, col: colIndex });

    const result = getConnect4Winner(nextBoard);
    if (result.winner === 1) {
      setC4Scores((prev) => ({ ...prev, p1: prev.p1 + 1 }));
      playFeedbackTone('win');
    } else if (result.winner === 2) {
      setC4Scores((prev) => ({ ...prev, p2: prev.p2 + 1 }));
      playFeedbackTone('win');
    } else if (result.isDraw) {
      setC4Scores((prev) => ({ ...prev, ties: prev.ties + 1 }));
      playFeedbackTone('draw');
    } else {
      playFeedbackTone(c4Turn === 1 ? 'p1' : 'p2');
      setC4Turn((prev) => (prev === 1 ? 2 : 1));
    }
  };

  const handleC4NewRound = () => {
    setSecondsLeft(GAME_IDLE_TIMEOUT_SEC);
    const nextStarter: Connect4Player = c4Starter === 1 ? 2 : 1;
    setC4Starter(nextStarter);
    setC4Turn(nextStarter);
    setC4Board(createEmptyConnect4Board());
    setC4LastMove(null);
  };

  // Trivia handlers
  const handleSelectTriviaCategory = (categoryId: TriviaCategoryId) => {
    setSecondsLeft(GAME_IDLE_TIMEOUT_SEC);
    const category = triviaCategories.find((c) => c.id === categoryId);
    setTriviaCategoryId(categoryId);
    setTriviaQuestionIndex(0);
    setTriviaSelectedAnswer(null);
    setTriviaTimeLeft(TRIVIA_QUESTION_SECONDS);
    setTriviaScore(0);
    setTriviaFinished(false);
    setTriviaTimerRunning(Boolean(category && category.questions.length > 0));
    playFeedbackTone('p1');
  };

  const handleTriviaAnswerClick = (optionIdx: number) => {
    setSecondsLeft(GAME_IDLE_TIMEOUT_SEC);
    if (!selectedTriviaCategory) return;

    if (!activeTriviaQuestion) {
      // Layout preview mode while question bank is empty: allow selecting an A-D slot to inspect highlight state
      setTriviaSelectedAnswer((prev) => (prev === optionIdx ? null : optionIdx));
      playFeedbackTone('p1');
      return;
    }

    if (triviaSelectedAnswer !== null || triviaTimeLeft <= 0) return;
    setTriviaSelectedAnswer(optionIdx);
    setTriviaTimerRunning(false);

    if (optionIdx === activeTriviaQuestion.correctIndex) {
      setTriviaScore((prev) => prev + 1);
      playFeedbackTone('win');
    } else {
      playFeedbackTone('draw');
    }
  };

  const handleTriviaNextQuestion = () => {
    setSecondsLeft(GAME_IDLE_TIMEOUT_SEC);
    if (!selectedTriviaCategory || selectedTriviaCategory.questions.length === 0) return;
    if (triviaQuestionIndex + 1 >= selectedTriviaCategory.questions.length) {
      setTriviaFinished(true);
      setTriviaTimerRunning(false);
      return;
    }
    setTriviaQuestionIndex((prev) => prev + 1);
    setTriviaSelectedAnswer(null);
    setTriviaTimeLeft(TRIVIA_QUESTION_SECONDS);
    setTriviaTimerRunning(true);
  };

  const handleTriviaRestartCategory = () => {
    if (!selectedTriviaCategory) return;
    handleSelectTriviaCategory(selectedTriviaCategory.id);
  };

  const handleTriviaTestTimer = () => {
    setSecondsLeft(GAME_IDLE_TIMEOUT_SEC);
    setTriviaSelectedAnswer(null);
    setTriviaTimeLeft(TRIVIA_QUESTION_SECONDS);
    setTriviaTimerRunning((prev) => !prev);
  };

  const renderGameTopBar = () => (
    <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={onExitToGamesMenu}
          className={`inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.07] hover:bg-white/15 text-stone-100 font-medium transition-colors whitespace-nowrap ${
            nativeDevice ? 'min-h-[44px] px-3.5 text-xs' : 'min-h-[34px] px-2.5 text-[11px]'
          }`}
        >
          <ArrowLeft className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>Games Menu</span>
        </button>

        <button
          type="button"
          onClick={onExitToHighlights}
          className={`inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.07] hover:bg-white/15 text-stone-100 font-medium transition-colors whitespace-nowrap ${
            nativeDevice ? 'min-h-[44px] px-3.5 text-xs' : 'min-h-[34px] px-2.5 text-[11px]'
          }`}
        >
          <X className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>Exit to Highlights</span>
        </button>
      </div>

      <div
        aria-live="polite"
        title="Closes automatically to Highlights after 30 seconds of inactivity"
        className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 font-mono tabular-nums whitespace-nowrap ${
          nativeDevice ? 'text-xs' : 'text-[10px]'
        } ${
          secondsLeft <= 10
            ? 'border-amber-400/40 bg-amber-500/15 text-amber-300'
            : 'border-white/10 bg-white/[0.05] text-stone-300'
        }`}
      >
        <Timer className="w-3 h-3 shrink-0" aria-hidden="true" />
        <span>{secondsLeft}s</span>
      </div>
    </div>
  );

  // --- PLAYABLE GAME VIEW 1: TIC TAC TOE ---
  if (activeGameId === 'tic-tac-toe') {
    return (
      <div
        ref={gameContainerRef}
        className={`h-full w-full flex flex-col justify-between bg-[#141210] overflow-y-auto studio-scroll ${
          nativeDevice ? 'p-4 sm:p-6 gap-4' : 'p-3 sm:p-4 gap-2.5'
        }`}
      >
        {renderGameTopBar()}

        {/* Game Title + Live Turn Banner */}
        <div className="flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <h2
              className={`font-display font-bold text-white truncate ${
                nativeDevice ? 'text-xl' : 'text-sm sm:text-base'
              }`}
            >
              Tic Tac Toe
            </h2>
            <p className={`text-stone-400 truncate ${nativeDevice ? 'text-xs' : 'text-[10px]'}`}>
              2 Players · On-Device
            </p>
          </div>

          <div
            className={`rounded-lg px-2.5 py-1 font-semibold whitespace-nowrap shrink-0 border ${
              nativeDevice ? 'text-xs' : 'text-[11px]'
            } ${
              tttWinner === 'X'
                ? 'border-cyan-400/40 bg-cyan-500/15 text-cyan-300'
                : tttWinner === 'O'
                  ? 'border-amber-300/40 bg-amber-400/15 text-amber-200'
                  : tttIsDraw
                    ? 'border-white/15 bg-white/10 text-stone-200'
                    : tttTurn === 'X'
                      ? 'border-cyan-400/30 bg-cyan-500/10 text-cyan-300'
                      : 'border-amber-300/30 bg-amber-400/10 text-amber-200'
            }`}
          >
            {tttWinner
              ? `Player ${tttWinner} Wins`
              : tttIsDraw
                ? 'Draw Round'
                : `Player ${tttTurn} Turn`}
          </div>
        </div>

        {/* Score Ledger */}
        <div className="rounded-xl border border-white/10 bg-white/[0.04] grid grid-cols-3 divide-x divide-white/10 overflow-hidden text-center shrink-0">
          <div className={nativeDevice ? 'py-2.5 px-2' : 'py-1.5 px-1.5'}>
            <div className={`font-medium text-cyan-300 ${nativeDevice ? 'text-xs' : 'text-[10px]'}`}>
              Player X
            </div>
            <div
              className={`font-display font-bold text-white tabular-nums ${
                nativeDevice ? 'text-lg' : 'text-sm'
              }`}
            >
              {tttScores.X}
            </div>
          </div>
          <div className={nativeDevice ? 'py-2.5 px-2' : 'py-1.5 px-1.5'}>
            <div className={`font-medium text-stone-400 ${nativeDevice ? 'text-xs' : 'text-[10px]'}`}>
              Ties
            </div>
            <div
              className={`font-display font-bold text-stone-200 tabular-nums ${
                nativeDevice ? 'text-lg' : 'text-sm'
              }`}
            >
              {tttScores.ties}
            </div>
          </div>
          <div className={nativeDevice ? 'py-2.5 px-2' : 'py-1.5 px-1.5'}>
            <div className={`font-medium text-amber-200 ${nativeDevice ? 'text-xs' : 'text-[10px]'}`}>
              Player O
            </div>
            <div
              className={`font-display font-bold text-white tabular-nums ${
                nativeDevice ? 'text-lg' : 'text-sm'
              }`}
            >
              {tttScores.O}
            </div>
          </div>
        </div>

        {/* 3x3 Playable Grid */}
        <div className="flex-1 min-h-0 flex items-center justify-center py-0.5">
          <div
            role="grid"
            aria-label="Tic Tac Toe game board"
            className={`grid grid-cols-3 w-full mx-auto ${
              nativeDevice
                ? 'gap-3 max-w-[min(100%,320px)]'
                : 'gap-2 max-w-[220px] sm:max-w-[236px]'
            }`}
          >
            {tttBoard.map((cell, idx) => {
              const isWinningCell = tttWinningLine?.includes(idx) ?? false;
              return (
                <button
                  key={idx}
                  type="button"
                  disabled={tttRoundOver || cell !== null}
                  onClick={() => handleTttCellClick(idx)}
                  aria-label={`Row ${Math.floor(idx / 3) + 1} Column ${(idx % 3) + 1}${
                    cell ? `, ${cell}` : ', empty'
                  }`}
                  className={`aspect-square rounded-xl border flex items-center justify-center transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 ${theme.ringAccent} ${
                    nativeDevice ? 'min-h-[76px]' : 'min-h-[54px]'
                  } ${
                    isWinningCell
                      ? tttWinner === 'X'
                        ? 'border-cyan-400 bg-cyan-500/20 shadow-[0_0_18px_rgba(34,211,238,0.22)]'
                        : 'border-amber-300 bg-amber-400/20 shadow-[0_0_18px_rgba(251,191,36,0.2)]'
                      : cell !== null
                        ? 'border-white/15 bg-white/[0.06]'
                        : 'border-white/10 bg-stone-900/80 hover:bg-white/[0.08] hover:border-white/25 active:scale-95'
                  }`}
                >
                  {cell === 'X' ? (
                    <X
                      className={
                        nativeDevice
                          ? 'w-11 h-11 text-cyan-400'
                          : 'w-7 h-7 sm:w-8 sm:h-8 text-cyan-400'
                      }
                      strokeWidth={2.75}
                      aria-hidden="true"
                    />
                  ) : cell === 'O' ? (
                    <Circle
                      className={
                        nativeDevice
                          ? 'w-10 h-10 text-amber-200'
                          : 'w-6 h-6 sm:w-7 sm:h-7 text-amber-200'
                      }
                      strokeWidth={2.75}
                      aria-hidden="true"
                    />
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>

        {/* Round Controls */}
        <div className="flex items-center justify-center gap-2 shrink-0 pt-0.5">
          <button
            type="button"
            onClick={handleTttNewRound}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg font-semibold transition-colors whitespace-nowrap ${
              nativeDevice ? 'min-h-[44px] px-5 text-xs' : 'min-h-[36px] px-3.5 text-[11px]'
            } ${theme.buttonBg} ${theme.buttonText}`}
          >
            <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{tttRoundOver ? 'Play Again' : 'Restart Round'}</span>
          </button>

          <button
            type="button"
            onClick={resetTicTacToeAll}
            className={`inline-flex items-center justify-center rounded-lg border border-white/15 bg-white/[0.06] hover:bg-white/15 text-stone-200 font-medium transition-colors whitespace-nowrap ${
              nativeDevice ? 'min-h-[44px] px-4 text-xs' : 'min-h-[36px] px-3 text-[11px]'
            }`}
          >
            Reset Score
          </button>
        </div>
      </div>
    );
  }

  // --- PLAYABLE GAME VIEW 2: CONNECT 4 ---
  if (activeGameId === 'connect-4') {
    const isWinningSlot = (r: number, c: number) =>
      Boolean(c4WinningLine?.some(([wr, wc]) => wr === r && wc === c));

    return (
      <div
        ref={gameContainerRef}
        className={`h-full w-full flex flex-col justify-between bg-[#141210] overflow-y-auto studio-scroll ${
          nativeDevice ? 'p-4 sm:p-6 gap-3.5' : 'p-3 sm:p-4 gap-2'
        }`}
      >
        {renderGameTopBar()}

        {/* Game Title + Turn Banner */}
        <div className="flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <h2
              className={`font-display font-bold text-white truncate ${
                nativeDevice ? 'text-xl' : 'text-sm sm:text-base'
              }`}
            >
              Connect 4
            </h2>
            <p className={`text-stone-400 truncate ${nativeDevice ? 'text-xs' : 'text-[10px]'}`}>
              2 Players · Tap column to drop
            </p>
          </div>

          <div
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-semibold whitespace-nowrap shrink-0 border ${
              nativeDevice ? 'text-xs' : 'text-[11px]'
            } ${
              c4Winner === 1
                ? 'border-cyan-400/40 bg-cyan-500/15 text-cyan-300'
                : c4Winner === 2
                  ? 'border-amber-300/40 bg-amber-400/15 text-amber-200'
                  : c4IsDraw
                    ? 'border-white/15 bg-white/10 text-stone-200'
                    : c4Turn === 1
                      ? 'border-cyan-400/30 bg-cyan-500/10 text-cyan-300'
                      : 'border-amber-300/30 bg-amber-400/10 text-amber-200'
            }`}
          >
            {!c4IsDraw && (
              <span
                aria-hidden="true"
                className={`w-2.5 h-2.5 rounded-full ${
                  (c4Winner ?? c4Turn) === 1 ? 'bg-cyan-400' : 'bg-amber-400'
                }`}
              />
            )}
            <span>
              {c4Winner
                ? `Player ${c4Winner} Wins`
                : c4IsDraw
                  ? 'Draw Round'
                  : `Player ${c4Turn} Turn`}
            </span>
          </div>
        </div>

        {/* Score Ledger */}
        <div className="rounded-xl border border-white/10 bg-white/[0.04] grid grid-cols-3 divide-x divide-white/10 overflow-hidden text-center shrink-0">
          <div className={nativeDevice ? 'py-2 px-2' : 'py-1.5 px-1.5'}>
            <div
              className={`inline-flex items-center gap-1 font-medium text-cyan-300 ${
                nativeDevice ? 'text-xs' : 'text-[10px]'
              }`}
            >
              <span className="w-2 h-2 rounded-full bg-cyan-400" aria-hidden="true" />
              <span>Cyan</span>
            </div>
            <div
              className={`font-display font-bold text-white tabular-nums ${
                nativeDevice ? 'text-lg' : 'text-sm'
              }`}
            >
              {c4Scores.p1}
            </div>
          </div>
          <div className={nativeDevice ? 'py-2 px-2' : 'py-1.5 px-1.5'}>
            <div className={`font-medium text-stone-400 ${nativeDevice ? 'text-xs' : 'text-[10px]'}`}>
              Ties
            </div>
            <div
              className={`font-display font-bold text-stone-200 tabular-nums ${
                nativeDevice ? 'text-lg' : 'text-sm'
              }`}
            >
              {c4Scores.ties}
            </div>
          </div>
          <div className={nativeDevice ? 'py-2 px-2' : 'py-1.5 px-1.5'}>
            <div
              className={`inline-flex items-center gap-1 font-medium text-amber-200 ${
                nativeDevice ? 'text-xs' : 'text-[10px]'
              }`}
            >
              <span className="w-2 h-2 rounded-full bg-amber-400" aria-hidden="true" />
              <span>Amber</span>
            </div>
            <div
              className={`font-display font-bold text-white tabular-nums ${
                nativeDevice ? 'text-lg' : 'text-sm'
              }`}
            >
              {c4Scores.p2}
            </div>
          </div>
        </div>

        {/* Classic 7x6 Connect 4 Board */}
        <div className="flex-1 min-h-0 flex items-center justify-center py-0.5">
          <div
            role="grid"
            aria-label="Connect 4 board"
            className={`w-full mx-auto rounded-2xl border border-white/15 bg-stone-950/95 shadow-[inset_0_2px_12px_rgba(0,0,0,0.65)] ${
              nativeDevice
                ? 'p-3 max-w-[min(100%,440px)]'
                : 'p-2 max-w-[280px] sm:max-w-[300px]'
            }`}
          >
            <div className={`grid grid-cols-7 ${nativeDevice ? 'gap-2' : 'gap-1.5'}`}>
              {c4Board.map((row, rIdx) =>
                row.map((cell, cIdx) => {
                  const colFull = c4Board[0][cIdx] !== null;
                  const winCell = isWinningSlot(rIdx, cIdx);
                  const isNewest =
                    c4LastMove?.row === rIdx && c4LastMove?.col === cIdx;

                  return (
                    <button
                      key={`${rIdx}-${cIdx}`}
                      type="button"
                      disabled={c4RoundOver || colFull}
                      onClick={() => handleC4ColumnDrop(cIdx)}
                      aria-label={`Column ${cIdx + 1}, Row ${rIdx + 1}${
                        cell === 1
                          ? ', Cyan disc'
                          : cell === 2
                            ? ', Amber disc'
                            : ', empty'
                      }`}
                      className={`aspect-square w-full rounded-full border flex items-center justify-center transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 ${theme.ringAccent} ${
                        cell === 1
                          ? winCell
                            ? 'border-white bg-cyan-400 shadow-[0_0_16px_rgba(34,211,238,0.75)] scale-[1.04]'
                            : `border-cyan-300/60 bg-cyan-400 shadow-[inset_0_-3px_6px_rgba(8,145,178,0.6)] ${
                                isNewest ? 'scale-100' : ''
                              }`
                          : cell === 2
                            ? winCell
                              ? 'border-white bg-amber-400 shadow-[0_0_16px_rgba(251,191,36,0.75)] scale-[1.04]'
                              : `border-amber-200/70 bg-amber-400 shadow-[inset_0_-3px_6px_rgba(180,83,9,0.55)] ${
                                  isNewest ? 'scale-100' : ''
                                }`
                            : colFull || c4RoundOver
                              ? 'border-white/10 bg-[#141210]'
                              : 'border-white/10 bg-[#141210] hover:border-white/30 hover:bg-stone-900 active:scale-95'
                      }`}
                    />
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* Round Controls */}
        <div className="flex items-center justify-center gap-2 shrink-0 pt-0.5">
          <button
            type="button"
            onClick={handleC4NewRound}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg font-semibold transition-colors whitespace-nowrap ${
              nativeDevice ? 'min-h-[44px] px-5 text-xs' : 'min-h-[36px] px-3.5 text-[11px]'
            } ${theme.buttonBg} ${theme.buttonText}`}
          >
            <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{c4RoundOver ? 'Play Again' : 'Restart Round'}</span>
          </button>

          <button
            type="button"
            onClick={resetConnect4All}
            className={`inline-flex items-center justify-center rounded-lg border border-white/15 bg-white/[0.06] hover:bg-white/15 text-stone-200 font-medium transition-colors whitespace-nowrap ${
              nativeDevice ? 'min-h-[44px] px-4 text-xs' : 'min-h-[36px] px-3 text-[11px]'
            }`}
          >
            Reset Score
          </button>
        </div>
      </div>
    );
  }

  // --- PLAYABLE GAME VIEW 3: TRIVIA ---
  if (activeGameId === 'trivia') {
    const timerPercent = Math.max(
      0,
      Math.min(100, (triviaTimeLeft / TRIVIA_QUESTION_SECONDS) * 100)
    );
    const timerToneBar =
      triviaTimeLeft <= 0
        ? 'bg-rose-500'
        : triviaTimeLeft <= 5
          ? 'bg-amber-400'
          : 'bg-cyan-400';
    const timerToneBadge =
      triviaTimeLeft <= 0
        ? 'border-rose-400/40 bg-rose-500/15 text-rose-300'
        : triviaTimeLeft <= 5
          ? 'border-amber-400/40 bg-amber-500/15 text-amber-200'
          : 'border-cyan-400/30 bg-cyan-500/10 text-cyan-300';

    return (
      <div
        ref={gameContainerRef}
        className={`h-full w-full flex flex-col bg-[#141210] overflow-y-auto studio-scroll ${
          nativeDevice ? 'p-4 sm:p-6 gap-4' : 'p-3 sm:p-4 gap-3'
        }`}
      >
        {renderGameTopBar()}

        {!selectedTriviaCategory ? (
          <>
            {/* Trivia Category Menu Header */}
            <div className="flex items-center justify-between gap-2 shrink-0">
              <div className="min-w-0">
                <h2
                  className={`font-display font-bold text-white truncate ${
                    nativeDevice ? 'text-xl' : 'text-sm sm:text-base'
                  }`}
                >
                  Trivia
                </h2>
                <p
                  className={`text-stone-400 truncate ${
                    nativeDevice ? 'text-xs' : 'text-[10px]'
                  }`}
                >
                  5 Categories · 15s per question · 4 answers
                </p>
              </div>

              <span
                className={`rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 font-medium text-stone-300 whitespace-nowrap shrink-0 ${
                  nativeDevice ? 'text-xs' : 'text-[10px]'
                }`}
              >
                Choose a Category
              </span>
            </div>

            {/* 5 Category Cards */}
            <div
              className={`grid gap-2.5 flex-1 content-start ${
                nativeDevice ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'
              }`}
            >
              {triviaCategories.map((category) => {
                const CategoryIcon = getTriviaCategoryIcon(category.id);
                const questionCount = category.questions.length;

                return (
                  <button
                    key={category.id}
                    type="button"
                    onClick={() => handleSelectTriviaCategory(category.id)}
                    className={`group text-left rounded-xl border border-white/10 bg-white/[0.04] hover:border-white/25 hover:bg-white/[0.08] transition-all flex items-start justify-between gap-3 focus-visible:outline-none focus-visible:ring-2 ${theme.ringAccent} ${
                      nativeDevice ? 'p-4' : 'p-3'
                    }`}
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <div
                        className={`rounded-xl border border-white/10 bg-stone-900/90 flex items-center justify-center shrink-0 text-stone-200 group-hover:text-white ${
                          nativeDevice ? 'w-11 h-11' : 'w-9 h-9'
                        }`}
                      >
                        <CategoryIcon
                          className={nativeDevice ? 'w-5 h-5' : 'w-4 h-4'}
                          aria-hidden="true"
                        />
                      </div>

                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2">
                          <span
                            className={`font-mono font-semibold text-stone-400 tabular-nums ${
                              nativeDevice ? 'text-xs' : 'text-[10px]'
                            }`}
                          >
                            {String(category.number).padStart(2, '0')}
                          </span>
                          <h3
                            className={`font-display font-bold text-white truncate ${
                              nativeDevice ? 'text-base' : 'text-xs sm:text-sm'
                            }`}
                          >
                            {category.title}
                          </h3>
                        </div>

                        <p
                          className={`text-stone-300 leading-relaxed line-clamp-2 ${
                            nativeDevice ? 'text-xs' : 'text-[11px]'
                          }`}
                        >
                          {category.description}
                        </p>

                        <div
                          className={`flex items-center gap-2 text-stone-400 pt-0.5 ${
                            nativeDevice ? 'text-[11px]' : 'text-[10px]'
                          }`}
                        >
                          <span>
                            {questionCount === 0
                              ? 'Ready for questions'
                              : `${questionCount} ${questionCount === 1 ? 'question' : 'questions'}`}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>15s timer</span>
                          <span aria-hidden="true">·</span>
                          <span>4 choices</span>
                        </div>
                      </div>
                    </div>

                    <ChevronRight
                      className="w-4 h-4 text-stone-400 group-hover:text-white shrink-0 mt-1 transition-transform group-hover:translate-x-0.5"
                      aria-hidden="true"
                    />
                  </button>
                );
              })}
            </div>
          </>
        ) : triviaFinished && selectedTriviaCategory.questions.length > 0 ? (
          /* Completed Round Summary (when category has questions) */
          <div className="flex-1 flex flex-col items-center justify-center text-center space-y-4 py-4">
            <div className="w-12 h-12 rounded-2xl border border-white/15 bg-white/[0.06] flex items-center justify-center text-amber-300">
              <Trophy className="w-6 h-6" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <div className="text-xs font-medium text-stone-400">
                {String(selectedTriviaCategory.number).padStart(2, '0')}.{' '}
                {selectedTriviaCategory.title}
              </div>
              <h3 className="font-display font-bold text-white text-xl">
                Round Complete
              </h3>
              <p className="text-sm text-stone-300 tabular-nums">
                Final Score: {triviaScore} / {selectedTriviaCategory.questions.length}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
              <button
                type="button"
                onClick={handleTriviaRestartCategory}
                className={`inline-flex items-center gap-1.5 rounded-lg font-semibold transition-colors whitespace-nowrap ${
                  nativeDevice ? 'min-h-[44px] px-5 text-xs' : 'min-h-[36px] px-4 text-[11px]'
                } ${theme.buttonBg} ${theme.buttonText}`}
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Play Again</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setSecondsLeft(GAME_IDLE_TIMEOUT_SEC);
                  setTriviaCategoryId(null);
                  setTriviaTimerRunning(false);
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.06] hover:bg-white/15 text-stone-100 font-medium transition-colors whitespace-nowrap ${
                  nativeDevice ? 'min-h-[44px] px-4 text-xs' : 'min-h-[36px] px-3.5 text-[11px]'
                }`}
              >
                <span>All Categories</span>
              </button>
            </div>
          </div>
        ) : (
          /* Question Stage Layout (15s Countdown + Question Card + 4 Answer Choices) */
          <div className="flex-1 min-h-0 flex flex-col justify-between gap-3">
            {/* Category Bar + Score */}
            <div className="flex items-center justify-between gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setSecondsLeft(GAME_IDLE_TIMEOUT_SEC);
                  setTriviaCategoryId(null);
                  setTriviaTimerRunning(false);
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.05] hover:bg-white/15 text-stone-200 font-medium transition-colors whitespace-nowrap ${
                  nativeDevice ? 'min-h-[40px] px-3 text-xs' : 'min-h-[32px] px-2.5 text-[11px]'
                }`}
              >
                <ArrowLeft className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Categories</span>
              </button>

              <div className="min-w-0 text-center">
                <div
                  className={`font-display font-bold text-white truncate ${
                    nativeDevice ? 'text-base' : 'text-xs sm:text-sm'
                  }`}
                >
                  {String(selectedTriviaCategory.number).padStart(2, '0')}.{' '}
                  {selectedTriviaCategory.title}
                </div>
              </div>

              <div
                className={`rounded-lg border border-white/10 bg-white/[0.05] px-2.5 py-1 font-mono font-semibold text-white tabular-nums whitespace-nowrap shrink-0 ${
                  nativeDevice ? 'text-xs' : 'text-[10px]'
                }`}
              >
                Score {triviaScore}
              </div>
            </div>

            {/* 15-Second Question Timer Bar */}
            <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3 space-y-2 shrink-0">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`font-medium text-stone-300 tabular-nums truncate ${
                      nativeDevice ? 'text-xs' : 'text-[11px]'
                    }`}
                  >
                    {activeTriviaQuestion
                      ? `Question ${triviaQuestionIndex + 1} of ${selectedTriviaCategory.questions.length}`
                      : 'Question 1 · 4 Choices · 15s Timer'}
                  </span>
                  {activeTriviaQuestion && (
                    <span
                      className={`rounded-md border px-1.5 py-0.5 font-semibold shrink-0 ${
                        nativeDevice ? 'text-[10px]' : 'text-[9px]'
                      } ${getDifficultyBadgeStyle(activeTriviaQuestion.difficulty)}`}
                    >
                      {TRIVIA_DIFFICULTY_LABELS[activeTriviaQuestion.difficulty]}
                    </span>
                  )}
                </div>

                <span
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono font-semibold tabular-nums shrink-0 ${
                    nativeDevice ? 'text-xs' : 'text-[10px]'
                  } ${timerToneBadge}`}
                >
                  <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span>{triviaTimeLeft}s</span>
                </span>
              </div>

              <div className="h-2 w-full rounded-full bg-white/10 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${timerToneBar}`}
                  style={{ width: `${timerPercent}%` }}
                />
              </div>
            </div>

            {/* Question Prompt Card */}
            <div
              className={`rounded-2xl border border-white/15 bg-stone-900/90 flex flex-col justify-center shrink-0 ${
                nativeDevice ? 'p-5 min-h-[116px]' : 'p-3.5 min-h-[84px]'
              }`}
            >
              {activeTriviaQuestion ? (
                <p
                  className={`font-display font-semibold text-white leading-snug text-center ${
                    nativeDevice ? 'text-lg sm:text-xl' : 'text-sm sm:text-base'
                  }`}
                >
                  {activeTriviaQuestion.prompt}
                </p>
              ) : (
                <div className="text-center space-y-1.5">
                  <p
                    className={`font-display font-semibold text-white ${
                      nativeDevice ? 'text-base sm:text-lg' : 'text-xs sm:text-sm'
                    }`}
                  >
                    Question prompt will appear here
                  </p>
                  <p
                    className={`text-stone-400 max-w-md mx-auto ${
                      nativeDevice ? 'text-xs' : 'text-[10px] sm:text-[11px]'
                    }`}
                  >
                    {selectedTriviaCategory.description}
                  </p>
                </div>
              )}
            </div>

            {/* 4 Answer Option Buttons (A, B, C, D) */}
            <div
              className={`grid gap-2.5 flex-1 content-start ${
                nativeDevice ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1 sm:grid-cols-2'
              }`}
            >
              {TRIVIA_ANSWER_LABELS.map((letter, idx) => {
                const answerText = activeTriviaQuestion
                  ? activeTriviaQuestion.answers[idx]
                  : `Answer Option ${letter}`;

                const isRevealed = Boolean(
                  activeTriviaQuestion &&
                    (triviaSelectedAnswer !== null || triviaTimeLeft <= 0)
                );
                const isCorrectOption = Boolean(
                  activeTriviaQuestion && idx === activeTriviaQuestion.correctIndex
                );
                const isPickedOption = triviaSelectedAnswer === idx;

                let cardStyle =
                  'border-white/10 bg-white/[0.04] hover:border-white/25 hover:bg-white/[0.08] text-stone-100';
                let badgeStyle = 'border-white/15 bg-stone-900 text-stone-200';

                if (activeTriviaQuestion && isRevealed) {
                  if (isCorrectOption) {
                    cardStyle =
                      'border-emerald-400/70 bg-emerald-500/20 text-white';
                    badgeStyle =
                      'border-emerald-400 bg-emerald-500 text-stone-950';
                  } else if (isPickedOption) {
                    cardStyle = 'border-rose-400/70 bg-rose-500/20 text-white';
                    badgeStyle = 'border-rose-400 bg-rose-500 text-white';
                  } else {
                    cardStyle =
                      'border-white/5 bg-white/[0.02] text-stone-400 opacity-65';
                  }
                } else if (!activeTriviaQuestion && isPickedOption) {
                  cardStyle =
                    'border-cyan-400/60 bg-cyan-500/15 text-white';
                  badgeStyle = 'border-cyan-400 bg-cyan-400 text-stone-950';
                }

                return (
                  <button
                    key={letter}
                    type="button"
                    disabled={Boolean(activeTriviaQuestion && isRevealed)}
                    onClick={() => handleTriviaAnswerClick(idx)}
                    className={`w-full rounded-xl border flex items-center justify-between gap-3 text-left transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 ${theme.ringAccent} ${
                      nativeDevice ? 'min-h-[56px] px-4 py-3' : 'min-h-[44px] px-3 py-2.5'
                    } ${cardStyle}`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={`w-7 h-7 rounded-lg border font-mono font-bold text-xs flex items-center justify-center shrink-0 ${badgeStyle}`}
                      >
                        {letter}
                      </span>
                      <span
                        className={`font-medium truncate ${
                          nativeDevice ? 'text-sm' : 'text-xs'
                        }`}
                      >
                        {answerText}
                      </span>
                    </div>

                    {activeTriviaQuestion && isRevealed && isCorrectOption && (
                      <Check
                        className="w-4 h-4 text-emerald-300 shrink-0"
                        aria-label="Correct answer"
                      />
                    )}
                    {activeTriviaQuestion &&
                      isRevealed &&
                      isPickedOption &&
                      !isCorrectOption && (
                        <X
                          className="w-4 h-4 text-rose-300 shrink-0"
                          aria-label="Incorrect answer"
                        />
                      )}
                  </button>
                );
              })}
            </div>

            {/* Bottom Action Bar */}
            <div className="flex items-center justify-between gap-2 shrink-0 pt-0.5">
              {activeTriviaQuestion ? (
                <>
                  <span
                    className={`text-stone-400 ${
                      nativeDevice ? 'text-xs' : 'text-[10px]'
                    }`}
                  >
                    {triviaSelectedAnswer !== null
                      ? triviaSelectedAnswer === activeTriviaQuestion.correctIndex
                        ? 'Correct answer'
                        : 'Incorrect answer'
                      : triviaTimeLeft <= 0
                        ? 'Time expired'
                        : 'Select 1 of 4 answers'}
                  </span>

                  {(triviaSelectedAnswer !== null || triviaTimeLeft <= 0) && (
                    <button
                      type="button"
                      onClick={handleTriviaNextQuestion}
                      className={`inline-flex items-center gap-1.5 rounded-lg font-semibold transition-colors whitespace-nowrap ${
                        nativeDevice ? 'min-h-[44px] px-5 text-xs' : 'min-h-[36px] px-4 text-[11px]'
                      } ${theme.buttonBg} ${theme.buttonText}`}
                    >
                      <span>
                        {triviaQuestionIndex + 1 >=
                        selectedTriviaCategory.questions.length
                          ? 'Finish Round'
                          : 'Next Question'}
                      </span>
                      <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}
                </>
              ) : (
                <>
                  <span
                    className={`text-stone-400 truncate ${
                      nativeDevice ? 'text-xs' : 'text-[10px]'
                    }`}
                  >
                    No questions added yet · Layout ready
                  </span>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={handleTriviaTestTimer}
                      className={`inline-flex items-center gap-1.5 rounded-lg font-semibold transition-colors whitespace-nowrap ${
                        nativeDevice ? 'min-h-[40px] px-4 text-xs' : 'min-h-[34px] px-3 text-[11px]'
                      } ${theme.buttonBg} ${theme.buttonText}`}
                    >
                      <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>{triviaTimerRunning ? 'Stop 15s Test' : 'Test 15s Timer'}</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  // --- LIVE SYNCHRONIZED MULTI-DEVICE TRIVIA NIGHT VIEW ---
  if (activeGameId === 'trivia-night') {
    return (
      <TabletopTriviaNightView
        clientId={clientId}
        kioskToken={kioskToken}
        deviceId={deviceId}
        deviceName={deviceName}
        accentTheme={accentTheme}
        networkAds={triviaNetworkAds ?? networkAds}
        onBackToMenu={onExitToGamesMenu}
        onExitToAttract={onExitToHighlights}
      />
    );
  }

  // --- GAMES SELECTION PAGE ---
  const hasPendingAdText = Boolean(
    pendingGameLaunch &&
      (pendingGameLaunch.ad.headline.trim() || pendingGameLaunch.ad.bodyCopy.trim())
  );

  return (
    <div className="relative h-full bg-[#141210] overflow-hidden">
      <div
        className={`h-full overflow-y-auto studio-scroll ${
          nativeDevice ? 'p-5 space-y-5' : 'p-4 space-y-4'
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2
              className={`font-display font-bold text-white tracking-tight ${
                nativeDevice ? 'text-xl' : 'text-lg'
              }`}
            >
              Games
            </h2>
          </div>

          <button
            type="button"
            onClick={onExitToHighlights}
            className={`shrink-0 inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.06] hover:bg-white/15 text-stone-100 font-medium transition-colors whitespace-nowrap ${
              nativeDevice ? 'min-h-[44px] px-3.5 text-xs' : 'min-h-[34px] px-2.5 text-[11px]'
            }`}
          >
            <ArrowLeft className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Exit to Highlights</span>
          </button>
        </div>

        {games.length === 0 ? (
          <div className="rounded-xl border border-white/10 bg-white/[0.03] px-5 py-10 text-center space-y-3">
            <Gamepad2 className="w-8 h-8 text-stone-500 mx-auto" aria-hidden="true" />
            <div className="space-y-1">
              <p className="text-sm font-medium text-white">No games available right now</p>
              <p className="text-xs text-stone-400 max-w-xs mx-auto">
                Games enabled for {venueName} in the Super Admin store will appear here automatically.
              </p>
            </div>
            <button
              type="button"
              onClick={onExitToHighlights}
              className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${theme.buttonBg} ${theme.buttonText}`}
            >
              Return to Highlights
            </button>
          </div>
        ) : (
          <div
            className={`grid gap-3.5 ${
              nativeDevice ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'
            }`}
          >
            {games.map((game) => (
              <button
                key={game.id}
                type="button"
                onClick={() => handleLaunchGameFromMenu(game.id)}
                className={`group text-left rounded-xl border border-white/10 bg-white/[0.04] hover:border-white/25 hover:bg-white/[0.07] overflow-hidden transition-all focus-visible:outline-none focus-visible:ring-2 ${theme.ringAccent}`}
              >
                <div className="relative aspect-[16/10] w-full overflow-hidden bg-stone-950 border-b border-white/10">
                  <img
                    src={getGameThumbnailUrl(game.id)}
                    alt={`${game.title} tabletop game preview`}
                    className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent" />
                  <div className="absolute bottom-2.5 left-3 right-3 flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-stone-200">
                      {game.subtitle}
                    </span>
                  </div>
                </div>

                <div className="p-3.5 flex items-center justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <h3 className="text-base font-display font-bold text-white leading-tight">
                      {game.title}
                    </h3>
                    <p className="text-xs text-stone-300 line-clamp-2 leading-relaxed">
                      {game.description}
                    </p>
                  </div>

                  <span
                    className={`shrink-0 inline-flex items-center gap-1.5 rounded-lg font-semibold transition-colors whitespace-nowrap ${
                      nativeDevice ? 'min-h-[44px] px-4 text-xs' : 'px-3 py-2 text-xs'
                    } ${theme.buttonBg} ${theme.buttonText}`}
                  >
                    <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                    <span>Play</span>
                  </span>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* PRE-GAME 3-SECOND AD NETWORK POPUP (ONLY ON GAME LAUNCH FROM GAMES MENU) */}
      {pendingGameLaunch && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Sponsored partner ad before game starts"
          className="absolute inset-0 z-30 bg-[#0d0c0a]/95 backdrop-blur-sm flex items-center justify-center p-2.5 sm:p-4"
        >
          <div className="relative w-full h-full rounded-2xl border border-white/15 bg-[#141210] shadow-2xl overflow-hidden flex flex-col">
            <div
              className={`z-20 flex flex-col ${
                isPendingAdNineSixteen
                  ? 'absolute top-0 inset-x-0 bg-gradient-to-b from-black/80 via-black/45 to-transparent'
                  : 'shrink-0 border-b border-white/10 bg-stone-950/95'
              }`}
            >
              <div className="h-1 w-full bg-white/15 overflow-hidden">
                <div
                  className={`h-full bg-amber-400 transition-[width] duration-[3000ms] ease-linear ${
                    adProgressDepleting ? 'w-0' : 'w-full'
                  }`}
                />
              </div>

              <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                <span className="inline-flex items-center rounded-md border border-white/15 bg-black/55 px-2.5 py-1 text-[11px] font-medium text-stone-200 backdrop-blur-sm truncate">
                  {pendingGameLaunch.ad.sponsorName.trim()
                    ? `Sponsored · ${pendingGameLaunch.ad.sponsorName}`
                    : 'Sponsored Partner Ad'}
                </span>

                <span className="inline-flex items-center gap-1.5 rounded-md border border-amber-400/35 bg-black/65 px-2.5 py-1 text-[11px] font-mono font-semibold text-amber-300 tabular-nums backdrop-blur-sm shrink-0">
                  <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span>Starting in {adCountdownSec}s</span>
                </span>
              </div>
            </div>

            <div
              className={
                isPendingAdNineSixteen
                  ? 'absolute inset-0 w-full h-full overflow-hidden'
                  : 'relative flex-1 min-h-0 w-full flex items-center justify-center overflow-hidden bg-stone-950'
              }
            >
              <MediaAsset
                key={`pregame-ad-${pendingGameLaunch.ad.id}-${pendingGameLaunch.ad.mediaUrl}`}
                src={pendingGameLaunch.ad.mediaUrl}
                kind={pendingGameLaunch.ad.mediaKind}
                alt={
                  pendingGameLaunch.ad.headline ||
                  pendingGameLaunch.ad.sponsorName ||
                  'Sponsored partner ad'
                }
                fit="smart"
                onAspectChange={setIsPendingAdNineSixteen}
              />
            </div>

            {hasPendingAdText && (
              <div
                className={`z-20 space-y-1 ${
                  isPendingAdNineSixteen
                    ? 'absolute inset-x-0 bottom-0 px-4 pb-4 pt-12 bg-gradient-to-t from-black/90 via-black/70 to-transparent'
                    : 'shrink-0 border-t border-white/10 bg-[#141210] px-4 py-3'
                }`}
              >
                {pendingGameLaunch.ad.headline.trim() && (
                  <h3
                    className={`font-display font-bold text-white leading-tight ${
                      nativeDevice ? 'text-xl' : 'text-base sm:text-lg'
                    }`}
                  >
                    {pendingGameLaunch.ad.headline}
                  </h3>
                )}
                {pendingGameLaunch.ad.bodyCopy.trim() && (
                  <p
                    className={`text-stone-200 line-clamp-2 ${
                      nativeDevice ? 'text-sm' : 'text-xs'
                    }`}
                  >
                    {pendingGameLaunch.ad.bodyCopy}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
