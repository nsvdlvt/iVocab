import {z} from "zod"
import {createClient} from "@/lib/supabase/server"
import {PersonalTestRepository} from "@/repositories/personal-test.repository"
import {deduplicateSelectedVocabulary} from "@/lib/personal-test/vocabulary-selection"
import {optionId} from "@/lib/personal-test/vocabee-test-schema"
import {grade,generate,visible} from "@/features/lexico/engine"
import {analyze} from "@/features/lexico/analysis"
import {metric} from "@/features/lexico/provider"
import {topics,type Event} from "@/features/lexico/protocol"
import {reserve,save,submit,claim,finish,Problem} from "@/features/lexico/storage"

export const runtime="nodejs"
export const maxDuration=150
const id=z.uuid()
const request=z.discriminatedUnion("action",[
  z.object({action:z.literal("generate"),id,prefetch:z.boolean(),plan:z.object({
    ids:z.array(id).min(1).max(100),difficulty:z.number().int().min(1).max(5),focus:z.enum(topics),
    weak:z.string().max(60),avoid:z.array(z.string().max(800)).max(10),mistakes:z.array(z.string().max(400)).max(3)
  })}),
  z.object({action:z.literal("grade"),id,selected:optionId}),
  z.object({action:z.literal("explain"),id})
])
export async function POST(req:Request){
  const start=Date.now()
  try {
    const auth=await createClient()
    const {data:{user}}=await auth.auth.getUser()
    if(!user) throw new Problem(401,"Vui lòng đăng nhập.")
    const parsed=request.safeParse(await req.json().catch(()=>null))
    if(!parsed.success) throw new Problem(400,"Dữ liệu không hợp lệ.")
    const body=parsed.data
    const pair:[string,string]=[user.id,body.id]
    if(body.action==="grade"){
      const q=await submit(...pair,body.selected)
      metric("grade",{ms:Date.now()-start})
      return Response.json(grade(q,body.selected))
    }
    if(body.action==="generate"){
      const {words,unauthorizedIds}=await PersonalTestRepository.getVerifiedSelectedWordsForUser(user.id,body.plan.ids)
      const targets=deduplicateSelectedVocabulary(words)
      if(unauthorizedIds.length || targets.length!==1) throw new Problem(403,"Không thể truy cập từ đã chọn.")
      const existing=await reserve(...pair)
      if(existing) return Response.json(visible(body.id,existing))
      try {
        const q=await generate(targets[0],body.plan,AbortSignal.any([req.signal,AbortSignal.timeout(135000)]))
        await save(...pair,q)
        metric("generation",{ms:Date.now()-start,prefetch:body.prefetch,success:true})
        return Response.json(visible(body.id,q))
      } catch(e) {
        metric("generation",{prefetch:body.prefetch,success:false})
        await save(...pair,null)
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
          send({type:"done",diagnostic:row.diagnostic??result})
        } catch {
          await finish(...pair).catch(()=>{})
          if(!abort.signal.aborted) send({type:"error"})
        } finally { if(!abort.signal.aborted) controller.close() }
      },
      cancel(){abort.abort()}
    }),{headers:{"Content-Type":"application/x-ndjson; charset=utf-8","Cache-Control":"no-store, no-transform","X-Accel-Buffering":"no"}})
  } catch(e) {
    const known=e instanceof Problem
    return Response.json({error:known?e.message:"Không thể kết nối dịch vụ luyện tập. Hãy thử lại."},{status:known?e.status:503})
  }
}
