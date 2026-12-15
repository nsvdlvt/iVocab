import { NextResponse } from "next/server";
import { z } from "zod";
import { nanoid } from "nanoid";
import { createClient } from "@/lib/supabase/server";
import { PersonalTestRepository } from "@/repositories/personal-test.repository";
import { VocabSetRepository } from "@/repositories/vocab-set.repository";
import {
  deduplicateSelectedVocabulary,
  MAX_WORDS_FOR_PERSONAL_TEST,
  MIN_WORDS_FOR_PERSONAL_TEST,
  suggestTestTitle,
} from "@/features/comprehensive-practice/services/exercise-engine";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const CreateSessionSchema = z.object({
  sourceSetId: z.string().trim().min(1),
  vocabularyIds: z
    .array(z.string().trim().min(1))
    .min(MIN_WORDS_FOR_PERSONAL_TEST, {
      message: `Vui lòng chọn ít nhất ${MIN_WORDS_FOR_PERSONAL_TEST} từ vựng để bắt đầu.`,
    })
    .max(100, {
      message: "Số lượng bản ghi từ vựng vượt quá giới hạn cho một phiên luyện tập.",
    }),
});

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        { success: false, error: "Unauthorized. Vui lòng đăng nhập để tiếp tục." },
        { status: 401 }
      );
    }

    const rawBody = await request.json().catch(() => null);
    const parsedBody = CreateSessionSchema.safeParse(rawBody);
    if (!parsedBody.success) {
      return NextResponse.json(
        {
          success: false,
          error:
            parsedBody.error.issues[0]?.message ||
            "Dữ liệu khởi tạo phiên luyện tập không hợp lệ.",
        },
        { status: 400 }
      );
    }

    const { sourceSetId, vocabularyIds } = parsedBody.data;

    // Verify ownership of the primary source vocabulary set
    const primarySet = await VocabSetRepository.getVocabSetById(sourceSetId, user.id);
    if (!primarySet || primarySet.deleted_at) {
      return NextResponse.json(
        { success: false, error: "Không tìm thấy bộ từ vựng hoặc bạn không có quyền truy cập." },
        { status: 403 }
      );
    }

    const uniqueRequestedIds = Array.from(new Set(vocabularyIds));
    const { words: verifiedRecords, unauthorizedIds } =
      await PersonalTestRepository.getVerifiedSelectedWordsForUser(
        user.id,
        uniqueRequestedIds
      );

    if (unauthorizedIds.length > 0) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Một hoặc nhiều từ vựng được chọn không tồn tại hoặc không thuộc quyền sở hữu của bạn.",
        },
        { status: 403 }
      );
    }

    const deduplicatedWords = deduplicateSelectedVocabulary(verifiedRecords);
    if (deduplicatedWords.length < MIN_WORDS_FOR_PERSONAL_TEST) {
      return NextResponse.json(
        {
          success: false,
          error: `Sau khi gộp các từ trùng lặp, chỉ còn ${deduplicatedWords.length} từ duy nhất. Cần ít nhất ${MIN_WORDS_FOR_PERSONAL_TEST} từ khác nhau.`,
        },
        { status: 400 }
      );
    }

    if (deduplicatedWords.length > MAX_WORDS_FOR_PERSONAL_TEST) {
      return NextResponse.json(
        {
          success: false,
          error: `Tối đa ${MAX_WORDS_FOR_PERSONAL_TEST} từ duy nhất cho mỗi phiên luyện tập (hiện đã chọn ${deduplicatedWords.length} từ).`,
        },
        { status: 400 }
      );
    }

    const uniqueSetsMap = new Map<string, string>();
    for (const rec of verifiedRecords) {
      if (!uniqueSetsMap.has(rec.set_id)) {
        uniqueSetsMap.set(rec.set_id, rec.set_title);
      }
    }
    const sourceSets = Array.from(uniqueSetsMap.entries()).map(([id, title]) => ({
      id,
      title,
    }));

    const suggestedTitle = suggestTestTitle(sourceSets, deduplicatedWords.length);

    return NextResponse.json({
      success: true,
      sessionId: nanoid(16),
      sourceSetId,
      sourceSetTitle: primarySet.title,
      sourceSets,
      selectedVocabularyIds: verifiedRecords.map((r) => r.id),
      deduplicatedWords,
      suggestedTitle,
    });
  } catch (error) {
    console.error("[API comprehensive-practice/sessions] Error:", error);
    return NextResponse.json(
      { success: false, error: "Không thể khởi tạo phiên luyện tập. Vui lòng thử lại." },
      { status: 500 }
    );
  }
}
