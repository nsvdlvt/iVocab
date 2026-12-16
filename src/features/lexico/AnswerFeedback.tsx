import {CheckCircle2, CircleX, Languages, Loader2, PenLine, RefreshCw, Search} from "lucide-react"
import {Button} from "@/components/ui/button"
import {cn} from "@/lib/utils"
import {right} from "./adaptive"
import type {Attempt, Feedback} from "./protocol"

function emphasis(text:string){
  return text.split("**").map((part,i)=>i%2?<strong key={i}>{part}</strong>:part)
}

function translation(text:string, meaning:string){
  // Hide incomplete delimiters when a pair of asterisks spans stream chunks.
  const clean=text.replaceAll("*","").normalize("NFC")
  const highlight=(start:number,length:number)=><>{clean.slice(0,start)}<mark className="rounded bg-emerald-500/15 px-1 font-bold text-emerald-800 dark:text-emerald-300">{clean.slice(start,start+length)}</mark>{clean.slice(start+length)}</>
  const marked=/\*\*([^*]+)\*\*/.exec(text)
  if(marked?.[1].trim())return highlight(text.slice(0,marked.index).replaceAll("*","").normalize("NFC").length,marked[1].normalize("NFC").length)
  const candidates=meaning.normalize("NFC").split(/[,;/]/).map(s=>s.trim()).sort((a,b)=>b.length-a.length)
  for(const phrase of candidates){
    if(!phrase)continue
    const escaped=phrase.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")
    const match=new RegExp("(?<![\\p{L}\\p{M}\\p{N}])"+escaped+"(?![\\p{L}\\p{M}\\p{N}])","iu").exec(clean)
    if(match)return highlight(match.index,match[0].length)
  }
  return clean
}

interface Props {
  answer:Attempt
  parts:Feedback
  loading:boolean
  failed:boolean
  retry:()=>void
}

export function AnswerFeedback({answer,parts,loading,failed,retry}:Props){
  const correct=right(answer)
  const {sentence,options}=answer.question
  const selected=options.find(o=>o.id===answer.selected)!.text
  const key=options.find(o=>o.id===answer.key)!.text
  const [before,after]=sentence.split("___")
  const green="text-emerald-800 dark:text-emerald-300"
  const red="text-rose-800 dark:text-rose-300"
  const heading="mb-1 flex items-center gap-2 text-sm font-semibold"
  const Status=correct?CheckCircle2:CircleX
  return <article aria-label="Phản hồi" aria-busy={loading}
    className={cn("min-w-0 divide-y divide-border/60 rounded-2xl border border-border/70 bg-card px-4 text-sm leading-6 text-foreground sm:px-5 [overflow-wrap:anywhere]",
      correct&&"bg-emerald-500/5")}>
    <div role="status" className="flex flex-wrap items-center gap-x-2 gap-y-1 py-3">
      <Status aria-hidden className={cn("size-5 shrink-0",correct?green:red)}/>
      <strong className={correct?green:red}>{answer.diagnostic?.invalid?"Cần xác minh, không tính điểm":correct?"Chính xác!":"Chưa chính xác"}</strong>
      {!correct&&<>
        <span>Bạn chọn <b lang="en" className={cn("rounded bg-rose-500/10 px-1",red)}>{selected}</b></span>
        <span>Đáp án đúng <b lang="en" className={cn("rounded bg-emerald-500/10 px-1",green)}>{key}</b></span>
      </>}
      {loading&&<Loader2 aria-label="Đang tải lời giải" className="ml-auto size-4 animate-spin text-muted-foreground"/>}
    </div>
    {!correct&&<>
      <section data-section="mistake_analysis" className="py-3">
        <h3 className={cn(heading,"text-amber-800 dark:text-amber-300")}><Search aria-hidden className="size-4"/>Phân tích lỗi sai</h3>
        <p className="border-l-2 border-amber-500/40 pl-3">{emphasis(parts.mistake_analysis??"")}</p>
      </section>
      <section data-section="corrected_sentence" className="py-3">
        <h3 className={cn(heading,green)}><PenLine aria-hidden className="size-4"/>Sửa lỗi</h3>
        <p lang="en">{before}<mark className={cn("rounded bg-emerald-500/15 px-1 font-bold",green)}>{key}</mark>{after}</p>
      </section>
    </>}
    <section data-section="translation" className="py-3">
      <h3 className={cn(heading,"text-blue-800 dark:text-blue-300")}><Languages aria-hidden className="size-4"/>Dịch câu</h3>
      <p className="border-l-2 border-blue-500/35 pl-3">{translation(parts.translation??"",answer.meanings?.[answer.key]??"")}</p>
    </section>
    {failed&&!loading&&<div className="flex flex-wrap items-center justify-between gap-2 py-3">
      <span role="alert" className="text-muted-foreground">Chưa tải đủ lời giải.</span>
      <Button variant="outline" onClick={retry}><RefreshCw/>Thử lại lời giải</Button>
    </div>}
  </article>
}
