import {z} from "zod"
import {complete} from "./provider"
import {errors,sections,type Event} from "./protocol"
import {grade,type Stored} from "./engine"

const diagnostic=z.object({category:z.enum(errors),confidence:z.number().min(0).max(1),
  evidence:z.string().trim().min(1).max(500),invalid:z.boolean()}).strict()
export const tutorPrompt=`Vietnamese English tutor. Plain Vietnamese text only, no headings or Markdown. Output exactly SEVEN fields separated by the character | (six separators), no other pipes:
1. Address the actual selected answer, specific clue, likely confusion as hypothesis. Never change the given key.
2. Natural Vietnamese translation of completed sentence.
3. Explain key meaning, clues, grammar and collocation.
4. Four separate lines in display order, each starting with its exact ID followed by a colon, English choice, Vietnamese meaning and specific semantic or grammatical reason it fits or fails. Emphasize selected choice.
5. Actual grammar name, formula, explanation and application.
6. Useful usage, collocations, forms or confusions.
7. Only JSON {"category":"grammar","confidence":0.6,"evidence":"short Vietnamese evidence","invalid":false}. Category one of ${errors}. Flag invalid if ambiguous, flawed or wrong key.`

export function parseFields(emit:(event:Event)=>void){
  const parts=[""]
  return {
    push(token:string){
      for(const [i,text] of token.split("|").entries()){
        if(i) parts.push("")
        const index=parts.length-1
        if(index>sections.length) throw new Error("Unexpected section")
        parts[index]+=text
        if(text && index<sections.length) emit({type:"delta",index,text})
      }
    },
    end(){
      if(parts.length!==7 || parts.some(p=>!p.trim()) ||
        !["A","B","C","D"].every(id=>new RegExp("^\\s*"+id+"\\s*:","m").test(parts[3]))) throw new Error("Incomplete analysis")
      return diagnostic.parse(JSON.parse(parts[6]))
    }
  }
}
export async function analyze(q:Stored,selected:string,signal:AbortSignal,emit:(event:Event)=>void){
  const fields=parseFields(emit)
  const {plan,...question}=q
  const answer=grade(q,selected)
  const completed=q.sentence.replace("___",()=>q.options.find(o=>o.id===answer.key)!.text)
  await complete("EXPLANATION",tutorPrompt,{...question,completed,selected,correct:selected===answer.key,
    difficulty:plan.difficulty,recent:plan.mistakes},signal,fields.push)
  return fields.end()
}
