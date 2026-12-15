"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  ComprehensivePracticeSessionData,
  FlashcardAssessmentStatus,
  PerSetFlashcardState,
  PersonalTestFlashcardItem,
  TestMode,
  VocabeeTest,
} from "../types";
import {
  createDefaultPerSetFlashcardState,
  getFlashcardsForSet,
  getQuestionKey,
  gradeVocabeeTest,
  isExerciseFullyAnswered,
} from "../services/exercise-engine";
import {
  loadComprehensiveSession,
  loadLatestComprehensiveSessionForSet,
  saveComprehensiveSession,
} from "../services/session-storage";

function shuffleFlashcardIds(cards: PersonalTestFlashcardItem[]): string[] {
  const ids = cards.map((c) => c.id);
  for (let i = ids.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [ids[i], ids[j]] = [ids[j]!, ids[i]!];
  }
  return ids;
}

export function useComprehensivePracticeSession(
  setId: string,
  requestedSessionId?: string | null
) {
  const [session, setSession] = useState<ComprehensivePracticeSessionData | null>(null);
  const [isHydrated, setIsHydrated] = useState(false);

  const abortControllerRef = useRef<AbortController | null>(null);
  const activeRequestIdRef = useRef<number>(0);
  const isGeneratingRef = useRef<boolean>(false);

  // Hydrate session from sessionStorage
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const loaded = requestedSessionId
        ? loadComprehensiveSession(requestedSessionId)
        : loadLatestComprehensiveSessionForSet(setId);

      if (loaded && loaded.sourceSetId === setId) {
        // If page was reloaded mid-generation, reset "generating" to "idle" so it can resume cleanly
        const normalized: ComprehensivePracticeSessionData =
          loaded.generationStatus === "generating" && !loaded.testContent
            ? { ...loaded, generationStatus: "idle", generationError: null }
            : loaded;
        setSession(normalized);
      } else {
        setSession(null);
      }
      setIsHydrated(true);
    }, 0);

    return () => window.clearTimeout(timer);
  }, [setId, requestedSessionId]);

  // Persist session to sessionStorage on change
  useEffect(() => {
    if (!isHydrated || !session) return;
    saveComprehensiveSession(session);
  }, [isHydrated, session]);

  // Background AI exercise generation
  const triggerGeneration = useCallback(
    async (targetSession: ComprehensivePracticeSessionData) => {
      if (isGeneratingRef.current) return;
      if (targetSession.testContent && targetSession.generationStatus === "ready") return;

      isGeneratingRef.current = true;
      const requestId = activeRequestIdRef.current + 1;
      activeRequestIdRef.current = requestId;

      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      setSession((prev) =>
        prev && prev.sessionId === targetSession.sessionId
          ? { ...prev, generationStatus: "generating", generationError: null }
          : prev
      );

      try {
        const res = await fetch("/api/comprehensive-practice/generate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            title: targetSession.testTitle,
            vocabularyIds: targetSession.selectedVocabularyIds,
          }),
        });

        const data = await res.json().catch(() => null);
        if (controller.signal.aborted || activeRequestIdRef.current !== requestId) {
          return;
        }

        if (!res.ok || !data?.success || !data?.test) {
          throw new Error(
            data?.error ||
              "Không thể tạo bài tập AI lúc này. Bạn vẫn có thể ôn Flashcards và thử lại."
          );
        }

        const generatedTest = data.test as VocabeeTest;
        setSession((prev) =>
          prev && prev.sessionId === targetSession.sessionId
            ? {
                ...prev,
                testContent: generatedTest,
                testId: (data.testId as string | null) ?? null,
                attemptId: (data.attemptId as string | null) ?? null,
                generationStatus: "ready",
                generationError: null,
              }
            : prev
        );
      } catch (err) {
        if (
          controller.signal.aborted ||
          (err instanceof DOMException && err.name === "AbortError") ||
          activeRequestIdRef.current !== requestId
        ) {
          return;
        }

        const message =
          err instanceof Error
            ? err.message
            : "Đã xảy ra lỗi khi tạo bài tập AI. Vui lòng thử lại.";

        setSession((prev) =>
          prev && prev.sessionId === targetSession.sessionId
            ? {
                ...prev,
                generationStatus: "error",
                generationError: message,
              }
            : prev
        );
      } finally {
        if (activeRequestIdRef.current === requestId) {
          isGeneratingRef.current = false;
        }
      }
    },
    []
  );

  // Kick off generation automatically once hydrated if needed
  useEffect(() => {
    if (!isHydrated || !session) return;
    if (session.generationStatus === "idle" && !session.testContent) {
      void triggerGeneration(session);
    }
  }, [isHydrated, session, triggerGeneration]);

  // Abort in-flight generation on unmount
  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      isGeneratingRef.current = false;
    };
  }, []);

  const retryGeneration = useCallback(() => {
    if (!session || isGeneratingRef.current) return;
    void triggerGeneration({
      ...session,
      generationStatus: "idle",
      generationError: null,
    });
  }, [session, triggerGeneration]);

  const setMode = useCallback((mode: TestMode) => {
    setSession((prev) => (prev ? { ...prev, mode } : prev));
  }, []);

  const updateCurrentSetFlashcardState = useCallback(
    (updater: (prevState: PerSetFlashcardState) => PerSetFlashcardState) => {
      setSession((prev) => {
        if (!prev) return prev;
        const setIdx = prev.currentSetIndex;
        const existing =
          prev.flashcardBySet[setIdx] ?? createDefaultPerSetFlashcardState();
        return {
          ...prev,
          flashcardBySet: {
            ...prev.flashcardBySet,
            [setIdx]: updater(existing),
          },
        };
      });
    },
    []
  );

  const markCardReviewed = useCallback((cardId: string | undefined) => {
    if (!cardId) return;
    setSession((prev) => {
      if (!prev || prev.reviewedIds.includes(cardId)) return prev;
      return { ...prev, reviewedIds: [...prev.reviewedIds, cardId] };
    });
  }, []);

  const setFlashcardIndex = useCallback(
    (nextIndex: number, currentCardId?: string) => {
      markCardReviewed(currentCardId);
      updateCurrentSetFlashcardState((prev) => ({ ...prev, index: nextIndex }));
    },
    [markCardReviewed, updateCurrentSetFlashcardState]
  );

  const setFlashcardFlipped = useCallback(
    (nextFlipped: boolean, currentCardId?: string) => {
      updateCurrentSetFlashcardState((prev) => ({ ...prev, flipped: nextFlipped }));
      if (nextFlipped) markCardReviewed(currentCardId);
    },
    [markCardReviewed, updateCurrentSetFlashcardState]
  );

  const setFlashcardFilter = useCallback(
    (nextFilter: PerSetFlashcardState["filter"]) => {
      updateCurrentSetFlashcardState((prev) => ({ ...prev, filter: nextFilter }));
    },
    [updateCurrentSetFlashcardState]
  );

  const setFlashcardShowCompletion = useCallback(
    (show: boolean, currentCardId?: string) => {
      if (show) markCardReviewed(currentCardId);
      updateCurrentSetFlashcardState((prev) => ({ ...prev, showCompletion: show }));
    },
    [markCardReviewed, updateCurrentSetFlashcardState]
  );

  const toggleFlashcardShuffle = useCallback(
    (cardsInSet: PersonalTestFlashcardItem[]) => {
      updateCurrentSetFlashcardState((prev) => ({
        ...prev,
        shuffledIds: prev.shuffledIds ? null : shuffleFlashcardIds(cardsInSet),
        index: 0,
        flipped: false,
      }));
    },
    [updateCurrentSetFlashcardState]
  );

  const assessFlashcard = useCallback(
    (cardId: string, status: FlashcardAssessmentStatus | null) => {
      markCardReviewed(cardId);
      setSession((prev) => {
        if (!prev) return prev;
        const nextAssessments = { ...prev.assessments };
        if (status === null) {
          delete nextAssessments[cardId];
        } else {
          nextAssessments[cardId] = status;
        }
        const currentState =
          prev.flashcardBySet[prev.currentSetIndex] ??
          createDefaultPerSetFlashcardState();
        const shouldResetFlip =
          currentState.filter === "not_remembered" && status !== "not_remembered";
        return {
          ...prev,
          assessments: nextAssessments,
          flashcardBySet: shouldResetFlip
            ? {
                ...prev.flashcardBySet,
                [prev.currentSetIndex]: { ...currentState, flipped: false },
              }
            : prev.flashcardBySet,
        };
      });
    },
    [markCardReviewed]
  );

  const restartFlashcards = useCallback(() => {
    updateCurrentSetFlashcardState((prev) => ({
      ...prev,
      filter: "all",
      index: 0,
      flipped: false,
      showCompletion: false,
    }));
  }, [updateCurrentSetFlashcardState]);

  const goToFlashcards = useCallback(() => {
    setSession((prev) => {
      if (!prev) return prev;
      const setIdx = prev.currentSetIndex;
      const existing =
        prev.flashcardBySet[setIdx] ?? createDefaultPerSetFlashcardState();
      return {
        ...prev,
        stage: "flashcards",
        flashcardBySet: {
          ...prev.flashcardBySet,
          [setIdx]: { ...existing, showCompletion: false },
        },
      };
    });
  }, []);

  const goToExercise = useCallback((setIdx: number, exerciseIdx: number) => {
    setSession((prev) => {
      if (!prev || prev.generationStatus !== "ready" || !prev.testContent) {
        return prev;
      }
      const existing =
        prev.flashcardBySet[setIdx] ?? createDefaultPerSetFlashcardState();
      return {
        ...prev,
        stage: "exercise",
        currentSetIndex: setIdx,
        currentExerciseIndex: exerciseIdx,
        flashcardBySet: {
          ...prev.flashcardBySet,
          [setIdx]: { ...existing, completed: true, showCompletion: false },
        },
      };
    });
  }, []);

  const selectSet = useCallback((nextSetIdx: number) => {
    setSession((prev) => {
      if (!prev) return prev;
      const existing = prev.flashcardBySet[nextSetIdx];
      const hasStarted = Boolean(existing?.completed);
      if (hasStarted && prev.generationStatus === "ready" && prev.testContent) {
        return {
          ...prev,
          stage: "exercise",
          currentSetIndex: nextSetIdx,
          currentExerciseIndex: 0,
        };
      }
      return {
        ...prev,
        stage: "flashcards",
        currentSetIndex: nextSetIdx,
        currentExerciseIndex: 0,
      };
    });
  }, []);

  const updateAnswer = useCallback((questionKey: string, value: string) => {
    setSession((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        answers: {
          ...prev.answers,
          [questionKey]: value,
        },
      };
    });
  }, []);

  const checkCurrentExercise = useCallback(() => {
    setSession((prev) => {
      if (!prev) return prev;
      const key = `s${prev.currentSetIndex}_e${prev.currentExerciseIndex}`;
      return {
        ...prev,
        checkedMap: {
          ...prev.checkedMap,
          [key]: true,
        },
      };
    });
  }, []);

  const submitPractice = useCallback(() => {
    setSession((prev) => {
      if (!prev || !prev.testContent) return prev;
      const grading = gradeVocabeeTest(prev.testContent, prev.answers);
      return {
        ...prev,
        stage: "results",
        grading,
        completedAt: new Date().toISOString(),
      };
    });
  }, []);

  const retryPractice = useCallback(() => {
    setSession((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        stage: "flashcards",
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
    });
  }, []);

  // Derived values for current set
  const derived = useMemo(() => {
    if (!session) return null;

    const totalSets = session.testContent?.sets.length ?? session.setWordBuckets.length;
    const safeSetIdx = Math.min(session.currentSetIndex, Math.max(0, totalSets - 1));
    const currentSetWords =
      session.testContent?.sets[safeSetIdx]?.words ??
      session.setWordBuckets[safeSetIdx] ??
      [];
    const currentSetLabel =
      session.testContent?.sets[safeSetIdx]?.label ?? `Set ${safeSetIdx + 1}`;
    const currentSetFlashcards = getFlashcardsForSet(
      session.flashcards,
      currentSetWords
    );
    const currentFlashcardState =
      session.flashcardBySet[safeSetIdx] ?? createDefaultPerSetFlashcardState();

    const currentExercise =
      session.testContent?.sets[safeSetIdx]?.exercises[
        session.currentExerciseIndex
      ] ?? null;

    const completedExerciseIndices: number[] = [];
    if (session.testContent) {
      const setExCount =
        session.testContent.sets[safeSetIdx]?.exercises.length ?? 0;
      for (let i = 0; i < setExCount; i += 1) {
        if (
          isExerciseFullyAnswered(
            session.testContent,
            safeSetIdx,
            i,
            session.answers
          )
        ) {
          completedExerciseIndices.push(i);
        }
      }
    }

    let totalQuestions = 0;
    if (session.testContent) {
      for (const s of session.testContent.sets) {
        for (const ex of s.exercises) {
          totalQuestions +=
            ex.type === "cloze_test" ? ex.answers.length : ex.items.length;
        }
      }
    }

    const answeredTotalCount = Object.values(session.answers).filter((v) =>
      Boolean(v?.trim())
    ).length;

    let currentExerciseQuestionCount = 0;
    let answeredInCurrentExercise = 0;
    if (currentExercise) {
      if (currentExercise.type === "cloze_test") {
        currentExerciseQuestionCount = currentExercise.answers.length;
        answeredInCurrentExercise = currentExercise.answers.filter((a) => {
          const key = getQuestionKey(
            safeSetIdx,
            session.currentExerciseIndex,
            "cloze_test",
            a.id
          );
          return Boolean(session.answers[key]?.trim());
        }).length;
      } else {
        currentExerciseQuestionCount = currentExercise.items.length;
        answeredInCurrentExercise = currentExercise.items.filter((item) => {
          const key = getQuestionKey(
            safeSetIdx,
            session.currentExerciseIndex,
            currentExercise.type,
            item.id
          );
          return Boolean(session.answers[key]?.trim());
        }).length;
      }
    }

    return {
      totalSets,
      safeSetIdx,
      currentSetLabel,
      currentSetFlashcards,
      currentFlashcardState,
      currentExercise,
      completedExerciseIndices,
      totalQuestions,
      answeredTotalCount,
      isCurrentExerciseFullyAnswered:
        currentExerciseQuestionCount > 0 &&
        answeredInCurrentExercise === currentExerciseQuestionCount,
    };
  }, [session]);

  return {
    session,
    isHydrated,
    derived,
    retryGeneration,
    setMode,
    setFlashcardIndex,
    setFlashcardFlipped,
    setFlashcardFilter,
    setFlashcardShowCompletion,
    toggleFlashcardShuffle,
    assessFlashcard,
    restartFlashcards,
    goToFlashcards,
    goToExercise,
    selectSet,
    updateAnswer,
    checkCurrentExercise,
    submitPractice,
    retryPractice,
  };
}
