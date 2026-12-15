"use client"
import {useEffect,useState} from "react"
import Link from "next/link"
import {stages} from "../services/plan"
import {Button} from "@/components/ui/button"
import {Progress} from "@/components/ui/progress"

interface Summary {id:string,title:string,active:number,total:number,checked:number,words:number,stage:number,updated_at:string,done:boolean}
export function Resume({source,onNew}:{source?:string,onNew?:()=>void}){
  const [rows,set]=useState<Summary[]>()
  const [error,fail]=useState(false)
  useEffect(()=>{
    const c=new AbortController()
    fetch("/api/comprehensive-practice/sessions"+(source?"?source="+encodeURIComponent(source):""),{signal:c.signal,cache:"no-store"})
      .then(r=>{if(!r.ok)throw Error();return r.json()})
      .then(data=>{if(!c.signal.aborted)set(data)})
      .catch(()=>{if(!c.signal.aborted)fail(true)})
    return ()=>c.abort()
  },[source])
  if(!rows?.length&&!onNew&&!error)return null
  return <section className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="font-semibold">Phiên học Tổng hợp</h2>
      {onNew&&<Button onClick={onNew}>Tạo bài học mới</Button>}
    </div>
    {error?<p role="alert">Không tải được lịch sử học. Hãy mở lại để thử lại.</p>:!rows?<p>Đang tải phiên học…</p>:null}
    <div className="max-h-64 space-y-2 overflow-y-auto">
      {rows?.map(r=><Link key={r.id} href={"/u/practice/"+r.id} className="block rounded-xl border bg-card p-4 transition hover:border-primary focus-visible:ring-2">
        <div className="flex flex-wrap justify-between gap-2"><strong>{r.title}</strong>
        <span className="text-sm font-medium text-primary">{r.done?"Xem lại kết quả":"Tiếp tục bài đang học"}</span></div>
        <p className="my-2 text-xs text-muted-foreground">{r.words} từ · Set {r.active+1}/{r.total} · {stages[r.stage]} · {Math.round(25*r.checked/r.total)}% · {new Date(r.updated_at).toLocaleString("vi-VN")}</p>
        <Progress value={25*r.checked/r.total} aria-label="Tiến độ các phần đã nộp" />
      </Link>)}
    </div>
  </section>
}
