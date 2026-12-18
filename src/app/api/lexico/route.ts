import {z} from "zod"
import {createClient} from "@/lib/supabase/server"
import {PersonalTestRepository} from "@/repositories/personal-test.repository"
import {deduplicateSelectedVocabulary} from "@/lib/personal-test/vocabulary-selection"
import {optionId} from "@/lib/personal-test/vocabee-test-schema"
import {grade,generate,generateBatch,visible} from "@/features/lexico/engine"
import {analyze} from "@/features/lexico/analysis"
import {metric,ProviderError} from "@/features/lexico/provider"
import {topics,type Event} from "@/features/lexico/protocol"
import {maxBatchSize} from "@/features/lexico/adaptive"
import {reserveMany,saveBatch,releaseBatch,reserve,save,submit,claim,finish,Problem} from "@/features/lexico/storage"

export const runtime="nodejs"
export const maxDuration=150
const id=z.uuid()
const planSchema=z.object({
    ids:z.array(id).min(1).max(100),difficulty:z.number().int().min(1).max(5),focus:z.enum(topics),
    weak:z.string().max(60),avoid:z.array(z.string().max(800)).max(10),mistakes:z.array(z.string().max(400)).max(3)
})
const request=z.discriminatedUnion("action",[
  z.object({action:z.literal("batch"),prefetch:z.boolean(),items:z.array(z.object({id,plan:planSchema})).min(1).max(maxBatchSize)}),
  z.object({action:z.literal("generate"),id,prefetch:z.boolean(),plan:planSchema}),
  z.object({action:z.literal("grade"),id,selected:optionId}),
  z.object({action:z.literal("explain"),id})
])

function classifyError(e: unknown): { status: number; code: string; error: string; retryable: boolean; detail: string } {
  if (e instanceof Problem) {
    return { status: e.status, code: e.code, error: e.message, retryable: e.retryable, detail: e.message }
  }
  if (e instanceof ProviderError) {
    return { status: e.status, code: e.code, error: e.message, retryable: e.retryable, detail: e.detail || e.message }
  }
  const pgErr = e as { code?: string; message?: string; name?: string }
  const pgCode = pgErr?.code || ""
  const msg = pgErr?.message || String(e)
  if (pgCode === "42P01" || pgCode === "3F000") {
    return { status: 500, code: "DB_SCHEMA_MISSING", error: "Cấu trúc dữ liệu luyện tập chưa sẵn sàng.", retryable: false, detail: `${pgCode}: ${msg}` }
  }
  if (pgCode === "42501") {
    return { status: 500, code: "DB_PERMISSION_DENIED", error: "Không đủ quyền truy cập dữ liệu luyện tập.", retryable: false, detail: `${pgCode}: ${msg}` }
  }
  if (["ECONNREFUSED", "ETIMEDOUT", "ENOTFOUND", "57P01"].includes(pgCode) || msg.toLowerCase().includes("connection terminated")) {
    return { status: 503, code: "DB_UNAVAILABLE", error: "Không thể kết nối cơ sở dữ liệu. Hãy thử lại.", retryable: true, detail: `${pgCode}: ${msg}` }
  }
  return { status: 500, code: "INTERNAL_ERROR", error: "Đã xảy ra lỗi hệ thống khi xử lý yêu cầu.", retryable: true, detail: msg }
}

export async function POST(req:Request){
  const start=Date.now()
  const requestId=crypto.randomUUID()
  let action="unknown"
  try {
    const auth=await createClient()
    const {data:{user},error:authError}=await auth.auth.getUser()
    if(authError) throw new Problem(401,"Phiên đăng nhập không hợp lệ. Vui lòng đăng nhập lại.","AUTH_REQUIRED",false)
    if(!user) throw new Problem(401,"Vui lòng đăng nhập.","AUTH_REQUIRED",false)
    const parsed=request.safeParse(await req.json().catch(()=>null))
    if(!parsed.success) throw new Problem(400,"Dữ liệu không hợp lệ.","INVALID_REQUEST",false)
    const body=parsed.data
    action=body.action
    if(body.action==="batch"){
      const ids=body.items.map(i=>i.id)
      const vocabulary=[...new Set(body.items.flatMap(i=>i.plan.ids))]
      if(new Set(ids).size!==ids.length || vocabulary.length>100)throw new Problem(400,"Nhóm câu hỏi không hợp lệ.")
      const {words,unauthorizedIds}=await PersonalTestRepository.getVerifiedSelectedWordsForUser(user.id,vocabulary)
      if(unauthorizedIds.length)throw new Problem(403,"Không thể truy cập từ đã chọn.")
      const jobs=body.items.map(({plan})=>{
        const targets=deduplicateSelectedVocabulary(words.filter(w=>plan.ids.includes(w.id)))
        if(targets.length!==1)throw new Problem(403,"Không thể truy cập từ đã chọn.")
        return {plan,target:targets[0]}
      })
      const existing=await reserveMany(user.id,ids,body.prefetch)
      if(existing)return Response.json({questions:existing.map((q,i)=>visible(ids[i],q))})

      const abort=new AbortController()
      const signal=AbortSignal.any([req.signal,abort.signal,AbortSignal.timeout(135000)])
      const saved=new Map<number,ReturnType<typeof visible>>()
      async function run(publish:(questions:ReturnType<typeof visible>[])=>void){
        try{
          await generateBatch(jobs,signal,async slots=>{
            await saveBatch(pairUser,slots.map(s=>ids[s.index]),slots.map(s=>s.question))
            const questions=slots.map(({index,question})=>{
              const dto=visible(ids[index],question)
              saved.set(index,dto)
              return dto
            })
            publish(questions)
          })
        }catch(e){
          if(!saved.size)throw e
          metric("batchInterrupted",{requestId,count:saved.size,code:classifyError(e).code})
        }finally{
          const unused=ids.filter((_,i)=>!saved.has(i))
          if(unused.length)await releaseBatch(pairUser,unused).catch(()=>metric("releaseFailed",{requestId}))
        }
        metric("batch",{ms:Date.now()-start,prefetch:prefetchBatch,count:saved.size})
      }
      const pairUser=user.id
      const prefetchBatch=body.prefetch
      if(!req.headers.get("accept")?.includes("application/x-ndjson")){
        await run(()=>{})
        return Response.json({questions:Array.from(saved).sort(([i],[j])=>i-j).map(([,q])=>q)})
      }
      const encoder=new TextEncoder()
      return new Response(new ReadableStream({
        async start(controller){
          const send=(event:unknown)=>{
            if(!abort.signal.aborted)controller.enqueue(encoder.encode(JSON.stringify(event)+"\n"))
          }
          try{
            await run(questions=>send({type:"questions",questions}))
            send({type:"done",count:saved.size})
          }catch(e){
            const info=classifyError(e)
            metric("batchError",{requestId,code:info.code})
            send({type:"error",error:info.error,code:info.code,requestId})
          }finally{if(!abort.signal.aborted)controller.close()}
        },
        cancel(){abort.abort()}
      }),{headers:{"Content-Type":"application/x-ndjson; charset=utf-8","Cache-Control":"no-store, no-transform","X-Accel-Buffering":"no"}})
    }
    const pair:[string,string]=[user.id,body.id]
    if(body.action==="grade"){
      const q=await submit(...pair,body.selected)
      metric("grade",{ms:Date.now()-start})
      return Response.json(grade(q,body.selected))
    }
    if(body.action==="generate"){
      const {words,unauthorizedIds}=await PersonalTestRepository.getVerifiedSelectedWordsForUser(user.id,body.plan.ids)
      const targets=deduplicateSelectedVocabulary(words)
      if(unauthorizedIds.length || targets.length!==1) throw new Problem(403,"Không thể truy cập từ đã chọn.","FORBIDDEN_VOCABULARY",false)
      const existing=await reserve(...pair)
      if(existing) return Response.json(visible(body.id,existing))
      try {
        const q=await generate(targets[0],body.plan,AbortSignal.any([req.signal,AbortSignal.timeout(135000)]))
        await save(...pair,q)
        metric("generation",{ms:Date.now()-start,prefetch:body.prefetch,success:true})
        return Response.json(visible(body.id,q))
      } catch(e) {
        metric("generation",{prefetch:body.prefetch,success:false})
        await save(...pair,null).catch(()=>{})
        throw e
      }
    }
    const row=await claim(...pair)
    const abort=new AbortController()
    const signal=AbortSignal.any([req.signal,abort.signal,AbortSignal.timeout(48000)])
    const encoder=new TextEncoder()
    return new Response(new ReadableStream({
      async start(controller){
        const send=(event:Event)=>controller.enqueue(encoder.encode(JSON.stringify(event)+"\n"))
        try {
          const result=await analyze(row.payload,row.selected,signal,send)
          await finish(...pair,result)
          send(result ? {type:"done",diagnostic:row.diagnostic??result} : {type:"done"})
        } catch(e) {
          console.error("[lexico]", JSON.stringify({ event: "explainError", requestId, detail: e instanceof Error ? e.message : String(e) }))
          await finish(...pair).catch(()=>{})
          if(!abort.signal.aborted) send({type:"error"})
        } finally { if(!abort.signal.aborted) controller.close() }
      },
      cancel(){abort.abort()}
    }),{headers:{"Content-Type":"application/x-ndjson; charset=utf-8","Cache-Control":"no-store, no-transform","X-Accel-Buffering":"no"}})
  } catch(e) {
    if (req.signal.aborted || (e instanceof Error && (e.name === "AbortError" || e.message === "ResponseAborted"))) {
      return new Response(null, { status: 499 })
    }
    const info = classifyError(e)
    console.error("[lexico]", JSON.stringify({ event: "requestError", requestId, action, status: info.status, code: info.code, detail: info.detail }))
    return Response.json(
      { error: info.error, code: info.code, requestId, retryable: info.retryable },
      { status: info.status }
    )
  }
}
