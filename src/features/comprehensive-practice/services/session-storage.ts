import type {
  ComprehensivePracticeSessionData,
  DeduplicatedTargetWord,
  PersonalTestFlashcardItem,
} from "../types";
import { distributeWordsIntoSets } from "./exercise-engine";

const SESSION_KEY_PREFIX = "ivocab_comprehensive_session_v1:";
const LATEST_BY_SET_PREFIX = "ivocab_comprehensive_latest_set_v1:";

export function getComprehensiveSessionStorageKey(sessionId: string): string {
  return `${SESSION_KEY_PREFIX}${sessionId}`;
}

export function getLatestSetSessionStorageKey(setId: string): string {
  return `${LATEST_BY_SET_PREFIX}${setId}`;
}

/**
 * Builds flashcard snapshots directly from verified DB vocabulary records
 * without waiting for AI generation.
 */
export function buildFlashcardSnapshotsFromWords(
  deduplicatedWords: DeduplicatedTargetWord[]
): PersonalTestFlashcardItem[] {
  return deduplicatedWords.map((w, idx) => ({
    id: w.sourceVocabularyIds[0] ?? `cp-card-${idx}-${w.normalizedWord}`,
    word: w.word,
    normalizedWord: w.normalizedWord,
    ipa: w.ipa,
    partOfSpeech: w.partOfSpeech,
    meaning: w.meaning,
    alternativeMeanings: w.alternativeMeanings,
    example: w.example,
    exampleTranslation: w.exampleTranslation,
    synonyms: w.synonyms,
    note: w.note,
    difficulty: w.difficulty,
    audioUrl: null,
    sourceVocabularyIds: w.sourceVocabularyIds,
    sourceSetIds: w.sourceSetIds,
    sourceSetTitles: w.sourceSetTitles,
  }));
}

export function createInitialComprehensiveSession(params: {
  sessionId: string;
  sourceSetId: string;
  sourceSetTitle: string;
  sourceSetIds: string[];
  selectedVocabularyIds: string[];
  testTitle: string;
  deduplicatedWords: DeduplicatedTargetWord[];
}): ComprehensivePracticeSessionData {
  const flashcards = buildFlashcardSnapshotsFromWords(params.deduplicatedWords);
  const buckets = distributeWordsIntoSets(params.deduplicatedWords).map((bucket) =>
    bucket.map((w) => w.word)
  );

  return {
    sessionId: params.sessionId,
    sourceSetId: params.sourceSetId,
    sourceSetTitle: params.sourceSetTitle,
    sourceSetIds: params.sourceSetIds,
    selectedVocabularyIds: params.selectedVocabularyIds,
    testTitle: params.testTitle,
    flashcards,
    setWordBuckets: buckets.length > 0 ? buckets : [flashcards.map((c) => c.word)],
    testContent: null,
    testId: null,
    attemptId: null,
    generationStatus: "idle",
    generationError: null,
    stage: "flashcards",
    mode: "practice",
    currentSetIndex: 0,
    currentExerciseIndex: 0,
    flashcardBySet: {},
    assessments: {},
    reviewedIds: [],
    answers: {},
    checkedMap: {},
    grading: null,
    startedAt: new Date().toISOString(),
    completedAt: null,
  };
}

export function saveComprehensiveSession(
  session: ComprehensivePracticeSessionData
): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(
      getComprehensiveSessionStorageKey(session.sessionId),
      JSON.stringify(session)
    );
    window.sessionStorage.setItem(
      getLatestSetSessionStorageKey(session.sourceSetId),
      session.sessionId
    );
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function loadComprehensiveSession(
  sessionId: string
): ComprehensivePracticeSessionData | null {
  if (typeof window === "undefined" || !sessionId) return null;
  try {
    const raw = window.sessionStorage.getItem(
      getComprehensiveSessionStorageKey(sessionId)
    );
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ComprehensivePracticeSessionData;
    if (!parsed || typeof parsed !== "object" || !parsed.sessionId) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function loadLatestComprehensiveSessionForSet(
  setId: string
): ComprehensivePracticeSessionData | null {
  if (typeof window === "undefined" || !setId) return null;
  try {
    const sessionId = window.sessionStorage.getItem(
      getLatestSetSessionStorageKey(setId)
    );
    if (!sessionId) return null;
    return loadComprehensiveSession(sessionId);
  } catch {
    return null;
  }
}

export function clearComprehensiveSession(
  sessionId: string,
  sourceSetId?: string
): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(getComprehensiveSessionStorageKey(sessionId));
    if (sourceSetId) {
      const latest = window.sessionStorage.getItem(
        getLatestSetSessionStorageKey(sourceSetId)
      );
      if (latest === sessionId) {
        window.sessionStorage.removeItem(getLatestSetSessionStorageKey(sourceSetId));
      }
    }
  } catch {
    // Ignore storage errors
  }
}
