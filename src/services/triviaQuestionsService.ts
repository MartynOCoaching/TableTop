import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  INITIAL_TRIVIA_QUESTIONS,
  TRIVIA_SEED_VERSION,
} from '../data/triviaCatalog';
import { db } from '../firebase';
import {
  TriviaCategoryId,
  TriviaCorrectLetter,
  TriviaDifficulty,
  TriviaQuestionRecord,
} from '../types';
import { handleFirestoreError, OperationType } from '../utils/firestoreErrors';
import { sanitizeFirestoreId } from './clientTablesService';

const TRIVIA_QUESTIONS_STORAGE_KEY = 'tabletop_studio_trivia_questions_v1';
const TRIVIA_SEED_VERSION_STORAGE_KEY = 'tabletop_studio_trivia_seed_version_v1';
export const TRIVIA_QUESTIONS_UPDATED_EVENT = 'tabletop:trivia-questions-updated';

const VALID_CATEGORIES: ReadonlySet<TriviaCategoryId> = new Set([
  'general-knowledge',
  'movies-entertainment',
  'sports-recreation',
  'music-pop-culture',
  'food-drink',
]);

const VALID_CORRECT_LETTERS: ReadonlySet<TriviaCorrectLetter> = new Set([
  'A',
  'B',
  'C',
  'D',
]);

const VALID_DIFFICULTIES: ReadonlySet<TriviaDifficulty> = new Set([
  'easy',
  'medium',
  'hard',
]);

export interface TriviaQuestionInput {
  categoryId: TriviaCategoryId;
  question: string;
  answerA: string;
  answerB: string;
  answerC: string;
  answerD: string;
  correctAnswer: TriviaCorrectLetter;
  difficulty: TriviaDifficulty;
  sortOrder?: number;
}

export function normalizeTriviaQuestionRecord(
  raw: Partial<TriviaQuestionRecord> | null | undefined,
  fallbackIndex = 0
): TriviaQuestionRecord | null {
  if (!raw || typeof raw !== 'object') return null;

  const question = String(raw.question ?? '').trim().slice(0, 400);
  const answerA = String(raw.answerA ?? '').trim().slice(0, 200);
  const answerB = String(raw.answerB ?? '').trim().slice(0, 200);
  const answerC = String(raw.answerC ?? '').trim().slice(0, 200);
  const answerD = String(raw.answerD ?? '').trim().slice(0, 200);

  if (!question || !answerA || !answerB || !answerC || !answerD) {
    return null;
  }

  const categoryId: TriviaCategoryId = VALID_CATEGORIES.has(
    raw.categoryId as TriviaCategoryId
  )
    ? (raw.categoryId as TriviaCategoryId)
    : 'general-knowledge';

  const correctAnswer: TriviaCorrectLetter = VALID_CORRECT_LETTERS.has(
    raw.correctAnswer as TriviaCorrectLetter
  )
    ? (raw.correctAnswer as TriviaCorrectLetter)
    : 'A';

  const difficulty: TriviaDifficulty = VALID_DIFFICULTIES.has(
    raw.difficulty as TriviaDifficulty
  )
    ? (raw.difficulty as TriviaDifficulty)
    : 'medium';

  const rawSort = Number(raw.sortOrder);
  const sortOrder = Number.isFinite(rawSort)
    ? Math.max(0, Math.min(10000, Math.round(rawSort)))
    : Math.max(0, Math.min(10000, fallbackIndex + 1));

  const id = sanitizeFirestoreId(String(raw.id || `tq_${fallbackIndex + 1}`), 'tq');

  return {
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
    ...(typeof raw.createdByUid === 'string' && raw.createdByUid
      ? { createdByUid: sanitizeFirestoreId(raw.createdByUid, 'user') }
      : {}),
  };
}

export function normalizeTriviaQuestionsList(input: unknown): TriviaQuestionRecord[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const normalized: TriviaQuestionRecord[] = [];

  input.forEach((item, index) => {
    const clean = normalizeTriviaQuestionRecord(
      item as Partial<TriviaQuestionRecord>,
      index
    );
    if (!clean || seen.has(clean.id)) return;
    seen.add(clean.id);
    normalized.push(clean);
  });

  normalized.sort((a, b) => {
    const diff = (a.sortOrder ?? 0) - (b.sortOrder ?? 0);
    if (diff !== 0) return diff;
    return a.id.localeCompare(b.id);
  });

  return normalized.slice(0, 500);
}

export function serializeTriviaQuestionsForSnapshot(
  questions: TriviaQuestionRecord[]
): Array<
  Pick<
    TriviaQuestionRecord,
    | 'id'
    | 'categoryId'
    | 'question'
    | 'answerA'
    | 'answerB'
    | 'answerC'
    | 'answerD'
    | 'correctAnswer'
    | 'difficulty'
    | 'sortOrder'
  >
> {
  return normalizeTriviaQuestionsList(questions).map((q) => ({
    id: q.id,
    categoryId: q.categoryId,
    question: q.question,
    answerA: q.answerA,
    answerB: q.answerB,
    answerC: q.answerC,
    answerD: q.answerD,
    correctAnswer: q.correctAnswer,
    difficulty: q.difficulty,
    sortOrder: q.sortOrder,
  }));
}

export function loadCachedTriviaQuestions(): TriviaQuestionRecord[] {
  try {
    const raw = localStorage.getItem(TRIVIA_QUESTIONS_STORAGE_KEY);
    const storedSeedVersion = Number(
      localStorage.getItem(TRIVIA_SEED_VERSION_STORAGE_KEY) || '1'
    );
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        const existing = normalizeTriviaQuestionsList(parsed);
        if (storedSeedVersion < TRIVIA_SEED_VERSION) {
          const existingIds = new Set(existing.map((q) => q.id));
          const additions = INITIAL_TRIVIA_QUESTIONS.filter(
            (q) => !existingIds.has(q.id)
          );
          const merged = normalizeTriviaQuestionsList([...existing, ...additions]);
          localStorage.setItem(TRIVIA_QUESTIONS_STORAGE_KEY, JSON.stringify(merged));
          localStorage.setItem(
            TRIVIA_SEED_VERSION_STORAGE_KEY,
            String(TRIVIA_SEED_VERSION)
          );
          return merged;
        }
        return existing;
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return structuredClone(INITIAL_TRIVIA_QUESTIONS);
}

export function saveCachedTriviaQuestions(questions: TriviaQuestionRecord[]): void {
  const normalized = normalizeTriviaQuestionsList(questions);
  try {
    localStorage.setItem(TRIVIA_QUESTIONS_STORAGE_KEY, JSON.stringify(normalized));
    localStorage.setItem(
      TRIVIA_SEED_VERSION_STORAGE_KEY,
      String(TRIVIA_SEED_VERSION)
    );
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent<TriviaQuestionRecord[]>(TRIVIA_QUESTIONS_UPDATED_EVENT, {
          detail: normalized,
        })
      );
    }
  } catch {
    // Ignore storage quota errors
  }
}

export async function fetchServerTriviaQuestions(): Promise<TriviaQuestionRecord[] | null> {
  try {
    const res = await fetch('/api/trivia-questions', { cache: 'no-store' });
    if (!res.ok) return null;
    const data = (await res.json()) as { questions?: unknown };
    if (!Array.isArray(data.questions)) return null;
    const normalized = normalizeTriviaQuestionsList(data.questions);
    saveCachedTriviaQuestions(normalized);
    return normalized;
  } catch {
    return null;
  }
}

export async function syncTriviaQuestionsToServer(
  questions: TriviaQuestionRecord[]
): Promise<void> {
  const serialized = serializeTriviaQuestionsForSnapshot(questions);
  try {
    await fetch('/api/trivia-questions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ questions: serialized }),
    });
  } catch {
    // Non-blocking sync; Firestore & local cache remain available
  }
}

function buildSanitizedQuestionPayload(
  input: TriviaQuestionInput,
  fallbackSortOrder = 1
): Omit<TriviaQuestionRecord, 'id' | 'createdByUid' | 'createdAt' | 'updatedAt'> {
  const categoryId: TriviaCategoryId = VALID_CATEGORIES.has(input.categoryId)
    ? input.categoryId
    : 'general-knowledge';
  const correctAnswer: TriviaCorrectLetter = VALID_CORRECT_LETTERS.has(input.correctAnswer)
    ? input.correctAnswer
    : 'A';
  const difficulty: TriviaDifficulty = VALID_DIFFICULTIES.has(input.difficulty)
    ? input.difficulty
    : 'medium';

  const question = (input.question ?? '').trim().slice(0, 400);
  const answerA = (input.answerA ?? '').trim().slice(0, 200);
  const answerB = (input.answerB ?? '').trim().slice(0, 200);
  const answerC = (input.answerC ?? '').trim().slice(0, 200);
  const answerD = (input.answerD ?? '').trim().slice(0, 200);

  if (!question || !answerA || !answerB || !answerC || !answerD) {
    throw new Error('Question text and all four answers (A–D) are required.');
  }

  const rawSort = Number(input.sortOrder ?? fallbackSortOrder);
  const sortOrder = Number.isFinite(rawSort)
    ? Math.max(0, Math.min(10000, Math.round(rawSort)))
    : Math.max(0, Math.min(10000, fallbackSortOrder));

  return {
    categoryId,
    question,
    answerA,
    answerB,
    answerC,
    answerD,
    correctAnswer,
    difficulty,
    sortOrder,
  };
}

export function subscribeAdminTriviaQuestions(
  uid: string,
  isBootstrapAdmin: boolean,
  onData: (questions: TriviaQuestionRecord[]) => void,
  onError: (err: Error) => void
): () => void {
  const colRef = collection(db, 'triviaQuestions');
  const q = isBootstrapAdmin
    ? query(colRef)
    : query(colRef, where('createdByUid', '==', uid));

  return onSnapshot(
    q,
    (snapshot) => {
      const rows = normalizeTriviaQuestionsList(
        snapshot.docs.map((d) => ({
          ...(d.data() as Partial<TriviaQuestionRecord>),
          id: (d.data() as Partial<TriviaQuestionRecord>)?.id || d.id,
        }))
      );
      onData(rows);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'triviaQuestions');
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function createTriviaQuestion(
  uid: string,
  input: TriviaQuestionInput,
  customId?: string
): Promise<string> {
  const questionId = sanitizeFirestoreId(
    customId || `tq_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    'tq'
  );
  const payload = buildSanitizedQuestionPayload(input, 1);
  const path = `triviaQuestions/${questionId}`;

  try {
    await setDoc(doc(db, 'triviaQuestions', questionId), {
      id: questionId,
      ...payload,
      createdByUid: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return questionId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateTriviaQuestion(
  questionId: string,
  input: TriviaQuestionInput
): Promise<void> {
  const cleanId = sanitizeFirestoreId(questionId, 'tq');
  const payload = buildSanitizedQuestionPayload(input, 1);
  const path = `triviaQuestions/${cleanId}`;

  try {
    await updateDoc(doc(db, 'triviaQuestions', cleanId), {
      ...payload,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteTriviaQuestion(questionId: string): Promise<void> {
  const cleanId = sanitizeFirestoreId(questionId, 'tq');
  const path = `triviaQuestions/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'triviaQuestions', cleanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function seedInitialTriviaQuestions(
  uid: string,
  existingIds: ReadonlySet<string> = new Set()
): Promise<void> {
  if (!uid) return;
  const toInsert = INITIAL_TRIVIA_QUESTIONS.filter((q) => !existingIds.has(q.id));
  if (toInsert.length === 0) return;

  try {
    const batch = writeBatch(db);
    toInsert.forEach((item) => {
      const ref = doc(db, 'triviaQuestions', item.id);
      batch.set(ref, {
        id: item.id,
        categoryId: item.categoryId,
        question: item.question,
        answerA: item.answerA,
        answerB: item.answerB,
        answerC: item.answerC,
        answerD: item.answerD,
        correctAnswer: item.correctAnswer,
        difficulty: item.difficulty,
        sortOrder: item.sortOrder,
        createdByUid: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'triviaQuestions');
  }
}

export async function syncKioskTriviaQuestionsSnapshot(
  uid: string,
  questions: TriviaQuestionRecord[]
): Promise<void> {
  if (!uid) return;
  const serialized = serializeTriviaQuestionsForSnapshot(questions).slice(0, 500);
  const ref = doc(db, 'kioskTriviaQuestions', 'active');

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        id: 'active',
        questions: serialized,
        updatedByUid: uid,
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        questions: serialized,
        updatedByUid: uid,
        updatedAt: serverTimestamp(),
      });
    }
  } catch {
    // Non-blocking snapshot sync; server SSE & local cache remain active
  }
}

export function subscribeKioskTriviaQuestionsSnapshot(
  onData: (questions: TriviaQuestionRecord[]) => void,
  onError?: (err: Error) => void
): () => void {
  return onSnapshot(
    doc(db, 'kioskTriviaQuestions', 'active'),
    (snap) => {
      if (!snap.exists()) return;
      const data = snap.data() as { questions?: unknown };
      if (Array.isArray(data?.questions)) {
        const normalized = normalizeTriviaQuestionsList(data.questions);
        saveCachedTriviaQuestions(normalized);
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
