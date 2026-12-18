import {it,vi,expect} from "vitest"
import {generate,generateBatch} from "./engine"
import {analyze} from "./analysis"
import {deduplicateSelectedVocabulary,type SelectableVocabularyWord} from "@/lib/personal-test/vocabulary-selection"

it.skipIf(process.env.LEXICO_BATCH_BENCH!=="1")("Cloudflare generates and reviews a live batch and streams feedback",async()=>{
  const size=process.env.LEXICO_BATCH_BENCH_SIZE==="19"?19:10
  const samples=[
    ["mitigate","giảm nhẹ"],["reluctance","sự miễn cưỡng"],["rectify","chấn chỉnh"],
    ["briskly","nhanh nhẹn"],["rampant","tràn lan"],["rapport","sự hòa hợp"],
    ["blunt","thẳng thừng"],["replicate","sao chép"],["scrutiny","sự xem xét kỹ lưỡng"],["anchor","neo giữ"],
    ["trajectory","quỹ đạo"],["infuriate","làm phẫn nộ"],["intruder","kẻ xâm nhập"],["dismantle","tháo dỡ"],
    ["delegate","giao phó"],["discrepancy","sự khác biệt"],["linger","nán lại"],["deter","ngăn chặn"],["timid","rụt rè"]
  ].slice(0,size)
  const words=deduplicateSelectedVocabulary(samples.map(([word,meaning],i)=>({
    id:String(i),word,meaning,set_id:"sample",set_title:"sample"
  } as SelectableVocabularyWord)))
  const start=Date.now()
  const questions=await generateBatch(words.map(target=>({target,plan:{
    difficulty:3,focus:"Collocations",ids:[],weak:"",avoid:[],mistakes:[]
  }})),AbortSignal.timeout(135000),async slots=>{
    console.info("Verified",slots.length,"after",Date.now()-start,"ms")
  })
  expect(questions.length).toBeGreaterThan(0)
  const q=questions[0]
  for(const selected of [q.correct_option_id,q.options.find(o=>o.id!==q.correct_option_id)!.id]){
    const sections=new Set<string>()
    await analyze(q,selected,AbortSignal.timeout(45000),e=>{
      if(e.type==="delta" && e.text.trim())sections.add(e.section)
    })
    expect([...sections].sort()).toEqual(selected===q.correct_option_id?["translation"]:["corrected_sentence","mistake_analysis","translation"])
  }
  expect(questions).toHaveLength(size)
},230000)

// Opt in with LEXICO_BENCH=1. Only synthetic vocabulary is sent. Review printed samples for linguistic quality.
it.skipIf(process.env.LEXICO_BENCH!=="1")("cold and warm provider samples",async()=>{
  const log=console.info
  const metrics:{event:string,task:string,ms:number,status:number,tokens:number,cost:number,valid:boolean}[]=[]
  const spy=vi.spyOn(console,"info").mockImplementation((tag,v)=>{if(tag==="[lexico]") metrics.push(JSON.parse(v))})
  let passed=0
  try{
    for(let i=0;i<6;i++){
      const [word,meaning]=[["mitigate","giảm nhẹ"],["account for","giải thích"],["reluctant","miễn cưỡng"]][i%3]
      const [target]=deduplicateSelectedVocabulary([{id:"sample",word,meaning,set_id:"sample",set_title:"sample"} as SelectableVocabularyWord])
      const signal=AbortSignal.timeout(60000)
      try{
        const q=await generate(target,{difficulty:4,focus:"Inversion",ids:[],weak:"",avoid:[],mistakes:[]},signal)
        let output=""
        const diagnostic=await analyze(q,q.options.find(o=>o.error!=="none")!.id,signal,e=>{if(e.type==="delta")output+=e.text})
        log(i?"warm":"cold",q.sentence,q.options,output,diagnostic)
        if(diagnostic && !diagnostic.invalid) passed++
      }catch{log("failed sample",i)}
    }
  }finally{spy.mockRestore()}
  for(const task of ["GENERATION","EXPLANATION","VERIFICATION"]){
    const rows=metrics.filter(m=>m.task===task)
    const times=(event:string)=>rows.filter(m=>m.event===event).map(m=>m.ms)
    const summary=(a:number[])=>({cold:a[0],warm:a.slice(1),median:a.toSorted((a,b)=>a-b)[Math.ceil(a.length/2)-1],p95:a.toSorted((a,b)=>a-b)[Math.ceil(a.length*.95)-1]})
    const usage=rows.filter(m=>m.event==="usage")
    log(task,{ttft:summary(times("firstToken")),total:summary(times("completion")),errors:rows.filter(m=>m.event==="providerError").length,
      limited:rows.filter(m=>m.status===429).length,cost:usage.map(m=>m.cost),
      tokensPerSecond:usage.map((m,i)=>1000*m.tokens/Math.max(1,times("completion")[i]-times("firstToken")[i]))})
  }
  log({passed,total:6,rejected:metrics.filter(m=>m.valid===false).length})
  expect(passed).toBe(6)
},400000)
