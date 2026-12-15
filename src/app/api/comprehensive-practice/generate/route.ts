import { z } from "zod"
import { createClient } from "@/lib/supabase/server"
import { mutate } from "@/features/comprehensive-practice/services/store"
import { canGenerate, type Bucket } from "@/features/comprehensive-practice/services/plan"
import { generateAndValidateSingleSet, type SetDraft } from "@/lib/personal-test/ai-generator"
import { validateVocabeeTestJson } from "@/lib/personal-test/vocabee-test-validator"
import { acquireGenerationSlot,releaseGenerationSlot } from "@/lib/personal-test/rate-limit"

export const maxDuration=300
const input=z.object({id:z.string().uuid(),index:z.number().int().nonnegative(),retry:z.boolean()})
export async function POST(req:Request){
  const {data:{user}}=await (await createClient()).auth.getUser()
  if(!user)return new Response(null,{status:401})
  const parsed=input.safeParse(await req.json().catch(()=>null))
  if(!parsed.success)return new Response(null,{status:400})
  const {id,index,retry}=parsed.data
  const lease=crypto.randomUUID()
  const renew=()=>Date.now()+90000
  const {state,changed}=await mutate(user.id,id,p=>{
    if(!canGenerate(p,index,retry))return false
    Object.assign(p.sets[index],{status:"generating",lease,expires:renew()})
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
    })
  }catch{
    await update(current=>{
      current.status=req.signal.aborted?"pending":"failed"
      delete current.lease
      delete current.expires
    })
  }finally{
    clearInterval(timer)
    if(slot.allowed)releaseGenerationSlot(user.id)
  }
  return new Response(null,{status:204})
}