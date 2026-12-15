import {it,expect,vi} from "vitest"
import {GET,POST,PATCH} from "@/app/api/comprehensive-practice/sessions/route"
import {POST as generate} from "@/app/api/comprehensive-practice/generate/route"
import {load,mutate,insert,list} from "../services/store"

vi.mock("@/lib/supabase/server",()=>({
  createClient:async()=>({auth:{getUser:async()=>({data:{user:null}})}})
}))
vi.mock("../services/store",()=>({load:vi.fn(),mutate:vi.fn(),insert:vi.fn(),list:vi.fn()}))
it("rejects unauthenticated session and generation requests before any storage access",async()=>{
  for(const handler of [GET,POST,PATCH,generate]){
    expect((await handler(new Request("http://localhost/api/comprehensive-practice/sessions"))).status).toBe(401)
  }
  for(const fn of [load,mutate,insert,list])expect(fn).not.toHaveBeenCalled()
})
