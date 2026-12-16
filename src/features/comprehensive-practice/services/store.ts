import "server-only"
import { Pool } from "pg"
import type {Plan} from "./plan"
const db=new Pool({connectionString:process.env.DATABASE_URL,max:4,connectionTimeoutMillis:6000,idleTimeoutMillis:15000})
const table="public.practice_sessions"
export async function insert(user:string,id:string,sources:string[],state:Plan){
  await db.query("insert into "+table+" (id,user_id,sources,state) values ($1,$2,$3,$4) on conflict(id) do nothing",[id,user,sources,state])
  return load(user,id)
}
export async function load(user:string,id:string):Promise<Plan>{
  const {rows}=await db.query("select state || jsonb_build_object('created',created_at) as state from "+table+" where user_id=$1 and id=$2",[user,id])
  if(!rows.length)throw new Error("missing")
  return rows[0].state
}
export async function list(user:string,source:string|null){
  const {rows}=await db.query(`select id,updated_at,state->>'title' title,state->>'source' source,
    (state->>'active')::int active, jsonb_array_length(state->'sets') total,
    (select sum(jsonb_array_length(b->'words'))::int from jsonb_array_elements(state->'sets') b) words,
    (select sum((b->>'checked')::int + case when b ? 'result' then 1 else 0 end)::int
      from jsonb_array_elements(state->'sets') b) checked,
    case when (state->'sets'->((state->>'active')::int)) ? 'result' then 6
      else (state->'sets'->((state->>'active')::int)->'progress'->>'stage')::int end stage,
    completed_at is not null done from public.practice_sessions
    where user_id=$1 and ($2::text is null or $2=any(sources)) order by updated_at desc`,[user,source])
  return rows
}
// No connection is held while waiting for AI. Each write merges into the latest locked snapshot.
export async function mutate(user:string,id:string,change:(state:Plan)=>boolean){
  const c=await db.connect()
  try{
    await c.query("begin")
    const {rows}=await c.query("select state || jsonb_build_object('created',created_at) as state from "+table+" where user_id=$1 and id=$2 for update",[user,id])
    const state:Plan=rows[0]?.state
    if(!state)throw new Error("missing")
    const changed=change(state)
    if(changed){
      state.sets[state.active].updated=new Date().toISOString()
      await c.query("update "+table+" set state=$3,updated_at=now(),completed_at=case when $4 then coalesce(completed_at,now()) end where user_id=$1 and id=$2",[user,id,state,!!state.overall])
    }
    await c.query("commit")
    return {state,changed}
  }catch(e){await c.query("rollback");throw e}
  finally{c.release()}
}
