import { NextResponse } from "next/server"
import { z } from "zod"
import { createClient } from "@/lib/supabase/server"
import { mutate } from "@/features/comprehensive-practice/services/store"
import { canGenerate, type Bucket } from "@/features/comprehensive-practice/services/plan"
import { generateAndValidateSingleSet, type SetDraft } from "@/lib/personal-test/ai-generator"
import { validateVocabeeTestJson } from "@/lib/personal-test/vocabee-test-validator"
import { acquireGenerationSlot, releaseGenerationSlot } from "@/lib/personal-test/rate-limit"
import { AIAbortError, AINetworkError, AIResponseError, AIValidationError } from "@/lib/ai/errors"

export const maxDuration=300
const input=z.object({id:z.string().uuid(),index:z.number().int().nonnegative(),retry:z.boolean()})

function classifyGenerationError(err: unknown): { status: number; code: string; error: string; retryable: boolean } {
  const msg = err instanceof Error ? err.message : String(err)
  const lower = msg.toLowerCase()
  if (msg === "busy" || lower.includes("rate limit") || lower.includes("neurons") || lower.includes("429")) {
    return { status: 429, code: "AI_RATE_LIMIT", error: "Hệ thống AI đang quá tải hoặc đạt giới hạn. Vui lòng thử lại sau ít giây.", retryable: true }
  }
  if (err instanceof AIAbortError || lower.includes("timeout") || lower.includes("timed out")) {
    return { status: 504, code: "AI_TIMEOUT", error: "Quá thời gian tạo bài tập. Các phần đã xong đã được lưu, hãy bấm Thử lại.", retryable: true }
  }
  if (err instanceof AIValidationError || err instanceof AIResponseError || msg === "validation") {
    return { status: 502, code: "AI_INVALID_RESPONSE", error: msg.length > 10 && msg !== "validation" ? msg : "AI trả về dữ liệu chưa hợp lệ. Hãy bấm Thử lại.", retryable: true }
  }
  if (err instanceof AINetworkError || lower.includes("econn") || lower.includes("network") || lower.includes("unavailable")) {
    return { status: 503, code: "AI_PROVIDER_UNAVAILABLE", error: "Không thể kết nối dịch vụ AI. Hãy thử lại.", retryable: true }
  }
  return { status: 500, code: "GENERATION_FAILED", error: "Chưa thể hoàn tất tạo bài tập cho Set này. Hãy bấm Thử lại.", retryable: true }
}

export async function POST(req:Request){
  const requestId = crypto.randomUUID()
  const {data:{user}}=await (await createClient()).auth.getUser()
  if(!user)return NextResponse.json({error:"Vui lòng đăng nhập lại.",code:"AUTH_REQUIRED",retryable:false,requestId},{status:401})
  const parsed=input.safeParse(await req.json().catch(()=>null))
  if(!parsed.success)return NextResponse.json({error:"Dữ liệu yêu cầu không hợp lệ.",code:"INVALID_REQUEST",retryable:false,requestId},{status:400})
  const {id,index,retry}=parsed.data
  const lease=crypto.randomUUID()
  const renew=()=>Date.now()+90000
  const {state,changed}=await mutate(user.id,id,p=>{
    if(!canGenerate(p,index,retry))return false
    Object.assign(p.sets[index],{status:"generating",lease,expires:renew(),error:undefined})
    return true
  })
  if(!changed)return new Response(null,{status:204})
  const b=state.sets[index]
  const draft:SetDraft={...b.draft,accepted:new Map(b.draft?.accepted)}
  const controller=new AbortController()
  const signal=AbortSignal.any([controller.signal,req.signal,AbortSignal.timeout(275000)])
  async function update(fn:(current:Bucket)=>void){
    const result=await mutate(user!.id,id,p=>{
      const current=p.sets[index]
      if(current.lease!==lease)return false
      current.expires=renew()
      fn(current)
      return true
    })
    if(!result.changed)throw new Error("Lease ended")
  }
  const timer=setInterval(()=>void update(()=>{}).catch(()=>controller.abort()),25000)
  const slot=acquireGenerationSlot(user.id)
  try{
    if(!slot.allowed)throw new Error("busy")
    const content=await generateAndValidateSingleSet(draft,index,state.sets.length,b.words,undefined,signal,
      validating=>update(current=>{
        if(validating)current.status="validating"
        current.draft={partA:draft.partA,sentence:draft.sentence,cloze:draft.cloze,accepted:[...draft.accepted]}
      }))
    const check=validateVocabeeTestJson({schema:"vocabee-test-v2",title:state.title,total_sets:1,total_words:b.words.length,sets:[content]})
    if(!check.valid)throw new Error("validation")
    await update(current=>{
      current.content=check.data.sets[0]
      current.status="ready"
      current.generated=new Date().toISOString()
      delete current.draft
      delete current.lease
      delete current.expires
      delete current.error
    })
  }catch(err){
    if(req.signal.aborted){
      await update(current=>{
        current.status="pending"
        delete current.lease
        delete current.expires
      }).catch(()=>{})
      return new Response(null,{status:499})
    }
    const info=classifyGenerationError(err)
    console.error("[comprehensive-practice/generate]",JSON.stringify({requestId,setIndex:index,code:info.code,status:info.status,detail:err instanceof Error?err.message:String(err)}))
    await update(current=>{
      current.status="failed"
      current.error=info.error
      delete current.lease
      delete current.expires
    }).catch(()=>{})
    return NextResponse.json({error:info.error,code:info.code,retryable:info.retryable,requestId},{status:info.status})
  }finally{
    clearInterval(timer)
    if(slot.allowed)releaseGenerationSlot(user.id)
  }
  return new Response(null,{status:204})
}