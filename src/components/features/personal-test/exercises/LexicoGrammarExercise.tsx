"use client";

import { useRef, useState } from "react";
import { CheckCircle2, ChevronLeft, ChevronRight, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { getQuestionKey } from "@/lib/personal-test/vocabee-test-grader";
import type { LexicoGrammarExercise as Exercise, LexicoGrammarItem } from "@/types/vocabee-test";

interface Props {
  initialPosition?: number;
  onPosition?: (index: number) => void;
  exercise: Exercise;
  setIndex: number;
  exerciseIndex: number;
  userAnswers: Record<string, string>;
  onAnswerChange: (key: string, value: string) => void;
}

export function LexicoGrammarExercise({ initialPosition, onPosition, exercise, setIndex, exerciseIndex, userAnswers, onAnswerChange }: Props) {
  const { items } = exercise;
  const keyFor = (q: LexicoGrammarItem) => getQuestionKey(setIndex, exerciseIndex, exercise.type, q.id);
  const [index, setIndexInExercise] = useState(() => {
    if (initialPosition !== undefined && items[initialPosition]) return initialPosition;
    const first = items.findIndex(q => !userAnswers[keyFor(q)]);
    return first < 0 ? items.length - 1 : first;
  });
  const top = useRef<HTMLHeadingElement>(null);
  const q = items[index];
  const key = keyFor(q);
  const choice = userAnswers[key];
  const move = (next: number) => {
    setIndexInExercise(next);
    onPosition?.(next);
    top.current?.focus({ preventScroll: true });
    top.current?.scrollIntoView({ block: "start" });
  };

  return (
    <section className="mx-auto w-full max-w-3xl min-w-0 space-y-5 [overflow-wrap:anywhere]">
      <div className="space-y-3">
        <h2 ref={top} tabIndex={-1} className="flex scroll-mt-48 flex-wrap justify-between gap-2 text-lg font-bold">
          Lexico-Grammar
          <span className="text-sm font-medium tabular-nums text-muted-foreground">Câu {index + 1} / {items.length}</span>
        </h2>
        <Progress aria-label="Tiến độ Lexico-Grammar" value={100 * items.filter(item => userAnswers[keyFor(item)]).length / items.length} />
        <p className="text-sm text-muted-foreground">Choose the best answer A, B, C or D to complete each of the following sentences.</p>
      </div>
      <p lang="en" className="text-lg font-medium leading-relaxed">{q.sentence}</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {q.options.map((o, i) => {
          const right = choice && o.id === q.correct_option_id;
          const wrong = !right && choice === o.id;
          return (
            <button key={o.id} type="button" disabled={!!choice}
              onClick={() => onAnswerChange(key, o.id)}
              className={"flex min-h-16 items-start gap-3 rounded-xl border p-4 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring " +
                (right ? "border-emerald-500 bg-emerald-500/10" : wrong ? "border-destructive bg-destructive/10" :
                  "border-border bg-card enabled:cursor-pointer enabled:hover:border-primary")}>
              <span className="font-bold">{"ABCD"[i]}.</span>
              <span className="min-w-0 flex-1 font-medium">{o.text}
                {choice && <span className="mt-1 block text-sm font-normal text-muted-foreground">{o.meaning}</span>}
              </span>
              {right && <CheckCircle2 aria-label="Đáp án đúng" className="size-5 shrink-0 text-emerald-600" />}
              {wrong && <XCircle aria-label="Bạn chọn sai" className="size-5 shrink-0 text-destructive" />}
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap justify-between gap-2">
        <Button type="button" variant="outline" className="min-h-11" disabled={!index} onClick={() => move(index - 1)}>
          <ChevronLeft /> Câu trước
        </Button>
        {index < items.length - 1 && (
          <Button type="button" className="min-h-11" disabled={!choice} onClick={() => move(index + 1)}>
            Câu tiếp <ChevronRight />
          </Button>
        )}
      </div>
      <div aria-live="polite">{choice && <Explanation item={q} choice={choice} />}</div>
    </section>
  );
}

function Explanation({ item, choice }: { item: LexicoGrammarItem; choice: string }) {
  const { options, correct_option_id, grammar } = item;
  const index = options.findIndex(o => o.id === correct_option_id);
  const correct = options[index];
  return (
    <article className="space-y-3 rounded-2xl bg-muted/50 p-4 text-sm leading-6 sm:p-6">
      <h3 className="text-base font-bold">
        {choice === correct.id ? "Chính xác!" : "Chưa chính xác."} Đáp án đúng là {"ABCD"[index]}. {correct.text}
      </h3>
      <p><strong>Dịch câu</strong><br />{item.translation}</p>
      <p><strong>Giải thích đáp án đúng</strong><br />{item.explanation}
        {correct.explanation !== item.explanation && " " + correct.explanation}</p>
      <div>
        <strong>Phân tích đáp án sai</strong>
        {options.map((o, i) => o.id !== correct.id && (
          <p key={o.id} className="mt-1"><b>{"ABCD"[i]}. {o.text}</b> ({o.meaning}) — {o.explanation}</p>
        ))}
      </div>
      {grammar && <div>
        <strong>Ngữ pháp — {grammar.name}</strong>
        <p className="font-medium">{grammar.structure}</p>
        <p>{grammar.explanation}</p>
      </div>}
      {!!item.usage_notes.length && <div>
        <strong>Cấu trúc / Collocation</strong>
        {item.usage_notes.map((note, i) => <p key={i}>{note}</p>)}
      </div>}
    </article>
  );
}
