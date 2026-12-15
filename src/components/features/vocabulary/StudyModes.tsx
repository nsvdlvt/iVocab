"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  Layers,
  BookOpen,
  Headphones,
  PenSquare,
  Sparkles,
  ArrowUpRight,
  Mic,
  ClipboardCheck,
  TextSearch,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { VocabularySelectionDialog } from "@/features/comprehensive-practice/components/VocabularySelectionDialog";
import type { SelectableVocabularyWord } from "@/features/comprehensive-practice/types";

interface StudyMode {
  id: string;
  title: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
  href?: string;
  onClick?: () => void;
  iconStyle: string;
  badge?: string;
}

interface StudyModesProps {
  setId: string;
  basePath?: string;
  setTitle?: string;
  initialWords?: SelectableVocabularyWord[];
}

export function StudyModes({
  setId,
  basePath = "/u/vocabulary",
  setTitle,
  initialWords,
}: StudyModesProps) {
  const [isComprehensiveOpen, setIsComprehensiveOpen] = useState(false);
  const [lexico, setLexico] = useState(false);
  const modes: StudyMode[] = [
    {
      id: "flashcard",
      title: "Flashcard",
      description: "Lật thẻ ghi nhớ nghĩa và phiên âm nhanh.",
      icon: Layers,
      href: `${basePath}/${setId}/flashcard`,
      iconStyle: "bg-primary/10 text-primary border-primary/20",
    },
    {
      id: "learn",
      title: "Learn",
      description: "Luyện tập thích ứng trắc nghiệm và gõ từ.",
      icon: BookOpen,
      href: `${basePath}/${setId}/learn`,
      iconStyle:
        "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20",
    },
    {
      id: "dictation",
      title: "Dictation",
      description: "Nghe phát âm chuẩn và chép chính tả.",
      icon: Headphones,
      href: `${basePath}/${setId}/dictation`,
      iconStyle:
        "bg-sky-500/10 text-sky-600 dark:text-sky-400 border-sky-500/20",
    },
    {
      id: "speaking",
      title: "Speaking",
      description: "Luyện phát âm & ngữ điệu cùng AI Azure.",
      icon: Mic,
      href: `${basePath}/${setId}/speaking`,
      iconStyle:
        "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20",
      badge: "AI",
    },
    {
      id: "sentence",
      title: "Sentence Practice",
      description: "Đặt câu ngữ cảnh và chấm điểm AI.",
      icon: PenSquare,
      href: `${basePath}/${setId}/sentence`,
      iconStyle:
        "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20",
      badge: "AI",
    },
  ];

  if (basePath === "/u/vocabulary") {
    modes.push({
      id: "comprehensive",
      title: "Tổng hợp",
      description: "Ôn tập và kiểm tra từ vựng qua Flashcards và 4 dạng bài tập tổng hợp.",
      icon: ClipboardCheck,
      onClick: () => { setLexico(false); setIsComprehensiveOpen(true); },
      iconStyle:
        "bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border-indigo-500/20",
      badge: "AI",
    });
  }

  if (basePath === "/u/vocabulary") {
    modes.push({
      id: "lexico",
      title: "Lexico-Grammar",
      description: "Luyện từ vựng và ngữ pháp nâng cao qua câu hỏi trắc nghiệm thích ứng với AI.",
      icon: TextSearch,
      onClick: () => { setLexico(true); setIsComprehensiveOpen(true); },
      iconStyle: "bg-teal-500/10 text-teal-700 dark:text-teal-400 border-teal-500/20",
      badge: "AI",
    });
  }

  if (basePath === "/vocabulary") {
    modes.push({
      id: "ai-quiz",
      title: "AI Quiz",
      description: "Bài tập điền từ Cloze Test theo ngữ cảnh.",
      icon: Sparkles,
      href: `${basePath}/${setId}/ai-quiz`,
      iconStyle:
        "bg-violet-500/10 text-violet-600 dark:text-violet-400 border-violet-500/20",
      badge: "AI",
    });
  }

  return (
    <section className="space-y-3 select-none">
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Chế độ luyện tập
        </h2>
      </div>
      <div
        className={cn(
          "grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3",
          modes.length === 7 ? "xl:grid-cols-4" : "xl:grid-cols-6"
        )}
      >
        {modes.map((mode) => {
          const Icon = mode.icon;
          const cardContent = (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div
                  className={cn(
                    "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border",
                    mode.iconStyle
                  )}
                >
                  <Icon className="h-4.5 w-4.5" />
                </div>

                <div className="flex items-center gap-1.5">
                  {mode.badge && (
                    <Badge
                      variant="secondary"
                      className="h-5 rounded-md px-1.5 text-[10px] font-semibold"
                    >
                      {mode.badge}
                    </Badge>
                  )}
                  <ArrowUpRight className="h-4 w-4 text-muted-foreground/50 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-primary" />
                </div>
              </div>

              <div className="space-y-1">
                <h3 className="text-sm font-semibold tracking-tight text-foreground transition-colors group-hover:text-primary">
                  {mode.title}
                </h3>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {mode.description}
                </p>
              </div>
            </div>
          );

          const cardClassName =
            "group relative flex flex-col justify-between rounded-xl border border-border/80 bg-card p-4 text-left shadow-2xs transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/35 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 cursor-pointer";

          if (mode.onClick) {
            return (
              <button
                key={mode.id}
                type="button"
                onClick={mode.onClick}
                className={cardClassName}
              >
                {cardContent}
              </button>
            );
          }

          return (
            <Link
              key={mode.id}
              href={mode.href ?? "#"}
              className={cardClassName}
            >
              {cardContent}
            </Link>
          );
        })}
      </div>

      {basePath === "/u/vocabulary" && (
        <VocabularySelectionDialog
          lexico={lexico}
          open={isComprehensiveOpen}
          onOpenChange={setIsComprehensiveOpen}
          setId={setId}
          setTitle={setTitle}
          initialWords={initialWords}
        />
      )}
    </section>
  );
}
