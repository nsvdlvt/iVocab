export {
  generatePersonalTestWithAI,
  extractJsonObjectFromText,
  normalizeClozePassagePlaceholders,
  type AiTextCompleter,
} from "@/lib/personal-test/ai-generator";

export {
  parseClozePassage,
  extractClozeBlankIds,
} from "@/lib/personal-test/vocabee-test-parser";

export {
  validateVocabeeTestJson,
  validateGeneratedSetSemantics,
  resolveAnswerToTargetWord,
  definitionContainsTargetWord,
  normalizeTargetToken,
} from "@/lib/personal-test/vocabee-test-validator";

export {
  gradeVocabeeTest,
  checkSingleAnswer,
  getQuestionKey,
  normalizeAnswer,
} from "@/lib/personal-test/vocabee-test-grader";

export {
  MIN_WORDS_FOR_PERSONAL_TEST,
  MAX_WORDS_FOR_PERSONAL_TEST,
  normalizeWordKey,
  formatDifficultyLabel,
  deduplicateSelectedVocabulary,
  distributeWordsIntoSets,
  getPlannedSetSizes,
  suggestTestTitle,
  selectPriorityWordIdsToCap,
} from "@/lib/personal-test/vocabulary-selection";

export {
  createDefaultPerSetFlashcardState,
  getFlashcardsForSet,
  isExerciseFullyAnswered,
  resolveFlashcardsForTestContent,
  getFlashcardAssessmentSummary,
} from "@/lib/personal-test/flashcard-session";

export {
  computeAssignMatchUpdates,
  getAvailableMatchingTargets,
} from "@/lib/personal-test/matching-state";
