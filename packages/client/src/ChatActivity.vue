<script setup lang="ts">
import {computed,reactive} from 'vue'
import {Check,ChevronDown,CircleAlert,CircleMinus,Clock3,ListChecks,Terminal} from 'lucide-vue-next'
import type {ChatMessage,ToolActivity} from '@playloom/server/contracts'
import {commandDisplay} from './commandDisplay'

const props=defineProps<{message:ChatMessage,project:string}>()
const outputs=reactive(new Map<string,string>())
async function loadOutput(tool:ToolActivity){
 const key=tool.outputRun+':'+tool.id
 if(outputs.has(key)){outputs.delete(key);return}
 const response=await fetch('/api/'+props.project+'/conversations/'+tool.outputSaver+'/output/'+tool.outputRun+'/'+encodeURIComponent(tool.id))
 if(!response.ok)throw Error(await response.text())
 outputs.set(key,await response.json())
}
const tools=computed(()=>props.message.tools ?? [])
const rows=computed(()=>tools.value.map(tool=>({tool,full:outputs.get(tool.outputRun+':'+tool.id),view:tool.command?commandDisplay(tool.command):undefined})))
const running=computed(()=>tools.value.filter(tool=>tool.state==='执行中').length)
const failures=computed(()=>tools.value.filter(tool=>tool.state==='失败').length)
const completed=computed(()=>props.message.plan?.filter(step=>step.startsWith('✓')).length)
const toolStates={
 '执行中':{icon:Clock3,color:'running'},
 '完成':{icon:Check,color:'done'},
 '失败':{icon:CircleAlert,color:'failed'},
 '已停止':{icon:CircleMinus,color:'stopped'},
 '中断':{icon:CircleMinus,color:'stopped'},
}
</script>

<template>
 <details v-if="message.tools" class="activity tool-activity">
  <summary>
   <span class="tool-icon"><Terminal :size="15" aria-hidden="true"/></span>
   <span class="title" :title="message.task">{{message.task || '工具调用'}}</span>
   <span class="tool-count">{{tools.length}} 次调用</span>
   <span v-if="running" class="tool-badge running">{{running}} 项执行中</span>
   <span v-if="failures" class="tool-badge failed">{{failures}} 项失败</span>
   <ChevronDown :size="15" class="arrow" aria-hidden="true"/>
  </summary>
  <ul class="items" role="list">
   <li v-for="{tool,view,full} in rows" :key="tool.id" :class="toolStates[tool.state].color">
    <component :is="view||tool.output||tool.cwd?'details':'div'" class="log">
     <component :is="view||tool.output||tool.cwd?'summary':'div'" class="item">
      <component :is="toolStates[tool.state].icon" :size="14" class="state-icon" aria-hidden="true"/>
      <code v-if="view" class="preview" :title="view.first">{{view.first}}</code>
      <span v-else class="item-content"><span class="tool-label">{{tool.label}}</span><code>{{tool.detail.trim()}}</code></span>
      <span class="state"><small v-if="view && view.count>1">{{view.count}} 行</small>{{tool.state}}<ChevronDown v-if="view||tool.output||tool.cwd" :size="13"/></span>
     </component>
     <div v-if="view||tool.output||tool.cwd" class="body">
      <div v-if="tool.cwd">工作目录　<code>{{tool.cwd}}</code></div>
      <div v-if="tool.exitCode!=null">退出码　<code class="state">{{tool.exitCode}}</code></div>
      <template v-if="view">{{view.shell?view.shell+' 脚本':'命令'}}<pre tabindex="0">{{view.script}}</pre></template>
      <details v-if="tool.output" :open="tool.state==='失败'||undefined">
       <summary>执行输出</summary>
       <button v-if="tool.outputRun" @click="loadOutput(tool)">{{full?'收起完整输出':'加载完整输出'}}</button>
       <pre tabindex="0">{{full??tool.output}}</pre>
      </details>
      <details v-if="view?.shell"><summary>原始命令</summary><pre tabindex="0">{{tool.command}}</pre></details>
     </div>
    </component>
   </li>
  </ul>
 </details>
 <div v-else-if="message.plan" class="activity plan">
  <div class="row"><ListChecks/>{{message.task}} · 执行计划<i/>{{completed}} / {{message.plan.length}}</div>
  <div v-for="(step,index) in message.plan" :key="index" :class="{live:step.startsWith('›')}">{{step}}</div>
  <details v-if="message.planHistory?.length" class="log">
   <summary>此前计划 · {{message.planHistory.length}} 次</summary>
   <pre v-for="(plan,i) in message.planHistory" :key="i">{{plan.join('\n')}}</pre>
  </details>
 </div>
</template>

<style scoped>
.activity{margin:0 0 18px;padding:0;border:1px solid var(--strong-line);border-radius:12px;background:var(--surface);color:var(--soft);font-size:12px;max-height:none;overflow-wrap:anywhere}
.tool-activity{overflow:hidden;border-color:var(--line)}
.activity>summary{display:flex;align-items:center;gap:8px;padding:8px 10px;white-space:nowrap;list-style:none}
.activity>summary::-webkit-details-marker{display:none}
summary:hover{background:var(--panel)}
summary:focus-visible{outline:2px solid var(--accent);outline-offset:-2px;border-radius:inherit}
.tool-icon{display:grid;place-items:center;flex:none;width:27px;height:27px;border-radius:7px;background:var(--control);color:var(--accent)}
.title{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;color:var(--text);font-size:13px;font-weight:600}
.tool-count,.tool-badge,.state{font-size:11px;white-space:nowrap}
.tool-badge{padding:2px 6px;border-radius:6px;color:var(--state-color);background:color-mix(in srgb,var(--state-color) 10%,transparent)}
.arrow{color:var(--soft)}
[open] .arrow{transform:rotate(180deg)}
.items{margin:0;padding:0;list-style:none;max-height:300px;overflow:auto;scrollbar-width:thin}
.item{display:grid;grid-template-columns:15px minmax(0,1fr) auto;align-items:start;gap:8px;padding:7px 10px;border-top:1px solid var(--line)}
.failed .item{background:color-mix(in srgb,var(--danger) 5%,var(--surface))}
.item-content{display:flex;align-items:baseline;flex-wrap:wrap;column-gap:8px}
.tool-label{color:var(--text);font-weight:500}
code{min-width:0;font-size:11px;white-space:pre-wrap}
.state-icon,.state{color:var(--state-color)}
.state-icon{margin-top:3px}
.running{--state-color:var(--accent)}
.done{--state-color:var(--success)}
.failed{--state-color:var(--danger)}
.stopped{--state-color:var(--soft)}
.plan{padding:12px;line-height:1.9}
.plan .row{margin-bottom:6px;color:var(--muted)}
.plan svg{color:var(--accent)}
.live{color:var(--success)}
.log,.body details{margin:0;padding:0;border:0;border-radius:0;background:none;max-height:none}
.preview{white-space:nowrap;text-overflow:ellipsis;overflow:hidden;color:var(--text)}
.item{list-style:none}
.item .state{display:flex;align-items:center;gap:5px}
.state small{font-size:11px;color:var(--soft)}
.log[open]>.item .state svg{transform:rotate(180deg)}
.body{padding:0 10px 8px 32px;line-height:1.9}
.body summary{color:var(--accent)}
.log pre{font:12px/1.6 monospace;white-space:pre-wrap;overflow-wrap:anywhere;background:var(--panel);padding:8px;border-radius:6px;margin:5px 0}
</style>
