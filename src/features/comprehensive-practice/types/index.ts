export type {
  ExerciseType,
  MatchingItem,
  MatchingExercise,
  SentenceCompletionItem,
  SentenceCompletionExercise,
  SynonymsMatchingItem,
  SynonymsMatchingExercise,
  ClozeTestAnswer,
  ClozeTestExercise,
  VocabeeExercise,
  VocabeeTestSet,
  VocabeeTest,
  ValidationErrorItem,
  ValidationSuccessResult,
  ValidationFailureResult,
  ValidationResult,
  TestMode,
  AttemptStatus,
  GradedQuestionResult,
  SetPerformanceSummary,
  ExercisePerformanceSummary,
  OverallGradingResult,
  PersonalTestRecord,
  PersonalTestAttemptRecord,
  FlashcardAssessmentStatus,
  PersonalTestStage,
  PersonalTestFlashcardItem,
  PersonalTestLearnWordPromotion,
} from "@/types/vocabee-test";

export type {
  SelectableVocabSet,
  SelectableVocabularyWord,
  DeduplicatedTargetWord,
} from "@/lib/personal-test/vocabulary-selection";

export type {
  FlashcardDeckFilter,
  PerSetFlashcardState,
} from "@/lib/personal-test/flashcard-session";

export type ComprehensivePracticeStage =
  | "flashcards"
  | "exercise"
  | "results";

export type GenerationStatus = "idle" | "generating" | "ready" | "error";

export interface ComprehensivePracticeSessionData {
  sessionId: string;
  sourceSetId: string;
  sourceSetTitle: string;
  sourceSetIds: string[];
  selectedVocabularyIds: string[];
  testTitle: string;
  flashcards: import("@/types/vocabee-test").PersonalTestFlashcardItem[];
  setWordBuckets: string[][];
  testContent: import("@/types/vocabee-test").VocabeeTest | null;
  testId: string | null;
  attemptId: string | null;
  generationStatus: GenerationStatus;
  generationError: string | null;
  stage: ComprehensivePracticeStage;
  mode: import("@/types/vocabee-test").TestMode;
  currentSetIndex: number;
  currentExerciseIndex: number;
  flashcardBySet: Record<
    number,
    import("@/lib/personal-test/flashcard-session").PerSetFlashcardState
  >;
  assessments: Record<
    string,
    import("@/types/vocabee-test").FlashcardAssessmentStatus
  >;
  reviewedIds: string[];
  answers: Record<string, string>;
  checkedMap: Record<string, boolean>;
  grading: import("@/types/vocabee-test").OverallGradingResult | null;
  startedAt: string;
  completedAt: string | null;
}
