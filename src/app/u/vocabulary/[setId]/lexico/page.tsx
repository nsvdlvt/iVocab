import {LexicoSession} from "@/features/lexico/LexicoSession"

export default async function Page({params,searchParams}:{
  params:Promise<{setId:string}>,searchParams:Promise<{session?:string}>
}){
  const {setId}=await params
  const {session}=await searchParams
  return <LexicoSession key={session} session={session??""} back={"/u/vocabulary/"+encodeURIComponent(setId)}/>
}
