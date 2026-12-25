<script setup lang="ts">
import {Paperclip,X} from 'lucide-vue-next'
defineProps<{items:{file:File,preview?:string}[],disabled:boolean}>()
defineEmits<{remove:[index:number]}>()
</script>

<template>
 <div v-if="items.length" class="row attachments">
  <button v-for="(item,index) in items" :key="index" :disabled="disabled" :title="'移除 '+item.file.name" @click="$emit('remove',index)">
   <img v-if="item.preview" :src="item.preview" alt=""><Paperclip v-else/>
   <span>{{item.file.name}}</span><X/>
  </button>
 </div>
</template>

<style scoped>
.attachments{max-height:125px;overflow:auto;margin-bottom:8px}
button{max-width:100%;border:1px solid var(--line);padding:4px 8px}
img{width:36px;height:36px;object-fit:cover;border-radius:5px}
span{max-width:180px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
</style>
