<script setup lang="ts">
import {computed} from 'vue'
import {ChevronRight,ListChecks,Terminal} from 'lucide-vue-next'
import type {ChatMessage} from '@playloom/server/contracts'

const props=defineProps<{message:ChatMessage}>()
const tools=computed(()=>props.message.tools ?? [])
const running=computed(()=>tools.value.findLast(tool=>tool.state==='执行中'))
const latest=computed(()=>running.value ?? tools.value.at(-1))
const failures=computed(()=>tools.value.filter(tool=>tool.state==='失败').length)
const completed=computed(()=>props.message.plan?.filter(step=>step.startsWith('✓')).length)
</script>

<template>
 <details v-if="message.tools" class="activity">
  <summary>
   <Terminal/><span class="title">{{message.task}}
    <span v-if="latest" class="preview">{{latest.label}} · {{latest.detail || latest.state}}</span>
   </span>
   <span v-if="running" class="pulse" aria-label="执行中"/>
   <span v-if="failures" class="failed">{{failures}} 项失败</span>
   <span>{{tools.length}} 次调用</span><ChevronRight class="arrow"/>
  </summary>
  <div class="items">
   <div v-for="tool in tools" :key="tool.id" class="item">
    <div class="row">{{tool.label}}<i/><span :class="{failed:tool.state==='失败',live:tool.state==='执行中'}">{{tool.state}}</span></div>
    <code v-if="tool.detail">{{tool.detail}}</code>
   </div>
  </div>
 </details>
 <div v-else-if="message.plan" class="activity plan">
  <div class="row"><ListChecks/>{{message.task}} · 执行计划<i/>{{completed}} / {{message.plan.length}}</div>
  <div v-for="(step,index) in message.plan" :key="index" :class="{live:step.startsWith('›')}">{{step}}</div>
 </div>
</template>

<style scoped>
.activity{margin:0 0 18px;padding:0;border:1px solid var(--strong-line);border-radius:12px;background:var(--surface);color:var(--soft);font-size:12px;max-height:none;overflow-wrap:anywhere}
summary{display:flex;align-items:center;gap:7px;padding:10px;white-space:nowrap}
summary::-webkit-details-marker{display:none}
summary:hover,.row{color:var(--muted)}
.title{flex:1;min-width:0;color:var(--text)}
.title,.preview{overflow:hidden;text-overflow:ellipsis}
.preview{display:block;color:var(--soft);font-size:11px}
svg{color:var(--accent)}
[open] .arrow{transform:rotate(90deg)}
.items{max-height:300px;overflow:auto}
.item{border-top:1px solid var(--strong-line);padding:8px 12px}
code{white-space:pre-wrap}
.plan{padding:12px;line-height:1.9}
.plan .row{margin-bottom:6px}
.live{color:var(--success)}
.failed{color:var(--danger)}
</style>
