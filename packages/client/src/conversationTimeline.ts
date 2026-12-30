import type {CodexConversation,CodexMessage} from '@playloom/server/contracts'

export function conversationTimeline(conversations:CodexConversation[]){
 return conversations.flatMap(saver=>saver.runs.flatMap(run=>{
  const rows=run.messages.map((message:CodexMessage,index)=>({
   key:run.id+':'+index,at:message.at,title:run.title,saverId:saver.id,message
  }))
  if(run.finishedAt || run.status==='中断'){
   const at=run.finishedAt??rows.at(-1)?.at??run.startedAt
   rows.push({key:run.id+':end',at,
    title:run.title,saverId:saver.id,message:{role:'activity',text:run.status,at}})
  }
  return rows
 })).sort((a,b)=>a.at-b.at)
}
