import React from "react";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { requireUser } from "@/lib/auth/require-user";
import { VocabSetRepository } from "@/repositories/vocab-set.repository";
import { PersonalTestRepository } from "@/repositories/personal-test.repository";
import { ComprehensivePracticeSession } from "@/features/comprehensive-practice/components/ComprehensivePracticeSession";

interface PageProps {
  params: Promise<{ setId: string }>;
  searchParams: Promise<{ session?: string }>;
}

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { setId } = await params;
  try {
    const user = await requireUser();
    const set = await VocabSetRepository.getVocabSetById(setId, user.id);
    if (set?.title) {
      return {
        title: `Tổng hợp: ${set.title} - Vocabee`,
        description: `Ôn tập và kiểm tra từ vựng ${set.title} qua Flashcards và 4 dạng bài tập tổng hợp.`,
      };
    }
  } catch {}
  return {
    title: "Tổng hợp - Vocabee",
  };
}

export default async function ComprehensivePracticePage({
  params,
  searchParams,
}: PageProps) {
  const { setId } = await params;
  const { session } = await searchParams;
  const user = await requireUser();

  const [set, words] = await Promise.all([
    VocabSetRepository.getVocabSetById(setId, user.id),
    PersonalTestRepository.getUserSelectableWordsBySetIds(user.id, [setId]),
  ]);

  if (!set || set.deleted_at) {
    notFound();
  }

  return (
    <ComprehensivePracticeSession
      setId={setId}
      setTitle={set.title}
      initialWords={words}
      requestedSessionId={session ?? null}
    />
  );
}
