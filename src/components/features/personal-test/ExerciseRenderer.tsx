"use client";

import React from "react";
import { VocabeeExercise, TestMode } from "@/types/vocabee-test";
import { LexicoGrammarExercise } from "./exercises/LexicoGrammarExercise";
import { MatchingExercise } from "./exercises/MatchingExercise";
import { SentenceCompletionExercise } from "./exercises/SentenceCompletionExercise";
import { SynonymsMatchingExercise } from "./exercises/SynonymsMatchingExercise";
import { ClozeTestExercise } from "./exercises/ClozeTestExercise";

interface ExerciseRendererProps {
  lexicoPosition?: number;
  onLexicoPosition?: (index: number) => void;
  exercise: VocabeeExercise;
  setIndex: number;
  exerciseIndex: number;
  userAnswers: Record<string, string>;
  onAnswerChange: (questionKey: string, value: string) => void;
  mode: TestMode;
  isChecked: boolean;
}

export function ExerciseRenderer({
  lexicoPosition,
  onLexicoPosition,
  exercise,
  setIndex,
  exerciseIndex,
  userAnswers,
  onAnswerChange,
  mode,
  isChecked,
}: ExerciseRendererProps) {
  const instanceKey = `s${setIndex}_e${exerciseIndex}_${exercise.type}`;

  switch (exercise.type) {
    case "matching":
      return (
        <MatchingExercise
          key={instanceKey}
          exercise={exercise}
          setIndex={setIndex}
          exerciseIndex={exerciseIndex}
          userAnswers={userAnswers}
          onAnswerChange={onAnswerChange}
          mode={mode}
          isChecked={isChecked}
        />
      );

    case "sentence_completion":
      return (
        <SentenceCompletionExercise
          key={instanceKey}
          exercise={exercise}
          setIndex={setIndex}
          exerciseIndex={exerciseIndex}
          userAnswers={userAnswers}
          onAnswerChange={onAnswerChange}
          mode={mode}
          isChecked={isChecked}
        />
      );

    case "lexico_grammar":
      return <LexicoGrammarExercise initialPosition={lexicoPosition} onPosition={onLexicoPosition} key={instanceKey} exercise={exercise} setIndex={setIndex}
        exerciseIndex={exerciseIndex} userAnswers={userAnswers} onAnswerChange={onAnswerChange} />;

    case "synonyms_matching":
      return (
        <SynonymsMatchingExercise
          key={instanceKey}
          exercise={exercise}
          setIndex={setIndex}
          exerciseIndex={exerciseIndex}
          userAnswers={userAnswers}
          onAnswerChange={onAnswerChange}
          mode={mode}
          isChecked={isChecked}
        />
      );

    case "cloze_test":
      return (
        <ClozeTestExercise
          key={instanceKey}
          exercise={exercise}
          setIndex={setIndex}
          exerciseIndex={exerciseIndex}
          userAnswers={userAnswers}
          onAnswerChange={onAnswerChange}
          mode={mode}
          isChecked={isChecked}
        />
      );

    default: {
      const _exhaustiveCheck: never = exercise;
      return (
        <div className="p-4 text-sm text-destructive">
          Loại bài tập không được hỗ trợ.
        </div>
      );
    }
  }
}
