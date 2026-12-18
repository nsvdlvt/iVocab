import {z} from "zod"
import {gapSentence,optionId,validLexicoKey} from "@/lib/personal-test/vocabee-test-schema"
import {shuffle} from "@/lib/personal-test/lexico-generator"
import {normalizeTargetToken} from "@/lib/personal-test/word-forms"
import type {DeduplicatedTargetWord} from "@/lib/personal-test/vocabulary-selection"
import {complete,metric,ProviderError} from "./provider"
import {errors,topics,type Plan,type Grade,type Question} from "./protocol"

const short = z.string().trim().min(1).max(180)
export const candidate=z.object({
  sentence:gapSentence.min(15).max(800),topic:z.enum(topics),
  options:z.array(z.object({id:optionId,text:short,meaning:short,error:z.enum([...errors,"none"])})).length(4),
  correct_option_id:optionId
})
const review=z.object({acceptable:z.array(optionId),valid:z.boolean(),reason:z.string()})
export type Stored = z.infer<typeof candidate> & {word:string,meaning:string,context:string,plan:Plan}

const errorAliases: Record<string, typeof errors[number]> = {
  noun_vs_adjective: "word_formation",
  part_of_speech: "word_formation",
  pos: "word_formation",
  form: "word_formation",
  word_form: "word_formation",
  meaning: "vocabulary_recognition",
  definition: "vocabulary_recognition",
  vocab: "vocabulary_recognition",
  tense_sequence: "tense",
  verb_patterns: "verb_pattern",
  phrasal_verbs: "phrasal_verb",
  idioms: "idiom",
  prepositions: "preposition",
  collocations: "collocation",
  sentence_structure: "structure",
}

function json(raw:string) {
  const cleaned = raw.trim().replace(/^\x60{3}(?:json)?\s*|\x60{3}$/gi,"").trim()
  try { return JSON.parse(cleaned) } catch {
    const start = cleaned.indexOf("{")
    const end = cleaned.lastIndexOf("}")
    if (start !== -1 && end > start) return JSON.parse(cleaned.slice(start, end + 1))
    throw new SyntaxError("Invalid JSON response")
  }
}

function normalizeCandidate(raw: unknown, fallbackTopic: string) {
  if (!raw || typeof raw !== "object") return raw
  const obj = raw as Record<string, unknown>
  const sentence = typeof obj.sentence === "string" ? obj.sentence.replace(/_{3,}/g, "___") : obj.sentence
  const rawTopic = typeof obj.topic === "string" ? obj.topic.trim() : ""
  const matchedTopic = topics.find(t => t.toLowerCase() === rawTopic.toLowerCase())
    ?? (topics.includes(fallbackTopic as typeof topics[number]) ? fallbackTopic : rawTopic)
  const correctId = typeof obj.correct_option_id === "string" ? obj.correct_option_id.trim().toUpperCase() : obj.correct_option_id
  const options = Array.isArray(obj.options) ? obj.options.map((opt,index) => {
    if (!opt || typeof opt !== "object") return opt
    const o = Array.isArray(opt)
      ? {id:"ABCD"[index],text:opt[0],meaning:opt[1],error:opt[2]}
      : opt as Record<string, unknown>
    const id = typeof o.id === "string" ? o.id.trim().toUpperCase() : o.id
    const rawErr = typeof o.error === "string" ? o.error.trim().toLowerCase() : ""
    let error: string = "grammar"
    if (id === correctId) {
      error = "none"
    } else if (errors.includes(rawErr as typeof errors[number])) {
      error = rawErr
    } else if (rawErr in errorAliases) {
      error = errorAliases[rawErr]
    }
    return { ...o, id, error }
  }) : obj.options
  return { ...obj, sentence, topic: matchedTopic, correct_option_id: correctId, options }
}

export const writePrompt = `Write ONE original natural English HSG contextual MCQ. Use exactly three underscores ___ for the single gap. Correct answer uses given sense of target, inflecting verb/noun/adjective form as grammar requires (e.g. gerund -ing after "stop/avoid", past participle, plural). Never force an ungrammatical base form. Never ask definitions/translations or give hints. Use focus if natural, vary previous contexts. Adapt to weak category. Level 1 foundation, 2 intermediate, 3 upper intermediate, 4 advanced, 5 gifted. Increase nuance, register, syntax and distractor plausibility, not length. Test collocations, idioms, phrasal verbs, forms or fine semantic distinctions. All 4 options A, B, C, D must be distinct; meaning must be an actual Vietnamese translation. Three plausible but clearly indefensible confusables (never use synonyms that could also fit the blank). JSON only:
{"sentence":"...","topic":"...","options":[{"id":"A","text":"...","meaning":"Nghĩa tiếng Việt","error":"..."}],"correct_option_id":"A"}
All four IDs A B C D. Correct error none, others one of ${errors}. Actual topic exactly one of ${topics}.`
export const verifyPrompt = `Independently solve as a bilingual HSG examiner. Substitute EVERY choice into ___. Check verb patterns, gerunds/infinitives (e.g. "Stop ___" requires -ing), tense, agreement, collocations, and prepositions. Return JSON only {"acceptable":["B"],"valid":true,"reason":""}. Include ALL grammatically & semantically defensible IDs (empty [] if none fits). Reject ungrammatical keys, unnatural English, wrong sense, poor distractors, mistranslations, giveaways, ambiguity or repeated contexts. Give brief repair reason if invalid.`

export async function generate(target:DeduplicatedTargetWord,plan:Plan,signal:AbortSignal,attempts=4):Promise<Stored> {
  const data={word:target.word.slice(0,140),meaning:[target.meaning,...target.alternativeMeanings].join(" / ").slice(0,500),
    context:target.example?.slice(0,350)??""}
  let repair=""
  let lastReason="Unverified question"
  for(let i=0;i<attempts;i++){
    const raw=await complete("GENERATION",writePrompt,{...data,...plan,ids:undefined,repair},signal)
    try {
      const q=candidate.parse(normalizeCandidate(json(raw), plan.focus))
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
      lastReason = verdict.reason || "Verification rejected candidate"
      const rejectedDistractors = q.options.filter(o => o.id !== q.correct_option_id).map(o => o.text).join(", ")
      repair=`Rejected distractors [${rejectedDistractors}]: ${lastReason.slice(0,180)}. Use completely different non-synonymous distractors.`
    } catch(e) {
      if(!(e instanceof SyntaxError || e instanceof z.ZodError || (e instanceof Error && e.message==="Invalid key or duplicate"))) throw e
      lastReason = e instanceof z.ZodError
        ? e.issues.map(issue => `${issue.path.join(".")}: ${issue.message}`).join("; ")
        : e.message
      repair=`Fix: ${lastReason.slice(0,180)}. Use exact ___ gap, 4 unique choices, and correct target word form.`
    }
    metric("candidate",{valid:false,attempt:i+1,reason:lastReason.slice(0,180)})
  }
  throw new ProviderError("AI_INVALID_RESPONSE", "AI chưa tạo được câu hỏi đạt chuẩn. Hãy thử lại.", 502, true, lastReason)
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

type Job={target:DeduplicatedTargetWord,plan:Plan}
const batchPrompt = `Write one natural English HSG MCQ per numeric slot. Compact JSON only:
{"items":[{"slot":1,"sentence":"The new safeguards will ___ the risk of injury.","topic":"Collocations","options":[["mitigate","giảm nhẹ","none"],["provoke","kích động","collocation"],["arouse","khơi dậy","collocation"],["ease off","dịu đi","phrasal_verb"]],"correct_option_id":"A"}]}.
Four unique options in A,B,C,D order as [English,Vietnamese,error]. Vary the correct letter. Preserve exact slot IDs. Use the supplied target word as the key, inflecting its grammatical form whenever syntax requires (e.g. gerund -ing after "stop/avoid/keep", past tense/participle, plural). Replace it with exactly one ___ gap. No target outside the gap. Unique context, appropriate difficulty and focus. Three plausible but unambiguously wrong distractors. Error none only for the key, otherwise one of ${errors}. Topic one of ${topics}.`
const batchReview = `Independently solve each question as a bilingual English examiner. Substitute EVERY option into ___ and verify grammar (e.g. gerund -ing after "stop/avoid", tense, agreement, collocation). Return ONLY {"items":[{"slot":1,"acceptable":["A"],"valid":true,"reason":""}]} with each exact numeric slot once, even for one question. List ALL defensible option IDs after substitution (empty [] if none fits grammatically). Reject ungrammatical keys, ambiguous, unnatural, mistranslated, off-topic or giveaway questions. Give at most 12 words of repair advice if invalid.`

function rows(raw:string,slots:number[]){
  try{
    const obj=json(raw)
    const items:unknown[]=Array.isArray(obj)?obj:Array.isArray(obj?.items)?obj.items:[obj]
    return items.flatMap((item:unknown)=>{
      const parsed=z.object({slot:z.coerce.number().int().optional()}).passthrough().safeParse(item)
      if(!parsed.success)return []
      const slot=parsed.data.slot??(slots.length===1 && items.length===1?slots[0]:undefined)
      return slot!==undefined && slots.includes(slot)?[{...parsed.data,slot}]:[]
    })
  }catch{return []}
}

export type VerifiedSlot={index:number,question:Stored}
export async function generateBatch(jobs:Job[],signal:AbortSignal,onReady?:(slots:VerifiedSlot[])=>Promise<void>):Promise<Stored[]>{
  const entries=jobs.map(({target,plan},i)=>({
    slot:i+1,plan,repair:"",
    data:{word:target.word.slice(0,140),meaning:[target.meaning,...target.alternativeMeanings].join(" / ").slice(0,500),context:target.example?.slice(0,250)??""}
  }))
  const accepted=new Map<number,Stored>()
  const seen=new Set(jobs.flatMap(j=>j.plan.avoid).map(s=>normalizeTargetToken(s)))
  for(let round=0;round<4 && accepted.size<jobs.length;round++){
    const pending=entries.filter(e=>!accepted.has(e.slot))
    signal.throwIfAborted()
    const verified:VerifiedSlot[]=[]
    // Switch to the existing single-question generator for a stubborn final slot.
    if(round>=2 && pending.length===1){
      const e=pending[0]
      const avoid=[...e.plan.avoid,...Array.from(accepted.values(),q=>q.sentence)]
      try{
        const single=await generate(jobs[e.slot-1].target,{...e.plan,avoid},signal,2)
        if(!seen.has(normalizeTargetToken(single.sentence))){
          const question={...single,plan:e.plan}
          accepted.set(e.slot,question)
          verified.push({index:e.slot-1,question})
        }
      }catch(error){
        if(!(error instanceof ProviderError && error.code==="AI_INVALID_RESPONSE"))throw error
      }
      if(verified.length)await onReady?.(verified)
      break
    }
    const input=pending.map(({slot,plan,data,repair})=>({slot,...data,focus:plan.focus,difficulty:plan.difficulty,weak:plan.weak,mistakes:plan.mistakes,repair}))
    const generated=rows(await complete("GENERATION",batchPrompt,{
      items:input,avoid:[...new Set([...pending.flatMap(e=>e.plan.avoid),...Array.from(accepted.values(),q=>q.sentence)])].slice(-20)
    },signal,undefined,Math.min(4800,Math.max(1000,pending.length*450))),pending.map(e=>e.slot))
    const checks=[]
    for(const entry of pending){
      const {slot,plan,data}=entry
      const matches=generated.filter(q=>q.slot===slot)
      const result=candidate.safeParse(normalizeCandidate(matches[0],plan.focus))
      if(matches.length!==1 || !result.success || !validLexicoKey({...result.data,target_word:data.word}) ||
         seen.has(normalizeTargetToken(result.data.sentence))){
        entry.repair="Use the exact target form, one ___, a new context, and 4 unique choices."
        continue
      }
      const q=result.data
      checks.push({entry,q})
    }
    metric("batchCandidates",{round,requested:pending.length,parsed:generated.length,eligible:checks.length})
    if(!checks.length)continue
    const reviews=rows(await complete("VERIFICATION",batchReview,{items:checks.map(({entry,q})=>({
      slot:entry.slot,...entry.data,sentence:q.sentence,topic:q.topic,options:q.options.map(({id,text,meaning})=>({id,text,meaning}))
    }))},signal,undefined,Math.max(600,checks.length*140)),checks.map(c=>c.entry.slot))
    for(const {entry,q} of checks){
      const verdicts=reviews.filter(r=>r.slot===entry.slot)
      const v=review.safeParse(verdicts[0])
      const sentence=normalizeTargetToken(q.sentence)
      if(verdicts.length!==1 || !v.success || !v.data.valid || v.data.acceptable.length!==1 ||
        v.data.acceptable[0]!==q.correct_option_id || seen.has(sentence)){
        entry.repair=(v.success && v.data.reason.slice(0,160)) || "Change the context and distractors. Only one answer may fit."
        continue
      }
      seen.add(sentence)
      const question={...q,...entry.data,plan:entry.plan,options:shuffle(q.options)}
      accepted.set(entry.slot,question)
      verified.push({index:entry.slot-1,question})
    }
    if(verified.length)await onReady?.(verified)
    metric("batchValidation",{round,accepted:accepted.size,total:jobs.length})
  }
  if(!accepted.size)throw new ProviderError("AI_INVALID_RESPONSE","Chưa có câu nào đạt kiểm duyệt. Hãy thử lại.",502,true)
  return entries.flatMap(e=>accepted.get(e.slot)??[])
}
