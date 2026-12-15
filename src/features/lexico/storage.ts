import {Pool} from "pg"
import type {Stored} from "./engine"
import type {Diagnostic} from "./protocol"
import {metric} from "./provider"

const pool = new Pool({connectionString:process.env.DATABASE_URL,max:4,connectionTimeoutMillis:5000,idleTimeoutMillis:15000})
type Row={payload:Stored|null,selected:string|null,diagnostic:Diagnostic|null}
export class Problem extends Error {
  constructor(public status:number,message:string){super(message)}
}
const table="lexico_private.questions"
const where="owner_id=$1 and id=$2 and created_at>now()-interval '6 hours'"

export async function reserve(user:string,id:string) {
  const db=await pool.connect()
  try {
    await db.query("begin")
    await db.query("select pg_advisory_xact_lock(hashtextextended($1, 19))",[user])
    const existing:Row|undefined=(await db.query(`select * from ${table} where ${where}`,[user,id])).rows[0]
    if(existing){
      metric("duplicate")
      if(!existing.payload || existing.selected) throw new Problem(409,"Câu đã được xử lý hoặc đang tạo.")
      await db.query("commit")
      return existing.payload
    }
    const {rows:[stats]}=await db.query(`select count(*) as total, bool_or(payload is null and lease_until>now()) as busy
      from ${table} where owner_id=$1 and created_at>now()-interval '5 minutes'`,[user])
    if(stats.busy || Number(stats.total)>=30) throw new Problem(429,"Đã có yêu cầu đang chạy hoặc vượt hạn mức. Hãy thử lại sau.")
    await db.query(`delete from ${table} where created_at<now()-interval '6 hours'`)
    await db.query(`insert into ${table}(owner_id,id,lease_until) values($1,$2,now()+interval '150 seconds')`,[user,id])
    await db.query("commit")
    return null
  } catch(e) { await db.query("rollback"); throw e }
  finally { db.release() }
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
