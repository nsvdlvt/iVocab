import {afterEach,expect,it,vi} from "vitest"
import {choose,chooseBatch,shouldPrefetch,stats} from "./adaptive"
import {readEvents,type Attempt} from "./protocol"
import {generate,generateBatch,grade,visible,type Stored} from "./engine"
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
  const input=JSON.stringify({type:"delta",text:"giảm nhẹ",section:"translation"})+"\n"
  const events:unknown[]=[]
  const body=new ReadableStream({start(c){for(const b of new TextEncoder().encode(input))c.enqueue(Uint8Array.of(b));c.close()}})
  await expect(readEvents(body,e=>events.push(e))).rejects.toThrow()
  expect(events).toEqual([JSON.parse(input)])
})
it("rejects unlabelled, duplicate, missing fields and malformed diagnostics",()=>{
  for(const text of ["A|B|C", "unexpected: field", "translation: abc\ntranslation: duplicate",
    "mistake_analysis: explanation\ntranslation: sentence\ndiagnostic: {}",
    "translation: abc\ndiagnostic: "+JSON.stringify(diagnostic)]){
    expect(()=>{const fields=parseFields(()=>{}); fields.push(text);fields.end()}).toThrow()
  }
})
function sse(text:string,finish=false){
  return new TextEncoder().encode("data: "+JSON.stringify({choices:[{delta:{content:text},finish_reason:finish?"stop":null}]})+"\n\n"+(finish?"data: [DONE]\n\n":""))
}
function jsonReply(value:unknown,finish="stop"){
  const content=typeof value==="string"?value:JSON.stringify(value)
  return Response.json({choices:[{message:{content},finish_reason:finish}]})
}
function mockProvider(){
  vi.stubEnv("OPENROUTER_API_KEY","fixture")
  vi.stubEnv("CLOUDFLARE_ACCOUNT_ID","account")
  vi.stubEnv("CLOUDFLARE_API_TOKEN","fixture")
  vi.stubEnv("CLOUDFLARE_AI_BASE_URL","")
  const fetcher=vi.fn()
  vi.stubGlobal("fetch",fetcher)
  return fetcher
}
it("checks complete slots from a truncated batch and requests only the missing slot",async()=>{
  const fetcher=mockProvider()
  const [target]=deduplicateSelectedVocabulary([{id:"one",word:q.word,meaning:q.meaning} as SelectableVocabularyWord])
  const first={...q,slot:1,sentence:q.sentence+' The report mentioned "} case".'}
  const second={...q,slot:2}
  const verdict=(slot:number)=>({slot,valid:true,acceptable:["B"],reason:""})
  const send=(value:unknown,finish="stop")=>fetcher.mockResolvedValueOnce(jsonReply(value,finish))
  const partial='{"items":['+JSON.stringify(first)+',{"slot":2,"options":[{"id":"A"},'
  send(partial,"length")
  send({items:[verdict(1)]})
  send({items:[second]})
  send({items:[verdict(2)]})
  const ready:number[]=[]
  const result=await generateBatch([1,2].map(()=>({target,plan})),new AbortController().signal,
    async slots=>{ready.push(...slots.map(s=>s.index))})
  expect(result.map(item=>item.sentence)).toEqual([first.sentence,second.sentence])
  expect(ready).toEqual([0,1])
  expect(fetcher.mock.calls.map(call=>JSON.parse(JSON.parse(call[1].body).messages[1].content).items.map((item:{slot:number})=>item.slot))).toEqual([[1,2],[1],[2],[2]])
})
it("uses only Cloudflare even with a router key and falls back on empty JSON",async()=>{
  const fetcher=mockProvider()
  fetcher.mockResolvedValueOnce(jsonReply(""))
    .mockResolvedValueOnce(Response.json({choices:[{message:{content:JSON.stringify(q)},finish_reason:"stop"}]}))
    .mockResolvedValueOnce(jsonReply({acceptable:["B"],valid:true,reason:""}))
  const [word]=deduplicateSelectedVocabulary([{id:"one",word:q.word,meaning:q.meaning} as SelectableVocabularyWord])
  expect((await generate(word,plan,new AbortController().signal)).correct_option_id).toBe("B")
  expect(fetcher.mock.calls.map(call=>JSON.parse(call[1].body).stream)).toEqual([false,false,false])
  for(const [url] of fetcher.mock.calls)expect(String(url)).toBe("https://api.cloudflare.com/client/v4/accounts/account/ai/v1/chat/completions")
})
it("does not replay interrupted translation text",async()=>{
  const fetcher=mockProvider()
  fetcher.mockResolvedValueOnce(new Response(sse("Chỉ khi ấy"),{headers:{"Content-Type":"text/event-stream"}}))
  await expect(analyze(q,"B",new AbortController().signal,()=>{})).rejects.toMatchObject({code:"AI_INVALID_RESPONSE"})
  expect(fetcher).toHaveBeenCalledTimes(1)
})
it("streams actual SDK deltas before upstream ends and keeps diagnostics private",async()=>{
  const fetcher=mockProvider()
  let source!:ReadableStreamDefaultController<Uint8Array>
  fetcher.mockResolvedValue(new Response(new ReadableStream({start(c){source=c}}),{headers:{"Content-Type":"text/event-stream"}}))
  const tokens:string[]=[]
  const result=analyze(q,"D",new AbortController().signal,e=>{if(e.type==="delta")tokens.push(e.text)})
  const first=sse("mistake_analysis: Bạn chọn D")
  for(const byte of first) source.enqueue(Uint8Array.of(byte))
  await vi.waitFor(()=>expect(tokens).toEqual([q.sentence.replace("___","mitigate"),"Bạn chọn D"]))
  const req=JSON.parse(fetcher.mock.calls[0][1].body)
  expect(req.stream).toBe(true)
  expect(JSON.parse(req.messages[1].content)).toMatchObject({selected:"mitigating",key:"mitigate",completed:q.sentence.replace("___","mitigate")})
  expect(req.max_tokens).toBe(480)
  expect(req.messages[1].content).not.toContain("intensify")
  source.enqueue(sse("\ntranslation: Dịch\ndiagnostic: "+JSON.stringify(diagnostic),true))
  source.close()
  expect(await result).toEqual(diagnostic)
  expect(tokens.join("")).not.toContain("confidence")
})
it("regenerates on ambiguity before exposing a question",async()=>{
  const fetcher=mockProvider()
  for(const item of [q,{acceptable:["A","B"],valid:false,reason:"ambiguous"},q,{acceptable:["B"],valid:true,reason:""}])
    fetcher.mockResolvedValueOnce(jsonReply(item))
  const [word]=deduplicateSelectedVocabulary([{id:"one",word:q.word,meaning:q.meaning} as SelectableVocabularyWord])
  const result=await generate(word,plan,new AbortController().signal)
  expect(result.correct_option_id).toBe("B")
  expect(fetcher).toHaveBeenCalledTimes(4)
  expect(JSON.parse(fetcher.mock.calls[1][1].body).messages[1].content).not.toContain("correct_option_id")
})
it("normalizes extra underscores and distractor error aliases during generation",async()=>{
  const fetcher=mockProvider()
  const messy={
    ...q,
    sentence:"Only then could they _____ the impact of the drought.",
    options:[
      {id:"A",text:"intensify",error:"noun_vs_adjective",meaning:"tăng cường"},
      {id:"B",text:"mitigate",error:"none",meaning:"giảm nhẹ"},
      {id:"C",text:"mitigated",error:"tense",meaning:"đã giảm nhẹ"},
      {id:"D",text:"mitigating",error:"verb_pattern",meaning:"đang giảm nhẹ"}
    ]
  }
  fetcher
    .mockResolvedValueOnce(jsonReply(messy))
    .mockResolvedValueOnce(jsonReply({acceptable:["B"],valid:true,reason:""}))
  const [word]=deduplicateSelectedVocabulary([{id:"one",word:q.word,meaning:q.meaning} as SelectableVocabularyWord])
  const result=await generate(word,plan,new AbortController().signal)
  expect(result.sentence).toBe("Only then could they ___ the impact of the drought.")
})
it("uses explicit field names despite reordering and split tokens",()=>{
  const chunks:Record<string,string>={}
  const fields=parseFields(e=>{if(e.type==="delta")chunks[e.section]=(chunks[e.section]??"")+e.text})
  for(const c of "translation: Dịch câu\r\ndiagnostic: "+JSON.stringify(diagnostic)+"\nmistake_analysis: Dùng **could** | động từ")fields.push(c)
  expect(fields.end()).toEqual(diagnostic)
  expect(chunks).toEqual({translation:"Dịch câu",mistake_analysis:"Dùng **could** | động từ"})
})
it("withholds English commentary and retries only the explanation in Vietnamese",async()=>{
  const fetcher=mockProvider()
  const original='mistake_analysis: "Mitigating" is incorrect. You should use the base form.\ntranslation: Họ có thể **giảm nhẹ** tác động.\ndiagnostic: '+JSON.stringify(diagnostic)
  const correction="Sau **could** cần động từ nguyên mẫu nên dùng **mitigate**."
  for(const text of [original,correction]){
    fetcher.mockResolvedValueOnce(new Response(sse(text,true),{headers:{"Content-Type":"text/event-stream"}}))
  }
  const visible:Record<string,string>={}
  const result=await analyze(q,"D",new AbortController().signal,e=>{
    if(e.type==="delta")visible[e.section]=(visible[e.section]??"")+e.text
  })
  expect(visible.mistake_analysis).toBe(correction)
  expect(visible.translation).toBe("Họ có thể **giảm nhẹ** tác động.")
  expect(result).toEqual(diagnostic)
  expect(fetcher).toHaveBeenCalledTimes(2)
})
it("requests only a translation for a correct choice",async()=>{
  const fetcher=mockProvider()
  fetcher.mockResolvedValueOnce(new Response(sse("Chỉ khi ấy họ mới có thể giảm tác động của hạn hán.",true),{headers:{"Content-Type":"text/event-stream"}}))
  const events:unknown[]=[]
  const result=await analyze(q,"B",new AbortController().signal,e=>events.push(e))
  expect(result).toBeUndefined()
  expect(events).toEqual([{type:"delta",section:"translation",text:"Chỉ khi ấy họ mới có thể giảm tác động của hạn hán."}])
  expect(fetcher).toHaveBeenCalledTimes(1)
  const body=JSON.parse(fetcher.mock.calls[0][1].body)
  expect(body.max_tokens).toBe(192)
  expect(body.messages[0].content).not.toMatch(/diagnostic|mistake_analysis/)
  expect(JSON.parse(body.messages[1].content)).toEqual({completed:q.sentence.replace("___","mitigate"),key:"mitigate"})
})

it.each([
  [3,[3]],[10,[10]],[11,[11]],[19,[19]],[20,[10,10]],[23,[10,13]],[39,[10,10,19]],[67,[10,10,10,10,10,17]]
] as [number,number[]][])("covers %i words once and starts prefetch on question eight", (total,sizes)=>{
  let left=Array.from({length:total},(_,i)=>({ids:[String(i)],level:1}))
  const reserved=new Set<string>()
  let previous:ReturnType<typeof chooseBatch>=[]
  for(const length of sizes){
    const batch=chooseBatch(left,[],[],previous.slice(7).map(plan=>({plan,question:visible("queued",q)})))
    expect(batch).toHaveLength(length)
    for(const plan of batch)reserved.add(plan.ids[0])
    left=left.filter(t=>!reserved.has(t.ids[0]))
    const start=reserved.size-length
    expect(shouldPrefetch(reserved.size,start+6,total)).toBe(false)
    expect(shouldPrefetch(reserved.size,start+7,total)).toBe(left.length>0)
    previous=batch
  }
  expect(reserved.size).toBe(total)
})
it("plans ten slots without treating queued words as completed",()=>{
  const deck=Array.from({length:23},(_,i)=>({ids:[String(i)],level:1}))
  const first=chooseBatch(deck,[],[])
  expect(first).toHaveLength(10)
  expect(new Set(first.map(p=>p.ids[0])).size).toBe(10)
  const past=first.slice(0,7).map(plan=>({...attempt(),plan}))
  const remaining=first.slice(7).map(plan=>({plan,question:visible("queued",q)}))
  const next=chooseBatch(deck.slice(10),past,[],remaining)
  expect(new Set([...first,...next].map(p=>p.ids[0])).size).toBe(23)
  expect(next[0].difficulty).toBe(1)
  expect(chooseBatch(deck.slice(0,1),[],[])).toHaveLength(1)
  expect(chooseBatch(deck.slice(0,3),[],[])).toHaveLength(3)
})

it("generates ten questions in one prompt, verifies independently, repairs only the rejected slot",async()=>{
  const fetcher=mockProvider()
  const [target]=deduplicateSelectedVocabulary([{id:"one",word:q.word,meaning:q.meaning} as SelectableVocabularyWord])
  const draft=Array.from({length:10},(_,i)=>({...q,slot:i+1,sentence:q.sentence+" Case "+i}))
  const reviews=draft.map(({slot})=>({slot,valid:slot!==5,acceptable:["B"],reason:""}))
  for(const items of [draft,reviews,[draft[4]],[{...reviews[4],valid:true}]]){
    fetcher.mockResolvedValueOnce(jsonReply({items}))
  }
  const questions=await generateBatch(draft.map(()=>({target,plan})),new AbortController().signal)
  expect(questions.map(c=>c.sentence)).toEqual(draft.map(c=>c.sentence))
  const bodies=fetcher.mock.calls.map(call=>JSON.parse(JSON.parse(call[1].body).messages[1].content))
  expect(bodies.map(b=>b.items.length)).toEqual([10,10,1,1])
  expect(bodies[2].items[0].slot).toBe(5)
  expect(JSON.stringify(bodies[1])).not.toContain("correct_option_id")
})

it("accepts gerund inflection faffing around for faff around and rejects ungrammatical base form",async()=>{
  const fetcher=mockProvider()
  const [target]=deduplicateSelectedVocabulary([{id:"faff",word:"faff around",meaning:"lãng phí thời gian"} as SelectableVocabularyWord])
  const ungrammatical={
    sentence:"Stop ___ with your phone and focus on finishing your homework before dinner.",
    topic:"Phrasal Verbs",
    options:[
      {id:"A",text:"faff around",meaning:"lãng phí thời gian",error:"none"},
      {id:"B",text:"faffed around",meaning:"đã lãng phí thời gian",error:"grammar"},
      {id:"C",text:"to faffing around",meaning:"sai cấu trúc",error:"grammar"},
      {id:"D",text:"faffs around",meaning:"lãng phí thời gian",error:"grammar"},
    ],
    correct_option_id:"A"
  }
  const fixed={
    sentence:"Stop ___ with your phone and focus on finishing your homework before dinner.",
    topic:"Phrasal Verbs",
    options:[
      {id:"A",text:"faffing around",meaning:"lãng phí thời gian",error:"none"},
      {id:"B",text:"faff around",meaning:"lãng phí thời gian (nguyên mẫu)",error:"verb_pattern"},
      {id:"C",text:"faffed around",meaning:"đã lãng phí thời gian",error:"tense"},
      {id:"D",text:"to faff around",meaning:"lãng phí thời gian (to-infinitive)",error:"verb_pattern"},
    ],
    correct_option_id:"A"
  }
  fetcher
    .mockResolvedValueOnce(jsonReply(ungrammatical))
    .mockResolvedValueOnce(jsonReply({acceptable:[],valid:false,reason:"Stop requires gerund -ing (faffing around), not base verb faff around."}))
    .mockResolvedValueOnce(jsonReply(fixed))
    .mockResolvedValueOnce(jsonReply({acceptable:["A"],valid:true,reason:""}))
  const result=await generate(target,plan,new AbortController().signal)
  expect(result.options.find(o=>o.id===result.correct_option_id)?.text).toBe("faffing around")
})
