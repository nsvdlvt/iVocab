import {z} from "zod"
import {gapSentence,optionId,validLexicoKey} from "@/lib/personal-test/vocabee-test-schema"
import {shuffle} from "@/lib/personal-test/lexico-generator"
import {normalizeTargetToken} from "@/lib/personal-test/word-forms"
import type {DeduplicatedTargetWord} from "@/lib/personal-test/vocabulary-selection"
import {complete,metric} from "./provider"
import {errors,topics,type Plan,type Grade,type Question} from "./protocol"

const short = z.string().trim().min(1).max(180)
export const candidate=z.object({
  sentence:gapSentence.min(15).max(800),topic:z.enum(topics),
  options:z.array(z.object({id:optionId,text:short,meaning:short,error:z.enum([...errors,"none"])})).length(4),
  correct_option_id:optionId
})
const review=z.object({acceptable:z.array(optionId),valid:z.boolean(),reason:z.string()})
export type Stored = z.infer<typeof candidate> & {word:string,meaning:string,context:string,plan:Plan}
function json(raw:string) {return JSON.parse(raw.trim().replace(/^\x60{3}(?:json)?\s*|\x60{3}$/gi,""))}

export const writePrompt = `Write ONE original natural English HSG contextual MCQ. One ___ gap. Correct answer uses given sense of target, inflect if required. Never ask definitions/translations or give hints. Use focus if natural, vary previous contexts. Adapt to weak category. Level 1 foundation, 2 intermediate, 3 upper intermediate, 4 advanced, 5 gifted. Increase nuance, register, syntax and distractor plausibility, not length. Test collocations, idioms, phrasal verbs, forms or fine semantic distinctions. Three plausible but clearly indefensible confusables. JSON only:
{"sentence":"...","topic":"...","options":[{"id":"A","text":"...","meaning":"Vietnamese","error":"..."}],"correct_option_id":"A"}
All four IDs A B C D. Correct error none, others one of ${errors}. Actual topic exactly one of ${topics}.`
export const verifyPrompt = `Independently solve as a bilingual HSG examiner. Substitute all choices. Return JSON only {"acceptable":["B"],"valid":true,"reason":""}. Include ALL defensible IDs. Reject unnatural English, wrong sense, poor distractors, mistranslations, giveaways, wrong grammar topic, ambiguity or repeated contexts. Give brief repair reason if invalid.`

export async function generate(target:DeduplicatedTargetWord,plan:Plan,signal:AbortSignal):Promise<Stored> {
  const data={word:target.word.slice(0,140),meaning:[target.meaning,...target.alternativeMeanings].join(" / ").slice(0,500),
    context:target.example?.slice(0,350)??""}
  let repair=""
  for(let i=0;i<3;i++){
    const raw=await complete("GENERATION",writePrompt,{...data,...plan,ids:undefined,repair},signal)
    try {
      const q=candidate.parse(json(raw))
      if(!validLexicoKey({...q,target_word:data.word}) ||
        q.options.some(o=>(o.error==="none")!==(o.id===q.correct_option_id)) ||
        plan.avoid.some(s=>normalizeTargetToken(s)===normalizeTargetToken(q.sentence))) throw new Error("Invalid key or duplicate")
      const started=Date.now()
      const verdict=review.parse(json(await complete("VERIFICATION",verifyPrompt,{...data,
        sentence:q.sentence,topic:q.topic,options:q.options.map(({id,text,meaning})=>({id,text,meaning})),avoid:plan.avoid},signal)))
      metric("validation",{ms:Date.now()-started,ambiguous:verdict.acceptable.length>1})
      if(verdict.valid && verdict.acceptable.length===1 && verdict.acceptable[0]===q.correct_option_id){
        metric("candidate",{valid:true})
        return {...q,...data,options:shuffle(q.options),plan}
      }
      repair=verdict.reason.slice(0,250)
    } catch(e) {
      if(!(e instanceof SyntaxError || e instanceof z.ZodError || (e instanceof Error && e.message==="Invalid key or duplicate"))) throw e
      repair="New context, exact schema, unique choices and correct target form."
    }
    metric("candidate",{valid:false})
  }
  throw new Error("Unverified question")
}
export function visible(id:string,q:Stored):Question {
  return {id,sentence:q.sentence,options:q.options.map(({id,text})=>({id,text}))}
}
export function grade(q:Stored,selected:string):Grade {
  const option=q.options.find(o=>o.id===selected)
  if(!option) throw new Error("Unknown selection")
  return {selected,key:q.correct_option_id,word:q.word,topic:q.topic,category:option.error,
    meanings:Object.fromEntries(q.options.map(o=>[o.id,o.meaning]))}
}
