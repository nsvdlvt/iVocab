import {afterEach,beforeEach,expect,it,vi} from "vitest"
import {readBatch,readEvents,type Event} from "@/features/lexico/protocol"
import {POST} from "./route"
import {reserveMany} from "@/features/lexico/storage"
const mocks=vi.hoisted(()=>({user:vi.fn(),verify:vi.fn(),query:vi.fn(),connect:vi.fn()}))
vi.mock("@/lib/supabase/server",()=>({createClient:()=>({auth:{getUser:mocks.user}})}))
vi.mock("@/repositories/personal-test.repository",()=>({PersonalTestRepository:{getVerifiedSelectedWordsForUser:mocks.verify}}))
vi.mock("pg",()=>({Pool:class{connect=mocks.connect;query=mocks.query}}))
const id="8c712623-29fa-405c-b0f9-dc76567fd496"
const plan={ids:[id],difficulty:3,focus:"Inversion",weak:"",avoid:[],mistakes:[]}
const call=(data:unknown)=>POST(new Request("http://localhost/api/lexico",{method:"POST",body:JSON.stringify(data)}))
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals()})
beforeEach(()=>{
  vi.clearAllMocks()
  mocks.user.mockResolvedValue({data:{user:{id:"owner"}}})
})
it("authenticates even the explanation request",async()=>{
  mocks.user.mockResolvedValueOnce({data:{user:null}})
  expect((await call({action:"explain",id})).status).toBe(401)
  expect(mocks.query).not.toHaveBeenCalled()
})
it("rejects invalid option ids",async()=>{
  expect((await call({action:"grade",selected:"0",id})).status).toBe(400)
  expect(mocks.query).not.toHaveBeenCalled()
})
it("rejects foreign vocabulary before reserving a generation",async()=>{
  mocks.verify.mockResolvedValueOnce({words:[],unauthorizedIds:[id]})
  expect((await call({action:"generate",id,plan,prefetch:false})).status).toBe(403)
  expect(mocks.connect).not.toHaveBeenCalled()
})
it.each([{total:30,busy:false},{total:1,busy:true}])("limits concurrent or excessive generation %o",async stats=>{
  mocks.verify.mockResolvedValueOnce({words:[{id,word:"mitigate",meaning:"giảm nhẹ"}],unauthorizedIds:[]})
  const release=vi.fn()
  const query=vi.fn(async(sql:string)=>({rows:sql.includes("bool_or")?[stats]:[]}))
  mocks.connect.mockResolvedValueOnce({query,release})
  expect((await call({action:"generate",id,plan,prefetch:true})).status).toBe(429)
  expect(query).toHaveBeenCalledWith("rollback")
  expect(release).toHaveBeenCalled()
})
it("prefetches a 19-word tail during repairs and blocks a third simultaneous request",async()=>{
  const ids=Array.from({length:19},()=>crypto.randomUUID())
  for(const active of [1,2]){
    const query=vi.fn(async(sql:string)=>({rows:sql.includes("bool_or")?[{
      active,pending:2,busy:true,total:3,requests:50
    }]:[]}))
    mocks.connect.mockResolvedValueOnce({query,release:vi.fn()})
    const result=reserveMany("owner",ids,true)
    if(active===1)await expect(result).resolves.toBeNull()
    else await expect(result).rejects.toMatchObject({status:429})
  }
})
it("refuses a changed answer when the atomic update does not match",async()=>{
  mocks.query.mockResolvedValueOnce({rows:[]})
  expect((await call({action:"grade",selected:"A",id})).status).toBe(409)
  expect(mocks.query).toHaveBeenCalledWith(expect.stringContaining("selected is null or selected=$3"),["owner",id,"A"])
})
it("delivers upstream text through the handler and browser decoder before completion",async()=>{
  vi.stubEnv("CLOUDFLARE_ACCOUNT_ID","account")
  vi.stubEnv("CLOUDFLARE_API_TOKEN","fixture")
  vi.stubEnv("CLOUDFLARE_AI_BASE_URL","")
  const payload={plan,word:"mitigate",sentence:"They can ___ the impact.",correct_option_id:"A",
    options:[{id:"A",text:"mitigate",meaning:"giảm nhẹ",error:"none"}]}
  mocks.query.mockResolvedValueOnce({rows:[{payload,selected:"A"}]}).mockResolvedValue({rows:[]})
  let upstream!:ReadableStreamDefaultController<Uint8Array>
  const stream=new ReadableStream<Uint8Array>({start(c){upstream=c}})
  vi.stubGlobal("fetch",vi.fn(async()=>new Response(stream,{headers:{"Content-Type":"text/event-stream"}})))
  const response=await call({action:"explain",id})
  const events:Event[]=[]
  const consuming=readEvents(response.body!,e=>events.push(e))
  const send=(content:string,end=false)=>{
    const data={choices:[{delta:{content},finish_reason:end?"stop":null}]}
    upstream.enqueue(new TextEncoder().encode("data: "+JSON.stringify(data)+"\n\n"+(end?"data: [DONE]\n\n":"")))
  }
  send("Họ có thể")
  await vi.waitFor(()=>expect(events).toEqual([{type:"delta",section:"translation",text:"Họ có thể"}]))
  send(" giảm tác động.",true)
  upstream.close()
  await consuming
  expect(events.at(-1)).toEqual({type:"done"})
  expect(mocks.query).toHaveBeenCalledWith(expect.stringContaining("diagnostic=coalesce"),["owner",id,null])
})
it("classifies missing database schema as 500 DB_SCHEMA_MISSING with requestId",async()=>{
  mocks.verify.mockResolvedValueOnce({words:[{id,word:"mitigate",meaning:"giảm nhẹ"}],unauthorizedIds:[]})
  mocks.connect.mockRejectedValueOnce(Object.assign(new Error('relation "lexico_private.questions" does not exist'),{code:"42P01"}))
  const res=await call({action:"generate",id,plan,prefetch:false})
  expect(res.status).toBe(500)
  const body=await res.json()
  expect(body).toMatchObject({code:"DB_SCHEMA_MISSING",retryable:false})
  expect(typeof body.requestId).toBe("string")
})
it("classifies upstream AI auth failure as 502 AI_AUTH_FAILED instead of 503",async()=>{
  vi.stubEnv("CLOUDFLARE_ACCOUNT_ID","account")
  vi.stubEnv("CLOUDFLARE_API_TOKEN","fixture")
  vi.stubEnv("CLOUDFLARE_AI_BASE_URL","")
  mocks.verify.mockResolvedValueOnce({words:[{id,word:"mitigate",meaning:"giảm nhẹ"}],unauthorizedIds:[]})
  const release=vi.fn()
  const query=vi.fn(async(sql:string)=>({rows:sql.includes("bool_or")?[{total:0,busy:false}]:[]}))
  mocks.connect.mockResolvedValueOnce({query,release})
  mocks.query.mockResolvedValue({rows:[]})
  vi.stubGlobal("fetch",vi.fn(async()=>new Response(JSON.stringify({error:{message:"Unauthorized"}}),{status:401,headers:{"Content-Type":"application/json"}})))
  const res=await call({action:"generate",id,plan,prefetch:false})
  expect(res.status).toBe(502)
  const body=await res.json()
  expect(body).toMatchObject({code:"AI_AUTH_FAILED",retryable:false})
})

it("rejects duplicate slots and unowned words before reserving a batch",async()=>{
  const items=Array.from({length:10},()=>({id:crypto.randomUUID(),plan}))
  expect((await call({action:"batch",items:items.map(()=>items[0]),prefetch:false})).status).toBe(400)
  mocks.verify.mockResolvedValueOnce({words:[],unauthorizedIds:[id]})
  expect((await call({action:"batch",items,prefetch:true})).status).toBe(403)
  expect(mocks.connect).not.toHaveBeenCalled()
})

it("returns ten saved questions in requested order without keys or a new AI request",async()=>{
  const items=Array.from({length:10},()=>({id:crypto.randomUUID(),plan}))
  mocks.verify.mockResolvedValueOnce({words:[{id,word:"mitigate",meaning:"giảm nhẹ"}],unauthorizedIds:[]})
  const rows=items.map((item,index)=>({id:item.id,payload:{sentence:"Sentence "+index,correct_option_id:"A",
    options:[{id:"A",text:"mitigate",meaning:"giảm nhẹ"}]}})).reverse()
  const query=vi.fn(async(sql:string)=>({rows:sql.includes("select id,payload")?rows:[]}))
  mocks.connect.mockResolvedValueOnce({query,release:vi.fn()})
  const fetcher=vi.fn()
  vi.stubGlobal("fetch",fetcher)
  const response=await call({action:"batch",items,prefetch:true})
  expect(response.status).toBe(200)
  expect((await response.json()).questions).toEqual(items.map((item,index)=>({
    id:item.id,sentence:"Sentence "+index,options:[{id:"A",text:"mitigate"}]
  })))
  expect(fetcher).not.toHaveBeenCalled()
})

it("streams and saves 6 + 2 + 1 verified questions even when the last slot fails",async()=>{
  vi.stubEnv("CLOUDFLARE_ACCOUNT_ID","account")
  vi.stubEnv("CLOUDFLARE_API_TOKEN","fixture")
  vi.stubEnv("CLOUDFLARE_AI_BASE_URL","")
  const items=Array.from({length:10},()=>({id:crypto.randomUUID(),plan}))
  mocks.verify.mockResolvedValueOnce({words:[{id,word:"mitigate",meaning:"giảm nhẹ"}],unauthorizedIds:[]})
  const query=vi.fn(async(sql:string)=>({rows:sql.includes("bool_or")?[{total:0,busy:false}]:[]}))
  mocks.connect.mockResolvedValueOnce({query,release:vi.fn()})
  const writes:number[]=[]
  mocks.query.mockImplementation(async(sql:string,args:unknown[])=>{
    if(!sql.includes("jsonb_to_recordset"))return {rows:[]}
    const rows=JSON.parse(String(args[1]))
    writes.push(rows.length)
    return {rows}
  })
  const questions=items.map((_,i)=>({
    slot:i+1,topic:"Inversion",sentence:"Only then could they ___ the damage in district "+i+".",
    options:["mitigate","mitigating","mitigated","mitigation"].map((text,index)=>({
      id:"ABCD"[index],text,meaning:"nghĩa",error:index?"grammar":"none"
    })),correct_option_id:"A"
  }))
  const replies:unknown[]=[]
  let offset=0
  for(const end of [6,8,9]){
    const batch=questions.slice(offset)
    replies.push({items:batch},{items:batch.map(({slot})=>({slot,valid:slot<=end,acceptable:["A"],reason:"ambiguous"}))})
    offset=end
  }
  replies.push({}, {})
  const fetcher=vi.fn(async()=>{
    const content=JSON.stringify(replies.shift())
    return Response.json({choices:[{message:{content},finish_reason:"stop"}]})
  })
  vi.stubGlobal("fetch",fetcher)
  const response=await POST(new Request("http://localhost/api/lexico",{
    method:"POST",headers:{Accept:"application/x-ndjson"},body:JSON.stringify({action:"batch",items,prefetch:false})
  }))
  expect(response.status).toBe(200)
  const chunks:string[][]=[]
  await readBatch(response,questions=>{
    expect(JSON.stringify(questions)).not.toContain("correct_option_id")
    chunks.push(questions.map(q=>q.id))
  })
  expect(writes).toEqual([6,2,1])
  expect(chunks.map(group=>group.length)).toEqual(writes)
  expect(chunks.flat()).toEqual(items.slice(0,9).map(i=>i.id))
  expect(mocks.query).toHaveBeenLastCalledWith(expect.stringContaining("lease_until=null"),["owner",[items[9].id]])
  expect(fetcher).toHaveBeenCalledTimes(8)
})
