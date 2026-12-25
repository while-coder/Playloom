<script setup lang="ts">
import {ref,onMounted} from 'vue'
import {X,RefreshCw} from 'lucide-vue-next'
import type {SkillInfo} from '@playloom/server/contracts'
const props=defineProps<{project?:string}>()
defineEmits<{close:[]}>()
const local=ref(!!props.project),loading=ref(false),items=ref<SkillInfo[]>([]),errors=ref<string[]>([])
async function load(change?:{name:string,enabled:boolean|null}){
 loading.value=true
 try{
   const path=local.value?props.project+'/skills':'skills'
   const response=await fetch('/api/'+path,change?{method:'POST',body:JSON.stringify(change)}:{})
   if(!response.ok)throw Error(await response.text())
   const data=await response.json()
   items.value=data.skills
   errors.value=data.errors
 }catch(e){errors.value=[String(e)]}
 finally{loading.value=false}
}
function scope(project:boolean){
 local.value=project;items.value=[];load()
}
onMounted(()=>load())
</script>
<template>
 <div class="mask" @click.self="$emit('close')"><div class="drawer worklog skills">
  <div class="row"><h2>Skill 管理</h2><i></i><button title="重新扫描" :disabled="loading" @click="load()"><RefreshCw/></button><button @click="$emit('close')"><X/></button></div>
  <div class="row">
   <button :disabled="loading" :class="{active:!local}" @click="scope(false)">全局默认</button>
   <button v-if="project" :disabled="loading" :class="{active:local}" @click="scope(true)">当前游戏</button>
   <i></i><small>已启用 {{items.filter(s=>s.enabled).length}} / {{items.length}}</small>
  </div>
  <p>{{local?'当前游戏继承全局开关，可单独调整。':'全局设置用于所有未单独调整的游戏。'}} 下次发送消息时生效，Codex 按需选择。</p>
  <p v-for="message in errors" class="issue">{{message}}</p>
  <section v-for="s in items" :key="s.name">
   <div class="row">
    <b>{{s.name}}</b><small>{{s.source}}</small><i></i>
    <button v-if="s.custom" :disabled="loading" @click="load({name:s.name,enabled:null})">恢复默认</button>
    <input type="checkbox" role="switch" :aria-label="s.name" :disabled="loading" :checked="s.enabled" @change="load({name:s.name,enabled:!s.enabled})">
   </div>
   <p>{{s.description}}</p><small>{{s.path}}</small>
  </section>
 </div></div>
</template>
<style scoped>
.skills{width:min(620px,100vw)}
.issue{color:var(--danger)}
input{appearance:none;cursor:pointer;width:36px;height:20px;border-radius:20px;padding:3px;background:var(--soft)}
input:checked{background:var(--accent)}
input:before{display:block;content:"";height:14px;width:14px;border-radius:50%;background:var(--on-accent)}
input:checked:before{transform:translateX(16px)}
input:focus-visible{outline:2px solid var(--accent)}
</style>
