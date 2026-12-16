import {it,vi,expect} from "vitest"
import {generate} from "./engine"
import {analyze} from "./analysis"
import {deduplicateSelectedVocabulary,type SelectableVocabularyWord} from "@/lib/personal-test/vocabulary-selection"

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
