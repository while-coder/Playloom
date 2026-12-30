<script setup lang="ts">
import {computed,nextTick,shallowRef,ref,watch} from 'vue'
import type {CodexConversation,CodexConversationEntry} from '@playloom/server/contracts'
import {conversationTimeline} from './conversationTimeline'
import ChatActivity from './ChatActivity.vue'

const props=defineProps<{project:string,busy:boolean}>()
const conversations=shallowRef<CodexConversation[]>([])
const rows=computed(()=>conversationTimeline(conversations.value))
const updated=new Map<string,number>()
const error=ref(''),loading=ref(true)
const container=ref<HTMLElement>()
const url='/api/'+props.project+'/conversations'
async function read(path:string,signal:AbortSignal){
 const response=await fetch(path,{signal})
 if(!response.ok)throw Error(await response.text())
 return response.json()
}
watch(()=>props.busy,(busy,_,cleanup)=>{
 const controller=new AbortController()
 const {signal}=controller
 let timer:number|undefined
 cleanup(()=>{controller.abort();clearTimeout(timer)})
 async function refresh(){
  try{
   const index:CodexConversationEntry[]=await read(url,signal)
   const changed=index.filter(entry=>updated.get(entry.id)!==entry.updatedAt)
   if(changed.length||index.length!==conversations.value.length){
    const loaded:CodexConversation[]=await Promise.all(changed.map(entry=>read(url+'/'+entry.id,signal)))
    if(signal.aborted)return
    const pane=container.value?.parentElement
    const follow=pane && pane.scrollHeight-pane.scrollTop-pane.clientHeight<90
    const byId=new Map([...conversations.value,...loaded].map(c=>[c.id,c]))
    conversations.value=index.map(entry=>byId.get(entry.id)!)
    for(const entry of changed)updated.set(entry.id,entry.updatedAt)
    await nextTick()
    if(follow)pane.scrollTop=pane.scrollHeight
   }
   error.value=''
  }catch(e){if(!signal.aborted)error.value=String(e)}
  finally{
   if(!signal.aborted){
    loading.value=false
    if(busy)timer=window.setTimeout(refresh,900)
   }
  }
 }
 refresh()
},{immediate:true})
</script>

<template>
 <div ref="container" class="transcript">
  <small v-if="error">{{error}}</small>
  <small v-else-if="!rows.length">{{loading?'正在读取对话…':'暂无对话记录'}}</small>
  <div v-for="{key,at,title,saverId,message:m} in rows" :key="key">
   <div class="meta" :title="'存档 '+saverId">
    <time>{{new Date(at).toLocaleString('zh-CN',{hour12:false})}}</time>
    <span>{{title}}</span>
   </div>
   <ChatActivity v-if="m.tool" expanded :message="{task:m.tool.label,text:m.text,tools:[m.tool]}"/>
   <ChatActivity v-else-if="m.plan" :message="{task:m.text,text:m.text,plan:m.plan}"/>
   <details v-else-if="m.role==='user'" class="prompt">
    <summary>任务输入 · {{m.text.length}} 字</summary>
    <pre>{{m.text}}</pre>
    <div v-for="file in m.images" :key="file">{{file}}</div>
   </details>
   <article v-else-if="m.role==='assistant'"><em>Codex · {{m.phase==='final_answer'?'回复':'进度'}}</em>{{m.text}}</article>
   <div v-else class="result">{{m.text}}</div>
  </div>
 </div>
</template>

<style scoped>
.transcript{margin-top:14px}
.meta{display:flex;gap:10px;font-size:11px;color:var(--soft);margin:16px 0 6px}
time{white-space:nowrap}
.meta span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.prompt{max-height:none;margin:0;border-radius:10px;background:var(--panel);font-size:13px}
pre{white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.7}
.result{font-size:12px;color:var(--muted);overflow-wrap:anywhere}
</style>
