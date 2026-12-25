<script setup lang="ts">
defineProps<{models:{model:string,displayName:string}[],error:string,disabled:boolean}>()
defineEmits<{retry:[]}>()
const model=defineModel<string>({required:true})
function remember(event:Event){
 localStorage.setItem('playloom.model',(event.target as HTMLSelectElement).value)
}
</script>

<template>
 <select v-model="model" aria-label="Codex 模型" title="Codex 模型" :disabled="disabled" @change="remember">
  <option value="">Codex 默认</option>
  <option v-if="model&&!models.some(m=>m.model===model)" :value="model">{{model}}</option>
  <option v-for="m in models" :key="m.model" :value="m.model">{{m.displayName}}</option>
 </select>
 <button v-if="error" :title="error" @click="$emit('retry')">重新加载模型</button>
</template>

<style scoped>
select{max-width:min(165px,45%);text-overflow:ellipsis;padding:6px 7px;font-size:12px}
select:focus-visible{outline:2px solid var(--accent)}
.first-chat select{font-size:13px;padding:7px 10px}
</style>
