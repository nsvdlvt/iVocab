export const topics = ["Inversion", "Conditional inversion", "Mixed conditionals", "Third conditional",
  "Mandative subjunctive", "Wish / If only", "Would rather", "It is high time", "Advanced passive",
  "Reporting passive", "Causative", "Perfect participle", "Reduced relative clause", "Absolute clause",
  "Concession", "Cleft sentence", "Modal perfect", "Gerunds and infinitives", "Comparisons",
  "Ellipsis", "Verb patterns", "Tense sequence", "Prepositions", "Word formation", "Collocations"] as const
export const errors = ["vocabulary_recognition","semantic_distinction","collocation","grammar",
  "word_formation","verb_pattern","phrasal_verb","idiom","preposition","tense","structure"] as const
export type Diagnostic = {category: typeof errors[number], confidence:number, evidence:string, invalid:boolean}
export type Target = {ids:string[],level:number}
export type Plan = {ids:string[], difficulty:number, focus:string, weak:string, avoid:string[], mistakes:string[]}
export type Question = {id:string,sentence:string,options:{id:string,text:string}[]}
export type Grade = {key:string, selected:string, word:string, topic:string, category:string, meanings:Record<string,string>}
export type Attempt = Grade & {plan:Plan, question:Question, time:number, diagnostic?:Diagnostic}
export const sections = ["mistake_analysis","corrected_sentence","translation"] as const
export type Section = typeof sections[number]
export type Feedback = Partial<Record<Section,string>>
export type Event = {type:"delta",section:Section,text:string}|{type:"done",diagnostic?:Diagnostic}|{type:"error"}
export async function readEvents(body:ReadableStream<Uint8Array>, accept:(event:Event)=>void) {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let pending = "", done = false
  try {
    while (!done) {
      const part = await reader.read()
      if (part.done) throw new Error("Incomplete stream")
      const lines = (pending + decoder.decode(part.value,{stream:true})).split("\n")
      pending = lines.pop()!
      for (const line of lines) {
        const event:Event = JSON.parse(line)
        if (event.type !== "done" && (event.type !== "delta" || !sections.includes(event.section) || typeof event.text !== "string"))
          throw new Error("Analysis interrupted")
        accept(event)
        if (event.type === "done") { done = true; break }
      }
    }
  } finally { await reader.cancel().catch(()=>{}) }
}

export async function readBatch(response:Response,accept:(questions:Question[])=>void){
  if(!response.headers.get("content-type")?.includes("application/x-ndjson")){
    accept((await response.json()).questions)
    return
  }
  if(!response.body)throw Error("Không nhận được dữ liệu câu hỏi.")
  const reader=response.body.pipeThrough(new TextDecoderStream()).getReader()
  let pending=""
  try{
    while(true){
      const part=await reader.read()
      if(part.done)throw Error("Kết nối bị gián đoạn khi tạo câu hỏi.")
      const lines=(pending+part.value).split("\n")
      pending=lines.pop()!
      for(const line of lines){
        const event=JSON.parse(line)
        if(event.type==="done")return
        if(event.type!=="questions" || !Array.isArray(event.questions))throw Error(event.error||"Dữ liệu câu hỏi không hợp lệ.")
        accept(event.questions)
      }
    }
  }finally{await reader.cancel().catch(()=>{})}
}
