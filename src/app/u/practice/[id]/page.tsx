import {requireVocabeerUser} from "@/lib/auth/require-user"
import {Practice} from "@/features/comprehensive-practice/components/Practice"

export default async function Page({params}:{params:Promise<{id:string}>}){
  await requireVocabeerUser()
  const {id}=await params
  return <Practice key={id} id={id}/>
}
