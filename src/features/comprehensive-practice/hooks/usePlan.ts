"use client"
import {useEffect,useRef,useState} from "react"
import type {Plan,Progress} from "../services/plan"

const api="/api/comprehensive-practice/"
type Action="save"|"submit"|"next"
type Write={id:string,index:number,write:string,revision:number,progress:Progress,action:Action}
export function usePlan(id:string){
  const [state,show]=useState<Plan>()
  const [sync,setSync]=useState<"loading"|"saved"|"saving"|"error"|"conflict">("loading")
  const [busy,lock]=useState(false)
  const [generationError,fail]=useState(false)
  const ref=useRef<Plan|undefined>(undefined)
  const queue=useRef<Write[]>([])
  const sending=useRef(false)
  const timer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined)
  const key="practice:outbox:"+id
  const refresh=useRef<()=>void>(()=>{})
  function render(p:Plan){ref.current=p;show(p)}
  function backup(){
    try{
      if(queue.current.length)localStorage.setItem(key,JSON.stringify(queue.current))
      else localStorage.removeItem(key)
    }catch{/* Online writes still work when browser storage is unavailable. */}
  }
  async function flush(){
    if(sending.current)return
    sending.current=true
    try{
      while(queue.current.length){
        const first=queue.current[0]
        const res=await fetch(api+"sessions",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify(first),keepalive:true,signal:AbortSignal.timeout(18000)})
        if(res.status===409||res.status===400){setSync("conflict");return}
        if(!res.ok)throw Error()
        const saved:Plan=await res.json()
        queue.current.shift()
        // A prior response may already have committed before a network timeout.
        if(ref.current)ref.current={...ref.current,revision:saved.revision}
        backup()
        if(!queue.current.length){
          render(saved)
          lock(false)
          setSync("saved")
        }
      }
    }catch{setSync("error")}
    finally{sending.current=false}
  }
  function edit(change:Partial<Progress>,action:Action="save",immediate=false){
    const p=ref.current
    if(!p || sync==="conflict" || queue.current.some(w=>w.action!=="save"))return
    const b=p.sets[p.active]
    if(b.result && action!=="next")return
    const progress={...b.progress,...change}
    if(change.answers)progress.answers={...b.progress.answers,...change.answers}
    const q=queue.current
    if(q.length>Number(sending.current) && q.at(-1)?.action==="save")q.pop()
    const revision=q.length?q[q.length-1].revision+1:p.revision
    q.push({id,index:p.active,revision,write:crypto.randomUUID(),action,progress})
    backup()
    setSync("saving")
    if(action!=="save" || immediate)lock(true)
    if(!immediate && action==="save"){
      render({...p,sets:p.sets.map(s=>s===b?{...b,progress}:s)})
    }
    clearTimeout(timer.current)
    if(action!=="save"||immediate)void flush()
    else timer.current=setTimeout(flush,350)
  }
  useEffect(()=>{
    let live=true
    async function load(){
      try{
        const res=await fetch(api+"sessions?id="+encodeURIComponent(id),{cache:"no-store"})
        if(!res.ok)throw Error()
        const data:Plan=await res.json()
        if(!live)return
        if(!ref.current){
          try{
            const pending=JSON.parse(localStorage.getItem(key)||"[]") as Write[]
            if(pending[0]?.write===data.lastWrite)pending.shift()
            if(pending.length && pending.every(w=>w.id===id)){
              queue.current=pending
              if(pending[0].revision!==data.revision){render(data);setSync("conflict");return}
              // Keep the server projection until queued answers are acknowledged.
              // A pending Lexico answer has no visible explanation yet.
              lock(true)
              setSync("saving")
              render(data)
              void flush()
              return
            }
          }catch{}
        }
        if(!queue.current.length && (!ref.current || data.revision>=ref.current.revision)){
          render(data)
          setSync("saved")
        }
      }catch{if(live)setSync("error")}
    }
    refresh.current=()=>void load()
    void load()
    function online(){if(queue.current.length)void flush();else void load()}
    function hide(){if(document.hidden)void flush()}
    window.addEventListener("online",online)
    document.addEventListener("visibilitychange",hide)
    return ()=>{live=false;window.removeEventListener("online",online);document.removeEventListener("visibilitychange",hide);void flush()}
    // The session component remounts for each new id.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[id])
  const index=state?.active
  const b=index===undefined?undefined:state?.sets[index]
  const [attempt,retry]=useState(0)
  const explicit=useRef(false)
  useEffect(()=>{
    if(index===undefined || b?.content || (b?.status==="failed"&&!explicit.current))return
    let live=true
    let timeout:ReturnType<typeof setTimeout>
    async function generate(){
      const force=explicit.current
      explicit.current=false
      try{
        if(force || b?.status==="pending" || (b?.expires??0)<=Date.now()){
          const res=await fetch(api+"generate",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id,index,retry:force}),signal:AbortSignal.timeout(290000)})
          if(!res.ok)throw Error()
        }
        if(live){
          refresh.current()
          timeout=setTimeout(generate,5500)
        }
      }catch{if(live)fail(true)}
    }
    timeout=setTimeout(generate,100)
    return ()=>{live=false;clearTimeout(timeout)}
  },[id,index,b?.status,b?.expires,b?.content,attempt])
  return {state,edit,busy,sync,generationError,
    retryGeneration:()=>{explicit.current=true;fail(false);retry(x=>x+1)},
    retrySave:()=>queue.current.length?void flush():refresh.current(),
    reload:()=>{localStorage.removeItem(key);location.reload()}}
}
