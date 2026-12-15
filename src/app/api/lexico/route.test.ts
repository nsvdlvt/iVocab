import {afterEach,beforeEach,expect,it,vi} from "vitest"
import {readEvents,type Event} from "@/features/lexico/protocol"
import {POST} from "./route"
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
it("refuses a changed answer when the atomic update does not match",async()=>{
  mocks.query.mockResolvedValueOnce({rows:[]})
  expect((await call({action:"grade",selected:"A",id})).status).toBe(409)
  expect(mocks.query).toHaveBeenCalledWith(expect.stringContaining("selected is null or selected=$3"),["owner",id,"A"])
})
it("delivers upstream text through the handler and browser decoder before completion",async()=>{
  vi.stubEnv("OPENROUTER_API_KEY","fixture")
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
  send("Đúng rồi")
  await vi.waitFor(()=>expect(events).toEqual([{type:"delta",index:0,text:"Đúng rồi"}]))
  const diagnostic={invalid:true,confidence:.9,category:"grammar",evidence:"cần xác minh"}
  send("|Dịch|Lý do|A: a\nB: b\nC: c\nD: d|Công thức|Ứng dụng|"+JSON.stringify(diagnostic),true)
  upstream.close()
  await consuming
  expect(events.at(-1)).toEqual({type:"done",diagnostic})
  expect(mocks.query).toHaveBeenCalledWith(expect.stringContaining("diagnostic=coalesce"),["owner",id,diagnostic])
})
