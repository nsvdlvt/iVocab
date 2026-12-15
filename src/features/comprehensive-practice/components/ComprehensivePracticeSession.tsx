"use client";

import {Practice} from "./Practice";
import React, { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Loader2,
  LogOut,
  RotateCcw,
  Send,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/common/LoadingSkeleton";
import { cn } from "@/lib/utils";
import { useComprehensivePracticeSession } from "../hooks/useComprehensivePracticeSession";
import type {
  PersonalTestAttemptRecord,
  PersonalTestFlashcardItem,
  PersonalTestRecord,
  SelectableVocabularyWord,
} from "../types";
import {
  ExerciseRenderer,
  FlashcardStage,
  PracticeNavigation,
  PracticeResults,
} from "./shared";
import { VocabularySelectionDialog } from "./VocabularySelectionDialog";

interface ComprehensivePracticeSessionProps {
  setId: string;
  setTitle: string;
  initialWords: SelectableVocabularyWord[];
  requestedSessionId?: string | null;
}

export function ComprehensivePracticeSession(props:ComprehensivePracticeSessionProps){
  const id=props.requestedSessionId
  if(id && /^[0-9a-f-]{36}$/i.test(id))return <Practice id={id} key={id}/>
  return <LegacySession {...props}/>
}
function LegacySession({
  setId,
  setTitle,
  initialWords,
  requestedSessionId,
}: ComprehensivePracticeSessionProps) {
  const router = useRouter();
  const [lexicoPositions, setLexicoPositions] = useState<Record<number, number>>({});
  const sessionRootRef = useRef<HTMLDivElement>(null);
  const [progressOffsetPx, setProgressOffsetPx] = useState(118);
  const [isExitDialogOpen, setIsExitDialogOpen] = useState(false);
  const [isSelectionOpen, setIsSelectionOpen] = useState(false);

  const {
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
  } = useComprehensivePracticeSession(setId, requestedSessionId);

  const scrollToTop = () => {
    const scrollHost = sessionRootRef.current?.closest("main");
    if (scrollHost) {
      scrollHost.scrollTo({ top: 0, behavior: "smooth" });
    } else {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  // Active deck inside current Set for review tracking
  const activeDeckForReviewTracking = useMemo(() => {
    if (!derived) return [];
    const cards = derived.currentSetFlashcards;
    const shuffled = derived.currentFlashcardState.shuffledIds;
    const ordered =
      shuffled && shuffled.length > 0
        ? [
            ...shuffled
              .map((id) => cards.find((c) => c.id === id))
              .filter((c): c is PersonalTestFlashcardItem => Boolean(c)),
            ...cards.filter((c) => !shuffled.includes(c.id)),
          ]
        : cards;

    return derived.currentFlashcardState.filter === "not_remembered"
      ? ordered.filter((c) => session?.assessments[c.id] === "not_remembered")
      : ordered;
  }, [derived, session?.assessments]);

  if (!isHydrated) {
    return (
      <div className="max-w-5xl mx-auto p-4 sm:p-6 space-y-6">
        <Skeleton className="h-16 w-full rounded-2xl" />
        <Skeleton className="h-80 w-full rounded-3xl" />
      </div>
    );
  }

  if (!session || !derived) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-5">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary border border-primary/20">
          <Sparkles className="h-7 w-7" />
        </div>
        <div className="space-y-1.5">
          <h1 className="text-xl font-bold text-foreground">
            Chưa có phiên luyện tập Tổng hợp nào đang mở
          </h1>
          <p className="text-sm text-muted-foreground">
            Hãy chọn từ vựng từ bộ &ldquo;{setTitle}&rdquo; để bắt đầu phiên luyện tập Flashcards và 4 dạng bài tập tổng hợp.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <Button
            type="button"
            onClick={() => setIsSelectionOpen(true)}
            className="gap-2 rounded-xl font-semibold cursor-pointer"
          >
            <Sparkles className="h-4 w-4" />
            <span>Chọn từ vựng để bắt đầu</span>
          </Button>
          <Link
            href={`/u/vocabulary/${setId}`}
            className={cn(
              buttonVariants({ variant: "outline" }),
              "gap-2 rounded-xl"
            )}
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Quay lại bộ từ vựng</span>
          </Link>
        </div>

        <VocabularySelectionDialog
          open={isSelectionOpen}
          onOpenChange={setIsSelectionOpen}
          setId={setId}
          setTitle={setTitle}
          initialWords={initialWords}
        />
      </div>
    );
  }

  const exercisesReady =
    session.generationStatus === "ready" && Boolean(session.testContent);

  // Stage 6: Results
  if (session.stage === "results" && session.grading && session.testContent) {
    const syntheticTestRecord: PersonalTestRecord = {
      id: session.testId ?? session.sessionId,
      user_id: "",
      title: session.testTitle,
      schema_version: session.testContent.schema,
      content: session.testContent,
      total_words: session.testContent.total_words,
      total_sets: session.testContent.total_sets,
      created_at: session.startedAt,
      updated_at: session.completedAt ?? session.startedAt,
    };

    const syntheticAttemptRecord: PersonalTestAttemptRecord = {
      id: session.attemptId ?? session.sessionId,
      test_id: syntheticTestRecord.id,
      user_id: "",
      status: "completed",
      mode: session.mode,
      answers: session.answers,
      score: session.grading.score,
      total_questions: session.grading.totalQuestions,
      correct_answers: session.grading.correctAnswers,
      current_set_index: derived.safeSetIdx,
      current_exercise_index: session.currentExerciseIndex,
      started_at: session.startedAt,
      completed_at: session.completedAt,
    };

    return (
      <PracticeResults
        test={syntheticTestRecord}
        attempt={syntheticAttemptRecord}
        grading={session.grading}
        onRetry={() => {
          setLexicoPositions({});
        retryPractice();
          scrollToTop();
        }}
        backHref={`/u/vocabulary/${setId}`}
        backLabel="Quay lại bộ từ vựng"
        retryLabel="Luyện tập lại"
      />
    );
  }

  const totalStagesWeight = derived.totalSets * 5;
  const overallProgress =
    session.stage === "flashcards"
      ? Math.round(
          ((derived.safeSetIdx * 5 +
            (derived.currentSetFlashcards.length > 0
              ? (derived.currentFlashcardState.index + 1) /
                derived.currentSetFlashcards.length
              : 1)) /
            totalStagesWeight) *
            100
        )
      : Math.round(
          ((derived.safeSetIdx * 5 + 1 + session.currentExerciseIndex + 1) /
            totalStagesWeight) *
            100
        );

  const currentExerciseKey = `s${derived.safeSetIdx}_e${session.currentExerciseIndex}`;
  const isCurrentChecked = Boolean(session.checkedMap[currentExerciseKey]);
  const isLastSet = derived.safeSetIdx >= derived.totalSets - 1;
  const isLastExercise = isLastSet && session.currentExerciseIndex === 3;

  const currentSetReviewedCount = derived.currentSetFlashcards.filter(
    (c) => session.reviewedIds.includes(c.id) || Boolean(session.assessments[c.id])
  ).length;

  const generationStatusSlot =
    session.generationStatus === "generating" || session.generationStatus === "idle" ? (
      <div className="inline-flex items-center gap-1.5 rounded-lg border border-primary/25 bg-primary/5 px-2.5 py-1 text-[11px] font-medium text-primary">
        <Loader2 className="h-3 w-3 animate-spin shrink-0" />
        <span className="hidden md:inline">Đang tạo bài tập AI...</span>
        <span className="md:hidden">Đang tạo AI...</span>
      </div>
    ) : session.generationStatus === "error" ? (
      <Button
        type="button"
        variant="destructive"
        size="sm"
        onClick={retryGeneration}
        className="h-7 gap-1 px-2 text-[11px] rounded-lg cursor-pointer"
        title={session.generationError ?? undefined}
      >
        <RotateCcw className="h-3 w-3" />
        <span>Thử tạo lại AI</span>
      </Button>
    ) : null;

  const handleCheckCurrent = () => {
    if (!derived.isCurrentExerciseFullyAnswered) {
      toast.warning(
        "Vui lòng hoàn thành tất cả các câu trong bài tập này trước khi kiểm tra!"
      );
      return;
    }
    checkCurrentExercise();
    toast.success("Đã chấm điểm! Xem giải thích chi tiết phía dưới.");
  };

  const handleNext = () => {
    if (session.currentExerciseIndex < 3) {
      goToExercise(derived.safeSetIdx, session.currentExerciseIndex + 1);
      scrollToTop();
      return;
    }
    if (!isLastSet) {
      selectSet(derived.safeSetIdx + 1);
      scrollToTop();
    }
  };

  const handlePrevious = () => {
    if (session.currentExerciseIndex === 0) {
      goToFlashcards();
      scrollToTop();
      return;
    }
    goToExercise(derived.safeSetIdx, session.currentExerciseIndex - 1);
    scrollToTop();
  };

  const handleSubmit = () => {
    submitPractice();
    scrollToTop();
    toast.success("Hoàn thành bài luyện tập Tổng hợp!");
  };

  return (
    <div
      ref={sessionRootRef}
      className="flex flex-col min-h-screen bg-background"
      style={{ "--test-progress-offset": `${progressOffsetPx}px` } as React.CSSProperties}
    >
      <PracticeNavigation
        legacy={session.testContent?.schema === "vocabee-test-v1"}
        testTitle={session.testTitle}
        totalSets={derived.totalSets}
        currentSetIndex={derived.safeSetIdx}
        currentSetLabel={derived.currentSetLabel}
        stage={session.stage === "flashcards" ? "flashcards" : "exercise"}
        isResultsStage={false}
        flashcardsCompleted={Boolean(derived.currentFlashcardState.completed)}
        completedExerciseIndices={derived.completedExerciseIndices}
        currentExerciseIndex={session.currentExerciseIndex}
        overallProgress={overallProgress}
        mode={session.mode}
        onModeToggle={setMode}
        onSelectFlashcards={() => {
          goToFlashcards();
          scrollToTop();
        }}
        onSelectExercise={(idx) => {
          if (!exercisesReady) {
            toast.info("Bài tập AI đang được tạo, vui lòng đợi trong giây lát...");
            return;
          }
          goToExercise(derived.safeSetIdx, idx);
          scrollToTop();
        }}
        onSelectSet={(sIdx) => {
          selectSet(sIdx);
          scrollToTop();
        }}
        exercisesReady={exercisesReady}
        generationStatusSlot={generationStatusSlot}
        onExit={() => setIsExitDialogOpen(true)}
        answeredCount={derived.answeredTotalCount}
        totalQuestions={derived.totalQuestions}
        flashcardReviewedCount={currentSetReviewedCount}
        flashcardTotalCount={derived.currentSetFlashcards.length}
        onHeightChange={setProgressOffsetPx}
      />

      {/* Compact generation error banner if AI failed while user is in Flashcards */}
      {session.generationStatus === "error" && (
        <div className="max-w-5xl w-full mx-auto px-4 sm:px-6 pt-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-xs">
            <div className="flex items-start gap-2 text-destructive">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="font-semibold">
                  Không thể tạo bài tập AI cho phiên này
                </p>
                <p className="text-muted-foreground">
                  {session.generationError ||
                    "Từ vựng và tiến độ Flashcards của bạn vẫn được giữ nguyên. Bạn có thể thử tạo lại."}
                </p>
              </div>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={retryGeneration}
              className="shrink-0 gap-1.5 h-8 text-xs border-destructive/30 text-destructive hover:bg-destructive/10 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Thử tạo lại bài tập</span>
            </Button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 max-w-5xl w-full mx-auto p-4 sm:p-6 pb-24">
        {session.stage === "flashcards" ? (
          <FlashcardStage
            cards={derived.currentSetFlashcards}
            setLabel={derived.currentSetLabel}
            currentIndex={derived.currentFlashcardState.index}
            flipped={derived.currentFlashcardState.flipped}
            filter={derived.currentFlashcardState.filter}
            showCompletion={derived.currentFlashcardState.showCompletion}
            shuffledIds={derived.currentFlashcardState.shuffledIds}
            assessments={session.assessments}
            reviewedIds={session.reviewedIds}
            hasStartedExercises={exercisesReady && derived.answeredTotalCount > 0}
            exercisesReady={exercisesReady}
            generationStatus={session.generationStatus}
            generationError={session.generationError}
            onRetryGeneration={retryGeneration}
            onIndexChange={(idx) =>
              setFlashcardIndex(
                idx,
                activeDeckForReviewTracking[derived.currentFlashcardState.index]?.id
              )
            }
            onFlippedChange={(flipped) =>
              setFlashcardFlipped(
                flipped,
                activeDeckForReviewTracking[derived.currentFlashcardState.index]?.id
              )
            }
            onFilterChange={setFlashcardFilter}
            onShowCompletionChange={(show) =>
              setFlashcardShowCompletion(
                show,
                activeDeckForReviewTracking[derived.currentFlashcardState.index]?.id
              )
            }
            onToggleShuffle={() =>
              toggleFlashcardShuffle(derived.currentSetFlashcards)
            }
            onAssess={assessFlashcard}
            onRestart={restartFlashcards}
            onStartTest={() => {
              if (!exercisesReady) {
                toast.info("Bài tập AI đang được chuẩn bị, vui lòng đợi giây lát.");
                return;
              }
              goToExercise(derived.safeSetIdx, 0);
              scrollToTop();
            }}
          />
        ) : derived.currentExercise ? (
          <ExerciseRenderer
            lexicoPosition={lexicoPositions[derived.safeSetIdx]}
            onLexicoPosition={index => setLexicoPositions(prev => ({ ...prev, [derived.safeSetIdx]: index }))}
            exercise={derived.currentExercise}
            setIndex={derived.safeSetIdx}
            exerciseIndex={session.currentExerciseIndex}
            userAnswers={session.answers}
            mode={session.mode}
            isChecked={isCurrentChecked}
            onAnswerChange={updateAnswer}
          />
        ) : null}
      </main>

      {/* Bottom Action Bar during Exercise Stage */}
      {session.stage === "exercise" && derived.currentExercise && (
        <footer className="sticky bottom-0 z-20 border-t border-border/80 bg-background/95 backdrop-blur-md px-4 py-3 sm:px-6 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handlePrevious}
              className="cursor-pointer gap-1.5 text-xs h-9"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>
                {session.currentExerciseIndex === 0 ? "Về Flashcards" : "Quay lại"}
              </span>
            </Button>

            <div className="flex items-center gap-2">
              {session.mode === "practice" && derived.currentExercise.type !== "lexico_grammar" && !isCurrentChecked && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={handleCheckCurrent}
                  className="cursor-pointer gap-1.5 text-xs h-9 font-semibold"
                >
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  <span>Kiểm tra đáp án</span>
                </Button>
              )}

              {session.mode === "practice" && isCurrentChecked && (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400 px-2">
                  <CheckCircle2 className="h-4 w-4" />
                  <span>Đã kiểm tra</span>
                </span>
              )}
            </div>

            {isLastExercise ? (
              <Button
                type="button"
                variant="default"
                size="sm"
                onClick={handleSubmit}
                className="cursor-pointer gap-1.5 text-xs h-9 font-bold bg-primary text-primary-foreground shadow-xs"
              >
                <Send className="h-4 w-4" />
                <span>Hoàn thành &amp; Xem kết quả</span>
              </Button>
            ) : (
              <Button
                type="button"
                variant="default"
                size="sm"
                onClick={handleNext}
                disabled={derived.currentExercise.type === "lexico_grammar" && !derived.isCurrentExerciseFullyAnswered}
                className="cursor-pointer gap-1.5 text-xs h-9 font-semibold shadow-xs"
              >
                <span>
                  {session.currentExerciseIndex === 3
                    ? `Sang Set ${derived.safeSetIdx + 2}`
                    : derived.currentExercise.type === "lexico_grammar" ? "Sang Cloze Test" : "Tiếp theo"}
                </span>
                <ArrowRight className="h-4 w-4" />
              </Button>
            )}
          </div>
        </footer>
      )}

      {/* Exit Confirmation Dialog */}
      <Dialog open={isExitDialogOpen} onOpenChange={setIsExitDialogOpen}>
        <DialogContent className="max-w-md p-6 rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-foreground">
              Thoát phiên luyện tập Tổng hợp?
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground leading-relaxed">
              Tiến độ hiện tại của bạn được giữ trong phiên làm việc này. Bạn có thể quay lại bộ từ vựng gốc bất cứ lúc nào.
            </DialogDescription>
          </DialogHeader>

          <div className="flex items-center justify-end gap-2 pt-4">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setIsExitDialogOpen(false)}
              className="cursor-pointer text-xs"
            >
              Tiếp tục học
            </Button>
            <Button
              type="button"
              variant="default"
              size="sm"
              onClick={() => {
                setIsExitDialogOpen(false);
                router.push(`/u/vocabulary/${setId}`);
              }}
              className="cursor-pointer text-xs font-semibold gap-1.5"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Về bộ từ vựng</span>
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
