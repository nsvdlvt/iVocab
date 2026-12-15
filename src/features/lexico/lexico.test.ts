import {afterEach,expect,it,vi} from "vitest"
import {choose,stats} from "./adaptive"
import {readEvents,type Attempt} from "./protocol"
import {generate,grade,visible,type Stored} from "./engine"
import {analyze,parseFields} from "./analysis"
import {deduplicateSelectedVocabulary,type SelectableVocabularyWord} from "@/lib/personal-test/vocabulary-selection"

const targets=[{ids:["one"],level:0},{ids:["two"],level:1},{ids:["three"],level:3}]
const plan=choose(targets,[])
const q:Stored={
  word:"mitigate",meaning:"giảm nhẹ",context:"",plan,topic:"Inversion",
  sentence:"Only then could they ___ the impact of the drought.",
  correct_option_id:"B", options:[
    {id:"D",text:"mitigating",error:"grammar",meaning:"đang giảm nhẹ"},
    {id:"A",text:"intensify",error:"semantic_distinction",meaning:"tăng cường"},
    {id:"C",text:"mitigated",error:"grammar",meaning:"đã giảm nhẹ"},
    {id:"B",text:"mitigate",error:"none",meaning:"giảm nhẹ"}
  ]
}
const diagnostic={invalid:false,category:"grammar" as const,confidence:.9,evidence:"Sau could dùng nguyên mẫu."}
function attempt(selected="D"):Attempt {
  return {...grade(q,selected),plan,time:1,question:visible("test",q)}
}
afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs()})
it("withholds key, meanings and hints, grades stable IDs independently of position",()=>{
  const dto=visible("test",q)
  expect(Object.keys(dto)).toEqual(["id","sentence","options"])
  expect(dto.options[0]).toEqual({id:"D",text:"mitigating"})
  expect(grade(q,"D")).toMatchObject({key:"B",category:"grammar"})
  expect(()=>grade(q,"unknown")).toThrow()
})
it("requires repeated grammar evidence, spaces reviews and removes invalid penalties",()=>{
  expect(choose(targets,[attempt()]).ids).toEqual(["two"])
  expect(stats(targets,[attempt()]).weakTopics).toEqual([])
  expect(stats(targets,[attempt(),attempt()]).weakTopics).toEqual(["Inversion"])
  expect(stats(targets,[attempt("A"),attempt("A")]).weakTopics).toEqual([])
  expect(stats(targets,[{...attempt(),diagnostic:{...diagnostic,invalid:true}}]).wrong).toHaveLength(0)
  expect(choose(targets.slice(0,1),[attempt()]).difficulty).toBe(2)
  expect(choose(targets.slice(0,1),[attempt(),attempt()]).difficulty).toBe(1)
  expect(choose(targets.slice(0,1),[attempt("B"),attempt("B")]).difficulty).toBe(3)
})
it("covers every target despite repeated mistakes",()=>{
  const history:Attempt[]=[]
  for(let i=0;i<6;i++)history.push({...attempt(),plan:choose(targets,history)})
  expect(new Set(history.map(a=>a.plan.ids[0])).size).toBe(3)
})
it("handles split bytes and rejects truncated NDJSON without losing the initial text",async()=>{
  const input=JSON.stringify({type:"delta",text:"giảm nhẹ",index:0})+"\n"
  const events:unknown[]=[]
  const body=new ReadableStream({start(c){for(const b of new TextEncoder().encode(input))c.enqueue(Uint8Array.of(b));c.close()}})
  await expect(readEvents(body,e=>events.push(e))).rejects.toThrow()
  expect(events).toEqual([JSON.parse(input)])
})
it("rejects incomplete option explanations and malformed diagnostics",()=>{
  const fields=parseFields(()=>{})
  fields.push("A|B|C|A: ok|E|F|{}")
  expect(fields.end).toThrow()
})
function sse(text:string,finish=false){
  return new TextEncoder().encode("data: "+JSON.stringify({choices:[{delta:{content:text},finish_reason:finish?"stop":null}]})+"\n\n"+(finish?"data: [DONE]\n\n":""))
}
function mockProvider(){
  vi.stubEnv("OPENROUTER_API_KEY","fixture")
  const fetcher=vi.fn()
  vi.stubGlobal("fetch",fetcher)
  return fetcher
}
it("streams actual SDK deltas before upstream ends and keeps diagnostics private",async()=>{
  const fetcher=mockProvider()
  let source!:ReadableStreamDefaultController<Uint8Array>
  fetcher.mockResolvedValue(new Response(new ReadableStream({start(c){source=c}}),{headers:{"Content-Type":"text/event-stream"}}))
  const tokens:string[]=[]
  const result=analyze(q,"D",new AbortController().signal,e=>{if(e.type==="delta")tokens.push(e.text)})
  const first=sse("Bạn chọn D")
  for(const byte of first) source.enqueue(Uint8Array.of(byte))
  await vi.waitFor(()=>expect(tokens).toEqual(["Bạn chọn D"]))
  const req=JSON.parse(fetcher.mock.calls[0][1].body)
  expect(req.stream).toBe(true)
  expect(JSON.parse(req.messages[1].content)).toMatchObject({selected:"D",correct:false,completed:q.sentence.replace("___","mitigate")})
  source.enqueue(sse("|Dịch|Lý do|A: a\nB: b\nC: c\nD: d|Cấu trúc|Cách dùng|"+JSON.stringify(diagnostic),true))
  source.close()
  expect(await result).toEqual(diagnostic)
  expect(tokens.join("")).not.toContain("confidence")
})
it("regenerates on ambiguity before exposing a question",async()=>{
  const fetcher=mockProvider()
  for(const item of [q,{acceptable:["A","B"],valid:false,reason:"ambiguous"},q,{acceptable:["B"],valid:true,reason:""}])
    fetcher.mockResolvedValueOnce(new Response(sse(JSON.stringify(item),true),{headers:{"Content-Type":"text/event-stream"}}))
  const [word]=deduplicateSelectedVocabulary([{id:"one",word:q.word,meaning:q.meaning} as SelectableVocabularyWord])
  const result=await generate(word,plan,new AbortController().signal)
  expect(result.correct_option_id).toBe("B")
  expect(fetcher).toHaveBeenCalledTimes(4)
  expect(JSON.parse(fetcher.mock.calls[1][1].body).messages[1].content).not.toContain("correct_option_id")
})
