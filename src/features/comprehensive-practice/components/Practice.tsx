"use client"
import {useEffect,useRef,useState} from "react"
import Link from "next/link"
import {ArrowRight,LockKeyhole,CheckCircle2,Loader2} from "lucide-react"
import {Button} from "@/components/ui/button"
import {ExerciseRenderer} from "@/components/features/personal-test/ExerciseRenderer"
import {PersonalTestFlashcards} from "@/components/features/personal-test/PersonalTestFlashcards"
import {getQuestionKey} from "@/lib/personal-test/vocabee-test-grader"
import {buildFlashcardSnapshotsFromWords} from "../services/session-storage"
import {labels,stages} from "../services/plan"
import {usePlan} from "../hooks/usePlan"
import type {OverallGradingResult} from "@/types/vocabee-test"

export function Practice({id}:{id:string}){
  const {state,edit,busy,sync,retrySave,reload,generationError,retryGeneration}=usePlan(id)
  const [review,select]=useState<number>()
  const [view,open]=useState(5)
  const root=useRef<HTMLDivElement>(null)
  const index=review??state?.active??0
  const b=state?.sets[index]
  const stage=review===undefined?b?.progress.stage:view
  const restored=useRef("")
  useEffect(()=>{
    if(stage===undefined || !b)return
    const key=index+"-"+stage
    if(key===restored.current)return
    restored.current=key
    if((stage===2||stage===4)&&b.progress.question){
      root.current?.querySelectorAll("input")[b.progress.question]?.scrollIntoView({block:"center"})
    }else root.current?.scrollIntoView({block:"start"})
  },[index,stage,b])
  const save=<div role="status" className="text-sm text-muted-foreground">
    {sync==="error"?<button className="underline" onClick={retrySave}>Chưa thể đồng bộ — Thử lại</button>:
      sync==="conflict"?<Button variant="outline" onClick={()=>{if(confirm("Bỏ thay đổi chưa đồng bộ trên máy này và tải bản trên máy chủ?"))reload()}}>Tiến độ đã thay đổi. Tải lại bản đã lưu</Button>:
      sync==="loading"?"Đang tải phiên học…":sync==="saving"?"Đang lưu…":"Đã lưu tiến độ"}
  </div>
  if(!state || !b || stage===undefined)return <div className="p-8">{save}</div>
  const p=b.progress
  const cards=buildFlashcardSnapshotsFromWords(b.words)
  const ex=b.content?.exercises[stage-1]
  const checked=stage<=b.checked
  const failed=b.status==="failed"||generationError
  const items=ex?.type==="cloze_test"?ex.answers:ex?.items
  const full=ex && items?.every(q=>p.answers[getQuestionKey(0,stage-1,ex.type,q.id)]?.trim())
  function go(n:number){
    if(review!==undefined || b?.result)open(n)
    else if(b?.content)edit({stage:n,question:0},"save",true)
  }
  function flip(index:number){
    const ids=p.shuffledIds??cards.map(c=>c.id)
    const current=ids.filter(id=>p.filter==="all"||p.assessments[id]==="not_remembered")[index]
    return current?[...new Set([...p.reviewed,current])]:p.reviewed
  }
  return <div ref={root} className="mx-auto w-full max-w-5xl space-y-5 px-4 py-6 sm:px-6">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div><Link className="text-sm text-muted-foreground underline" href={"/u/vocabulary/"+encodeURIComponent(state.source)}>Về bộ từ</Link>
      <h1 className="text-xl font-bold">{state.title}</h1></div>{save}
    </header>
    <nav aria-label="Các set" className="flex flex-wrap gap-2">
      {state.sets.map((s,i)=><Button key={s.id} variant={review===i || (review===undefined && !state.overall && index===i)?"default":"outline"}
        disabled={busy||i>state.active} onClick={()=>{select(s.result?i:undefined);open(5)}}>
        {i>state.active?<LockKeyhole/>:s.result?<CheckCircle2/>:!s.content&&!failed?<Loader2 className="animate-spin"/>:null}
        Set {i+1} · {i===state.active&&s.status==="pending"?"Đang tạo bài":labels[s.status]}
      </Button>)}
      {state.overall&&<Button variant={review===undefined?"default":"outline"} onClick={()=>select(undefined)}>Tổng kết</Button>}
    </nav>
    {(!state.overall||review!==undefined)&&<nav inert={sync==="conflict"} aria-label="Các phần" className="flex flex-wrap gap-2">
      {stages.map((name,n)=><Button size="sm" variant={stage===n?"secondary":"ghost"} key={name}
        disabled={busy || (n===0 && !!b.result) || (n>0 && (!b.content || n>b.checked+1)) || (n===5&&!b.result)}
        onClick={()=>{if(n!==stage){if(b.result)select(index);go(n)}}}>{name}</Button>)}
    </nav>}
    {!b.content&&<div role="status" className="flex flex-wrap items-center gap-3 rounded-xl bg-muted p-3 text-sm">
      {failed?<><span>Chưa tạo xong bài tập. Các phần đã lưu được giữ nguyên.</span><Button onClick={retryGeneration}>Thử lại</Button></>:
        <><Loader2 className="size-4 animate-spin"/>Đang tạo bài cho Set {index+1}. Bạn có thể học flashcard trong lúc chờ.</>}
    </div>}
    <div inert={busy||sync==="conflict"} className="space-y-5">
    {stage===0&&<PersonalTestFlashcards key={b.id} cards={cards} currentIndex={p.index} flipped={p.flipped}
      filter={p.filter} showCompletion={p.showCompletion} shuffledIds={p.shuffledIds} assessments={p.assessments}
      reviewedIds={p.reviewed} hasStartedExercises={!!b.checked} exercisesReady={!!b.content}
      generationStatus={b.content?"ready":failed?"error":"generating"} onRetryGeneration={retryGeneration}
      onIndexChange={index=>edit({index,reviewed:flip(p.index)})} onFlippedChange={flipped=>edit({flipped,reviewed:flip(p.index)})}
      onFilterChange={filter=>edit({filter,index:0})} onShowCompletionChange={showCompletion=>edit({showCompletion,reviewed:flip(p.index)})}
      onToggleShuffle={()=>{
        const ids=cards.map(c=>c.id)
        for(let i=ids.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[ids[i],ids[j]]=[ids[j],ids[i]]}
        edit({shuffledIds:p.shuffledIds?null:ids,index:0})
      }}
      onAssess={(id,status)=>{
        const assessments={...p.assessments}
        if(status)assessments[id]=status
        else delete assessments[id]
        edit({assessments,reviewed:flip(p.index)})
      }}
      onRestart={()=>edit({index:0,flipped:false,showCompletion:false,filter:"all"})}
      onStartTest={()=>go(Math.min(4,b.checked+1))}/>}
    {ex&&<div onFocusCapture={e=>{
      if(!checked && e.target instanceof HTMLInputElement){
        const question=Array.from(e.currentTarget.querySelectorAll("input")).indexOf(e.target)
        if(question>=0 && question!==p.question)edit({question})
      }
    }}>
      <ExerciseRenderer key={b.id+"-"+stage} exercise={ex} setIndex={0} exerciseIndex={stage-1}
        mode="practice" isChecked={checked} userAnswers={p.answers} lexicoPosition={checked?0:p.question}
        onLexicoPosition={question=>{if(!checked)edit({question})}}
        onAnswerChange={(key,value)=>{
          if(checked)return
          edit({answers:{[key]:value}},"save",stage===3)
        }}/>
      <div className="mt-6 flex justify-end">
        {checked?<Button onClick={()=>go(stage+1)}>Tiếp tục <ArrowRight/></Button>:
          <Button disabled={!full} onClick={()=>edit({},"submit",true)}>{stage===4?"Xem kết quả Set":stage===3?"Hoàn thành Lexico-Grammar":"Kiểm tra đáp án"}</Button>}
      </div>
    </div>}
    {stage===5&&b.result&&<>
      {state.overall && review===undefined?<Results title="Tổng kết" words={state.sets.flatMap(s=>s.words).length} result={state.overall}/>:
        <Results title={"Kết quả Set "+(index+1)} words={b.words.length} result={b.result}/>}
      {index===state.active&&!state.overall&&<Button onClick={()=>{select(undefined);edit({stage:4},"next",true)}}>Tiếp tục Set {index+2}<ArrowRight/></Button>}
    </>}
    </div>
  </div>
}

function Results({title,words,result:r}:{title:string,words:number,result:OverallGradingResult}){
  const missed=r.questionResults.filter(q=>!q.isCorrect)
  const topics=[...new Set(missed.map(q=>q.grammarTopic).filter(Boolean))]
  const weak=[...new Set(missed.map(q=>q.targetWord||q.correctAnswer))]
  return <section className="space-y-4 rounded-2xl border bg-card p-5">
    <h2 className="text-xl font-bold">{title} · {r.score}/100</h2>
    <p>{words} từ · {r.setSummaries.length} set hoàn thành · {r.accuracyPercentage}% chính xác · {r.correctAnswers} đúng · {r.incorrectAnswers} sai</p>
    <div className="grid gap-3 sm:grid-cols-2">
      {r.exerciseSummaries.map(s=><div className="rounded-xl bg-muted p-3" key={s.exerciseType}>{s.exerciseLabel} <b>{s.correctQuestions}/{s.totalQuestions}</b></div>)}
    </div>
    {r.setSummaries.length>1&&r.setSummaries.map((s,i)=><p key={i}>Set {i+1} · {s.score}/100</p>)}
    {!!weak.length&&<p><b>Từ cần ôn</b> · {weak.join(", ")}</p>}
    {!!topics.length&&<p><b>Ngữ pháp cần ôn</b> · {topics.join(", ")}</p>}
    {r.questionResults.map(q=><details key={q.questionKey} className="border-t pt-3 text-sm">
      <summary className="cursor-pointer font-medium">{q.isCorrect?"Đúng":"Sai"} · {q.prompt}</summary>
      <p className="my-2">Bạn chọn <b>{q.userAnswer}</b>. Đáp án đúng <b>{q.correctAnswer}</b>.</p>
      <p>{q.explanation}</p>
    </details>)}
  </section>
}
