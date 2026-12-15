"use client"
import {useEffect,useRef,useState,useMemo} from "react"
import Link from "next/link"
import {ArrowRight,CheckCircle2,CircleX,Loader2,LogOut,RefreshCw,TextSearch} from "lucide-react"
import {Button} from "@/components/ui/button"
import {cn} from "@/lib/utils"
import {choose,right,stats,confusion} from "./adaptive"
import {readEvents,sections,type Target,type Question,type Plan,type Grade,type Attempt} from "./protocol"

type Card={question:Question,plan:Plan}
async function post(body:unknown,signal:AbortSignal){
  const res=await fetch("/api/lexico",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),signal})
  if(!res.ok) throw new Error((await res.json()).error)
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
  const [current,setCurrent]=useState<Card>()
  const [buffer,setBuffer]=useState<(Card & {signature:string})>()
  const [retry,setRetry]=useState(0)
  const [generationError,setGenerationError]=useState("")
  const [gradeError,setGradeError]=useState("")
  const [pending,setPending]=useState("")
  const [analysisError,setAnalysisError]=useState(false)
  const [streaming,setStreaming]=useState(false)
  const [parts,setParts]=useState<string[]>([])
  const analysis=useRef<AbortController|null>(null)
  const grading=useRef<AbortController|null>(null)
  const top=useRef<HTMLHeadingElement>(null)
  const report=useMemo(()=>stats(targets,history),[targets,history])
  const plan=useMemo(()=>choose(subset,history,focus),[subset,history,focus])
  const last=history.at(-1)
  const answer=current && last?.question.id===current.question.id?last:undefined
  const prefetch=!!answer
  const need=!current||prefetch
  const key=JSON.stringify([plan.ids,plan.focus,plan.difficulty,plan.weak,history.length,retry])
  const ready=buffer?.signature===key?buffer:undefined

  useEffect(()=>()=>{analysis.current?.abort();grading.current?.abort()},[])
  useEffect(()=>{
    if(summary||!need||ready) return
    const controller=new AbortController()
    const {signal}=controller
    const timer=setTimeout(async()=>{
      setGenerationError("")
      try {
        const res=await post({action:"generate",id:crypto.randomUUID(),plan,prefetch},signal)
        const question:Question=await res.json()
        if(signal.aborted) return
        if(history.some(a=>a.question.sentence===question.sentence)) throw new Error("Câu bị trùng. Hãy tạo câu khác.")
        if(prefetch) {
          performance.mark("lexico.prefetch.ready")
          setBuffer({question,plan,signature:key})
        }
        else setCurrent({question,plan})
      } catch(e){ if(!signal.aborted) setGenerationError(message(e)) }
    },0)
    return ()=>{clearTimeout(timer);controller.abort()}
    // Only restart for a meaningful change of target, focus, level or repeated weakness.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[key,need,summary,prefetch,ready])

  async function explain(id:string){
    analysis.current?.abort()
    const controller=new AbortController()
    analysis.current=controller
    const {signal}=controller
    setAnalysisError(false)
    setStreaming(true)
    const chunks:string[]=[]
    let frame=0
    try {
      const res=await post({action:"explain",id},signal)
      await readEvents(res.body!,event=>{
        if(signal.aborted) return
        if(event.type==="delta"){
          chunks[event.index]=(chunks[event.index]??"")+event.text
          if(!frame) frame=requestAnimationFrame(()=>{frame=0;if(!signal.aborted)setParts([...chunks])})
        }else if(event.type==="done"){
          setHistory(old=>old.map(a=>a.question.id===id?{...a,diagnostic:event.diagnostic}:a))
        }
      })
    } catch {if(!signal.aborted)setAnalysisError(true)}
    finally {
      cancelAnimationFrame(frame)
      if(!signal.aborted){
        if(chunks.length)setParts([...chunks])
        setStreaming(false)
      }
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
      void explain(id)
    }catch(e){if(!controller.signal.aborted)setGradeError(message(e))}
    finally{if(!controller.signal.aborted){grading.current=null;setPending("")}}
  }
  function clear(){
    analysis.current?.abort()
    setParts([]);setStreaming(false);setAnalysisError(false);setGradeError("");setGenerationError("")
    setBuffer(undefined)
    requestAnimationFrame(()=>{top.current?.focus({preventScroll:true});top.current?.scrollIntoView({block:"start"})})
  }
  function resume(list:Target[],topics:string[]=[]){
    clear();setCurrent(undefined);setSubset(list);setFocus(topics);setSummary(false)
  }
  const q=current?.question
  const correct=report.valid.length-report.wrong.length
  const review=report.review.map(w=>w.last!.word)
  const [left,tail]=q?.sentence.split("___")??[]
  const keyText=q?.options.find(o=>o.id===answer?.key)?.text
  const title="text-xs font-bold uppercase tracking-wide text-muted-foreground"
  return <section className="mx-auto w-full max-w-3xl space-y-5 px-3 py-5 pb-28 sm:px-6 [overflow-wrap:anywhere]">
    <header className="flex flex-wrap items-center justify-between gap-2">
      <h1 ref={top} tabIndex={-1} className="flex scroll-mt-4 items-center gap-2 text-lg font-bold outline-none"><TextSearch className="size-5 text-primary"/>Lexico-Grammar</h1>
      {!summary&&<Button variant="outline" disabled={!!pending} onClick={()=>{analysis.current?.abort();setSummary(true);setStreaming(false);if(streaming)setAnalysisError(true)}}><LogOut/>Kết thúc</Button>}
    </header>
    <div className="space-y-2">
      <div className="flex flex-wrap justify-between gap-2 text-sm font-medium">
        <span>{report.practiced.length}/{targets.length} từ đã luyện</span><span>{correct} đúng · {report.wrong.length} sai</span>
      </div>
      <progress aria-label="Số từ đã luyện" max={targets.length} value={report.practiced.length} className="block h-2 w-full overflow-hidden rounded-full accent-primary"/>
    </div>
    {summary?<div className="space-y-5 rounded-2xl border bg-card p-5">
      <h2 className="text-2xl font-bold">Tổng kết phiên học</h2>
      <p>Đã trả lời {history.length} câu. Độ chính xác {report.valid.length?Math.round(100*correct/report.valid.length)+"%":"chưa xác định"}.</p>
      {history.length>report.valid.length&&<p>{history.length-report.valid.length} câu cần xác minh đã được loại khỏi điểm.</p>}
      {Object.entries({"Đã luyện":report.practiced,"Cần ôn":review,"Hay nhầm":report.confused,"Ngữ pháp đã luyện":report.subjects,"Chủ điểm cần củng cố":report.weakTopics}).map(([label,list])=>
        <div key={label}><h3 className={title}>{label}</h3><p>{list.join(", ")||"Chưa có"}</p></div>)}
      <p className="font-semibold">Gợi ý luyện tiếp — {report.weakTopics[0]??review[0]??(report.practiced.length<targets.length?"Hoàn thành các từ chưa luyện":"Thử ngữ cảnh mới")}</p>
      {!!report.wrong.length&&<details><summary className="cursor-pointer font-medium">Xem lại lỗi sai</summary>
        {report.wrong.map(a=><div className="mt-3 border-t pt-3" key={a.question.id}><p>{a.question.sentence.replace("___",()=>a.question.options.find(o=>o.id===a.key)!.text)}</p>
          <p className="text-sm">Từ mục tiêu / đã chọn — {confusion(a)}</p><p>{a.diagnostic?.evidence}</p></div>)}</details>}
      <div className="flex flex-wrap gap-3">
        <Button onClick={()=>{if(subset!==targets||focus.length)resume(targets);else setSummary(false)}}>Tiếp tục học</Button>
        {!!review.length&&<Button variant="outline" onClick={()=>resume(report.review.map(w=>w.target))}>Ôn từ yếu</Button>}
        {!!report.weakTopics.length&&<Button variant="outline" onClick={()=>resume(targets,report.weakTopics)}>Ôn ngữ pháp yếu</Button>}
        <Link className="p-2 text-sm underline" href={back}>Về bộ từ</Link>
      </div>
    </div>:<>
      {q&&<div className="space-y-4 rounded-2xl border bg-card p-4 sm:p-6">
        <div className={title}>Câu {history.length+(answer?0:1)}</div>
        <p lang="en" className="text-lg font-semibold leading-relaxed sm:text-xl">{q.sentence}</p>
        <div className="grid gap-2 sm:grid-cols-2">
          {q.options.map(o=>{
            const ok=answer?.key===o.id
            const bad=!ok&&answer?.selected===o.id
            return <button key={o.id} disabled={!!answer||!!pending} onClick={()=>select(o.id)}
              className={cn("flex min-h-14 items-center gap-3 rounded-xl border p-3 text-left font-medium transition-colors enabled:hover:border-primary focus-visible:ring-2 focus-visible:ring-ring",
              ok&&"border-emerald-500 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300",bad&&"border-rose-500 bg-rose-500/10 text-rose-800 dark:text-rose-300")}>
              <span className="text-sm font-bold">{o.id}</span>
              <span className="min-w-0 flex-1"><span lang="en">{o.text}</span>{answer&&<span className="block text-sm font-normal">{answer.meanings[o.id]}</span>}</span>
              {ok?<CheckCircle2 aria-label="Đáp án đúng" className="size-5"/>:bad?<CircleX aria-label="Bạn chọn sai" className="size-5"/>:pending===o.id?<Spinner/>:null}
            </button>
          })}
        </div>
        {gradeError&&<p role="alert">{gradeError} Hãy chọn lại cùng đáp án.</p>}
        {answer&&<div className="flex flex-wrap items-center justify-between gap-3">
          <strong role="status">{answer.diagnostic?.invalid?"Cần xác minh, không tính điểm":right(answer)?"Chính xác":"Bạn chọn "+answer.selected+". Đáp án đúng là "+answer.key+"."}</strong>
          <Button className="min-h-11" disabled={!ready} onClick={()=>{if(ready){
            performance.mark("lexico.prefetch.used")
            clear()
            setCurrent({question:ready.question,plan:ready.plan})
          }}}>{!ready&&<Spinner/>}Câu tiếp theo<ArrowRight/></Button>
        </div>}
      </div>}
      {generationError?<div role="alert" className="space-y-2"><p>{generationError}</p><Button variant="outline" onClick={()=>setRetry(r=>r+1)}><RefreshCw/>Tạo lại câu</Button></div>:!q&&<div role="status" className="flex items-center gap-2"><Spinner/>Đang tạo và kiểm tra câu hỏi…</div>}
      {answer&&<article className="space-y-4 rounded-2xl border bg-card p-5 leading-relaxed">
        {sections.map((label,i)=><div key={label} hidden={i!==0&&!parts[i]}>
          <h3 className={title}>{label}</h3>
          <p className="mt-1 whitespace-pre-wrap">{parts[i]}</p>
          {i===0&&<><h3 className={cn(title,"mt-4")}>Câu hoàn chỉnh</h3><p lang="en">{left}<mark className="rounded bg-primary/15 px-1 font-semibold text-foreground">{keyText}</mark>{tail}</p></>}
        </div>)}
        {streaming&&<div role="status" className="flex items-center gap-2 text-sm"><Spinner/>AI đang giải thích…</div>}
        {analysisError&&<Button variant="outline" onClick={()=>explain(answer.question.id)}><RefreshCw/>Thử lại lời giải</Button>}
      </article>}
    </>}
  </section>
}
