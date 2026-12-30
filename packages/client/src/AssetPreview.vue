<script setup lang="ts">
import {defineAsyncComponent,nextTick,ref} from 'vue'
import {ExternalLink,Pencil,X} from 'lucide-vue-next'
const ModelPreview=defineAsyncComponent(()=>import('./ModelPreview.vue'))
defineEmits<{edit:[name:string]}>()
const dialog=ref<HTMLDialogElement>()
const file=ref<{name:string,url:string,kind:string,editable:boolean,staging:boolean}>()
const content=ref(''),html=ref(''),status=ref(''),zoom=ref(false)

async function open(name:string,url:string,kind:string,editable:boolean,staging=false){
 file.value={name,url,kind,editable,staging}
 const current=file.value
 content.value=html.value=status.value=''
 zoom.value=false
 await nextTick()
 if(file.value!==current)return
 if(!dialog.value?.open)dialog.value?.showModal()
 if(kind!=='文档'&&kind!=='代码')return
 status.value='正在加载…'
 try{
  const response=await fetch(url)
  if(!response.ok)throw Error()
  const bytes=new Uint8Array(await response.arrayBuffer())
  if(file.value!==current)return
  if(bytes.includes(0)){
   const lines=[]
   for(let i=0;i<Math.min(bytes.length,4096);i+=16){
    lines.push(i.toString(16).padStart(8,'0')+'   '+Array.from(bytes.subarray(i,i+16),b=>b.toString(16).padStart(2,'0')).join(' '))
   }
   content.value='二进制文件 · 十六进制预览（前 '+Math.min(bytes.length,4096)+' 字节）\n\n'+lines.join('\n')
  }else{
   const text=new TextDecoder().decode(bytes)
   if(/\.md$/i.test(name)){
    const {default:MarkdownIt}=await import('markdown-it')
    if(file.value!==current)return
    const md=new MarkdownIt({html:false})
    const normalize=md.normalizeLink
    md.normalizeLink=link=>new URL(normalize(link),url).href
    md.renderer.rules.link_open=(tokens,index,options,env,self)=>{
     tokens[index].attrSet('target','_blank')
     tokens[index].attrSet('rel','noreferrer')
     return self.renderToken(tokens,index,options)
    }
    html.value=md.render(text)
   }else content.value=text
  }
  status.value=''
 }catch{
  if(file.value===current)status.value='文件读取失败'
 }
}
defineExpose({open,file,close:()=>dialog.value?.close()})
</script>

<template>
 <dialog ref="dialog" class="preview" :class="{compact:file?.kind==='音频'}" aria-labelledby="asset-name" @close="file=undefined" @click.self="dialog?.close()">
  <template v-if="file">
   <div class="toolbar">
    <div id="asset-name" :title="file.name">
     <b>{{file.kind}}预览{{file.staging?' · 制作中':''}}</b>
     <span>{{file.name}}</span>
    </div>
    <button v-if="file.editable" @click="$emit('edit',file.name);dialog?.close()"><Pencil/>编辑</button>
    <a :href="file.url" target="_blank" rel="noreferrer" aria-label="打开原文件" title="打开原文件"><ExternalLink/></a>
    <button autofocus aria-label="关闭预览" @click="dialog?.close()"><X/></button>
   </div>
   <div class="body">
    <div v-if="status" class="center">{{status}}</div>
    <div v-else-if="file.kind==='图片'" class="center">
     <img :class="{zoom}" :src="file.url" :alt="file.name" @click="zoom=!zoom" @error="status='图片加载失败'">
    </div>
    <div v-else-if="file.kind==='音频'" class="center">
     <audio controls :src="file.url" @error="status='音频加载失败'"></audio>
    </div>
    <ModelPreview :key="file.url" v-else-if="file.kind==='3D 模型'" :url="file.url"/>
    <div v-else-if="html" class="markdown" v-html="html"></div>
    <pre v-else>{{content||'空文件'}}</pre>
   </div>
  </template>
 </dialog>
</template>

<style scoped>
.preview{width:min(1100px,92vw);height:84dvh;margin:auto;padding:0;overflow:hidden;box-shadow:0 24px 80px #0004}
.preview.compact{width:min(540px,92vw);height:min(210px,84dvh)}
.preview::backdrop{background:rgba(10,18,36,.55);backdrop-filter:blur(3px)}
.preview[open]{display:flex;flex-direction:column}
.toolbar{display:flex;align-items:center;padding:10px 14px;border-bottom:1px solid var(--line)}
#asset-name{flex:1;min-width:0}
.toolbar span{display:block;white-space:nowrap;text-overflow:ellipsis;overflow:hidden;font-size:12px;color:var(--soft)}
.body{flex:1;overflow:auto;min-height:0}
.center{height:100%;display:flex;background:var(--panel);color:var(--soft);overflow:auto;align-items:safe center;justify-content:safe center}
.center img{max-width:100%;max-height:100%;cursor:zoom-in}
.center img.zoom{max-width:none;max-height:none;cursor:zoom-out}
audio{width:min(600px,85%)}
pre{margin:0;padding:20px;tab-size:4;font:14px/1.65 Consolas,monospace}
.markdown{max-width:830px;margin:auto;padding:16px 28px 48px;overflow-wrap:anywhere;line-height:1.85}
.markdown :deep(img){max-width:100%}
.markdown :deep(:is(strong,em,a)){display:inline;font:inherit;padding:0;border:0;margin:0}
.markdown :deep(strong){font-weight:bold}
.markdown :deep(em){font-style:italic}
.markdown :deep(a){color:var(--accent);text-decoration:underline}
.markdown :deep(pre){background:var(--panel);padding:12px;overflow:auto}
.markdown :deep(table){border-collapse:collapse}
.markdown :deep(:is(td,th)){border:1px solid var(--line);padding:5px 10px}
</style>
