"use client"
import {useEffect,useEffectEvent,useRef,useState,useMemo} from "react"
import Link from "next/link"
import {ArrowRight,CheckCircle2,CircleX,Loader2,LogOut,RefreshCw,TextSearch} from "lucide-react"
import {Button} from "@/components/ui/button"
import {cn} from "@/lib/utils"
import {formatCompactMeaning} from "@/lib/learning/distractor-generator"
import {batchLength,chooseBatch,shouldPrefetch,stats} from "./adaptive"
import {SessionSummary} from "./SessionSummary"
import {AnswerFeedback} from "./AnswerFeedback"
import {readBatch,readEvents,type Feedback,type Target,type Question,type Plan,type Grade,type Attempt} from "./protocol"

type Card={question:Question,plan:Plan}
async function post(body:unknown,signal:AbortSignal,accept="*/*"){
  const res=await fetch("/api/lexico",{method:"POST",headers:{Accept:accept,"Content-Type":"application/json"},body:JSON.stringify(body),signal})
  if(!res.ok){
    const payload = await res.json().catch(()=>null) as {error?:string}|null
    throw new Error(payload?.error || `Lỗi máy chủ (${res.status}). Hãy thử lại.`)
  }
  return res
}
const message=(e:unknown)=>e instanceof Error?e.message:"Kết nối bị gián đoạn."
function Spinner(){return <Loader2 className="size-4 animate-spin" aria-hidden/>}

export function LexicoSession({session,back}:{session:string,back:string}){
  const [targets,setTargets]=useState<Target[]>()
  useEffect(()=>{
    let selected:Target[]=[]
    try {selected=JSON.parse(sessionStorage.getItem("lexico:"+session)??"[]")} catch {}
    const timer=setTimeout(()=>setTargets(selected),0)
    return ()=>clearTimeout(timer)
  },[session])
  if(!targets) return <Spinner/>
  if(!targets.length) return <Link href={back}>Quay lại bộ từ để chọn từ luyện tập</Link>
  return <Practice targets={targets} back={back}/>
}

export function Practice({targets,back}:{targets:Target[],back:string}){
  const [history,setHistory]=useState<Attempt[]>([])
  const [subset,setSubset]=useState(targets)
  const [focus,setFocus]=useState<string[]>([])
  const [summary,setSummary]=useState(false)
  const [queue,setQueue]=useState<Card[]>([])
  const current=queue[0]
  const [retry,setRetry]=useState(0)
  const [generationError,setGenerationError]=useState("")
  const [gradeError,setGradeError]=useState("")
  const [pending,setPending]=useState("")
  const [analysisError,setAnalysisError]=useState(false)
  const [streaming,setStreaming]=useState(false)
  const [parts,setParts]=useState<Feedback>({})
  const analysis=useRef<AbortController|null>(null)
  const grading=useRef<AbortController|null>(null)
  const top=useRef<HTMLHeadingElement>(null)
  const report=useMemo(()=>stats(targets,history),[targets,history])
  const last=history.at(-1)
  const answer=current && last?.question.id===current.question.id?last:undefined
  const ready=queue[1]
  const [advanced,setAdvanced]=useState(0)
  const [revision,wake]=useState(0)
  const [loadingCount,setLoadingCount]=useState(batchLength(targets.length))
  const reserved=useRef(new Set<string>())
  const running=useRef(new Set<AbortController>())
  const finished=!!answer && advanced+1===subset.length

  function resetRequests(){
    for(const controller of running.current)controller.abort()
    running.current.clear()
    reserved.current.clear()
  }
  useEffect(()=>()=>{resetRequests();analysis.current?.abort();grading.current?.abort()},[])

  const requestBatch=useEffectEvent(async()=>{
    if(summary || running.current.size>=2 ||
       !shouldPrefetch(reserved.current.size,advanced,subset.length))return
    // Only halt auto-generation when the user has no buffered next question left.
    if(generationError && !ready)return
    const left=subset.filter(t=>!reserved.current.has(t.ids[0]))
    if(!left.length)return
    const items=chooseBatch(left,history,focus,queue).map(plan=>({id:crypto.randomUUID(),plan}))
    const prefetch=reserved.current.size>0
    const controller=new AbortController()
    const {signal}=controller
    const received=new Set<string>()
    running.current.add(controller)
    for(const item of items)reserved.current.add(item.plan.ids[0])
    setLoadingCount(items.length)
    if(!prefetch)setGenerationError("")
    try{
      const res=await post({action:"batch",items,prefetch},signal,"application/x-ndjson")
      await readBatch(res,questions=>{
        if(signal.aborted)return
        const cards:Card[]=[]
        for(const question of questions){
          const item=items.find(i=>i.id===question.id)
          if(!item||received.has(item.id))continue
          received.add(item.id)
          cards.push({question,plan:item.plan})
        }
        if(cards.length){
          setGenerationError("")
          setQueue(old=>[...old,...cards])
        }
      })
      if(!received.size)throw Error("Chưa nhận được câu hỏi. Hãy thử lại.")
    }catch(e){
      if(!signal.aborted&&!received.size)setGenerationError(message(e))
    }finally{
      if(!signal.aborted){
        running.current.delete(controller)
        for(const item of items)if(!received.has(item.id))reserved.current.delete(item.plan.ids[0])
        if(received.size)wake(n=>n+1)
      }
    }
  })

  // Moving to another question never cancels a stream that is still delivering cards.
  useEffect(()=>{
    const timer=setTimeout(()=>void requestBatch(),0)
    return ()=>clearTimeout(timer)
  },[advanced,revision,summary,retry])

  async function explain(id:string, grade:Grade, question:Question, retryOnly=false){
    analysis.current?.abort()
    const controller=new AbortController()
    analysis.current=controller
    const {signal}=controller
    const correct=grade.key===grade.selected
    const completed=question.sentence.replace("___",()=>question.options.find(o=>o.id===grade.key)!.text)
    const chunks:Feedback={}
    setParts({})
    setAnalysisError(false)
    setStreaming(true)
    try {
      const res=await post({action:"explain",id},signal)
      await readEvents(res.body!,event=>{
        if(signal.aborted)return
        if(event.type==="delta"){
          if(correct && event.section!=="translation")throw Error("Unexpected section")
          chunks[event.section]=(chunks[event.section]??"")+event.text
          setParts({...chunks})
        }else if(event.type==="done"){
          if(!chunks.translation?.trim() || (!correct && (!chunks.mistake_analysis?.trim() ||
            chunks.corrected_sentence!==completed || !event.diagnostic)))throw Error("Incomplete feedback")
          // A retry may refine the error category, but must not remove a scored attempt.
          if(!correct && event.diagnostic && !(retryOnly && event.diagnostic.invalid)){
            setHistory(old=>old.map(a=>a.question.id===id && !a.diagnostic?{...a,diagnostic:event.diagnostic}:a))
          }
        }
      })
    } catch {if(!signal.aborted)setAnalysisError(true)}
    finally {
      if(!signal.aborted)setStreaming(false)
    }
  }
  async function select(selected:string){
    if(!current||answer||grading.current) return
    const controller=new AbortController()
    grading.current=controller
    setPending(selected)
    setGradeError("")
    try{
      const id=current.question.id
      const grade:Grade=await (await post({action:"grade",id,selected},controller.signal)).json()
      if(controller.signal.aborted)return
      setHistory(old=>[...old,{...current,...grade,time:Date.now()}])
      void explain(id,grade,current.question)
    }catch(e){if(!controller.signal.aborted)setGradeError(message(e))}
    finally{if(!controller.signal.aborted){grading.current=null;setPending("")}}
  }
  function clear(){
    analysis.current?.abort()
    setParts({});setStreaming(false);setAnalysisError(false);setGradeError("")
    requestAnimationFrame(()=>{top.current?.focus({preventScroll:true});top.current?.scrollIntoView({block:"start"})})
  }
  function resume(list:Target[],topics:string[]=[]){
    resetRequests();clear();setQueue([]);setAdvanced(0);setLoadingCount(batchLength(list.length));setGenerationError("");setRetry(r=>r+1);setSubset(list);setFocus(topics);setSummary(false)
  }
  const q=current?.question
  const correct=report.valid.length-report.wrong.length
  const title="text-xs font-bold uppercase tracking-wide text-muted-foreground"
  return <section className="mx-auto w-full max-w-3xl space-y-5 px-3 py-5 pb-28 sm:px-6 [overflow-wrap:anywhere]">
    <header className="flex flex-wrap items-center justify-between gap-2">
      <h1 ref={top} tabIndex={-1} className="flex scroll-mt-4 items-center gap-2 text-lg font-bold outline-none"><TextSearch className="size-5 text-primary"/>Lexico-Grammar</h1>
      {!summary&&<Button variant="outline" disabled={!!pending} onClick={()=>{analysis.current?.abort();setSummary(true);setStreaming(false);if(streaming)setAnalysisError(true)}}><LogOut/>Kết thúc</Button>}
    </header>
    {!summary&&<div className="space-y-2">
      <div className="flex flex-wrap justify-between gap-2 text-sm font-medium">
        <span>{report.practiced.length}/{targets.length} từ đã luyện</span><span>{correct} đúng · {report.wrong.length} sai</span>
      </div>
      <progress aria-label="Số từ đã luyện" max={targets.length} value={report.practiced.length} className="block h-2 w-full overflow-hidden rounded-full accent-primary"/>
    </div>}
    {summary?<SessionSummary report={report} total={targets.length} count={history.length} back={back}
      onContinue={()=>{if(finished||subset!==targets||focus.length)resume(targets);else setSummary(false)}}
      onReview={()=>resume(report.review.map(w=>w.target))}
      onGrammar={()=>resume(targets,report.weakTopics)}/>:<>
      {q&&<div className="space-y-4 rounded-2xl border bg-card p-4 sm:p-6">
        <div className={title}>Câu {history.length+(answer?0:1)}</div>
        <p lang="en" className="text-lg font-semibold leading-relaxed sm:text-xl">{q.sentence}</p>
        <div className="grid gap-2 sm:grid-cols-2">
          {q.options.map(o=>{
            const ok=answer?.key===o.id
            const bad=!ok&&answer?.selected===o.id
            const meaning=formatCompactMeaning(answer?.meanings?.[o.id])
            return <button key={o.id} disabled={!!answer||!!pending} onClick={()=>select(o.id)}
              className={cn("flex min-h-14 items-center gap-3 rounded-xl border p-3 text-left font-medium transition-colors enabled:hover:border-primary focus-visible:ring-2 focus-visible:ring-ring",
              ok&&"border-emerald-500 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300",bad&&"border-rose-500 bg-rose-500/10 text-rose-800 dark:text-rose-300")}>
              <span className="text-sm font-bold">{o.id}</span>
              <span className="min-w-0 flex-1">
                <span lang="en">{o.text}</span>
                {meaning&&<span lang="vi" className={cn("mt-0.5 block break-words text-xs font-normal leading-snug",
                  !ok&&!bad&&"text-muted-foreground")}>{meaning}</span>}
              </span>
              {ok?<CheckCircle2 aria-label="Đáp án đúng" className="size-5"/>:bad?<CircleX aria-label="Bạn chọn sai" className="size-5"/>:pending===o.id?<Spinner/>:null}
            </button>
          })}
        </div>
        {gradeError&&<p role="alert">{gradeError} Hãy chọn lại cùng đáp án.</p>}
      </div>}
      {answer&&<AnswerFeedback answer={answer} parts={parts} loading={streaming} failed={analysisError}
        retry={()=>void explain(answer.question.id,answer,answer.question,true)}/>}
      {answer&&<div className="flex justify-end">
          <Button className="min-h-11" disabled={!ready&&!finished} onClick={()=>{if(finished){clear();setSummary(true)}else if(ready){
            clear()
            setQueue(old=>old.slice(1))
            setAdvanced(n=>n+1)
          }}}>{finished?"Xem tổng kết":!ready&&!generationError?<><Spinner/>Đang tải nhóm tiếp theo</>:<>Câu tiếp theo<ArrowRight/></>}</Button>
      </div>}
      {generationError&&!ready&&!finished?<div role="alert" className="space-y-2"><p>{generationError}</p><Button variant="outline" onClick={()=>{setGenerationError("");setRetry(r=>r+1)}}><RefreshCw/>Thử lại nhóm câu hỏi</Button></div>:!q&&<div role="status" className="flex items-center gap-2"><Spinner/>Đang tạo và kiểm tra {loadingCount} câu hỏi…</div>}
    </>}
  </section>
}
