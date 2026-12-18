import {Pool} from "pg"
import type {Stored} from "./engine"
import type {Diagnostic} from "./protocol"
import {metric} from "./provider"

const pool = new Pool({connectionString:process.env.DATABASE_URL,max:4,connectionTimeoutMillis:5000,idleTimeoutMillis:15000})
export class Problem extends Error {
  constructor(
    public status:number,
    message:string,
    public code:string = status===401?"AUTH_REQUIRED":status===400?"INVALID_REQUEST":status===403?"FORBIDDEN_VOCABULARY":status===429?"RATE_LIMIT_EXCEEDED":"QUESTION_CONFLICT",
    public retryable:boolean = status>=500 || status===429
  ){super(message)}
}
const table="lexico_private.questions"
const where="owner_id=$1 and id=$2 and created_at>now()-interval '6 hours'"

export async function reserveMany(user:string,ids:string[],prefetch=false) {
  const db=await pool.connect()
  try {
    await db.query("begin")
    await db.query("select pg_advisory_xact_lock(hashtextextended($1, 19))",[user])
    await db.query(`delete from ${table} where created_at<now()-interval '6 hours' and owner_id=$1`,[user])
    const {rows}=await db.query(`select id,payload,selected from ${table}
      where owner_id=$1 and id=any($2::uuid[])`,[user,ids])
    if(rows.length){
      metric("duplicate")
      if(rows.length!==ids.length || rows.some(row=>!row.payload||row.selected))throw new Problem(409,"Câu đã được xử lý hoặc đang tạo.")
      await db.query("commit")
      return ids.map(id=>rows.find(row=>row.id===id).payload as Stored)
    }
    const {rows:[stats]}=await db.query(`select count(*) filter (where selected is null) as total,
      count(*) as requests, bool_or(payload is null and lease_until>now()) as busy,
      count(distinct lease_until) filter (where payload is null and lease_until>now()) as active,
      count(*) filter (where payload is null and lease_until>now()) as pending
      from ${table} where owner_id=$1 and created_at>now()-interval '5 minutes'`,[user])
    // A session can contain 100 words. Only count answered cards toward the
    // session-wide ceiling, not the 30 outstanding slots.
    const canOverlap=prefetch && Number(stats.active)===1 && Number(stats.pending)<=3
    const ceiling=prefetch?100:30
    if((stats.busy && !canOverlap) || Number(stats.total)+ids.length>30 || Number(stats.requests)+ids.length>ceiling)
      throw new Problem(429,"Đã có yêu cầu đang chạy hoặc vượt hạn mức. Hãy thử lại sau.")
    await db.query(`insert into ${table}(owner_id,id,lease_until)
      select $1, q, now()+interval '150 seconds' from unnest($2::uuid[]) q`,[user,ids])
    await db.query("commit")
    return null
  } catch(e) { await db.query("rollback"); throw e }
  finally { db.release() }
}

export async function reserve(user:string,id:string){
  return (await reserveMany(user,[id]))?.[0]??null
}

export async function saveBatch(user:string,ids:string[],questions:Stored[]){
  const {rows}=await pool.query(`update ${table} as q set payload=v.payload,lease_until=null
    from jsonb_to_recordset($2::jsonb) as v(id uuid,payload jsonb)
    where q.owner_id=$1 and q.id=v.id and q.payload is null returning q.id`,
    [user,JSON.stringify(ids.map((id,i)=>({id,payload:questions[i]})))])
  if(rows.length!==ids.length)throw new Problem(409,"Không thể lưu đầy đủ nhóm câu hỏi.")
}
export async function releaseBatch(user:string,ids:string[]){
  await pool.query(`update ${table} set lease_until=null where owner_id=$1 and id=any($2::uuid[]) and payload is null`,[user,ids])
}
export async function save(user:string,id:string,payload:Stored|null) {
  await pool.query(`update ${table} set payload=$3,lease_until=null where ${where}`,[user,id,payload])
}
export async function submit(user:string,id:string,selection:string) {
  const {rows:[row]}=await pool.query(`update ${table} set selected=$3 where ${where} and payload is not null
    and (selected is null or selected=$3) returning payload`,[user,id,selection])
  if(!row) throw new Problem(409,"Câu đã hết hạn hoặc đã chọn đáp án khác.")
  return row.payload as Stored
}
export async function claim(user:string,id:string) {
  const {rows:[row]}=await pool.query(`update ${table} set lease_until=now()+interval '55 seconds', explanations=explanations+1
    where explanations<4 and owner_id=$1 and id=$2 and created_at>now()-interval '6 hours'
    and selected is not null and (lease_until is null or lease_until<now())
    returning payload, selected, diagnostic`,[user,id])
  if(!row) throw new Problem(409,"Chưa trả lời, đang phân tích hoặc đã hết lượt thử lại.")
  return row as {payload:Stored,selected:string,diagnostic:Diagnostic|null}
}
export async function finish(user:string,id:string,diagnostic?:Diagnostic) {
  await pool.query(`update ${table} set diagnostic=coalesce(diagnostic,$3),lease_until=null where ${where}`,[user,id,diagnostic??null])
}
