<script setup lang="ts">
import {computed,ref,watch} from 'vue'
import {ChevronDown,Circle,CircleCheck,LoaderCircle,CircleAlert,CirclePause,Play} from 'lucide-vue-next'
import type {Task} from '@playloom/server/contracts'

const props=defineProps<{tasks:Task[],status?:string,busy:boolean,canResume:boolean,sending:boolean}>()
defineEmits<{details:[id:string],resume:[]}>()
const expanded=ref(true)
const list=ref<HTMLOListElement>()
const completed=computed(()=>props.tasks.filter(t=>t.state==='完成'||t.state==='已跳过').length)
const current=computed(()=>props.tasks.find(t=>t.state==='执行中'))
const icons={完成:CircleCheck,执行中:LoaderCircle,等待:Circle,失败:CircleAlert,中断:CircleAlert,已停止:CirclePause,已跳过:CirclePause}

watch([list,expanded,()=>current.value?.id],()=>{
 if(expanded.value)list.value?.querySelector('[aria-current="step"]')?.scrollIntoView({block:'nearest'})
},{flush:'post'})
</script>

<template>
 <div class="task-progress">
  <div class="row">
   <button v-if="tasks.length" class="toggle" :aria-expanded="expanded" @click="expanded=!expanded">
    <b>任务进度</b>
    <span class="summary">{{!expanded && current?current.title:status==='已完成'||status===current?.title?'':status}}</span>
    <span class="count">{{completed}}/{{tasks.length}}</span>
    <ChevronDown :class="{collapsed:!expanded}"/>
   </button>
   <span v-else class="fallback"><span v-if="busy" class="pulse"/>{{status}}</span>
   <button v-if="canResume" class="resume" :disabled="sending" @click="$emit('resume')"><Play/>继续制作</button>
  </div>
  <ol v-if="tasks.length" v-show="expanded" ref="list" aria-label="任务进度">
   <li v-for="(task,index) in tasks" :key="task.id" :aria-current="task.state==='执行中'?'step':undefined">
    <button :data-state="task.state" :title="task.title+' · '+task.state+'，查看详情'" @click="$emit('details',task.id)">
     <span class="copy">
      <span class="title">{{index+1}}. {{task.title}}</span>
      <small v-if="task.state==='执行中'"><template v-if="task.retries">重试 {{task.retries}} 次 · </template>{{task.status}}
       <span v-for="step in task.steps.filter(s=>s.startsWith('›'))">{{step}}</span>
      </small>
     </span>
     <small v-if="['失败','中断','已停止','已跳过'].includes(task.state)">{{task.state}}</small>
     <component :is="icons[task.state]" role="img" :aria-label="task.state"/>
    </button>
   </li>
  </ol>
 </div>
</template>

<style scoped>
.task-progress{margin:0 16px 10px;background:var(--sidebar);border-radius:14px;padding:0 9px;flex:none;font-size:13px}
.toggle,.fallback{flex:1;min-width:0;padding:10px 6px;color:var(--text)}
.toggle b,.resume,small{flex:none}
.summary,.fallback{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.summary{flex:1;text-align:left;color:var(--soft);font-size:12px}
.count{font-variant-numeric:tabular-nums}
.collapsed{transform:rotate(-90deg)}
.resume{padding:5px;color:var(--accent);gap:4px}
ol{list-style:none;margin:0 0 9px;padding:0;max-height:min(205px,27dvh);overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;border-radius:10px;background:var(--surface)}
li+li{border-top:1px solid var(--sidebar)}
li button{width:100%;text-align:left;min-height:40px;border-radius:0;outline-offset:-2px}
.copy{flex:1;min-width:0;overflow-wrap:anywhere}
.copy small,.copy small span{display:block}
[data-state="完成"] .title{color:var(--soft);text-decoration:line-through}
[data-state="完成"] svg{color:light-dark(#3986df,#86baff)}
[data-state="等待"] svg,[data-state="已停止"] svg{color:var(--soft)}
[data-state="执行中"] .title{font-weight:600;color:var(--text)}
[data-state="执行中"] svg{color:var(--accent)}
[data-state="失败"] :is(svg,small),[data-state="中断"] :is(svg,small){color:var(--danger)}
@media(prefers-reduced-motion:no-preference){[data-state="执行中"] svg{animation:spin 1s linear infinite}}
@keyframes spin{to{transform:rotate(360deg)}}
@media(max-width:860px){
 .task-progress{margin:0 6px;padding:0 6px}
 ol{max-height:min(120px,13dvh);margin-bottom:6px}
 .toggle{padding:6px}
}
</style>
