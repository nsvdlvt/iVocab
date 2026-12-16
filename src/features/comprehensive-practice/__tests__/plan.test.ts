import {expect,it} from "vitest"
import {plan,visible,advance,canGenerate, type Bucket} from "../services/plan"
import {generateAndValidateSingleSet,type SetDraft} from "@/lib/personal-test/ai-generator"
import {buildValidSetJson,lexicoResponse} from "@/lib/personal-test/__tests__/generation-fixtures"
import {getQuestionKey} from "@/lib/personal-test/vocabee-test-grader"

function make(n=45){
  return plan("Practice","source",Array.from({length:n},(_,i)=>({
    word:"target"+i,normalizedWord:"target"+i,meaning:"nghĩa",alternativeMeanings:[],
    ipa:null,partOfSpeech:"verb",example:null,exampleTranslation:null,synonyms:[],note:null,
    difficulty:null,sourceVocabularyIds:["v"+i],sourceSetIds:["source"],sourceSetTitles:["Practice"]
  })))
}
async function generate(b:Bucket,i:number){
  const words=b.words.map(w=>w.word)
  const fixture=buildValidSetJson(i+1,words.slice(0,12))
  fixture.exercises[1]=buildValidSetJson(i+1,words.slice(-12)).exercises[1]
  fixture.exercises[3]=buildValidSetJson(i+1,[...words.slice(0,3),...words.slice(12),...words.slice(3,7)]).exercises[3]
  b.content=await generateAndValidateSingleSet({accepted:new Map()},i,3,b.words,async prompt=>
    prompt.startsWith("LEXICO")?lexicoResponse(prompt):JSON.stringify(fixture),undefined,async()=>{})
  b.status="ready"
}
it("keeps 45 flashcards in three buckets and fences stale generation",()=>{
  const p=make()
  expect(p.sets.map(s=>s.words.length)).toEqual([15,15,15])
  expect(p.sets.map((_,i)=>canGenerate(p,i,false))).toEqual([true,false,false])
  const b=p.sets[0]
  b.status="generating";b.expires=200
  expect(canGenerate(p,0,true,100)).toBe(false)
  expect(canGenerate(p,0,false,201)).toBe(true)
  b.status="failed"
  expect(canGenerate(p,0,false)).toBe(false)
  expect(canGenerate(p,0,true)).toBe(true)
  expect(()=>advance(p,0,"next",b.progress)).toThrow()
  expect(()=>advance(p,0,"save",{...b.progress,stage:1})).toThrow()
})
it("restores drafts, reveals only submitted keys, gates continuation and grades saved sets",async()=>{
  let p=make()
  for(let i=0;i<3;i++){
    expect(canGenerate(p,i,false)).toBe(true)
    await generate(p.sets[i],i)
    expect(canGenerate(p,i,true)).toBe(false)
    const lex=visible(p).sets[i].content!.exercises[2]
    expect(lex.type==="lexico_grammar"&&lex.items[0].correct_option_id).toBe("")
    for(let j=0;j<4;j++){
      const b=p.sets[i]
      advance(p,i,"save",{...b.progress,stage:j+1})
      const e=b.content!.exercises[j]
      const answers={...b.progress.answers}
      for(const q of e.type==="cloze_test"?e.answers:e.items){
        const key=getQuestionKey(0,j,e.type,q.id)
        answers[key]="definition" in q?q.definition:"answer" in q?q.answer:"correct_option_id" in q?q.correct_option_id:""
      }
      advance(p,i,"save",{...b.progress,answers})
      p=JSON.parse(JSON.stringify(p))
      expect(p.sets[i].progress.answers).toEqual(answers)
      advance(p,i,"submit",structuredClone(p.sets[i].progress))
      expect(()=>advance(p,i,"save",{...p.sets[i].progress,answers:{}})).toThrow()
    }
    p=JSON.parse(JSON.stringify(p))
    const progress=p.sets[i].progress
    expect(progress.stage).toBe(5)
    expect(p.sets[i].result).toBeUndefined()
    expect(p.overall).toBeUndefined()
    expect(()=>advance(p,i,"next",progress)).toThrow()
    expect(()=>advance(p,i,"submit",progress)).toThrow()
    const learn={totalWords:15,totalQuestions:31,correctCount:30,wrongCount:1}
    expect(()=>advance(p,i,"submit",{...progress,learn:{...learn,totalWords:1}})).toThrow()
    advance(p,i,"submit",{...progress,learn})
    expect(p.sets[i].progress.stage).toBe(6)
    expect(p.sets[i].result?.score).toBe(100)
    expect(canGenerate(p,i+1,false)).toBe(false)
    if(i<2)advance(p,i,"next",p.sets[i].progress)
  }
  expect(p.overall?.score).toBe(100)
  expect(p.overall?.setSummaries).toHaveLength(3)
})
it("reuses validated exercises and verified batches after interruption",async()=>{
  const b=make(3).sets[0]
  const fixture=buildValidSetJson(1,b.words.map(w=>w.word))
  const draft:SetDraft={accepted:new Map()}
  const broken=structuredClone(fixture)
  broken.exercises.pop()
  await expect(generateAndValidateSingleSet(draft,0,1,b.words,async prompt=>
    prompt.startsWith("LEXICO")?lexicoResponse(prompt):JSON.stringify(broken),undefined,async()=>{})).rejects.toThrow()
  expect(draft.sentence).toBeDefined()
  expect(draft.accepted.size).toBe(3)
  const calls:string[]=[]
  await generateAndValidateSingleSet(draft,0,1,b.words,async prompt=>{
    calls.push(prompt)
    return JSON.stringify({cloze_test:fixture.exercises[3]})
  },undefined,async()=>{})
  expect(calls).toHaveLength(1)
  expect(calls[0]).toContain("ONLY cloze_test")
})
