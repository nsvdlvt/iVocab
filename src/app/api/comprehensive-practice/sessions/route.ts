import { NextResponse } from "next/server";
import { z } from "zod";
import { insert,list,load,mutate } from "@/features/comprehensive-practice/services/store"
import { advance,plan,progressSchema,visible } from "@/features/comprehensive-practice/services/plan"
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
  sessionId:z.string().uuid(), title:z.string().trim().max(140).optional(),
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

    const {sessionId,title}=parsedBody.data
    const state=await insert(user.id,sessionId,[...new Set([sourceSetId,...uniqueSetsMap.keys()])],plan(title||suggestedTitle,sourceSetId,deduplicatedWords))
    return NextResponse.json({success:true,sessionId,sourceSetId:state.source})
  } catch (error) {
    console.error("[API comprehensive-practice/sessions] Error:", error);
    return NextResponse.json(
      { success: false, error: "Không thể khởi tạo phiên luyện tập. Vui lòng thử lại." },
      { status: 500 }
    );
  }
}

function failure(e:unknown){
  const reason=e instanceof Error?e.message:""
  return NextResponse.json({error:"Không thể đồng bộ phiên học."},{status:reason==="missing"?404:reason==="invalid"?400:reason==="conflict"?409:503})
}
export async function GET(req:Request){
  const {data:{user}}=await (await createClient()).auth.getUser()
  if(!user)return new Response(null,{status:401})
  const q=new URL(req.url).searchParams,id=q.get("id")
  try{
    if(id && !z.string().uuid().safeParse(id).success)throw new Error("invalid")
    return NextResponse.json(id?visible(await load(user.id,id)):await list(user.id,q.get("source")),{headers:{"Cache-Control":"private, no-store"}})
  }catch(e){return failure(e)}
}
const change=z.object({id:z.string().uuid(),write:z.string().uuid(),index:z.number().int().nonnegative(),
  revision:z.number().int().nonnegative(),action:z.enum(["save","next","submit"]),progress:progressSchema})
export async function PATCH(req:Request){
  const {data:{user}}=await (await createClient()).auth.getUser()
  if(!user)return new Response(null,{status:401})
  const input=change.safeParse(await req.json().catch(()=>null))
  if(!input.success)return new Response(null,{status:400})
  const v=input.data
  try{
    const {state}=await mutate(user.id,v.id,p=>{
      if(p.lastWrite===v.write)return false
      if(p.revision!==v.revision)throw new Error("conflict")
      advance(p,v.index,v.action,v.progress)
      p.lastWrite=v.write
      p.revision++
      return true
    })
    return NextResponse.json(visible(state))
  }catch(e){return failure(e)}
}
