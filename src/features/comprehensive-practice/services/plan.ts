import { z } from "zod"
import { distributeWordsIntoSets, type DeduplicatedTargetWord } from "@/lib/personal-test/vocabulary-selection"
import { getQuestionKey, gradeVocabeeTest } from "@/lib/personal-test/vocabee-test-grader"
import type { VocabeeTestSet, OverallGradingResult, LexicoGrammarItem } from "@/types/vocabee-test"
import type { SetDraft } from "@/lib/personal-test/ai-generator"

export const stages=["Flashcards","Matching","Sentence Completion","Lexico-Grammar","Cloze Test","Learn","Kết quả"]
export const labels={pending:"Chưa mở khóa",generating:"Đang tạo bài",validating:"Đang kiểm tra",ready:"Sẵn sàng",in_progress:"Đang học",completed:"Hoàn thành",failed:"Lỗi tạo bài"}
const position=z.number().int().min(0).max(100)
export const progressSchema=z.object({
  stage:position.max(5), question:position,
  learn:z.object({
    totalWords:position.min(1), totalQuestions:z.number().int().positive(),
    correctCount:z.number().int().nonnegative(), wrongCount:z.number().int().nonnegative()
  }).optional(),
  answers:z.record(z.string().max(100),z.string().max(500)),
  index:position, flipped:z.boolean(), filter:z.enum(["all","not_remembered"]),
  showCompletion:z.boolean(), shuffledIds:z.array(z.string()).max(15).nullable(),
  assessments:z.record(z.string(),z.enum(["remembered","not_remembered"])),
  reviewed:z.array(z.string()).max(15)
})
export type Progress=z.infer<typeof progressSchema>
export type Bucket={
  id:string,words:DeduplicatedTargetWord[],status:keyof typeof labels,
  progress:Progress, checked:number, result?:OverallGradingResult, content?:VocabeeTestSet,
  updated:string, started?:string, generated?:string, lease?:string, expires?:number,
  draft?:Pick<SetDraft,"partA"|"sentence"|"cloze"> & {accepted:[number,LexicoGrammarItem][]}
  error?:string
}
export type Plan={version:1,created?:string,title:string,source:string,active:number,revision:number,sets:Bucket[],overall?:OverallGradingResult,lastWrite?:string}

export function plan(title:string,source:string,words:DeduplicatedTargetWord[]):Plan {
  return {version:1,title,source,active:0,revision:0,sets:distributeWordsIntoSets(words).map(words=>({
    id:crypto.randomUUID(),words,status:"pending",checked:0,updated:new Date().toISOString(),
    progress:{stage:0,question:0,answers:{},index:0,flipped:false,filter:"all",showCompletion:false,shuffledIds:null,assessments:{},reviewed:[]}
  }))}
}
export function canGenerate(p:Plan,i:number,retry:boolean,now=Date.now()){
  const b=p.sets[i]
  return !!b && p.active===i && !b.content && (b.status==="pending" ||
    (retry && b.status==="failed") || (["generating","validating"].includes(b.status) && (b.expires??0)<=now))
}
export function visible(p:Plan):Plan {
  const copy=structuredClone(p)
  for(const b of copy.sets){
    delete b.draft
    delete b.lease
    b.content?.exercises.forEach((e,i)=>{
      if(i<b.checked)return
      if(e.type==="matching"){
        const definitions=e.items.map(q=>q.definition).sort()
        e.items.forEach((q,j)=>{q.definition=definitions[j]; q.explanation=""})
      }else if(e.type==="lexico_grammar"){
        for(const q of e.items){
          if(b.progress.answers[getQuestionKey(0,i,e.type,q.id)]) continue
          Object.assign(q,{target_word:"",sourceVocabularyIds:[],translation:"",explanation:"",correct_option_id:"",grammar:null,usage_notes:[]})
          q.options.forEach(o=>{o.meaning="";o.explanation=""})
        }
      }else if(e.type!=="synonyms_matching"){
        for(const q of e.type==="cloze_test"?e.answers:e.items){q.answer="";q.explanation=""}
      }
    })
  }
  return copy
}
function requireValid(ok:unknown):asserts ok {if(!ok)throw new Error("invalid")}
export function advance(p:Plan,i:number,action:"save"|"submit"|"next",next:Progress){
  const b=p.sets[i]
  requireValid(b && i===p.active)
  if(action==="next"){
    requireValid(b.result && p.sets[i+1])
    p.active++
    p.sets[p.active].started=new Date().toISOString()
    return
  }
  requireValid(!b.result && next.stage<=b.checked+1 && (!next.stage || b.content))
  const finishingLearn=action==="submit" && next.stage===5
  if(finishingLearn){
    const stats=next.learn
    requireValid(b.checked===4 && stats && stats.totalWords===b.words.length &&
      stats.totalQuestions===stats.correctCount+stats.wrongCount && stats.correctCount>=2*stats.totalWords)
  }else requireValid(!next.learn)
  const ids=b.words.map(w=>w.sourceVocabularyIds[0])
  requireValid([...next.reviewed,...Object.keys(next.assessments),...next.shuffledIds??[]].every(id=>ids.includes(id)))
  requireValid(next.index<ids.length && (!next.shuffledIds || new Set(next.shuffledIds).size===ids.length))
  const valid=new Set<string>()
  for(const [j,e] of b.content?.exercises.entries()??[]){
    const items=e.type==="cloze_test"?e.answers:e.items
    const used=new Set<string>()
    if(j===next.stage-1)requireValid(next.question<items.length)
    for(const q of items){
      const key=getQuestionKey(0,j,e.type,q.id)
      valid.add(key)
      const old=b.progress.answers[key], value=next.answers[key]
      if(j!==b.checked || b.progress.stage!==j+1 || (old && e.type==="lexico_grammar"))requireValid(old===value)
      if(value && e.type==="lexico_grammar")requireValid(/^[A-D]$/.test(value))
      if(value && e.type==="matching"){
        requireValid(e.items.some(m=>m.definition===value) && !used.has(value))
        used.add(value)
      }
      if(action==="submit" && j===b.checked)requireValid(value?.trim())
    }
  }
  requireValid(Object.keys(next.answers).every(k=>valid.has(k)))
  if(action==="submit")requireValid(b.progress.stage===next.stage)
  b.progress=next
  if(next.stage)b.status="in_progress"
  if(action!=="submit")return
  requireValid(b.content && next.stage===b.checked+1 && b.progress.stage>0)
  if(!finishingLearn){
    b.checked++
    if(b.checked===4){
      next.stage=5
      next.question=0
    }
    return
  }
  const test={schema:"vocabee-test-v2" as const,title:p.title,total_sets:1,total_words:b.words.length,sets:[b.content]}
  b.result=gradeVocabeeTest(test,next.answers)
  b.status="completed"
  next.stage=6
  if(i+1===p.sets.length){
    const answers:Record<string,string>={}
    p.sets.forEach((set,j)=>{
      for(const [key,value] of Object.entries(set.progress.answers))answers[key.replace(/^s0_/,"s"+j+"_")]=value
    })
    p.overall=gradeVocabeeTest({...test,total_sets:p.sets.length,total_words:p.sets.flatMap(s=>s.words).length,sets:p.sets.map(s=>s.content!)},answers)
  }
}
