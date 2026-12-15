"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  BookOpen,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Layers,
  ListChecks,
  Loader2,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { useSpeak } from "@/hooks/use-speak";
import type {

  SelectableVocabSet,
  SelectableVocabularyWord,
} from "../types";
import {
  deduplicateSelectedVocabulary,
  formatDifficultyLabel,
  MAX_WORDS_FOR_PERSONAL_TEST,
  MIN_WORDS_FOR_PERSONAL_TEST,
  selectPriorityWordIdsToCap,
} from "../services/exercise-engine";
import { Resume } from "./Resume";

type SortOption =
  | "level_asc"
  | "recent_desc"
  | "recent_asc"
  | "alpha_asc"
  | "alpha_desc";

const SORT_LABELS: Record<SortOption, string> = {
  level_asc: "Ưu tiên level thấp (Lv0 đến Lv5)",
  recent_desc: "Mới thêm gần đây",
  recent_asc: "Thêm cũ nhất",
  alpha_asc: "A đến Z",
  alpha_desc: "Z đến A",
};

const SRS_LEVEL_BADGE_STYLES: Record<number, string> = {
  0: "bg-slate-500/10 text-slate-600 border-slate-500/20 dark:text-slate-300",
  1: "bg-rose-500/10 text-rose-600 border-rose-500/20 dark:text-rose-300",
  2: "bg-amber-500/10 text-amber-700 border-amber-500/20 dark:text-amber-300",
  3: "bg-sky-500/10 text-sky-700 border-sky-500/20 dark:text-sky-300",
  4: "bg-emerald-500/10 text-emerald-700 border-emerald-500/20 dark:text-emerald-300",
  5: "bg-violet-500/10 text-violet-700 border-violet-500/20 dark:text-violet-300",
};

const PAGE_SIZE = 30;

interface VocabularySelectionDialogProps {
  lexico?: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  setId: string;
  setTitle?: string;
  initialWords?: SelectableVocabularyWord[];
}

export function VocabularySelectionDialog({
  lexico = false,
  open,
  onOpenChange,
  setId,
  setTitle,
  initialWords,
}: VocabularySelectionDialogProps) {
  const router = useRouter();
  const startId=useRef("");
  const [creating,setCreating]=useState(false);
  const { speakText } = useSpeak();

  const [wordsBySet, setWordsBySet] = useState<
    Record<string, SelectableVocabularyWord[]>
  >({});
  const [selectedSetIds, setSelectedSetIds] = useState<string[]>([setId]);
  const [selectedWordIds, setSelectedWordIds] = useState<Set<string>>(
    () => new Set()
  );
  const [hasInitializedSelection, setHasInitializedSelection] = useState(false);

  // Filters & sorting matching Personal Test WordSelectionStep
  const [searchQuery, setSearchQuery] = useState("");
  const [setFilter, setSetFilter] = useState<string>("all");
  const [levelFilter, setLevelFilter] = useState<string>("all");
  const [posFilter, setPosFilter] = useState<string>("all");
  const [sortBy, setSortBy] = useState<SortOption>("level_asc");
  const [page, setPage] = useState(1);
  const [selectedPanelSearch, setSelectedPanelSearch] = useState("");

  const [isLoadingInitial, setIsLoadingInitial] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Optional multi-set picker ("Thêm bộ từ khác")
  const [showOtherSets, setShowOtherSets] = useState(false);
  const [allUserSets, setAllUserSets] = useState<SelectableVocabSet[]>([]);
  const [isLoadingSets, setIsLoadingSets] = useState(false);
  const [isLoadingExtraWords, setIsLoadingExtraWords] = useState(false);

  const [isStarting, setIsStarting] = useState(false);

  // Reset state when dialog opens for a set
  useEffect(() => {
    if (!open) {
      const reset = setTimeout(() => setCreating(false), 0);
      return () => clearTimeout(reset);
    }

    let cancelled = false;
    async function initializeSelection() {
    await Promise.resolve();
    if (cancelled) return;
    setCreating(false);
    setSearchQuery("");
    setSetFilter("all");
    setLevelFilter("all");
    setPosFilter("all");
    setSortBy("level_asc");
    setPage(1);
    setSelectedPanelSearch("");
    setLoadError(null);
    setShowOtherSets(false);
    setSelectedSetIds([setId]);

    if (initialWords && initialWords.length > 0) {
      setWordsBySet({ [setId]: initialWords });
      const { idsToAdd } = selectPriorityWordIdsToCap(
        initialWords,
        [],
        MAX_WORDS_FOR_PERSONAL_TEST
      );
      setSelectedWordIds(new Set(idsToAdd));
      setHasInitializedSelection(true);
      return;
    }

    const loadPrimaryWords = async () => {
      setIsLoadingInitial(true);
      setHasInitializedSelection(false);
      try {
        const res = await fetch(
          `/api/comprehensive-practice/vocabulary?setIds=${encodeURIComponent(setId)}`
        );
        const data = await res.json();
        if (cancelled) return;

        if (!res.ok || !data.success) {
          throw new Error(data.error || "Không thể tải danh sách từ vựng.");
        }

        const loadedWords = (data.words ?? []) as SelectableVocabularyWord[];
        setWordsBySet({ [setId]: loadedWords });

        const { idsToAdd } = selectPriorityWordIdsToCap(
          loadedWords,
          [],
          MAX_WORDS_FOR_PERSONAL_TEST
        );
        setSelectedWordIds(new Set(idsToAdd));
        setHasInitializedSelection(true);
      } catch (err) {
        if (cancelled) return;
        setLoadError(
          err instanceof Error
            ? err.message
            : "Không thể tải danh sách từ vựng."
        );
      } finally {
        if (!cancelled) {
          setIsLoadingInitial(false);
        }
      }
    };

    await loadPrimaryWords();
    }
    void initializeSelection();
    return () => {
      cancelled = true;
    };
  }, [open, setId, initialWords]);

  // Prevent background scrolling while dialog is open
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  const resolvedSetTitle = useMemo(() => {
    if (setTitle) return setTitle;
    const firstWord = wordsBySet[setId]?.[0];
    if (firstWord?.set_title) return firstWord.set_title;
    const matched = allUserSets.find((s) => s.id === setId);
    return matched?.title ?? "Bộ từ vựng hiện tại";
  }, [setTitle, wordsBySet, setId, allUserSets]);

  const allAvailableWords = useMemo(() => {
    const list: SelectableVocabularyWord[] = [];
    const seen = new Set<string>();
    for (const sid of selectedSetIds) {
      const setWords = wordsBySet[sid] ?? [];
      for (const w of setWords) {
        if (!seen.has(w.id)) {
          seen.add(w.id);
          list.push(w);
        }
      }
    }
    return list;
  }, [selectedSetIds, wordsBySet]);

  const availableLevels = useMemo(() => {
    const map = new Map<string, string>();
    for (const w of allAvailableWords) {
      if (w.difficulty) {
        const label = formatDifficultyLabel(w.difficulty);
        if (label) map.set(label, label);
      }
    }
    return Array.from(map.values()).sort();
  }, [allAvailableWords]);

  const availablePos = useMemo(() => {
    const set = new Set<string>();
    for (const w of allAvailableWords) {
      const pos = w.part_of_speech?.trim();
      if (pos) set.add(pos);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [allAvailableWords]);

  const filteredWords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = allAvailableWords.filter((w) => {
      if (setFilter !== "all" && w.set_id !== setFilter) return false;
      if (levelFilter !== "all") {
        const lbl = formatDifficultyLabel(w.difficulty);
        if (lbl !== levelFilter) return false;
      }
      if (posFilter !== "all") {
        if ((w.part_of_speech?.trim() ?? "") !== posFilter) return false;
      }
      if (!q) return true;
      return (
        w.word.toLowerCase().includes(q) ||
        w.meaning.toLowerCase().includes(q) ||
        (w.ipa ?? "").toLowerCase().includes(q) ||
        (w.part_of_speech ?? "").toLowerCase().includes(q) ||
        (w.set_title ?? "").toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      if (sortBy === "level_asc") {
        const lvlDiff = (a.srsLevel ?? 0) - (b.srsLevel ?? 0);
        if (lvlDiff !== 0) return lvlDiff;
        return a.word.localeCompare(b.word);
      }
      if (sortBy === "alpha_asc") return a.word.localeCompare(b.word);
      if (sortBy === "alpha_desc") return b.word.localeCompare(a.word);
      if (sortBy === "recent_asc") {
        return (
          new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
        );
      }
      return (
        new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      );
    });
  }, [allAvailableWords, searchQuery, setFilter, levelFilter, posFilter, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredWords.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageWords = useMemo(
    () =>
      filteredWords.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filteredWords, safePage]
  );

  const selectedRecords = useMemo(
    () => allAvailableWords.filter((w) => selectedWordIds.has(w.id)),
    [allAvailableWords, selectedWordIds]
  );

  const deduplicatedSelected = useMemo(
    () => deduplicateSelectedVocabulary(selectedRecords),
    [selectedRecords]
  );

  const filteredSelectedRecords = useMemo(() => {
    const q = selectedPanelSearch.trim().toLowerCase();
    if (!q) return selectedRecords;
    return selectedRecords.filter(
      (w) =>
        w.word.toLowerCase().includes(q) ||
        w.meaning.toLowerCase().includes(q) ||
        w.set_title.toLowerCase().includes(q)
    );
  }, [selectedRecords, selectedPanelSearch]);

  const uniqueSelectedCount = deduplicatedSelected.length;
  const remainingCapacity = Math.max(
    0,
    MAX_WORDS_FOR_PERSONAL_TEST - uniqueSelectedCount
  );
  const duplicateMergedCount = Math.max(
    0,
    selectedRecords.length - uniqueSelectedCount
  );

  const hasFilters = Boolean(
    searchQuery ||
      setFilter !== "all" ||
      levelFilter !== "all" ||
      posFilter !== "all"
  );

  const resetFilters = () => {
    setSearchQuery("");
    setSetFilter("all");
    setLevelFilter("all");
    setPosFilter("all");
    setPage(1);
  };

  const minimum = lexico ? 1 : MIN_WORDS_FOR_PERSONAL_TEST;
  const isUnderMin = uniqueSelectedCount < minimum;
  const isOverMax = uniqueSelectedCount > MAX_WORDS_FOR_PERSONAL_TEST;
  const canStart =
    hasInitializedSelection &&
    !isUnderMin &&
    !isOverMax &&
    !isStarting &&
    !isLoadingInitial;

  const handleToggleWord = (wordId: string) => {
    setSelectedWordIds((prev) => {
      const next = new Set(prev);
      if (next.has(wordId)) {
        next.delete(wordId);
      } else {
        next.add(wordId);
      }
      return next;
    });
  };

  const handleSelectFilteredWithCap = () => {
    const { idsToAdd, wasCapped } = selectPriorityWordIdsToCap(
      filteredWords,
      selectedRecords,
      MAX_WORDS_FOR_PERSONAL_TEST
    );
    if (idsToAdd.length === 0 && remainingCapacity === 0) {
      toast.info(
        `Đã đạt giới hạn tối đa ${MAX_WORDS_FOR_PERSONAL_TEST} từ duy nhất.`
      );
      return;
    }
    setSelectedWordIds((prev) => {
      const next = new Set(prev);
      for (const id of idsToAdd) next.add(id);
      return next;
    });
    if (wasCapped) {
      toast.info(
        `Đã chọn ${idsToAdd.length} từ ưu tiên (level thấp nhất) để không vượt quá ${MAX_WORDS_FOR_PERSONAL_TEST} từ.`
      );
    }
  };

  const handleDeselectFiltered = () => {
    if (!hasFilters) {
      setSelectedWordIds(new Set());
      return;
    }
    const filteredIds = new Set(filteredWords.map((w) => w.id));
    setSelectedWordIds((prev) => {
      const next = new Set<string>();
      for (const id of prev) {
        if (!filteredIds.has(id)) next.add(id);
      }
      return next;
    });
  };

  const handleClearAllSelected = () => {
    setSelectedWordIds(new Set());
  };

  const handleToggleOtherSetsPanel = async () => {
    const nextOpen = !showOtherSets;
    setShowOtherSets(nextOpen);
    if (nextOpen && allUserSets.length === 0) {
      setIsLoadingSets(true);
      try {
        const res = await fetch("/api/comprehensive-practice/vocabulary");
        const data = await res.json();
        if (res.ok && data.success) {
          setAllUserSets((data.sets ?? []) as SelectableVocabSet[]);
        }
      } catch {
        toast.error("Không thể tải danh sách bộ từ khác.");
      } finally {
        setIsLoadingSets(false);
      }
    }
  };

  const handleToggleExtraSet = async (extraSetId: string) => {
    if (extraSetId === setId) return;

    const alreadySelected = selectedSetIds.includes(extraSetId);
    if (alreadySelected) {
      setSelectedSetIds((prev) => prev.filter((id) => id !== extraSetId));
      if (setFilter === extraSetId) setSetFilter("all");
      const removedIds = new Set(
        (wordsBySet[extraSetId] ?? []).map((w) => w.id)
      );
      setSelectedWordIds((prev) => {
        const next = new Set<string>();
        for (const id of prev) {
          if (!removedIds.has(id)) next.add(id);
        }
        return next;
      });
      return;
    }

    setSelectedSetIds((prev) => [...prev, extraSetId]);

    if (!wordsBySet[extraSetId]) {
      setIsLoadingExtraWords(true);
      try {
        const res = await fetch(
          `/api/comprehensive-practice/vocabulary?setIds=${encodeURIComponent(extraSetId)}`
        );
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.error || "Không thể tải từ vựng của bộ từ này.");
        }
        const loaded = (data.words ?? []) as SelectableVocabularyWord[];
        setWordsBySet((prev) => ({ ...prev, [extraSetId]: loaded }));
      } catch (err) {
        toast.error(
          err instanceof Error
            ? err.message
            : "Lỗi khi tải từ vựng từ bộ từ khác."
        );
        setSelectedSetIds((prev) => prev.filter((id) => id !== extraSetId));
      } finally {
        setIsLoadingExtraWords(false);
      }
    }
  };

  const handleStartPractice = async () => {
    if (!canStart) return;

    setIsStarting(true);
    try {
      if (lexico) {
        const session = crypto.randomUUID();
        const levels = new Map(selectedRecords.map(w => [w.id, w.srsLevel ?? 0]));
        sessionStorage.setItem("lexico:" + session, JSON.stringify(
          deduplicatedSelected.map(({sourceVocabularyIds: ids}) => ({
            ids, level: Math.min(...ids.map(id => levels.get(id) ?? 0)),
          }))
        ));
        onOpenChange(false);
        router.push(`/u/vocabulary/${encodeURIComponent(setId)}/lexico?session=${session}`);
        return;
      }
      const res = await fetch("/api/comprehensive-practice/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: startId.current ||= crypto.randomUUID(),
          sourceSetId: setId,
          vocabularyIds: Array.from(selectedWordIds),
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Không thể khởi tạo phiên luyện tập.");
      }

      startId.current="";
      onOpenChange(false);
      router.push(
        `/u/vocabulary/${encodeURIComponent(setId)}/comprehensive?session=${encodeURIComponent(data.sessionId)}`
      );
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Đã xảy ra lỗi khi bắt đầu học."
      );
    } finally {
      setIsStarting(false);
    }
  };

  const otherSets = useMemo(
    () => allUserSets.filter((s) => s.id !== setId && s.wordCount > 0),
    [allUserSets, setId]
  );

  if(open && !lexico && !creating) return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="sm:max-w-xl">
      <DialogHeader><DialogTitle>Tổng hợp</DialogTitle><DialogDescription>{setTitle}</DialogDescription></DialogHeader>
      <Resume source={setId} onNew={()=>setCreating(true)} />
    </DialogContent>
  </Dialog>
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className={cn(
          "flex flex-col gap-0 p-0 overflow-hidden bg-background border-border/80 shadow-xl",
          // Mobile: full-screen dialog
          "inset-0 top-0 left-0 translate-x-0 translate-y-0 w-screen h-dvh max-w-none rounded-none",
          // Desktop: spacious centered modal matching Personal Test workspace
          "sm:inset-auto sm:top-1/2 sm:left-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2 sm:w-[95vw] sm:max-w-5xl sm:h-[88vh] sm:max-h-[820px] sm:rounded-2xl"
        )}
      >
        {/* Fixed Header */}
        <DialogHeader className="shrink-0 border-b border-border/80 bg-card px-4 py-3 sm:px-6 sm:py-3.5 text-left">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0 flex items-center gap-2.5">
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary border border-primary/20">
                <Sparkles className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <DialogTitle className="text-sm sm:text-base font-bold tracking-tight text-foreground truncate">
                  Chọn từ vựng — {lexico ? "Lexico-Grammar" : "Tổng hợp"}
                </DialogTitle>
                <DialogDescription className="text-xs text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="font-semibold text-foreground truncate max-w-[200px] sm:max-w-xs">
                    {resolvedSetTitle}
                  </span>
                  <span>{allAvailableWords.length} từ khả dụng</span>
                  <span
                    className={cn(
                      "font-semibold tabular-nums",
                      isOverMax || isUnderMin
                        ? "text-destructive"
                        : "text-primary"
                    )}
                  >
                    Đã chọn {uniqueSelectedCount} từ duy nhất
                  </span>
                </DialogDescription>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <Button
                type="button"
                variant={showOtherSets ? "secondary" : "outline"}
                size="sm"
                onClick={handleToggleOtherSetsPanel}
                className="h-8 gap-1.5 text-xs rounded-xl cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Thêm bộ từ khác</span>
                <span className="sm:hidden">Bộ khác</span>
                {showOtherSets ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </Button>

              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => onOpenChange(false)}
                className="rounded-lg text-muted-foreground hover:text-foreground cursor-pointer"
                aria-label="Đóng hộp thoại"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          </div>

          {/* Optional Other Sets Picker */}
          {showOtherSets && (
            <div className="mt-3 rounded-xl border border-border/80 bg-muted/30 p-3 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-foreground flex items-center gap-1.5">
                  <Layers className="h-3.5 w-3.5 text-primary" />
                  Chọn thêm bộ từ vựng của bạn
                </span>
                {(isLoadingSets || isLoadingExtraWords) && (
                  <span className="inline-flex items-center gap-1 text-muted-foreground">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    Đang tải...
                  </span>
                )}
              </div>

              {!isLoadingSets && otherSets.length === 0 ? (
                <p className="text-xs text-muted-foreground py-1">
                  Không có bộ từ vựng nào khác có từ vựng.
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                  {otherSets.map((s) => {
                    const active = selectedSetIds.includes(s.id);
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => void handleToggleExtraSet(s.id)}
                        className={cn(
                          "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer",
                          active
                            ? "border-primary bg-primary/10 text-primary font-semibold"
                            : "border-border/80 bg-background text-muted-foreground hover:text-foreground"
                        )}
                      >
                        <span className="truncate max-w-[160px]">{s.title}</span>
                        <Badge
                          variant="secondary"
                          className="h-4 px-1 text-[10px]"
                        >
                          {s.wordCount}
                        </Badge>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </DialogHeader>

        {/* Scrollable Two-Column Workspace (matching Personal Test WordSelectionStep) */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5">
          {isLoadingInitial ? (
            <div className="flex flex-col items-center justify-center py-20 gap-2.5 text-muted-foreground">
              <Loader2 className="h-6 w-6 animate-spin text-primary" />
              <p className="text-xs font-medium">
                Đang tải danh sách từ vựng...
              </p>
            </div>
          ) : loadError ? (
            <div className="flex flex-col items-center justify-center py-16 text-center space-y-3">
              <AlertCircle className="h-7 w-7 text-destructive" />
              <p className="text-sm font-medium text-foreground">{loadError}</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Left: Vocabulary Browser, Filters & Checkboxes (8 cols) */}
              <div className="lg:col-span-8 space-y-4">
                {/* Search & Filters Card */}
                <div className="rounded-2xl border border-border/80 bg-card p-3.5 sm:p-4 space-y-3 shadow-2xs">
                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <div className="relative flex-1">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        value={searchQuery}
                        onChange={(e) => {
                          setSearchQuery(e.target.value);
                          setPage(1);
                        }}
                        placeholder="Tìm từ tiếng Anh, nghĩa tiếng Việt hoặc phiên âm..."
                        aria-label="Tìm kiếm từ vựng"
                        className="h-9 rounded-xl pl-9 pr-8 text-xs sm:text-sm"
                      />
                      {searchQuery && (
                        <button
                          type="button"
                          onClick={() => {
                            setSearchQuery("");
                            setPage(1);
                          }}
                          aria-label="Xóa tìm kiếm từ vựng"
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>

                    <Select
                      value={sortBy}
                      onValueChange={(v) =>
                        setSortBy((v ?? "level_asc") as SortOption)
                      }
                    >
                      <SelectTrigger className="h-9 w-full sm:w-[215px] rounded-xl text-xs font-medium">
                        <span className="truncate">{SORT_LABELS[sortBy]}</span>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="level_asc">
                          {SORT_LABELS.level_asc}
                        </SelectItem>
                        <SelectItem value="recent_desc">
                          {SORT_LABELS.recent_desc}
                        </SelectItem>
                        <SelectItem value="recent_asc">
                          {SORT_LABELS.recent_asc}
                        </SelectItem>
                        <SelectItem value="alpha_asc">
                          {SORT_LABELS.alpha_asc}
                        </SelectItem>
                        <SelectItem value="alpha_desc">
                          {SORT_LABELS.alpha_desc}
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Filter Dropdowns */}
                  {(selectedSetIds.length > 1 ||
                    availableLevels.length > 0 ||
                    availablePos.length > 0 ||
                    hasFilters) && (
                    <div className="flex flex-wrap items-center gap-2">
                      {selectedSetIds.length > 1 && (
                        <Select
                          value={setFilter}
                          onValueChange={(v) => {
                            setSetFilter(v ?? "all");
                            setPage(1);
                          }}
                        >
                          <SelectTrigger className="h-8 w-full sm:w-[200px] rounded-lg text-xs">
                            <span className="truncate">
                              {setFilter === "all"
                                ? `Bộ từ: Tất cả (${selectedSetIds.length})`
                                : `Bộ từ: ${
                                    (wordsBySet[setFilter]?.[0]?.set_title) ??
                                    "Đã chọn"
                                  }`}
                            </span>
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="all">
                              Tất cả bộ đã chọn ({selectedSetIds.length})
                            </SelectItem>
                            {selectedSetIds.map((sid) => {
                              const sTitle =
                                sid === setId
                                  ? resolvedSetTitle
                                  : wordsBySet[sid]?.[0]?.set_title ??
                                    allUserSets.find((s) => s.id === sid)
                                      ?.title ??
                                    sid;
                              return (
                                <SelectItem key={sid} value={sid}>
                                  {sTitle} ({wordsBySet[sid]?.length ?? 0})
                                </SelectItem>
                              );
                            })}
                          </SelectContent>
                        </Select>
                      )}

                      {availableLevels.length > 0 && (
                        <Select
                          value={levelFilter}
                          onValueChange={(v) => {
                            setLevelFilter(v ?? "all");
                            setPage(1);
                          }}
                        >
                          <SelectTrigger className="h-8 w-[140px] rounded-lg text-xs">
                            <span className="truncate">
                              {levelFilter === "all"
                                ? "Cấp độ: Tất cả"
                                : levelFilter}
                            </span>
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="all">Tất cả cấp độ</SelectItem>
                            {availableLevels.map((lvl) => (
                              <SelectItem key={lvl} value={lvl}>
                                {lvl}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}

                      {availablePos.length > 0 && (
                        <Select
                          value={posFilter}
                          onValueChange={(v) => {
                            setPosFilter(v ?? "all");
                            setPage(1);
                          }}
                        >
                          <SelectTrigger className="h-8 w-[145px] rounded-lg text-xs">
                            <span className="truncate">
                              {posFilter === "all"
                                ? "Từ loại: Tất cả"
                                : posFilter}
                            </span>
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="all">Tất cả từ loại</SelectItem>
                            {availablePos.map((pos) => (
                              <SelectItem key={pos} value={pos}>
                                {pos}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}

                      {hasFilters && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={resetFilters}
                          className="h-8 gap-1 rounded-lg px-2.5 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          <span>Đặt lại</span>
                        </Button>
                      )}
                    </div>
                  )}

                  {/* Bulk Selection Controls */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-border/60 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={handleSelectFilteredWithCap}
                        disabled={
                          filteredWords.length === 0 || remainingCapacity === 0
                        }
                        className="h-7 gap-1.5 rounded-lg text-[11px] cursor-pointer"
                      >
                        <CheckSquare className="h-3 w-3" />
                        <span>
                          {filteredWords.length > remainingCapacity &&
                          remainingCapacity > 0
                            ? `Chọn ${remainingCapacity} từ ưu tiên (Lv thấp)`
                            : hasFilters
                            ? `Chọn kết quả lọc (${filteredWords.length})`
                            : `Chọn tất cả (${filteredWords.length})`}
                        </span>
                      </Button>

                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={handleDeselectFiltered}
                        disabled={
                          filteredWords.length === 0 ||
                          selectedWordIds.size === 0
                        }
                        className="h-7 gap-1.5 rounded-lg text-[11px] cursor-pointer"
                      >
                        <Square className="h-3 w-3" />
                        <span>
                          {hasFilters ? "Bỏ chọn kết quả lọc" : "Bỏ chọn tất cả"}
                        </span>
                      </Button>
                    </div>

                    <span className="text-[11px] text-muted-foreground tabular-nums">
                      Hiển thị {filteredWords.length} /{" "}
                      {allAvailableWords.length} từ
                    </span>
                  </div>
                </div>

                {/* Vocabulary Rows */}
                {pageWords.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-border/80 bg-muted/15 p-10 text-center space-y-2">
                    <BookOpen className="h-7 w-7 mx-auto text-muted-foreground/60" />
                    <p className="text-sm font-semibold text-foreground">
                      {allAvailableWords.length === 0
                        ? "Bộ từ vựng này chưa có từ nào"
                        : "Không tìm thấy từ vựng phù hợp"}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Thử thay đổi bộ lọc hoặc từ khóa tìm kiếm để xem các từ khác.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {pageWords.map((item) => {
                      const isSelected = selectedWordIds.has(item.id);
                      const diffLabel = formatDifficultyLabel(item.difficulty);

                      return (
                        <div
                          key={item.id}
                          onClick={() => handleToggleWord(item.id)}
                          className={cn(
                            "group flex items-start justify-between gap-3 rounded-xl border p-3.5 transition-all cursor-pointer select-none",
                            isSelected
                              ? "border-primary/50 bg-primary/[0.04] shadow-2xs"
                              : "border-border/80 bg-card hover:border-primary/35 hover:bg-muted/20"
                          )}
                        >
                          <div className="flex items-start gap-3 min-w-0">
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="pt-0.5 shrink-0"
                            >
                              <Checkbox
                                checked={isSelected}
                                onCheckedChange={() =>
                                  handleToggleWord(item.id)
                                }
                                aria-label={`Chọn từ ${item.word}`}
                              />
                            </div>

                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm sm:text-base font-bold text-foreground">
                                  {item.word}
                                </span>
                                {item.ipa && (
                                  <span className="text-xs font-mono text-muted-foreground">
                                    {item.ipa}
                                  </span>
                                )}
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon-xs"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    speakText(item.word);
                                  }}
                                  aria-label={`Phát âm ${item.word}`}
                                  className="h-6 w-6 rounded-md text-muted-foreground hover:text-foreground cursor-pointer"
                                >
                                  <Volume2 className="h-3.5 w-3.5" />
                                </Button>
                                {item.part_of_speech && (
                                  <Badge
                                    variant="secondary"
                                    className="text-[10px] font-semibold px-1.5 py-0"
                                  >
                                    {item.part_of_speech}
                                  </Badge>
                                )}
                                {diffLabel && (
                                  <Badge
                                    variant="outline"
                                    className="text-[10px] font-semibold px-1.5 py-0"
                                  >
                                    {diffLabel}
                                  </Badge>
                                )}
                                <Badge
                                  variant="outline"
                                  className={cn(
                                    "text-[10px] font-mono font-semibold px-1.5 py-0",
                                    SRS_LEVEL_BADGE_STYLES[
                                      item.srsLevel ?? 0
                                    ] ?? SRS_LEVEL_BADGE_STYLES[0]
                                  )}
                                >
                                  Lv{item.srsLevel ?? 0}
                                </Badge>
                              </div>

                              <p className="text-xs sm:text-sm font-medium text-foreground/90">
                                {item.meaning}
                              </p>

                              {item.example && (
                                <p className="text-xs italic text-muted-foreground line-clamp-1">
                                  &ldquo;{item.example}&rdquo;
                                </p>
                              )}
                            </div>
                          </div>

                          {selectedSetIds.length > 1 && (
                            <div className="shrink-0 hidden sm:flex items-center gap-1.5 rounded-lg border border-border/70 bg-muted/30 px-2 py-1 text-[11px] font-medium text-muted-foreground max-w-[140px]">
                              <span
                                className="h-2 w-2 rounded-full shrink-0"
                                style={{
                                  backgroundColor:
                                    item.set_color || "hsl(var(--primary))",
                                }}
                              />
                              <span className="truncate" title={item.set_title}>
                                {item.set_title}
                              </span>
                            </div>
                          )}
                        </div>
                      );
                    })}

                    {/* Pagination */}
                    {totalPages > 1 && (
                      <div className="flex items-center justify-between pt-2 text-xs text-muted-foreground">
                        <span>
                          Trang {safePage} / {totalPages}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              setPage((p) => Math.max(1, p - 1))
                            }
                            disabled={safePage <= 1}
                            className="h-8 gap-1 rounded-lg text-xs cursor-pointer"
                          >
                            <ChevronLeft className="h-3.5 w-3.5" />
                            <span>Trước</span>
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() =>
                              setPage((p) => Math.min(totalPages, p + 1))
                            }
                            disabled={safePage >= totalPages}
                            className="h-8 gap-1 rounded-lg text-xs cursor-pointer"
                          >
                            <span>Sau</span>
                            <ChevronRight className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Right: Selected Vocabulary Panel (4 cols) */}
              <div className="lg:col-span-4 lg:sticky lg:top-0 rounded-2xl border border-border/80 bg-card p-4 space-y-3.5 shadow-2xs">
                <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-border/60">
                  <div className="flex items-center gap-2 min-w-0">
                    <ListChecks className="h-4 w-4 text-primary shrink-0" />
                    <h3 className="text-sm font-bold text-foreground truncate">
                      Từ vựng đã chọn
                    </h3>
                    <Badge className="bg-primary/15 text-primary border-primary/20 text-xs font-bold tabular-nums">
                      {selectedRecords.length}
                    </Badge>
                  </div>

                  {selectedRecords.length > 0 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={handleClearAllSelected}
                      className="h-7 gap-1 px-2 text-[11px] text-destructive hover:bg-destructive/10 hover:text-destructive cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" />
                      <span>Xóa hết</span>
                    </Button>
                  )}
                </div>

                {selectedRecords.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between rounded-xl bg-muted/40 px-3 py-2 text-xs">
                      <span className="text-muted-foreground">
                        Số từ mục tiêu duy nhất:
                      </span>
                      <strong
                        className={cn(
                          "font-bold tabular-nums",
                          isOverMax ? "text-destructive" : "text-foreground"
                        )}
                      >
                        {uniqueSelectedCount} / {MAX_WORDS_FOR_PERSONAL_TEST}{" "}
                        từ
                      </strong>
                    </div>

                    {duplicateMergedCount > 0 && (
                      <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5 text-[11px] text-amber-800 dark:text-amber-300">
                        <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                        <span>
                          Có {duplicateMergedCount} bản ghi trùng từ — hệ thống
                          sẽ gộp thành {uniqueSelectedCount} từ duy nhất khi tạo
                          bài tập.
                        </span>
                      </div>
                    )}

                    {isUnderMin && (
                      <div className="flex items-start gap-2 rounded-xl border border-border bg-muted/30 p-2.5 text-[11px] text-muted-foreground">
                        <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-primary" />
                        <span>
                          Cần chọn ít nhất {minimum} từ khác
                          nhau để bắt đầu học.
                        </span>
                      </div>
                    )}

                    <div className="relative">
                      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        value={selectedPanelSearch}
                        onChange={(e) => setSelectedPanelSearch(e.target.value)}
                        placeholder="Tìm trong danh sách đã chọn..."
                        aria-label="Tìm trong danh sách từ đã chọn"
                        className="h-8 rounded-lg pl-8 pr-7 text-xs"
                      />
                      {selectedPanelSearch && (
                        <button
                          type="button"
                          onClick={() => setSelectedPanelSearch("")}
                          aria-label="Xóa tìm kiếm trong danh sách đã chọn"
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {selectedRecords.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-border/80 bg-muted/15 py-8 px-4 text-center space-y-1.5">
                    <p className="text-xs font-semibold text-foreground">
                      Chưa có từ nào được chọn
                    </p>
                    <p className="text-[11px] text-muted-foreground leading-relaxed">
                      Nhấn chọn từng từ ở danh sách bên trái hoặc dùng nút chọn
                      nhanh.
                    </p>
                  </div>
                ) : (
                  <div className="max-h-[340px] overflow-y-auto pr-1 space-y-1.5">
                    {filteredSelectedRecords.length === 0 ? (
                      <p className="py-4 text-center text-xs text-muted-foreground">
                        Không có từ đã chọn nào khớp với &ldquo;
                        {selectedPanelSearch}&rdquo;
                      </p>
                    ) : (
                      filteredSelectedRecords.map((rec) => (
                        <div
                          key={rec.id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-border/60 bg-background/70 px-3 py-2 text-xs hover:border-border transition-colors"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex items-center gap-1.5">
                              <span className="font-bold text-foreground truncate">
                                {rec.word}
                              </span>
                              {selectedSetIds.length > 1 && (
                                <span className="text-[10px] text-muted-foreground truncate">
                                  ({rec.set_title})
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-muted-foreground truncate">
                              {rec.meaning}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleToggleWord(rec.id)}
                            aria-label={`Bỏ chọn ${rec.word}`}
                            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive transition-colors cursor-pointer"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Sticky/Fixed Footer */}
        <div className="shrink-0 border-t border-border/80 bg-card px-4 py-3 sm:px-6 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <div className="flex items-center justify-between gap-3">
            <div className="text-xs text-muted-foreground">
              Đã chọn{" "}
              <span
                className={cn(
                  "font-bold tabular-nums",
                  isOverMax || isUnderMin ? "text-destructive" : "text-foreground"
                )}
              >
                {uniqueSelectedCount}
              </span>
              /{MAX_WORDS_FOR_PERSONAL_TEST} từ duy nhất
            </div>

            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onOpenChange(false)}
                disabled={isStarting}
                className="h-9 px-4 rounded-xl text-xs font-semibold cursor-pointer"
              >
                Hủy
              </Button>
              <Button
                type="button"
                variant="default"
                size="sm"
                onClick={() => void handleStartPractice()}
                disabled={!canStart}
                className="h-9 px-5 rounded-xl text-xs font-bold gap-1.5 cursor-pointer shadow-xs"
              >
                {isStarting ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Đang mở...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Bắt đầu học</span>
                  </>
                )}
              </Button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
