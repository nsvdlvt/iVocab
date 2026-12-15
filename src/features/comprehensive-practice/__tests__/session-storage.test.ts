import { describe, expect, it } from "vitest";
import {
  buildFlashcardSnapshotsFromWords,
  createInitialComprehensiveSession,
} from "../services/session-storage";
import { deduplicateSelectedVocabulary } from "../services/exercise-engine";
import type { SelectableVocabularyWord } from "../types";

const sampleWords: SelectableVocabularyWord[] = [
  {
    id: "w-1",
    set_id: "set-1",
    set_title: "Business English",
    set_color: "blue",
    word: "resilient",
    ipa: "/rɪˈzɪl.jənt/",
    part_of_speech: "adjective",
    meaning: "kiên cường, mau phục hồi",
    example: "She is resilient in tough times.",
    example_translation: "Cô ấy kiên cường trong thời điểm khó khăn.",
    synonyms: ["strong", "adaptable"],
    note: null,
    difficulty: "B2",
    created_at: "2026-01-01T00:00:00Z",
    is_starred: false,
    srsLevel: 1,
  },
  {
    id: "w-2",
    set_id: "set-1",
    set_title: "Business English",
    set_color: "blue",
    word: "allocate",
    ipa: "/ˈæl.ə.keɪt/",
    part_of_speech: "verb",
    meaning: "phân bổ",
    example: "We allocate funds for research.",
    example_translation: null,
    synonyms: ["assign"],
    note: null,
    difficulty: "B2",
    created_at: "2026-01-02T00:00:00Z",
    is_starred: true,
    srsLevel: 0,
  },
];

describe("Comprehensive Practice session-storage", () => {
  it("builds flashcard snapshots directly from verified DB words without AI", () => {
    const deduped = deduplicateSelectedVocabulary(sampleWords);
    const cards = buildFlashcardSnapshotsFromWords(deduped);

    expect(cards).toHaveLength(2);
    expect(cards[0]).toMatchObject({
      id: "w-1",
      word: "resilient",
      ipa: "/rɪˈzɪl.jənt/",
      partOfSpeech: "adjective",
      meaning: "kiên cường, mau phục hồi",
      synonyms: ["strong", "adaptable"],
      difficulty: "B2",
    });
    expect(cards[1]?.word).toBe("allocate");
  });

  it("creates an initial session starting at flashcards with idle generation", () => {
    const deduped = deduplicateSelectedVocabulary(sampleWords);
    const session = createInitialComprehensiveSession({
      sessionId: "sess-123",
      sourceSetId: "set-1",
      sourceSetTitle: "Business English",
      sourceSetIds: ["set-1"],
      selectedVocabularyIds: ["w-1", "w-2"],
      testTitle: "Kiểm tra: Business English (2 từ)",
      deduplicatedWords: deduped,
    });

    expect(session.sessionId).toBe("sess-123");
    expect(session.sourceSetId).toBe("set-1");
    expect(session.stage).toBe("flashcards");
    expect(session.generationStatus).toBe("idle");
    expect(session.testContent).toBeNull();
    expect(session.flashcards).toHaveLength(2);
    expect(session.setWordBuckets).toEqual([["resilient", "allocate"]]);
    expect(session.answers).toEqual({});
    expect(session.grading).toBeNull();
  });
});
