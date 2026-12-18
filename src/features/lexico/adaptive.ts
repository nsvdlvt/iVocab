import {topics,type Attempt,type Target,type Plan} from "./protocol"

export const right=(a:Attempt)=>a.key===a.selected
const category=(a:Attempt)=>a.diagnostic && a.diagnostic.confidence>=.7?a.diagnostic.category:a.category
const grammar=(a:Attempt)=>["grammar","verb_pattern","tense","structure","preposition","word_formation"].includes(category(a))
const unique=(values:string[])=>Array.from(new Set(values))
export function confusion(a:Attempt){
  return a.word+" / "+a.question.options.find(o=>o.id===a.selected)?.text
}
export function stats(targets:Target[],history:Attempt[]){
  const valid=history.filter(a=>!a.diagnostic?.invalid)
  const wrong=valid.filter(a=>!right(a))
  const practiced=unique(valid.map(a=>a.word))
  const subjects=unique(valid.map(a=>a.topic))
  const weakTopics=subjects.filter(t=>{
    const recent=valid.filter(a=>a.topic===t).slice(-5)
    return recent.filter(a=>!right(a)&&grammar(a)).length>=2 && !recent.slice(-2).every(right)
  })
  const words=targets.map(target=>{
    const past=valid.filter(a=>a.plan.ids[0]===target.ids[0])
    const last=past.at(-1)
    const hits=past.filter(right).length
    const streak=last?past.length-1-past.findLastIndex(a=>right(a)!==right(last)):0
    const mastery=(target.level+hits*2)/(6+past.length*2)
    const needsReview=hits<past.length && !(last && right(last) && streak>=2)
    const gap=last?valid.length-valid.lastIndexOf(last):Infinity
    const priority=last ? (needsReview && gap>=3?12:0)+Math.min(8,gap)*(1-mastery) : 10-target.level/6
    return {target,past,last,hits,streak,mastery,needsReview,priority,gap}
  })
  const pairs=wrong.map(confusion)
  return {valid,wrong,practiced,subjects,weakTopics,words,
    confused:unique(pairs).filter(p=>pairs.indexOf(p)!==pairs.lastIndexOf(p)),
    review:words.filter(w=>w.needsReview)}
}
export function choose(targets:Target[],history:Attempt[],focusList:string[]=[]):Plan {
  const {valid,words,weakTopics,wrong}=stats(targets,history)
  const unseen=words.filter(w=>!w.last)
  const pool=unseen.length && history.length%3!==2?unseen:words
  const pick=pool.sort((a,b)=>b.priority-a.priority)[0]
  const recent=history.slice(-3).map(a=>a.topic)
  const priority=focusList.length?focusList:weakTopics
  const focus=priority.find(t=>!recent.slice(-1).includes(t)) ??
    [...topics.slice(history.length%topics.length),...topics].find(t=>!recent.includes(t))!
  const related=wrong.filter(a=>a.plan.ids[0]===pick.target.ids[0]||a.topic===focus).slice(-3)
  const weak=related.map(category).find(c=>related.filter(a=>category(a)===c).length>=2)??""
  let difficulty=2+Math.floor(pick.target.level/3)
  const evidence=pick.past.length>=2?pick.past:valid
  for(let i=1;i<evidence.length;i+=2){
    const pair=evidence.slice(i-1,i+1)
    difficulty=Math.max(1,Math.min(5,difficulty+(pair.every(right)?1:pair.some(right)?0:-1)))
  }
  const avoid=unique([...history.slice(-5),...history.filter(a=>a.plan.ids[0]===pick.target.ids[0]).slice(-5)].map(a=>a.question.sentence))
  return {ids:pick.target.ids,difficulty,focus,weak,avoid,
    mistakes:related.map(a=>(confusion(a)+" "+category(a)+" "+a.topic).slice(0,400))}
}

export const batchSize=10
export const prefetchAt=8
export const maxBatchSize=2*batchSize-1
export function batchLength(left:number){
  return left<=maxBatchSize?left:batchSize
}

// Include slots still being repaired so opening question 8 can start a second
// request without assigning the same vocabulary twice.
export function shouldPrefetch(planned:number,advanced:number,total:number){
  return planned<total && planned-advanced<=batchSize-prefetchAt+1
}

// Rotate through the deck without inventing answers for pending questions.
export function chooseBatch(targets:Target[],history:Attempt[],focus:string[],remaining:{plan:Plan,question:Attempt["question"]}[]=[]){
  const queued=new Set(remaining.map(c=>c.plan.ids[0]))
  const pool=targets.filter(t=>!queued.has(t.ids[0]))
  const count=batchLength(pool.length)
  const recent=remaining.map(c=>c.question.sentence)
  const plans:Plan[]=[]
  const usedTopics=new Set(remaining.map(c=>c.plan.focus))
  for(let i=0;i<count;i++){
    const plan=choose(pool,history,focus)
    if(usedTopics.has(plan.focus)){
      plan.focus=focus.find(t=>!usedTopics.has(t)) ??
        topics.find(t=>!usedTopics.has(t) && !history.slice(-3).some(a=>a.topic===t)) ?? plan.focus
    }
    usedTopics.add(plan.focus)
    pool.splice(pool.findIndex(t=>t.ids[0]===plan.ids[0]),1)
    plan.avoid=unique([...plan.avoid,...recent]).slice(-10)
    plans.push(plan)
  }
  return plans
}
