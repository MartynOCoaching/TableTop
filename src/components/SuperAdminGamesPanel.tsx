import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Circle,
  Clock,
  Film,
  Globe,
  Grid3X3,
  ListChecks,
  Music,
  Pencil,
  Plus,
  Power,
  RotateCcw,
  Search,
  Table2,
  Trash2,
  Trophy,
  Users,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import {
  buildTriviaCategoriesFromRecords,
  INITIAL_TRIVIA_QUESTIONS,
  TRIVIA_ANSWER_LABELS,
  TRIVIA_CATEGORIES,
  TRIVIA_CATEGORY_MAP,
  TRIVIA_DIFFICULTY_LABELS,
  TRIVIA_QUESTION_SECONDS,
  TRIVIA_SEED_VERSION,
} from '../data/triviaCatalog';
import {
  DEFAULT_STORE_GAMES,
  fetchServerStoreGames,
  getGameThumbnailUrl,
  loadCachedStoreGames,
  saveCachedStoreGames,
  subscribeKioskGamesSnapshot,
  syncKioskGamesSnapshot,
  syncStoreGamesToServer,
} from '../services/gamesStoreService';
import {
  createTriviaQuestion,
  deleteTriviaQuestion,
  fetchServerTriviaQuestions,
  loadCachedTriviaQuestions,
  saveCachedTriviaQuestions,
  seedInitialTriviaQuestions,
  subscribeAdminTriviaQuestions,
  syncKioskTriviaQuestionsSnapshot,
  syncTriviaQuestionsToServer,
  TriviaQuestionInput,
  updateTriviaQuestion,
} from '../services/triviaQuestionsService';
import {
  ClientAccount,
  StoreGameId,
  StoreGameRecord,
  TriviaCategoryId,
  TriviaCorrectLetter,
  TriviaDifficulty,
  TriviaQuestionRecord,
} from '../types';

type TicTacToeCell = 'X' | 'O' | null;
type Connect4Player = 1 | 2;
type Connect4Cell = Connect4Player | null;
type GamesAdminSection = 'store' | 'trivia-table';

const C4_ROWS = 6;
const C4_COLS = 7;

interface SuperAdminGamesPanelProps {
  uid: string;
  clients: ClientAccount[];
  isBootstrapAdmin?: boolean;
}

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

function getDifficultyBadgeClasses(difficulty: TriviaDifficulty): string {
  if (difficulty === 'easy') {
    return 'bg-emerald-50 text-emerald-700 border-emerald-200/80';
  }
  if (difficulty === 'hard') {
    return 'bg-rose-50 text-rose-700 border-rose-200/80';
  }
  return 'bg-amber-50 text-amber-800 border-amber-200/80';
}

function getAnswerByLetter(
  record: TriviaQuestionRecord,
  letter: TriviaCorrectLetter
): string {
  if (letter === 'B') return record.answerB;
  if (letter === 'C') return record.answerC;
  if (letter === 'D') return record.answerD;
  return record.answerA;
}

export const SuperAdminGamesPanel: React.FC<SuperAdminGamesPanelProps> = ({
  uid,
  clients,
  isBootstrapAdmin = false,
}) => {
  const [activeSection, setActiveSection] = useState<GamesAdminSection>('store');
  const [games, setGames] = useState<StoreGameRecord[]>(() => {
    try {
      localStorage.removeItem(`tabletop_studio_admin_games_v1:${uid || 'default'}`);
    } catch {
      // Ignore cleanup errors
    }
    const cached = loadCachedStoreGames(uid);
    return cached.length > 0 ? cached : structuredClone(DEFAULT_STORE_GAMES);
  });
  const [previewGameId, setPreviewGameId] = useState<StoreGameId>('tic-tac-toe');

  const hasHydratedRemoteRef = useRef(false);
  const skipNextSyncRef = useRef(true);

  // Trivia question table state
  const [triviaQuestions, setTriviaQuestions] = useState<TriviaQuestionRecord[]>(() =>
    loadCachedTriviaQuestions()
  );
  const [triviaLoading, setTriviaLoading] = useState(false);
  const [triviaSyncError, setTriviaSyncError] = useState<string | null>(null);
  const [tableCategoryFilter, setTableCategoryFilter] = useState<TriviaCategoryId | 'all'>(
    'all'
  );
  const [tableDifficultyFilter, setTableDifficultyFilter] = useState<
    TriviaDifficulty | 'all'
  >('all');
  const [tableSearch, setTableSearch] = useState('');

  // Question modal state
  const [questionModalOpen, setQuestionModalOpen] = useState(false);
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null);
  const [formState, setFormState] = useState<TriviaQuestionInput>({
    categoryId: 'general-knowledge',
    question: '',
    answerA: '',
    answerB: '',
    answerC: '',
    answerD: '',
    correctAnswer: 'A',
    difficulty: 'easy',
    sortOrder: 1,
  });
  const [savingQuestion, setSavingQuestion] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [deletingQuestionId, setDeletingQuestionId] = useState<string | null>(null);

  const hasHydratedRemoteTriviaRef = useRef(false);
  const hasAttemptedAutoSeedTriviaRef = useRef(false);

  // Tic Tac Toe preview state
  const [tttBoard, setTttBoard] = useState<TicTacToeCell[]>(Array(9).fill(null));
  const [tttTurn, setTttTurn] = useState<'X' | 'O'>('X');
  const [tttStarter, setTttStarter] = useState<'X' | 'O'>('X');
  const [tttScores, setTttScores] = useState({ X: 0, O: 0, ties: 0 });

  // Connect 4 preview state
  const [c4Board, setC4Board] = useState<Connect4Cell[][]>(() => createEmptyConnect4Board());
  const [c4Turn, setC4Turn] = useState<Connect4Player>(1);
  const [c4Starter, setC4Starter] = useState<Connect4Player>(1);
  const [c4Scores, setC4Scores] = useState({ p1: 0, p2: 0, ties: 0 });

  // Trivia preview state
  const [triviaCategoryId, setTriviaCategoryId] = useState<TriviaCategoryId | null>(null);
  const [triviaQuestionIndex, setTriviaQuestionIndex] = useState(0);
  const [triviaSelectedOption, setTriviaSelectedOption] = useState<number | null>(null);
  const [triviaTimeLeft, setTriviaTimeLeft] = useState<number>(TRIVIA_QUESTION_SECONDS);
  const [triviaTimerRunning, setTriviaTimerRunning] = useState(false);
  const [triviaScore, setTriviaScore] = useState(0);
  const [triviaFinished, setTriviaFinished] = useState(false);

  // Load latest saved game store config from Firestore + server
  useEffect(() => {
    let active = true;

    void fetchServerStoreGames().then((serverGames) => {
      if (!active || !serverGames || serverGames.length === 0 || hasHydratedRemoteRef.current) {
        return;
      }
      skipNextSyncRef.current = true;
      setGames(serverGames);
    });

    const unsub = subscribeKioskGamesSnapshot((cloudGames) => {
      if (!active || cloudGames.length === 0) return;
      hasHydratedRemoteRef.current = true;
      skipNextSyncRef.current = true;
      setGames(cloudGames);
    });

    return () => {
      active = false;
      unsub();
    };
  }, [uid]);

  // Persist store games to local cache, Express server (/api/games), and Firestore (kioskGames/active)
  useEffect(() => {
    saveCachedStoreGames(games, uid);

    if (skipNextSyncRef.current) {
      skipNextSyncRef.current = false;
      return;
    }

    void syncStoreGamesToServer(games);
    if (uid) {
      void syncKioskGamesSnapshot(uid, games);
    }
  }, [uid, games]);

  // Load & subscribe to Trivia Questions from server + Firestore
  useEffect(() => {
    let active = true;

    void fetchServerTriviaQuestions().then((serverQuestions) => {
      if (!active || !serverQuestions || hasHydratedRemoteTriviaRef.current) {
        return;
      }
      setTriviaQuestions(serverQuestions);
    });

    if (!uid) {
      return () => {
        active = false;
      };
    }

    setTriviaLoading(true);
    setTriviaSyncError(null);

    const unsub = subscribeAdminTriviaQuestions(
      uid,
      isBootstrapAdmin,
      (cloudRows) => {
        if (!active) return;
        setTriviaLoading(false);

        const existingIds = new Set(cloudRows.map((row) => row.id));
        const firestoreSeedKey = `tabletop_studio_trivia_firestore_seed_ver:${uid}`;
        let syncedSeedVersion = 0;
        try {
          syncedSeedVersion = Number(localStorage.getItem(firestoreSeedKey) || '0');
        } catch {
          syncedSeedVersion = 0;
        }
        const missingInitial = INITIAL_TRIVIA_QUESTIONS.filter(
          (q) => !existingIds.has(q.id)
        );
        const shouldAutoSeed =
          !hasAttemptedAutoSeedTriviaRef.current &&
          missingInitial.length > 0 &&
          (cloudRows.length === 0 || syncedSeedVersion < TRIVIA_SEED_VERSION);

        if (shouldAutoSeed) {
          hasAttemptedAutoSeedTriviaRef.current = true;
          void seedInitialTriviaQuestions(uid, existingIds)
            .then(async () => {
              if (!active) return;
              try {
                localStorage.setItem(firestoreSeedKey, String(TRIVIA_SEED_VERSION));
              } catch {
                // Ignore storage write error
              }
              const merged = [...cloudRows, ...missingInitial].sort(
                (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)
              );
              saveCachedTriviaQuestions(merged);
              await Promise.all([
                syncTriviaQuestionsToServer(merged),
                syncKioskTriviaQuestionsSnapshot(uid, merged),
              ]);
            })
            .catch((err) => {
              if (!active) return;
              setTriviaSyncError(
                err instanceof Error
                  ? err.message
                  : 'Unable to seed initial trivia questions.'
              );
            });
          return;
        }

        try {
          if (missingInitial.length === 0) {
            localStorage.setItem(firestoreSeedKey, String(TRIVIA_SEED_VERSION));
          }
        } catch {
          // Ignore storage write error
        }

        hasHydratedRemoteTriviaRef.current = true;
        setTriviaQuestions(cloudRows);
        saveCachedTriviaQuestions(cloudRows);
        void syncTriviaQuestionsToServer(cloudRows);
        void syncKioskTriviaQuestionsSnapshot(uid, cloudRows);
      },
      (err) => {
        if (!active) return;
        setTriviaLoading(false);
        setTriviaSyncError(err.message);
      }
    );

    return () => {
      active = false;
      unsub();
    };
  }, [uid, isBootstrapAdmin]);

  const triviaCategories = useMemo(
    () => buildTriviaCategoriesFromRecords(triviaQuestions),
    [triviaQuestions]
  );

  const selectedTriviaCategory = useMemo(
    () => triviaCategories.find((cat) => cat.id === triviaCategoryId) ?? null,
    [triviaCategories, triviaCategoryId]
  );

  const activeTriviaQuestion =
    selectedTriviaCategory?.questions[triviaQuestionIndex] ?? null;

  // Keep preview index within bounds if table rows are deleted while previewing
  useEffect(() => {
    if (!selectedTriviaCategory) return;
    if (
      selectedTriviaCategory.questions.length > 0 &&
      triviaQuestionIndex >= selectedTriviaCategory.questions.length
    ) {
      setTriviaQuestionIndex(0);
      setTriviaSelectedOption(null);
      setTriviaTimeLeft(TRIVIA_QUESTION_SECONDS);
      setTriviaTimerRunning(false);
      setTriviaFinished(false);
    }
  }, [selectedTriviaCategory, triviaQuestionIndex]);

  // Trivia 15-second preview timer
  useEffect(() => {
    if (
      previewGameId !== 'trivia' ||
      !selectedTriviaCategory ||
      !triviaTimerRunning ||
      triviaFinished
    ) {
      return;
    }
    if (activeTriviaQuestion && triviaSelectedOption !== null) {
      setTriviaTimerRunning(false);
      return;
    }
    if (triviaTimeLeft <= 0) {
      setTriviaTimerRunning(false);
      return;
    }
    const timer = window.setInterval(() => {
      setTriviaTimeLeft((prev) => {
        if (prev <= 1) {
          setTriviaTimerRunning(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [
    previewGameId,
    selectedTriviaCategory,
    triviaTimerRunning,
    triviaFinished,
    triviaSelectedOption,
    triviaTimeLeft,
    activeTriviaQuestion,
  ]);

  const updateGameRecord = (
    gameId: StoreGameId,
    updater: (prev: StoreGameRecord) => StoreGameRecord
  ) => {
    skipNextSyncRef.current = false;
    setGames((prev) =>
      prev.map((game) => (game.id === gameId ? updater(game) : game))
    );
  };

  const toggleClientTarget = (gameId: StoreGameId, clientId: string) => {
    updateGameRecord(gameId, (prev) => {
      const exists = prev.targetClientIds.includes(clientId);
      const nextIds = exists
        ? prev.targetClientIds.filter((id) => id !== clientId)
        : [...prev.targetClientIds, clientId];
      return {
        ...prev,
        targetScope: 'selected',
        targetClientIds: nextIds,
      };
    });
  };

  // Tic Tac Toe preview handlers
  const { winner: tttWinner, line: tttWinningLine, isDraw: tttIsDraw } =
    getTicTacToeWinner(tttBoard);
  const tttRoundOver = Boolean(tttWinner || tttIsDraw);

  const handleTttCellClick = (index: number) => {
    if (tttRoundOver || tttBoard[index] !== null) return;
    const nextBoard = [...tttBoard];
    nextBoard[index] = tttTurn;
    setTttBoard(nextBoard);

    const result = getTicTacToeWinner(nextBoard);
    if (result.winner === 'X') {
      setTttScores((prev) => ({ ...prev, X: prev.X + 1 }));
    } else if (result.winner === 'O') {
      setTttScores((prev) => ({ ...prev, O: prev.O + 1 }));
    } else if (result.isDraw) {
      setTttScores((prev) => ({ ...prev, ties: prev.ties + 1 }));
    } else {
      setTttTurn((prev) => (prev === 'X' ? 'O' : 'X'));
    }
  };

  const handleTttNewRound = () => {
    const nextStarter: 'X' | 'O' = tttStarter === 'X' ? 'O' : 'X';
    setTttStarter(nextStarter);
    setTttTurn(nextStarter);
    setTttBoard(Array(9).fill(null));
  };

  const handleTttResetAll = () => {
    setTttStarter('X');
    setTttTurn('X');
    setTttBoard(Array(9).fill(null));
    setTttScores({ X: 0, O: 0, ties: 0 });
  };

  // Connect 4 preview handlers
  const { winner: c4Winner, line: c4WinningLine, isDraw: c4IsDraw } =
    getConnect4Winner(c4Board);
  const c4RoundOver = Boolean(c4Winner || c4IsDraw);

  const handleC4Drop = (colIndex: number) => {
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

    const result = getConnect4Winner(nextBoard);
    if (result.winner === 1) {
      setC4Scores((prev) => ({ ...prev, p1: prev.p1 + 1 }));
    } else if (result.winner === 2) {
      setC4Scores((prev) => ({ ...prev, p2: prev.p2 + 1 }));
    } else if (result.isDraw) {
      setC4Scores((prev) => ({ ...prev, ties: prev.ties + 1 }));
    } else {
      setC4Turn((prev) => (prev === 1 ? 2 : 1));
    }
  };

  const handleC4NewRound = () => {
    const nextStarter: Connect4Player = c4Starter === 1 ? 2 : 1;
    setC4Starter(nextStarter);
    setC4Turn(nextStarter);
    setC4Board(createEmptyConnect4Board());
  };

  const handleC4ResetAll = () => {
    setC4Starter(1);
    setC4Turn(1);
    setC4Board(createEmptyConnect4Board());
    setC4Scores({ p1: 0, p2: 0, ties: 0 });
  };

  // Trivia preview handlers
  const handleSelectPreviewCategory = (categoryId: TriviaCategoryId) => {
    const cat = triviaCategories.find((c) => c.id === categoryId);
    setTriviaCategoryId(categoryId);
    setTriviaQuestionIndex(0);
    setTriviaSelectedOption(null);
    setTriviaTimeLeft(TRIVIA_QUESTION_SECONDS);
    setTriviaScore(0);
    setTriviaFinished(false);
    setTriviaTimerRunning(Boolean(cat && cat.questions.length > 0));
  };

  const handlePreviewTriviaOption = (idx: number) => {
    if (!activeTriviaQuestion) {
      setTriviaSelectedOption((prev) => (prev === idx ? null : idx));
      return;
    }
    if (triviaSelectedOption !== null || triviaTimeLeft <= 0) return;
    setTriviaSelectedOption(idx);
    setTriviaTimerRunning(false);
    if (idx === activeTriviaQuestion.correctIndex) {
      setTriviaScore((prev) => prev + 1);
    }
  };

  const handlePreviewTriviaNext = () => {
    if (!selectedTriviaCategory || selectedTriviaCategory.questions.length === 0) return;
    if (triviaQuestionIndex + 1 >= selectedTriviaCategory.questions.length) {
      setTriviaFinished(true);
      setTriviaTimerRunning(false);
      return;
    }
    setTriviaQuestionIndex((prev) => prev + 1);
    setTriviaSelectedOption(null);
    setTriviaTimeLeft(TRIVIA_QUESTION_SECONDS);
    setTriviaTimerRunning(true);
  };

  // Trivia Questions Table CRUD handlers
  const categoryCounts = useMemo(() => {
    const counts: Record<TriviaCategoryId, number> = {
      'general-knowledge': 0,
      'movies-entertainment': 0,
      'sports-recreation': 0,
      'music-pop-culture': 0,
      'food-drink': 0,
    };
    triviaQuestions.forEach((q) => {
      if (counts[q.categoryId] !== undefined) {
        counts[q.categoryId] += 1;
      }
    });
    return counts;
  }, [triviaQuestions]);

  const filteredQuestions = useMemo(() => {
    const term = tableSearch.trim().toLowerCase();
    return triviaQuestions.filter((row) => {
      if (tableCategoryFilter !== 'all' && row.categoryId !== tableCategoryFilter) {
        return false;
      }
      if (tableDifficultyFilter !== 'all' && row.difficulty !== tableDifficultyFilter) {
        return false;
      }
      if (!term) return true;
      return (
        row.question.toLowerCase().includes(term) ||
        row.answerA.toLowerCase().includes(term) ||
        row.answerB.toLowerCase().includes(term) ||
        row.answerC.toLowerCase().includes(term) ||
        row.answerD.toLowerCase().includes(term) ||
        TRIVIA_CATEGORY_MAP[row.categoryId].title.toLowerCase().includes(term)
      );
    });
  }, [triviaQuestions, tableCategoryFilter, tableDifficultyFilter, tableSearch]);

  const openAddQuestionModal = () => {
    const defaultCategory: TriviaCategoryId =
      tableCategoryFilter !== 'all' ? tableCategoryFilter : 'general-knowledge';
    const nextOrder =
      triviaQuestions.reduce((max, q) => Math.max(max, q.sortOrder ?? 0), 0) + 1;
    setEditingQuestionId(null);
    setFormState({
      categoryId: defaultCategory,
      question: '',
      answerA: '',
      answerB: '',
      answerC: '',
      answerD: '',
      correctAnswer: 'A',
      difficulty: 'easy',
      sortOrder: nextOrder,
    });
    setFormError(null);
    setQuestionModalOpen(true);
  };

  const openEditQuestionModal = (record: TriviaQuestionRecord) => {
    setEditingQuestionId(record.id);
    setFormState({
      categoryId: record.categoryId,
      question: record.question,
      answerA: record.answerA,
      answerB: record.answerB,
      answerC: record.answerC,
      answerD: record.answerD,
      correctAnswer: record.correctAnswer,
      difficulty: record.difficulty,
      sortOrder: record.sortOrder,
    });
    setFormError(null);
    setQuestionModalOpen(true);
  };

  const syncAfterTableMutation = async (nextList: TriviaQuestionRecord[]) => {
    setTriviaQuestions(nextList);
    saveCachedTriviaQuestions(nextList);
    await syncTriviaQuestionsToServer(nextList);
    if (uid) {
      await syncKioskTriviaQuestionsSnapshot(uid, nextList);
    }
  };

  const handleSaveQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanInput: TriviaQuestionInput = {
      categoryId: formState.categoryId,
      question: formState.question.trim(),
      answerA: formState.answerA.trim(),
      answerB: formState.answerB.trim(),
      answerC: formState.answerC.trim(),
      answerD: formState.answerD.trim(),
      correctAnswer: formState.correctAnswer,
      difficulty: formState.difficulty,
      sortOrder: Number(formState.sortOrder) || 1,
    };

    if (
      !cleanInput.question ||
      !cleanInput.answerA ||
      !cleanInput.answerB ||
      !cleanInput.answerC ||
      !cleanInput.answerD
    ) {
      setFormError('Enter the question and all four answers (A, B, C, and D).');
      return;
    }

    setSavingQuestion(true);
    setFormError(null);

    try {
      if (editingQuestionId) {
        if (uid) {
          await updateTriviaQuestion(editingQuestionId, cleanInput);
        }
        const nextList = triviaQuestions.map((row) =>
          row.id === editingQuestionId
            ? {
                ...row,
                ...cleanInput,
                sortOrder: cleanInput.sortOrder ?? row.sortOrder,
              }
            : row
        );
        await syncAfterTableMutation(nextList);
      } else {
        const newId = uid
          ? await createTriviaQuestion(uid, cleanInput)
          : `tq_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const createdRecord: TriviaQuestionRecord = {
          id: newId,
          categoryId: cleanInput.categoryId,
          question: cleanInput.question,
          answerA: cleanInput.answerA,
          answerB: cleanInput.answerB,
          answerC: cleanInput.answerC,
          answerD: cleanInput.answerD,
          correctAnswer: cleanInput.correctAnswer,
          difficulty: cleanInput.difficulty,
          sortOrder: cleanInput.sortOrder ?? triviaQuestions.length + 1,
          ...(uid ? { createdByUid: uid } : {}),
        };
        const nextList = [...triviaQuestions, createdRecord].sort(
          (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)
        );
        await syncAfterTableMutation(nextList);
      }
      setQuestionModalOpen(false);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Failed to save trivia question.'
      );
    } finally {
      setSavingQuestion(false);
    }
  };

  const handleDeleteQuestion = async (record: TriviaQuestionRecord) => {
    setDeletingQuestionId(record.id);
    setTriviaSyncError(null);
    try {
      if (uid) {
        await deleteTriviaQuestion(record.id);
      }
      const nextList = triviaQuestions.filter((row) => row.id !== record.id);
      await syncAfterTableMutation(nextList);
    } catch (err) {
      setTriviaSyncError(
        err instanceof Error ? err.message : 'Unable to delete trivia question.'
      );
    } finally {
      setDeletingQuestionId(null);
    }
  };

  const enabledCount = games.filter((g) => g.enabled).length;

  return (
    <div className="space-y-5">
      {/* Top Sub-Navigation Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 rounded-2xl border border-slate-200/80 bg-white shadow-2xs">
          <button
            type="button"
            onClick={() => setActiveSection('store')}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              activeSection === 'store'
                ? 'bg-[#00a8b5] text-white shadow-[0_4px_12px_rgba(0,168,181,0.25)]'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
            }`}
          >
            <Grid3X3 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Game Store & Preview</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSection('trivia-table')}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              activeSection === 'trivia-table'
                ? 'bg-[#00a8b5] text-white shadow-[0_4px_12px_rgba(0,168,181,0.25)]'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
            }`}
          >
            <Table2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Trivia Questions</span>
            <span
              className={`rounded-md px-1.5 py-0.5 text-[11px] font-mono tabular-nums ${
                activeSection === 'trivia-table'
                  ? 'bg-white/20 text-white'
                  : 'bg-slate-100 text-slate-600'
              }`}
            >
              {triviaQuestions.length}
            </span>
          </button>
        </div>

        <div className="text-xs text-slate-500 tabular-nums">
          {activeSection === 'store'
            ? `${enabledCount} of ${games.length} games enabled`
            : `${filteredQuestions.length} of ${triviaQuestions.length} questions shown`}
        </div>
      </div>

      {activeSection === 'trivia-table' ? (
        /* TRIVIA QUESTIONS TABLE VIEW */
        <section className="rounded-[24px] border border-white/90 bg-white p-5 sm:p-6 shadow-[0_6px_24px_rgba(15,23,42,0.05)] space-y-5">
          {/* Header Row */}
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <h2 className="text-lg font-display font-bold text-slate-900">
                Trivia Questions Table
              </h2>
              <p className="text-xs sm:text-sm text-slate-500">
                Master question bank populating the Trivia game across client displays and paired kiosks.
              </p>
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setPreviewGameId('trivia');
                  setActiveSection('store');
                }}
                className="min-h-[42px] inline-flex items-center gap-1.5 rounded-2xl border border-slate-200 bg-white hover:bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-700 transition-colors whitespace-nowrap"
              >
                <ListChecks className="w-3.5 h-3.5 text-[#008b96]" aria-hidden="true" />
                <span>Test Trivia Game</span>
              </button>

              <button
                type="button"
                onClick={openAddQuestionModal}
                className="min-h-[42px] inline-flex items-center gap-1.5 rounded-2xl bg-[#00a8b5] hover:bg-[#0095a1] px-4 py-2 text-xs font-semibold text-white shadow-[0_6px_16px_rgba(0,168,181,0.28)] transition-all whitespace-nowrap"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Add Question</span>
              </button>
            </div>
          </div>

          {triviaSyncError && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 flex items-center justify-between gap-3">
              <span>{triviaSyncError}</span>
              <button
                type="button"
                onClick={() => setTriviaSyncError(null)}
                className="text-amber-700 hover:text-amber-950 shrink-0"
                aria-label="Dismiss message"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          )}

          {/* Category Filter Bar + Search + Difficulty */}
          <div className="space-y-3 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setTableCategoryFilter('all')}
                className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  tableCategoryFilter === 'all'
                    ? 'border-[#00a8b5] bg-[#ecfeff] text-[#008b96]'
                    : 'border-slate-200 bg-[#f8fafc] text-slate-600 hover:bg-white hover:text-slate-900'
                }`}
              >
                All Categories ({triviaQuestions.length})
              </button>

              {TRIVIA_CATEGORIES.map((cat) => {
                const count = categoryCounts[cat.id];
                const isSelected = tableCategoryFilter === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setTableCategoryFilter(cat.id)}
                    className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                      isSelected
                        ? 'border-[#00a8b5] bg-[#ecfeff] text-[#008b96]'
                        : 'border-slate-200 bg-[#f8fafc] text-slate-600 hover:bg-white hover:text-slate-900'
                    }`}
                  >
                    {cat.title} ({count})
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="relative flex-1 min-w-[220px]">
                <Search
                  className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={tableSearch}
                  onChange={(e) => setTableSearch(e.target.value)}
                  placeholder="Search questions or answers..."
                  className="w-full rounded-xl border border-slate-200 bg-[#f8fafc] pl-10 pr-3.5 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#00a8b5] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-[#f8fafc] p-1">
                {(['all', 'easy', 'medium', 'hard'] as const).map((level) => (
                  <button
                    key={level}
                    type="button"
                    onClick={() => setTableDifficultyFilter(level)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors capitalize ${
                      tableDifficultyFilter === level
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-500 hover:text-slate-900'
                    }`}
                  >
                    {level === 'all' ? 'All Levels' : TRIVIA_DIFFICULTY_LABELS[level]}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* 8-Column Questions Table */}
          <div className="rounded-2xl border border-slate-200/90 overflow-hidden bg-white">
            <div className="overflow-x-auto studio-scroll">
              <table className="w-full min-w-[1120px] border-collapse text-left">
                <thead>
                  <tr className="border-b border-slate-200 bg-[#f8fafc] text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    <th className="py-3 px-3.5 whitespace-nowrap">Category</th>
                    <th className="py-3 px-3.5 min-w-[240px]">Question</th>
                    <th className="py-3 px-3.5 min-w-[130px]">Answer A</th>
                    <th className="py-3 px-3.5 min-w-[130px]">Answer B</th>
                    <th className="py-3 px-3.5 min-w-[130px]">Answer C</th>
                    <th className="py-3 px-3.5 min-w-[130px]">Answer D</th>
                    <th className="py-3 px-3.5 whitespace-nowrap min-w-[140px]">
                      Correct Answer
                    </th>
                    <th className="py-3 px-3.5 whitespace-nowrap">Difficulty</th>
                    <th className="py-3 px-3.5 text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {triviaLoading && triviaQuestions.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-12 text-center text-slate-500">
                        Loading trivia question bank...
                      </td>
                    </tr>
                  ) : filteredQuestions.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-12 text-center space-y-2">
                        <p className="text-sm font-medium text-slate-800">
                          No questions in this view yet
                        </p>
                        <p className="text-xs text-slate-500">
                          Click &ldquo;Add Question&rdquo; to populate this category or adjust your filters.
                        </p>
                      </td>
                    </tr>
                  ) : (
                    filteredQuestions.map((row, idx) => {
                      const category = TRIVIA_CATEGORY_MAP[row.categoryId];
                      const correctText = getAnswerByLetter(row, row.correctAnswer);

                      return (
                        <tr
                          key={row.id}
                          className="hover:bg-slate-50/80 transition-colors align-top"
                        >
                          {/* 1. Category */}
                          <td className="py-3.5 px-3.5 whitespace-nowrap">
                            <span className="inline-flex items-center rounded-lg border border-slate-200/80 bg-[#f8fafc] px-2.5 py-1 text-[11px] font-semibold text-slate-700">
                              {category?.title ?? row.categoryId}
                            </span>
                          </td>

                          {/* 2. Question */}
                          <td className="py-3.5 px-3.5 text-slate-900 font-medium leading-relaxed">
                            <span className="font-mono text-[11px] text-slate-400 mr-1.5 tabular-nums">
                              #{row.sortOrder || idx + 1}
                            </span>
                            {row.question}
                          </td>

                          {/* 3. Answer A */}
                          <td
                            className={`py-3.5 px-3.5 ${
                              row.correctAnswer === 'A'
                                ? 'font-semibold text-emerald-800 bg-emerald-50/40'
                                : 'text-slate-600'
                            }`}
                          >
                            <span className="font-mono text-[10px] text-slate-400 mr-1">A.</span>
                            {row.answerA}
                          </td>

                          {/* 4. Answer B */}
                          <td
                            className={`py-3.5 px-3.5 ${
                              row.correctAnswer === 'B'
                                ? 'font-semibold text-emerald-800 bg-emerald-50/40'
                                : 'text-slate-600'
                            }`}
                          >
                            <span className="font-mono text-[10px] text-slate-400 mr-1">B.</span>
                            {row.answerB}
                          </td>

                          {/* 5. Answer C */}
                          <td
                            className={`py-3.5 px-3.5 ${
                              row.correctAnswer === 'C'
                                ? 'font-semibold text-emerald-800 bg-emerald-50/40'
                                : 'text-slate-600'
                            }`}
                          >
                            <span className="font-mono text-[10px] text-slate-400 mr-1">C.</span>
                            {row.answerC}
                          </td>

                          {/* 6. Answer D */}
                          <td
                            className={`py-3.5 px-3.5 ${
                              row.correctAnswer === 'D'
                                ? 'font-semibold text-emerald-800 bg-emerald-50/40'
                                : 'text-slate-600'
                            }`}
                          >
                            <span className="font-mono text-[10px] text-slate-400 mr-1">D.</span>
                            {row.answerD}
                          </td>

                          {/* 7. Correct Answer */}
                          <td className="py-3.5 px-3.5">
                            <div className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800">
                              <span className="font-mono font-bold">
                                {row.correctAnswer}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="max-w-[140px] truncate">{correctText}</span>
                            </div>
                          </td>

                          {/* 8. Difficulty */}
                          <td className="py-3.5 px-3.5 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${getDifficultyBadgeClasses(
                                row.difficulty
                              )}`}
                            >
                              {TRIVIA_DIFFICULTY_LABELS[row.difficulty]}
                            </span>
                          </td>

                          {/* Actions */}
                          <td className="py-3 px-3.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => openEditQuestionModal(row)}
                                aria-label={`Edit question ${row.sortOrder || idx + 1}`}
                                className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
                              >
                                <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                disabled={deletingQuestionId === row.id}
                                onClick={() => void handleDeleteQuestion(row)}
                                aria-label={`Delete question ${row.sortOrder || idx + 1}`}
                                className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors disabled:opacity-40"
                              >
                                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      ) : (
        /* GAME STORE & LIVE PREVIEW VIEW */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left Column: Game Store Entries */}
          <div className="lg:col-span-5 space-y-5">
            {games.map((game) => {
              const activeClientCount =
                game.targetScope === 'all'
                  ? clients.filter((c) => c.status === 'active').length
                  : game.targetClientIds.length;
              const isPreviewing = previewGameId === game.id;

              return (
                <section
                  key={game.id}
                  className={`rounded-[24px] border bg-white p-5 sm:p-6 shadow-[0_6px_24px_rgba(15,23,42,0.05)] space-y-5 transition-colors ${
                    isPreviewing ? 'border-[#00a8b5]/60' : 'border-white/90'
                  }`}
                >
                  <div className="aspect-[16/10] w-full overflow-hidden rounded-2xl border border-slate-200/80 bg-stone-950">
                    <img
                      src={getGameThumbnailUrl(game.id)}
                      alt={`${game.title} tabletop game thumbnail`}
                      className="w-full h-full object-cover"
                    />
                  </div>

                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div
                        className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${
                          game.enabled
                            ? 'bg-[#ecfeff] text-[#008b96]'
                            : 'bg-slate-100 text-slate-400'
                        }`}
                      >
                        {game.id === 'trivia' ? (
                          <ListChecks className="w-5 h-5" aria-hidden="true" />
                        ) : game.id === 'trivia-night' ? (
                          <Users className="w-5 h-5" aria-hidden="true" />
                        ) : (
                          <Grid3X3 className="w-5 h-5" aria-hidden="true" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <h2 className="text-base font-display font-bold text-slate-900">
                          {game.title}
                        </h2>
                        <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 mt-0.5">
                          <span>{game.subtitle}</span>
                        </div>
                      </div>
                    </div>

                    <span
                      className={`text-xs font-semibold shrink-0 ${
                        game.enabled ? 'text-emerald-700' : 'text-slate-400'
                      }`}
                    >
                      {game.enabled ? 'Enabled' : 'Paused'}
                    </span>
                  </div>

                  <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                    {game.description}
                  </p>

                  <div className="pt-4 border-t border-slate-100 space-y-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-slate-600 flex items-center gap-1.5">
                        <Users className="w-3.5 h-3.5 text-[#008b96]" aria-hidden="true" />
                        Available On ({activeClientCount}{' '}
                        {activeClientCount === 1 ? 'venue' : 'venues'})
                      </span>

                      <div className="flex items-center gap-1 p-0.5 rounded-xl bg-slate-100">
                        <button
                          type="button"
                          onClick={() =>
                            updateGameRecord(game.id, (prev) => ({
                              ...prev,
                              targetScope: 'all',
                            }))
                          }
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                            game.targetScope === 'all'
                              ? 'bg-white text-slate-900 shadow-2xs'
                              : 'text-slate-500 hover:text-slate-800'
                          }`}
                        >
                          All Venues
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateGameRecord(game.id, (prev) => ({
                              ...prev,
                              targetScope: 'selected',
                            }))
                          }
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                            game.targetScope === 'selected'
                              ? 'bg-white text-slate-900 shadow-2xs'
                              : 'text-slate-500 hover:text-slate-800'
                          }`}
                        >
                          Selected ({game.targetClientIds.length})
                        </button>
                      </div>
                    </div>

                    {game.targetScope === 'selected' && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {clients.length === 0 ? (
                          <span className="text-[11px] text-slate-400">
                            No client venues created yet.
                          </span>
                        ) : (
                          clients.map((client) => {
                            const selected = game.targetClientIds.includes(client.id);
                            return (
                              <button
                                key={client.id}
                                type="button"
                                onClick={() => toggleClientTarget(game.id, client.id)}
                                className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                                  selected
                                    ? 'border-[#00a8b5] bg-[#ecfeff] text-[#008b96]'
                                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                                }`}
                              >
                                {selected && <Check className="w-3 h-3" aria-hidden="true" />}
                                <span className="truncate max-w-[150px]">
                                  {client.businessName}
                                </span>
                              </button>
                            );
                          })
                        )}
                      </div>
                    )}
                  </div>

                  <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setPreviewGameId(game.id)}
                        className={`min-h-[44px] inline-flex items-center rounded-2xl border px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                          isPreviewing
                            ? 'border-[#00a8b5] bg-[#ecfeff] text-[#008b96]'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {isPreviewing ? 'Previewing' : 'Test Game'}
                      </button>

                      {game.id === 'trivia' && (
                        <button
                          type="button"
                          onClick={() => setActiveSection('trivia-table')}
                          className="min-h-[44px] inline-flex items-center gap-1.5 rounded-2xl border border-slate-200 bg-white hover:bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors whitespace-nowrap"
                        >
                          <Table2 className="w-3.5 h-3.5 text-[#008b96]" aria-hidden="true" />
                          <span>Questions ({triviaQuestions.length})</span>
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        updateGameRecord(game.id, (prev) => ({
                          ...prev,
                          enabled: !prev.enabled,
                        }))
                      }
                      className={`min-h-[44px] inline-flex items-center gap-1.5 rounded-2xl px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                        game.enabled
                          ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200/80'
                      }`}
                    >
                      <Power className="w-3.5 h-3.5" aria-hidden="true" />
                      {game.enabled ? 'Disable on Devices' : 'Enable on Devices'}
                    </button>
                  </div>
                </section>
              );
            })}
          </div>

          {/* Right Column: Live On-Device Preview */}
          <section className="lg:col-span-7 lg:sticky lg:top-6 rounded-[24px] border border-white/90 bg-white p-5 sm:p-6 shadow-[0_6px_24px_rgba(15,23,42,0.05)] space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-display font-bold text-slate-900">
                  {previewGameId === 'connect-4'
                    ? 'Connect 4 Preview'
                    : previewGameId === 'trivia'
                      ? 'Trivia Preview'
                      : previewGameId === 'trivia-night'
                        ? 'Trivia Night Preview'
                        : 'Tic Tac Toe Preview'}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {previewGameId === 'connect-4'
                    ? 'Tap any column to drop alternating discs until 4 connect.'
                    : previewGameId === 'trivia'
                      ? '5 themed categories, 4 answer choices, and a 15-second question timer.'
                      : previewGameId === 'trivia-night'
                        ? 'Multi-device venue challenge with team demographics, live leaderboards, 3s ad breaks every 5 questions, and scheduled breaks.'
                        : 'Tap any square to alternate turns between Player X and Player O.'}
                </p>
              </div>

              <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100">
                {games.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => setPreviewGameId(g.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                      previewGameId === g.id
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-500 hover:text-slate-900'
                    }`}
                  >
                    {g.title}
                  </button>
                ))}
              </div>
            </div>

            {previewGameId === 'tic-tac-toe' ? (
              <>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs font-medium text-slate-500">On-Device 2-Player</span>
                  <div
                    className={`rounded-2xl px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap ${
                      tttWinner === 'X'
                        ? 'bg-[#ecfeff] text-[#008b96]'
                        : tttWinner === 'O'
                          ? 'bg-slate-900 text-white'
                          : tttIsDraw
                            ? 'bg-slate-100 text-slate-700'
                            : tttTurn === 'X'
                              ? 'bg-[#ecfeff] text-[#008b96]'
                              : 'bg-slate-100 text-slate-900'
                    }`}
                  >
                    {tttWinner
                      ? `Player ${tttWinner} Wins`
                      : tttIsDraw
                        ? 'Draw Round'
                        : `Player ${tttTurn} Turn`}
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-200/80 bg-[#f8fafc] grid grid-cols-3 divide-x divide-slate-200/80 overflow-hidden text-center">
                  <div className="py-3 px-2">
                    <div className="text-[11px] font-medium text-[#008b96]">Player X</div>
                    <div className="text-lg font-display font-bold text-slate-900 tabular-nums mt-0.5">
                      {tttScores.X}
                    </div>
                  </div>
                  <div className="py-3 px-2">
                    <div className="text-[11px] font-medium text-slate-500">Ties</div>
                    <div className="text-lg font-display font-bold text-slate-700 tabular-nums mt-0.5">
                      {tttScores.ties}
                    </div>
                  </div>
                  <div className="py-3 px-2">
                    <div className="text-[11px] font-medium text-slate-600">Player O</div>
                    <div className="text-lg font-display font-bold text-slate-900 tabular-nums mt-0.5">
                      {tttScores.O}
                    </div>
                  </div>
                </div>

                <div
                  role="grid"
                  aria-label="Tic Tac Toe board"
                  className="grid grid-cols-3 gap-3 max-w-[340px] mx-auto"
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
                        className={`aspect-square min-h-[72px] rounded-2xl border flex items-center justify-center transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00a8b5] ${
                          isWinningCell
                            ? tttWinner === 'X'
                              ? 'border-[#00a8b5] bg-[#ecfeff] shadow-[0_4px_16px_rgba(0,168,181,0.18)]'
                              : 'border-slate-900 bg-slate-100 shadow-sm'
                            : cell !== null
                              ? 'border-slate-200/90 bg-white'
                              : 'border-slate-200/80 bg-[#f8fafc] hover:bg-white hover:border-[#00a8b5]/50 active:scale-[0.97]'
                        }`}
                      >
                        {cell === 'X' ? (
                          <X
                            className="w-10 h-10 sm:w-11 sm:h-11 text-[#00a8b5]"
                            strokeWidth={2.75}
                            aria-hidden="true"
                          />
                        ) : cell === 'O' ? (
                          <Circle
                            className="w-9 h-9 sm:w-10 sm:h-10 text-slate-900"
                            strokeWidth={2.75}
                            aria-hidden="true"
                          />
                        ) : null}
                      </button>
                    );
                  })}
                </div>

                <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={handleTttNewRound}
                    className="min-h-[44px] inline-flex items-center gap-1.5 rounded-2xl bg-[#00a8b5] hover:bg-[#0095a1] px-5 py-2.5 text-xs font-semibold text-white shadow-[0_6px_16px_rgba(0,168,181,0.28)] transition-all whitespace-nowrap"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    {tttRoundOver ? 'Play Again' : 'Restart Round'}
                  </button>

                  <button
                    type="button"
                    onClick={handleTttResetAll}
                    className="min-h-[44px] inline-flex items-center gap-1.5 rounded-2xl border border-slate-200/90 bg-white hover:bg-slate-50 px-4 py-2.5 text-xs font-semibold text-slate-600 transition-colors whitespace-nowrap"
                  >
                    Reset Score
                  </button>
                </div>
              </>
            ) : previewGameId === 'connect-4' ? (
              <>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs font-medium text-slate-500">On-Device 2-Player</span>
                  <div
                    className={`inline-flex items-center gap-1.5 rounded-2xl px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap ${
                      c4Winner === 1
                        ? 'bg-[#ecfeff] text-[#008b96]'
                        : c4Winner === 2
                          ? 'bg-amber-50 text-amber-800'
                          : c4IsDraw
                            ? 'bg-slate-100 text-slate-700'
                            : c4Turn === 1
                              ? 'bg-[#ecfeff] text-[#008b96]'
                              : 'bg-amber-50 text-amber-800'
                    }`}
                  >
                    {!c4IsDraw && (
                      <span
                        aria-hidden="true"
                        className={`w-2.5 h-2.5 rounded-full ${
                          (c4Winner ?? c4Turn) === 1 ? 'bg-[#00a8b5]' : 'bg-amber-500'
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

                <div className="rounded-2xl border border-slate-200/80 bg-[#f8fafc] grid grid-cols-3 divide-x divide-slate-200/80 overflow-hidden text-center">
                  <div className="py-3 px-2">
                    <div className="inline-flex items-center gap-1 text-[11px] font-medium text-[#008b96]">
                      <span className="w-2 h-2 rounded-full bg-[#00a8b5]" aria-hidden="true" />
                      <span>Cyan</span>
                    </div>
                    <div className="text-lg font-display font-bold text-slate-900 tabular-nums mt-0.5">
                      {c4Scores.p1}
                    </div>
                  </div>
                  <div className="py-3 px-2">
                    <div className="text-[11px] font-medium text-slate-500">Ties</div>
                    <div className="text-lg font-display font-bold text-slate-700 tabular-nums mt-0.5">
                      {c4Scores.ties}
                    </div>
                  </div>
                  <div className="py-3 px-2">
                    <div className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700">
                      <span className="w-2 h-2 rounded-full bg-amber-500" aria-hidden="true" />
                      <span>Amber</span>
                    </div>
                    <div className="text-lg font-display font-bold text-slate-900 tabular-nums mt-0.5">
                      {c4Scores.p2}
                    </div>
                  </div>
                </div>

                <div
                  role="grid"
                  aria-label="Connect 4 board"
                  className="w-full max-w-[420px] mx-auto rounded-2xl border border-slate-200 bg-slate-900 p-3 shadow-inner"
                >
                  <div className="grid grid-cols-7 gap-2">
                    {c4Board.map((row, rIdx) =>
                      row.map((cell, cIdx) => {
                        const colFull = c4Board[0][cIdx] !== null;
                        const winCell = Boolean(
                          c4WinningLine?.some(([wr, wc]) => wr === rIdx && wc === cIdx)
                        );
                        return (
                          <button
                            key={`${rIdx}-${cIdx}`}
                            type="button"
                            disabled={c4RoundOver || colFull}
                            onClick={() => handleC4Drop(cIdx)}
                            aria-label={`Column ${cIdx + 1}, Row ${rIdx + 1}${
                              cell === 1
                                ? ', Cyan disc'
                                : cell === 2
                                  ? ', Amber disc'
                                  : ', empty'
                            }`}
                            className={`aspect-square w-full rounded-full border transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00a8b5] ${
                              cell === 1
                                ? winCell
                                  ? 'border-white bg-cyan-400 shadow-[0_0_12px_rgba(34,211,238,0.8)] scale-105'
                                  : 'border-cyan-300/70 bg-[#00a8b5]'
                                : cell === 2
                                  ? winCell
                                    ? 'border-white bg-amber-400 shadow-[0_0_12px_rgba(251,191,36,0.8)] scale-105'
                                    : 'border-amber-200/70 bg-amber-400'
                                  : colFull || c4RoundOver
                                    ? 'border-slate-700 bg-slate-800'
                                    : 'border-slate-700 bg-slate-800 hover:border-slate-500 hover:bg-slate-700 active:scale-95'
                            }`}
                          />
                        );
                      })
                    )}
                  </div>
                </div>

                <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={handleC4NewRound}
                    className="min-h-[44px] inline-flex items-center gap-1.5 rounded-2xl bg-[#00a8b5] hover:bg-[#0095a1] px-5 py-2.5 text-xs font-semibold text-white shadow-[0_6px_16px_rgba(0,168,181,0.28)] transition-all whitespace-nowrap"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    {c4RoundOver ? 'Play Again' : 'Restart Round'}
                  </button>

                  <button
                    type="button"
                    onClick={handleC4ResetAll}
                    className="min-h-[44px] inline-flex items-center gap-1.5 rounded-2xl border border-slate-200/90 bg-white hover:bg-slate-50 px-4 py-2.5 text-xs font-semibold text-slate-600 transition-colors whitespace-nowrap"
                  >
                    Reset Score
                  </button>
                </div>
              </>
            ) : previewGameId === 'trivia-night' ? (
              <div className="rounded-2xl border border-slate-200/80 bg-[#f8fafc] p-6 text-center space-y-4">
                <div className="w-12 h-12 rounded-2xl bg-[#ecfeff] text-[#008b96] flex items-center justify-center mx-auto">
                  <Trophy className="w-6 h-6" aria-hidden="true" />
                </div>
                <div className="space-y-1.5 max-w-md mx-auto">
                  <h3 className="text-base font-display font-bold text-slate-900">
                    Multi-Device Trivia Night Challenge
                  </h3>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Clients schedule & launch Trivia Night from their Client Portal Trivia Night tab.
                    All paired venue devices share the same live timer, team leaderboard, drinks &
                    washroom break, and 3-second Ad Network break after every 5 questions.
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2 text-[11px] font-medium text-slate-600">
                  <span className="rounded-lg border border-slate-200 bg-white px-3 py-1.5">
                    {triviaQuestions.length} Questions Ready
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveSection('trivia-table')}
                    className="rounded-lg border border-[#00a8b5]/40 bg-[#ecfeff] px-3 py-1.5 font-semibold text-[#008b96] hover:bg-cyan-100/60 transition-colors"
                  >
                    Manage Question Bank
                  </button>
                </div>
              </div>
            ) : !selectedTriviaCategory ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs font-medium text-slate-500">
                    5 Categories · 15s Timer · 4 Answers
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveSection('trivia-table')}
                    className="text-xs font-semibold text-[#008b96] hover:underline"
                  >
                    Manage Questions ({triviaQuestions.length})
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-2.5">
                  {triviaCategories.map((category) => {
                    const CategoryIcon = getTriviaCategoryIcon(category.id);
                    const qCount = category.questions.length;
                    return (
                      <button
                        key={category.id}
                        type="button"
                        onClick={() => handleSelectPreviewCategory(category.id)}
                        className="group w-full text-left rounded-2xl border border-slate-200/80 bg-[#f8fafc] hover:bg-white hover:border-[#00a8b5]/60 p-4 transition-all flex items-start justify-between gap-3"
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          <div className="w-10 h-10 rounded-xl bg-white border border-slate-200/80 flex items-center justify-center shrink-0 text-[#008b96]">
                            <CategoryIcon className="w-5 h-5" aria-hidden="true" />
                          </div>
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-[11px] font-mono font-semibold text-slate-400 tabular-nums">
                                {String(category.number).padStart(2, '0')}
                              </span>
                              <span className="text-sm font-display font-bold text-slate-900">
                                {category.title}
                              </span>
                              <span className="text-[11px] font-mono font-semibold text-[#008b96] tabular-nums">
                                {qCount === 0
                                  ? '0 questions'
                                  : `${qCount} ${qCount === 1 ? 'question' : 'questions'}`}
                              </span>
                            </div>
                            <p className="text-xs text-slate-600 leading-relaxed">
                              {category.description}
                            </p>
                          </div>
                        </div>
                        <ChevronRight
                          className="w-4 h-4 text-slate-400 group-hover:text-[#008b96] shrink-0 mt-1"
                          aria-hidden="true"
                        />
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : triviaFinished && selectedTriviaCategory.questions.length > 0 ? (
              <div className="py-10 text-center space-y-4">
                <div className="w-12 h-12 rounded-2xl bg-[#ecfeff] text-[#008b96] flex items-center justify-center mx-auto">
                  <Trophy className="w-6 h-6" aria-hidden="true" />
                </div>
                <div className="space-y-1">
                  <div className="text-xs font-medium text-slate-500">
                    {String(selectedTriviaCategory.number).padStart(2, '0')}.{' '}
                    {selectedTriviaCategory.title}
                  </div>
                  <h3 className="text-xl font-display font-bold text-slate-900">
                    Round Complete
                  </h3>
                  <p className="text-sm text-slate-600 tabular-nums">
                    Final Score: {triviaScore} / {selectedTriviaCategory.questions.length}
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => handleSelectPreviewCategory(selectedTriviaCategory.id)}
                    className="min-h-[42px] inline-flex items-center gap-1.5 rounded-2xl bg-[#00a8b5] hover:bg-[#0095a1] px-5 py-2 text-xs font-semibold text-white shadow-[0_6px_16px_rgba(0,168,181,0.28)] transition-all"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    Play Again
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTriviaCategoryId(null);
                      setTriviaTimerRunning(false);
                    }}
                    className="min-h-[42px] inline-flex items-center gap-1.5 rounded-2xl border border-slate-200 bg-white hover:bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-700 transition-colors"
                  >
                    All Categories
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setTriviaCategoryId(null);
                      setTriviaTimerRunning(false);
                    }}
                    className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                    Categories
                  </button>

                  <div className="text-sm font-display font-bold text-slate-900 truncate">
                    {String(selectedTriviaCategory.number).padStart(2, '0')}.{' '}
                    {selectedTriviaCategory.title}
                  </div>

                  <span className="text-xs font-mono font-semibold text-slate-600 tabular-nums">
                    Score {triviaScore}
                  </span>
                </div>

                <div className="rounded-2xl border border-slate-200/80 bg-[#f8fafc] p-3.5 space-y-2">
                  <div className="flex items-center justify-between text-xs gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-slate-600 tabular-nums">
                        {activeTriviaQuestion
                          ? `Question ${triviaQuestionIndex + 1} of ${selectedTriviaCategory.questions.length}`
                          : 'Question 1 · 4 Choices · 15s Timer'}
                      </span>
                      {activeTriviaQuestion && (
                        <span
                          className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold ${getDifficultyBadgeClasses(
                            activeTriviaQuestion.difficulty
                          )}`}
                        >
                          {TRIVIA_DIFFICULTY_LABELS[activeTriviaQuestion.difficulty]}
                        </span>
                      )}
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 font-mono font-semibold tabular-nums ${
                        triviaTimeLeft <= 0
                          ? 'text-rose-600'
                          : triviaTimeLeft <= 5
                            ? 'text-amber-600'
                            : 'text-[#008b96]'
                      }`}
                    >
                      <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                      {triviaTimeLeft}s
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-200 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        triviaTimeLeft <= 0
                          ? 'bg-rose-500'
                          : triviaTimeLeft <= 5
                            ? 'bg-amber-500'
                            : 'bg-[#00a8b5]'
                      }`}
                      style={{
                        width: `${Math.max(
                          0,
                          Math.min(100, (triviaTimeLeft / TRIVIA_QUESTION_SECONDS) * 100)
                        )}%`,
                      }}
                    />
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-200/90 bg-[#f8fafc] p-6 text-center space-y-1.5">
                  {activeTriviaQuestion ? (
                    <p className="text-base font-display font-bold text-slate-900 leading-snug">
                      {activeTriviaQuestion.prompt}
                    </p>
                  ) : (
                    <>
                      <p className="text-base font-display font-bold text-slate-900">
                        Question prompt will appear here
                      </p>
                      <p className="text-xs text-slate-500 max-w-md mx-auto">
                        {selectedTriviaCategory.description}
                      </p>
                    </>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {TRIVIA_ANSWER_LABELS.map((letter, idx) => {
                    const answerLabel = activeTriviaQuestion
                      ? activeTriviaQuestion.answers[idx]
                      : `Answer Option ${letter}`;
                    const isRevealed = Boolean(
                      activeTriviaQuestion &&
                        (triviaSelectedOption !== null || triviaTimeLeft <= 0)
                    );
                    const isCorrectOption = Boolean(
                      activeTriviaQuestion && idx === activeTriviaQuestion.correctIndex
                    );
                    const isSelected = triviaSelectedOption === idx;

                    let cardClass =
                      'border-slate-200/90 bg-white hover:border-[#00a8b5]/50 text-slate-700';
                    let badgeClass = 'bg-slate-100 text-slate-700';

                    if (activeTriviaQuestion && isRevealed) {
                      if (isCorrectOption) {
                        cardClass = 'border-emerald-400 bg-emerald-50 text-emerald-950';
                        badgeClass = 'bg-emerald-600 text-white';
                      } else if (isSelected) {
                        cardClass = 'border-rose-400 bg-rose-50 text-rose-950';
                        badgeClass = 'bg-rose-600 text-white';
                      } else {
                        cardClass = 'border-slate-200/60 bg-slate-50 text-slate-400';
                      }
                    } else if (!activeTriviaQuestion && isSelected) {
                      cardClass = 'border-[#00a8b5] bg-[#ecfeff] text-slate-900';
                      badgeClass = 'bg-[#00a8b5] text-white';
                    }

                    return (
                      <button
                        key={letter}
                        type="button"
                        disabled={Boolean(activeTriviaQuestion && isRevealed)}
                        onClick={() => handlePreviewTriviaOption(idx)}
                        className={`min-h-[52px] rounded-2xl border px-4 py-3 flex items-center justify-between gap-3 text-left transition-all ${cardClass}`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span
                            className={`w-7 h-7 rounded-lg font-mono font-bold text-xs flex items-center justify-center shrink-0 ${badgeClass}`}
                          >
                            {letter}
                          </span>
                          <span className="text-xs font-semibold truncate">
                            {answerLabel}
                          </span>
                        </div>
                        {activeTriviaQuestion && isRevealed && isCorrectOption && (
                          <Check className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
                        )}
                        {activeTriviaQuestion &&
                          isRevealed &&
                          isSelected &&
                          !isCorrectOption && (
                            <X className="w-4 h-4 text-rose-600 shrink-0" aria-hidden="true" />
                          )}
                      </button>
                    );
                  })}
                </div>

                <div className="pt-1 flex flex-wrap items-center justify-between gap-3">
                  {activeTriviaQuestion ? (
                    <>
                      <span className="text-xs text-slate-500">
                        {triviaSelectedOption !== null
                          ? triviaSelectedOption === activeTriviaQuestion.correctIndex
                            ? 'Correct answer'
                            : 'Incorrect answer'
                          : triviaTimeLeft <= 0
                            ? 'Time expired'
                            : 'Select 1 of 4 answers'}
                      </span>

                      {(triviaSelectedOption !== null || triviaTimeLeft <= 0) && (
                        <button
                          type="button"
                          onClick={handlePreviewTriviaNext}
                          className="min-h-[42px] inline-flex items-center gap-1.5 rounded-2xl bg-[#00a8b5] hover:bg-[#0095a1] px-4 py-2 text-xs font-semibold text-white shadow-[0_6px_16px_rgba(0,168,181,0.28)] transition-all whitespace-nowrap"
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
                      <span className="text-xs text-slate-500">
                        No questions added yet · Layout ready
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setTableCategoryFilter(selectedTriviaCategory.id);
                            setActiveSection('trivia-table');
                          }}
                          className="min-h-[42px] inline-flex items-center gap-1.5 rounded-2xl border border-slate-200 bg-white hover:bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors whitespace-nowrap"
                        >
                          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                          Add Questions
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setTriviaTimeLeft(TRIVIA_QUESTION_SECONDS);
                            setTriviaTimerRunning((prev) => !prev);
                          }}
                          className="min-h-[42px] inline-flex items-center gap-1.5 rounded-2xl bg-[#00a8b5] hover:bg-[#0095a1] px-4 py-2 text-xs font-semibold text-white shadow-[0_6px_16px_rgba(0,168,181,0.28)] transition-all whitespace-nowrap"
                        >
                          <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                          {triviaTimerRunning ? 'Stop 15s Test' : 'Test 15s Timer'}
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      {/* ADD / EDIT TRIVIA QUESTION MODAL */}
      {questionModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="trivia-question-modal-title"
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="w-full max-w-xl rounded-[24px] border border-slate-200 bg-white p-5 sm:p-6 shadow-2xl max-h-[90vh] overflow-y-auto studio-scroll space-y-5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3
                  id="trivia-question-modal-title"
                  className="text-base font-display font-bold text-slate-900"
                >
                  {editingQuestionId ? 'Edit Trivia Question' : 'Add Trivia Question'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Saved questions sync immediately to the Trivia game on all connected devices.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setQuestionModalOpen(false)}
                aria-label="Close modal"
                className="p-2 rounded-xl text-slate-400 hover:text-slate-800 hover:bg-slate-100 transition-colors"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {formError && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
                {formError}
              </div>
            )}

            <form onSubmit={(e) => void handleSaveQuestion(e)} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Category
                  </label>
                  <select
                    value={formState.categoryId}
                    onChange={(e) =>
                      setFormState((prev) => ({
                        ...prev,
                        categoryId: e.target.value as TriviaCategoryId,
                      }))
                    }
                    className="w-full rounded-xl border border-slate-200 bg-[#f8fafc] px-3 py-2.5 text-xs text-slate-900 focus:border-[#00a8b5] focus:bg-white focus:outline-none"
                  >
                    {TRIVIA_CATEGORIES.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.title}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Difficulty
                  </label>
                  <select
                    value={formState.difficulty}
                    onChange={(e) =>
                      setFormState((prev) => ({
                        ...prev,
                        difficulty: e.target.value as TriviaDifficulty,
                      }))
                    }
                    className="w-full rounded-xl border border-slate-200 bg-[#f8fafc] px-3 py-2.5 text-xs text-slate-900 focus:border-[#00a8b5] focus:bg-white focus:outline-none"
                  >
                    <option value="easy">Easy</option>
                    <option value="medium">Medium</option>
                    <option value="hard">Hard</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Question
                </label>
                <textarea
                  rows={2}
                  maxLength={400}
                  value={formState.question}
                  onChange={(e) =>
                    setFormState((prev) => ({ ...prev, question: e.target.value }))
                  }
                  placeholder="Enter the trivia question..."
                  className="w-full rounded-xl border border-slate-200 bg-[#f8fafc] px-3 py-2.5 text-xs text-slate-900 focus:border-[#00a8b5] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Answer A
                  </label>
                  <input
                    type="text"
                    maxLength={200}
                    value={formState.answerA}
                    onChange={(e) =>
                      setFormState((prev) => ({ ...prev, answerA: e.target.value }))
                    }
                    placeholder="Option A"
                    className="w-full rounded-xl border border-slate-200 bg-[#f8fafc] px-3 py-2.5 text-xs text-slate-900 focus:border-[#00a8b5] focus:bg-white focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Answer B
                  </label>
                  <input
                    type="text"
                    maxLength={200}
                    value={formState.answerB}
                    onChange={(e) =>
                      setFormState((prev) => ({ ...prev, answerB: e.target.value }))
                    }
                    placeholder="Option B"
                    className="w-full rounded-xl border border-slate-200 bg-[#f8fafc] px-3 py-2.5 text-xs text-slate-900 focus:border-[#00a8b5] focus:bg-white focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Answer C
                  </label>
                  <input
                    type="text"
                    maxLength={200}
                    value={formState.answerC}
                    onChange={(e) =>
                      setFormState((prev) => ({ ...prev, answerC: e.target.value }))
                    }
                    placeholder="Option C"
                    className="w-full rounded-xl border border-slate-200 bg-[#f8fafc] px-3 py-2.5 text-xs text-slate-900 focus:border-[#00a8b5] focus:bg-white focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Answer D
                  </label>
                  <input
                    type="text"
                    maxLength={200}
                    value={formState.answerD}
                    onChange={(e) =>
                      setFormState((prev) => ({ ...prev, answerD: e.target.value }))
                    }
                    placeholder="Option D"
                    className="w-full rounded-xl border border-slate-200 bg-[#f8fafc] px-3 py-2.5 text-xs text-slate-900 focus:border-[#00a8b5] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Correct Answer
                  </label>
                  <div className="grid grid-cols-4 gap-1.5">
                    {TRIVIA_ANSWER_LABELS.map((letter) => (
                      <button
                        key={letter}
                        type="button"
                        onClick={() =>
                          setFormState((prev) => ({ ...prev, correctAnswer: letter }))
                        }
                        className={`rounded-xl border py-2 text-xs font-mono font-bold transition-colors ${
                          formState.correctAnswer === letter
                            ? 'border-[#00a8b5] bg-[#ecfeff] text-[#008b96]'
                            : 'border-slate-200 bg-[#f8fafc] text-slate-600 hover:bg-white'
                        }`}
                      >
                        {letter}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Question Order (#)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={10000}
                    value={formState.sortOrder ?? 1}
                    onChange={(e) =>
                      setFormState((prev) => ({
                        ...prev,
                        sortOrder: Number(e.target.value) || 1,
                      }))
                    }
                    className="w-full rounded-xl border border-slate-200 bg-[#f8fafc] px-3 py-2 text-xs font-mono tabular-nums text-slate-900 focus:border-[#00a8b5] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              <div className="pt-2 border-t border-slate-100 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setQuestionModalOpen(false)}
                  className="min-h-[42px] rounded-2xl border border-slate-200 bg-white hover:bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-600 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingQuestion}
                  className="min-h-[42px] rounded-2xl bg-[#00a8b5] hover:bg-[#0095a1] px-5 py-2 text-xs font-semibold text-white shadow-[0_6px_16px_rgba(0,168,181,0.28)] transition-all disabled:opacity-60"
                >
                  {savingQuestion
                    ? 'Saving...'
                    : editingQuestionId
                      ? 'Save Changes'
                      : 'Add Question'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
