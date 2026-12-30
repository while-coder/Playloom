<script setup lang="ts">
import {ref,watch} from 'vue'
import type {Concept} from '@playloom/server/contracts'

const props=defineProps<{concept:Concept,url:string,busy:boolean,status:string,editing:boolean}>()
const emit=defineEmits<{submit:[text:string,generateConcept?:boolean],approve:[version:string]}>()
const choices=ref<string[][]>([])
const loaded=ref(0)
const failed=ref(false)
watch(()=>JSON.stringify(props.concept.questions),()=>{choices.value=[]})
function toggleChoice(index:number,option:string,multiple?:boolean){
 const selected=choices.value[index]??[]
 if(selected.includes(option))choices.value[index]=selected.filter(item=>item!==option)
 else choices.value[index]=multiple?[...selected,option]:[option]
}
function answer(){
 const answers=props.concept.questions?.flatMap((question,index)=>
   choices.value[index]?.length?[question.title+' '+choices.value[index].join('、')]:[])
 emit('submit',answers?.join('\n')||'按已明确的需求生成游戏介绍与效果图',true)
}
</script>

<template>
 <div class="concept">
  <div class="content">
   <div class="row steps">
    <span :class="{accent:concept.phase==='research'}">01 调研</span>
    <span :class="{accent:concept.phase==='questions'}">02 需求</span>
    <span :class="{accent:concept.phase==='review'}">03 方案确认</span>
    <span>04 制作</span>
   </div>
   <h2 v-if="busy">{{status}}…</h2>
   <template v-else-if="concept.phase==='research'">
    <h2>从你的游戏想法开始</h2>
    <p>先调研玩法与视觉方向，确认方案后再制作游戏。</p>
    <button v-if="status" class="primary" @click="emit('submit','重新调研')">重新调研</button>
   </template>
   <template v-else-if="concept.phase==='questions'">
    <h2>确定游戏方向</h2>
    <p>{{concept.research}}</p>
    <div class="row" v-if="concept.sources?.length">
     <a v-for="(url,i) in concept.sources" :href="url" target="_blank" rel="noreferrer">参考资料 {{i+1}} ↗</a>
    </div>
    <small v-else>本轮没有可核验的网络来源</small>
    <div v-for="(question,index) in concept.questions" :key="index" class="question">
     <b>{{question.title}}</b><small v-if="question.multiple" class="choice-hint">可多选</small>
     <div class="row">
      <button v-for="option in question.options" :key="option" class="chip" :class="{active:choices[index]?.includes(option)}"
       :aria-pressed="choices[index]?.includes(option)??false" @click="toggleChoice(index,option,question.multiple)">{{option}}</button>
     </div>
    </div>
    <p>可以在对话中追问或补充要求。方向确定后，点击下方按钮生成方案，未明确的细节由系统决定。</p>
    <button class="primary" @click="answer">生成介绍和效果图</button>
   </template>
   <template v-else-if="concept.proposal && concept.version">
    <h2>游戏方案 · {{concept.proposal.engine}}</h2>
    <p>{{concept.proposal.reason}}</p>
    <img v-for="(file,i) in concept.illustrations" :key="file" :src="url+file+'?v='+concept.version" :alt="'游戏效果图 '+(i+1)" @load="loaded++" @error="failed=true">
    <p v-if="failed">效果图加载失败，请重新生成。</p>
    <h3>游戏介绍</h3><p>{{concept.proposal.introduction}}</p>
    <h3>画面设计</h3><p>{{concept.proposal.visual}}</p>
    <h3>资源计划</h3><p>{{concept.proposal.assets}}</p>
    <div class="row">
     <button class="primary" :disabled="!loaded||failed||loaded!==concept.illustrations?.length||editing" @click="emit('approve',concept.version)">确认并开始制作</button>
     <button @click="emit('submit',editing?'请按补充意见重新生成方案和效果图。':'保留核心需求，换一种方案重新生成介绍与效果图。')">重新生成</button>
     <a :href="url+'game-intro.md'" target="_blank" rel="noreferrer">查看文档 ↗</a>
    </div>
    <p>{{editing?'有未提交的内容。请发送修改意见或清空后确认。':'如需调整，可在对话框描述想改的地方。'}}</p>
   </template>
  </div>
 </div>
</template>

<style scoped>
.concept{width:100%;height:100%;overflow:auto;overflow-wrap:anywhere}
.content{max-width:840px;background:var(--surface);border:1px solid var(--line);border-radius:18px;padding:clamp(14px,3vw,36px);margin:auto}
.steps{color:var(--soft);gap:16px;font-size:13px;margin-bottom:22px}
.question{margin-top:20px}
.choice-hint{margin-left:8px;color:var(--soft)}
.question .row{margin-top:10px}
.chip.active{border-color:var(--accent)}
p{white-space:pre-wrap}
img{display:block;width:100%;max-height:55vh;object-fit:contain;border-radius:12px}
a{color:var(--accent)}
</style>
