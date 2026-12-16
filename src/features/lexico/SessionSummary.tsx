import Link from "next/link"
import {ArrowLeft,ArrowRight,BookOpen,CheckCircle2,ChevronDown,CircleX,History,Layers3,RefreshCw,SpellCheck} from "lucide-react"
import {Button} from "@/components/ui/button"
import type {stats} from "./adaptive"

interface Props {
  report:ReturnType<typeof stats>
  total:number
  count:number
  back:string
  onContinue:()=>void
  onReview:()=>void
  onGrammar:()=>void
}

function Tags({items}:{items:string[]}){
  return <div className="flex flex-wrap gap-1.5">
    {items.map(text=><span key={text} className="max-w-full rounded-lg bg-muted px-2.5 py-1 text-sm font-medium">{text}</span>)}
  </div>
}

export function SessionSummary({report,total,count,back,onContinue,onReview,onGrammar}:Props){
  const {valid,wrong,review,practiced,weakTopics,subjects,confused}=report
  const hits=valid.length-wrong.length
  const percent=valid.length?Math.round(100*hits/valid.length):0
  const words=review.map(w=>w.last!.word)
  const groups=[
    {label:"Từ đã luyện",items:practiced,Icon:BookOpen},
    {label:"Ngữ pháp đã luyện",items:subjects,Icon:SpellCheck},
    {label:"Cặp từ hay nhầm",items:confused,Icon:Layers3}
  ]
  return <div className="space-y-4">
    <section className="overflow-hidden rounded-2xl border bg-card shadow-sm">
      <div className="flex items-center gap-4 bg-gradient-to-br from-primary/[0.07] to-transparent p-4 sm:gap-7 sm:p-6">
        <div className="relative grid size-24 shrink-0 place-items-center sm:size-32">
          <svg viewBox="0 0 100 100" aria-hidden className="absolute inset-0 size-full -rotate-90 fill-none stroke-[7]">
            <circle cx="50" cy="50" r="45" className="stroke-primary/10"/>
            {!!percent&&<circle cx="50" cy="50" r="45" pathLength="100" strokeDasharray={percent+" 100"} strokeLinecap="round" className="stroke-primary"/>}
          </svg>
          <div className="text-center">
            <strong className="block text-2xl tabular-nums tracking-tight text-primary sm:text-3xl">{valid.length?percent+"%":"0/0"}</strong>
            <span className="text-[11px] font-medium text-muted-foreground sm:text-xs">{valid.length?"Chính xác":"Chưa tính"}</span>
          </div>
        </div>
        <div className="min-w-0 flex-1 space-y-2.5">
          <h2 className="text-lg font-bold tracking-tight sm:text-2xl">Tổng kết phiên học</h2>
          <p className="text-sm text-muted-foreground">Đã trả lời {count} câu</p>
          <div className="flex flex-wrap gap-2 text-sm font-semibold">
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/10 px-2 py-1 text-emerald-800 dark:text-emerald-300"><CheckCircle2 className="size-4"/>{hits} đúng</span>
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-rose-500/10 px-2 py-1 text-rose-800 dark:text-rose-300"><CircleX className="size-4"/>{wrong.length} sai</span>
          </div>
        </div>
      </div>
      <div className="space-y-2 px-4 pb-5 sm:px-6">
        {count>valid.length&&<p className="text-sm text-muted-foreground">{count-valid.length} câu cần xác minh, chưa tính điểm.</p>}
        <div className="flex justify-between text-sm font-medium"><span>Tiến độ bộ từ</span><span className="tabular-nums">{practiced.length} / {total} từ</span></div>
        <div className="h-2 overflow-hidden rounded-full bg-primary/10">
          <div className="h-full rounded-full bg-primary" style={{width:100*practiced.length/Math.max(1,total)+"%"}}/>
        </div>
      </div>
      <div className="flex flex-wrap gap-2 border-t p-4 sm:px-6">
        <Button onClick={onContinue} className="min-h-11 flex-auto sm:flex-none">Tiếp tục học<ArrowRight/></Button>
        {!!words.length&&<Button variant="outline" className="min-h-11 flex-auto sm:flex-none" onClick={onReview}><RefreshCw/>Ôn {words.length} từ yếu</Button>}
        <Link className="inline-flex min-h-11 items-center gap-1.5 rounded-md px-2 text-sm font-medium text-muted-foreground hover:text-primary focus-visible:ring-2 sm:ml-auto" href={back}><ArrowLeft className="size-4"/>Về bộ từ</Link>
      </div>
    </section>

    {(!!words.length||!!weakTopics.length)&&<section className="space-y-3 rounded-2xl border border-amber-500/25 bg-amber-500/5 p-4 sm:p-5">
      <h3 className="flex items-center gap-2 font-semibold text-amber-800 dark:text-amber-300"><History className="size-5"/>Ưu tiên ôn lại</h3>
      {!!words.length&&<div className="flex flex-wrap gap-2">{words.map(word=>
        <span lang="en" className="max-w-full rounded-lg bg-amber-500/15 px-2.5 py-1 text-sm font-semibold" key={word}>{word}</span>)}</div>}
      {!!weakTopics.length&&<div className="space-y-2">
        <p className="text-sm font-medium">Ngữ pháp cần củng cố</p>
        <Tags items={weakTopics}/>
        <Button variant="outline" onClick={onGrammar}><SpellCheck/>Ôn ngữ pháp yếu</Button>
      </div>}
    </section>}

    {!!valid.length&&<section className="divide-y rounded-2xl border bg-card px-4 sm:px-5">
      {!!wrong.length&&<details className="group" open>
        <summary className="flex cursor-pointer list-none items-center gap-2 rounded py-4 font-semibold focus-visible:ring-2 [&::-webkit-details-marker]:hidden">
          <CircleX className="size-5 text-rose-600 dark:text-rose-400"/>Xem lại lỗi sai ({wrong.length})
          <ChevronDown className="ml-auto size-4 transition-transform group-open:rotate-180"/>
        </summary>
        <div className="divide-y">{wrong.map(a=>{
          const [before,after]=a.question.sentence.split("___")
          const chosen=a.question.options.find(o=>o.id===a.selected)?.text
          const key=a.question.options.find(o=>o.id===a.key)?.text
          return <div key={a.question.id} className="space-y-2 py-4 text-sm first:pt-0">
            <p lang="en" className="leading-6">{before}<mark className="rounded bg-emerald-500/10 px-1 font-semibold text-emerald-800 dark:text-emerald-300">{key}</mark>{after}</p>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground">
              <span>Bạn chọn <b className="text-rose-700 dark:text-rose-300">{chosen}</b></span>
              <span>Đáp án đúng <b className="text-emerald-800 dark:text-emerald-300">{key}</b></span>
            </div>
          </div>
        })}</div>
      </details>}
      {groups.map(({label,items,Icon})=>items.length>0&&<details className="group" key={label}>
        <summary className="flex cursor-pointer list-none items-center gap-2 rounded py-4 text-sm font-semibold focus-visible:ring-2 [&::-webkit-details-marker]:hidden">
          <Icon className="size-5 text-primary"/>{label}
          <span className="ml-auto text-muted-foreground">{items.length}</span>
          <ChevronDown className="size-4 transition-transform group-open:rotate-180"/>
        </summary>
        <div className="pb-4"><Tags items={items}/></div>
      </details>)}
    </section>}
  </div>
}