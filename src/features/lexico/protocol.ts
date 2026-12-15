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
export const sections = ["Nhận xét của AI","Dịch câu","Giải thích đáp án","Phân tích lựa chọn","Ngữ pháp","Kiến thức mở rộng"]
export type Event = {type:"delta",index:number,text:string}|{type:"done",diagnostic:Diagnostic}|{type:"error"}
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
        if (event.type === "error") throw new Error("Analysis interrupted")
        accept(event)
        if (event.type === "done") { done = true; break }
      }
    }
  } finally { await reader.cancel().catch(()=>{}) }
}
