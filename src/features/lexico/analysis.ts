import {z} from "zod"
import {complete} from "./provider"
import {errors,type Event,type Section} from "./protocol"
import type {Stored} from "./engine"

const diagnostic = z.object({
  category:z.enum(errors), confidence:z.number().min(0).max(1),
  evidence:z.string().trim().min(1).max(240), invalid:z.boolean()
}).strict()

const translationRule = "Translate the completed sentence naturally into Vietnamese. Wrap only the exact Vietnamese equivalent of the English key in **...** once, preserving its contextual meaning. No other formatting in the translation."
const translatePrompt = translationRule + " Return only the translation on one line without labels, quotes or notes."

const explanationRule = `Viết toàn bộ lời giải bằng tiếng Việt có dấu. Chỉ giữ tiếng Anh khi trích từ hoặc cấu trúc trong đề. Dùng thuật ngữ tiếng Việt như danh từ, trạng từ, chủ ngữ.
Giải thích vì sao lựa chọn sai và vì sao đáp án đúng phù hợp với ngữ cảnh. Nếu từ không tồn tại, đừng gán cho nó một từ loại chỉ dựa vào đuôi từ. Viết 1–3 câu ngắn, tối đa 65 từ. In đậm từ quan trọng bằng **. Không chép lại cả câu hay phân tích các lựa chọn khác.`

const mistakePrompt = `${explanationRule}
Trả về đúng ba dòng với các nhãn sau, không thêm tiêu đề:
mistake_analysis: Lời giải bằng tiếng Việt. Ví dụ về cách diễn đạt: Sau **could** cần động từ nguyên mẫu nên dùng **mitigate**, không dùng **mitigating**.
translation: Dịch câu đã điền sang tiếng Việt tự nhiên. Đặt riêng phần nghĩa của đáp án đúng giữa **...** một lần.
diagnostic: {"category":"grammar","confidence":0.9,"evidence":"dấu hiệu ngắn bằng tiếng Việt","invalid":false}
Chọn category phù hợp trong ${errors}. Chỉ đặt invalid=true nếu đề mơ hồ hoặc có lỗi. Không đổi đáp án.`

type Emit = (event:Event)=>void
type Field = Exclude<Section,"corrected_sentence"> | "diagnostic"

// Hold the start of each sentence until Vietnamese prose appears outside quoted terms.
function vietnameseStream(emit:Emit){
  let pending=""
  let confirmed=false
  let emitted=false
  return {
    push(chunk:string){
      for(const part of chunk.split(/(?<=[.!?])/u)){
        pending+=part
        const prose=pending.replace(/\*\*.*?(?:\*\*|$)|"[^"]*(?:"|$)/gu,"")
        if(confirmed || /[ăâđêôơưàáèéìíĩòóõùúũý\u1EA0-\u1EF9]/iu.test(prose.normalize("NFC"))){
          emit({type:"delta",section:"mistake_analysis",text:pending})
          emitted=true
          pending=""
          confirmed=true
        }
        if(/[.!?]$/.test(part)){
          pending=""
          confirmed=false
        }
      }
    },
    incomplete:()=>!emitted
  }
}

// A field name may span several SDK chunks. Only stream after recognizing it.
// The private diagnostic is buffered for schema validation and never sent as text.
export function parseFields(emit:Emit){
  const values:Record<Field,string> = {mistake_analysis:"",translation:"",diagnostic:""}
  let field:Field|undefined
  let prefix=""
  const seen=new Set<Field>()
  return {
    push(token:string){
      for(const [i,fragment] of token.split("\n").entries()){
        if(i){
          if(prefix.trim() || (field && !values[field].trim()))throw Error("Incomplete field")
          field=undefined
          prefix=""
        }
        let text=fragment.replace(/\r/g,"")
        if(!field){
          prefix+=text
          const colon=prefix.indexOf(":")
          if(colon<0){
            if(prefix.length>32)throw Error("Missing field label")
            continue
          }
          const name=prefix.slice(0,colon).trim()
          if(name!=="translation" && name!=="mistake_analysis" && name!=="diagnostic")throw Error("Unknown field")
          if(seen.has(name))throw Error("Duplicate field")
          seen.add(name)
          field=name
          text=prefix.slice(colon+1)
          prefix=""
        }
        if(!values[field])text=text.trimStart()
        if(!text)continue
        values[field]+=text
        if(field==="diagnostic")continue
        if(values[field].length>1200 || /[{}]|(?:diagnostic|translation|mistake_analysis)\s*:/i.test(values[field]))throw Error("Malformed feedback")
        emit({type:"delta",section:field,text})
      }
    },
    end(){
      if(prefix.trim() || Object.values(values).some(v=>!v.trim()))throw Error("Incomplete analysis")
      return diagnostic.parse(JSON.parse(values.diagnostic))
    }
  }
}

export async function analyze(q:Stored,selected:string,signal:AbortSignal,emit:Emit){
  const key=q.options.find(o=>o.id===q.correct_option_id)!
  const choice=q.options.find(o=>o.id===selected)!
  const completed=q.sentence.replace("___",()=>key.text)
  if(selected===key.id){
    await complete("EXPLANATION",translatePrompt,{completed,key:key.text},signal,
      text=>emit({type:"delta",section:"translation",text}),192)
    return undefined
  }

  emit({type:"delta",section:"corrected_sentence",text:completed})
  const input={completed,selected:choice.text,key:key.text,topic:q.topic}
  const analysis=vietnameseStream(emit)
  const fields=parseFields(event=>{
    if(event.type==="delta" && event.section==="mistake_analysis")analysis.push(event.text)
    else emit(event)
  })
  await complete("EXPLANATION",mistakePrompt,input,signal,fields.push,480)
  const result=fields.end()
  if(analysis.incomplete()){
    const repair=vietnameseStream(emit)
    await complete("EXPLANATION",explanationRule+" Chỉ trả về lời phân tích bằng tiếng Việt, không nhãn, không dịch câu.",
      input,signal,repair.push,240)
    if(repair.incomplete())throw Error("Expected Vietnamese feedback")
  }
  return result
}
