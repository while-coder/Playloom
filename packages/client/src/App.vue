<script setup lang="ts">
import {ref,computed,watch,nextTick,onMounted,getCurrentInstance} from 'vue'
import {Settings,Spool,Layers,Plus,ArrowUp,Square,Paperclip,Download,Monitor,Smartphone,Maximize,RefreshCw,FileText,Gamepad2,Code2,FolderOpen,X,Save,Box,Sparkles,Pencil,PanelLeft,SunMoon,Trash2} from 'lucide-vue-next'
import type {AssetFile,Project,Task,Feature,ProductionLimits} from '@playloom/server/contracts'
import {inspire,polish} from './inspiration'
import {Lightbulb,Undo2,AudioLines} from 'lucide-vue-next'
import {gameTitle} from './gameTitle'
import ModelPicker from './ModelPicker.vue'
import PendingFiles from './PendingFiles.vue'
import TaskProgress from './TaskProgress.vue'
import ChatActivity from './ChatActivity.vue'
import ConceptPanel from './ConceptPanel.vue'
import Skills from './Skills.vue'
import AssetPreview from './AssetPreview.vue'
const themePreference=localStorage.getItem('playloom.theme')
if(themePreference==='light'||themePreference==='dark')document.documentElement.dataset.theme=themePreference
function toggleTheme(){
 const root=document.documentElement
 const theme=root.dataset.theme||(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light')
 const next=theme==='dark'?'light':'dark'
 root.dataset.theme=next
 localStorage.setItem('playloom.theme',next)
}
const skillsOpen=ref(false)
type View=Project & {url:string,files:AssetFile[]}
type ProjectSummary=Pick<Project,'id'|'name'|'busy'>
type Progress=Pick<Project,'busy'|'status'|'steps'|'tasks'|'messages'> & {messageStart:number}
const p=ref<View>(),list=ref<ProjectSummary[]>([])
// A single-task result may also be the platform's closing message.
const chatMessages=computed(()=>{
 const messages=p.value?.messages??[]
 return messages.filter((message,index)=>{
   const next=messages[index+1]
   return message.phase!=='final_answer'||!next||next.task||next.user||next.text!==message.text
 })
})
const projectMenuOpen=ref(false),projectMenuToggle=ref<HTMLButtonElement>()
const tab=ref('游戏'),filter=ref('全部'),mobile=ref(false)
const projectItems=computed(()=>list.value.map(item=>p.value?.id===item.id?p.value:item))
function closeProjectMenu(){
 projectMenuOpen.value=false
 if(projectMenuToggle.value?.offsetWidth)projectMenuToggle.value.focus()
}
const conversationWidth=ref<number>()
const conversationResize=ref<{pointerId:number,startX:number,startWidth:number}>()
function startConversationResize(event:PointerEvent){
 if(event.button!==0||conversationResize.value)return
 const handle=event.currentTarget as HTMLElement
 event.preventDefault()
 handle.setPointerCapture(event.pointerId)
 conversationResize.value={pointerId:event.pointerId,startX:event.clientX,startWidth:handle.parentElement!.offsetWidth}
}
function moveConversationResize(event:PointerEvent){
 const resize=conversationResize.value
 if(resize?.pointerId!==event.pointerId)return
 conversationWidth.value=resize.startWidth+event.clientX-resize.startX
}
function endConversationResize(event:PointerEvent){
 if(conversationResize.value?.pointerId!==event.pointerId)return
 const handle=event.currentTarget as HTMLElement
 if(conversationWidth.value!==undefined)conversationWidth.value=handle.parentElement!.offsetWidth
 conversationResize.value=undefined
}
const draft=ref(''),upload=ref<HTMLInputElement>(),sending=ref(false)
const model=ref(localStorage.getItem('playloom.model')||'')
const models=ref<{model:string,displayName:string}[]>([])
const modelError=ref('')
async function loadModels(){
 modelError.value=''
 try{models.value=await api('models')}
 catch(e){modelError.value=String(e)}
}
const assetUpload=ref<HTMLInputElement>()
const assetPreview=ref<InstanceType<typeof AssetPreview>>()
const uploadOwner=ref(''),pin=ref(''),panel=ref(''),assetOwner=ref('')
const archive=ref<Task[]>([]),notes=ref<Record<string,string>>({})
const labels:Record<string,string>={design:'游戏设计',architecture:'技术架构',art:'美术规范',modules:'模块索引',decisions:'关键决策'}
const liveAssets=ref<AssetFile[]>()
const assets=computed(()=>liveAssets.value??p.value?.files)
const scoped=computed(()=>assets.value?.filter(f=>!assetOwner.value||f.name.startsWith('features/'+assetOwner.value+'/')))
async function showPanel(page:string){
 panel.value=page
 if(page==='制作记录'||page==='项目记忆'){
   const id=current
   const history=await api(id+'/history')
   if(current===id){archive.value=history.tasks;notes.value=history.memory}
 }
}
const taskId=ref('')
const displayedTasks=computed(()=>panel.value==='任务详情'
 ? p.value?.tasks?.filter(task=>task.id===taskId.value)??[]
 : archive.value)
const feature=computed(()=>p.value?.features?.find(f=>f.id===pin.value))
function showTask(id:string){
 taskId.value=id
 panel.value='任务详情'
}
function assetsFor(feature:Feature){
 assetOwner.value=feature.id;filter.value='全部';panel.value='';tab.value='资源'
}
const selected=ref(''),source=ref(''),original=ref(''),error=ref('')
const chat=ref<HTMLElement>(),screen=ref<HTMLElement>(),frame=ref<HTMLIFrameElement>()
const dialog=ref<HTMLDialogElement>(),title=ref('')
const deleteDialog=ref<HTMLDialogElement>(),deletingProject=ref<ProjectSummary>(),deleteError=ref('')
const composer=ref<HTMLTextAreaElement>(),pending=ref<{file:File,preview?:string,path?:string}[]>([])
const canSend=computed(()=>!sending.value&&!p.value?.busy&&!!(draft.value.trim()||pending.value.length))
const canResume=computed(()=>p.value?.productionPending&&!p.value.busy)
function queueFiles(files:FileList){
 for(const file of files){
   const preview=/^image\/(jpeg|png|webp)$/.test(file.type)?URL.createObjectURL(file):undefined
   pending.value.push({file,preview})
 }
}
function paste(event:ClipboardEvent){
 const files=event.clipboardData?.files
 if(!files?.length||sending.value)return
 event.preventDefault()
 queueFiles(files)
}
function removePending(index:number,count=1){
 for(const item of pending.value.splice(index,count))if(item.preview)URL.revokeObjectURL(item.preview)
}
const suggestion=ref<{original:string,generate:typeof inspire}>()
function suggest(generate:typeof inspire){
 const previous=suggestion.value
 const original=previous?.generate===generate?previous.original:draft.value
 suggestion.value={original,generate}
 draft.value=generate(original)
 composer.value?.focus()
}
function undoSuggestion(){
 if(!suggestion.value)return
 draft.value=suggestion.value.original
 suggestion.value=undefined
 composer.value?.focus()
}
const tabs=[['游戏',Gamepad2],['资源',Layers],['编辑器',Code2]] as const
const kinds=['全部','文档','图片','音频','3D 模型','代码']
const ideas=['把飞船换成小猫','新增道具和计分','调整游戏难度']
const has=(name:string)=>p.value?.files.some(f=>f.name===name)
const kind=(name:string)=>/\.(png|webp|svg|jpe?g|gif)$/i.test(name)?'图片':/\.(mp3|wav|ogg)$/i.test(name)?'音频':/\.gl(b|tf)$/i.test(name)?'3D 模型':/\.(md|txt)$/i.test(name)?'文档':'代码'
const visible=computed(()=>scoped.value?.filter(f=>filter.value==='全部'||kind(f.name)===filter.value))
const editable=(name:string)=>/\.(txt|md|js|mjs|html|json|css|ts|svg|glsl|xml)$/i.test(name)
const pathUrl=(name:string)=>name.split('/').map(encodeURIComponent).join('/')
function assetUrl(f:AssetFile){
 const project=p.value!
 const base=f.staging?location.origin+'/api/'+project.id+'/draft/'+f.staging+'/':project.url
 return base+pathUrl(f.name)+'?v='+f.modified+'-'+f.size
}
function previewAsset(f:AssetFile){
 assetPreview.value?.open(f.name,assetUrl(f),kind(f.name),!f.staging&&editable(f.name),!!f.staging)
}
watch(()=>tab.value==='资源'&&p.value?.busy?p.value.id:'',(id,_,onCleanup)=>{
 liveAssets.value=undefined
 if(!id)return
 let stopped=false,timer:number
 onCleanup(()=>{stopped=true;clearTimeout(timer)})
 async function refresh(){
   try{
     const files:AssetFile[]=await api(id+'/assets')
     if(!stopped)liveAssets.value=files
   }catch(error){
     if(!stopped)console.warn('刷新资源失败',error)
   }
   if(!stopped)timer=window.setTimeout(refresh,1000)
 }
 void refresh()
})
watch(assets,files=>{
 const preview=assetPreview.value
 if(!preview?.file)return
 const latest=files?.find(f=>f.name===preview.file?.name)
 if(!latest)preview.close()
 else if(assetUrl(latest)!==preview.file.url)previewAsset(latest)
})
let current='',serial=0
async function api(path='',data?:unknown){
 const options=data instanceof File?{method:'POST',headers:{filename:encodeURIComponent(data.name),feature:uploadOwner.value},body:data}:data!==undefined?{method:'POST',body:JSON.stringify(data)}:{}
 const res=await fetch('/api/'+path,options)
 if(!res.ok)throw Error(await res.text())
 return res.json()
}
const settingsDialog=ref<HTMLDialogElement>()
const limits=ref<ProductionLimits>()
let defaultLimits:ProductionLimits
const budget=ref(''),budgetError=ref(''),savingBudget=ref(false)
async function openSettings(){
 const settings=await api('goal-budget')
 const {tokenBudget}=settings
 limits.value=settings.limits
 defaultLimits=settings.defaults
 budget.value=tokenBudget?.toString()??''
 budgetError.value=''
 settingsDialog.value?.showModal()
}
async function saveSettings(){
 if(savingBudget.value)return
 const raw=budget.value.trim()
 if(raw && (!/^[1-9]\d*$/.test(raw)||!Number.isSafeInteger(Number(raw)))){
   budgetError.value='请输入有效的正整数，留空表示不限。'
   return
 }
 savingBudget.value=true
 try{
   await api('goal-budget',{tokenBudget:raw?Number(raw):null,limits:limits.value})
   settingsDialog.value?.close()
 }catch(e){budgetError.value=String(e)}
 finally{savingBudget.value=false}
}
function screenshotTitle(name:string){
 return name.replace('.png','').replace('opening','开场').replace('gameplay','玩法').replace('step','步骤')
   .replace('desktop','桌面').replace('portrait','手机竖屏').replace('landscape','手机横屏').replace('tablet','平板')
}
function report(e:unknown){error.value=String(e)}
getCurrentInstance()!.appContext.config.errorHandler=report
function leave(){return original.value===source.value||confirm('放弃尚未保存的编辑？')}
function reset(){selected.value=source.value=original.value=''}
function followsChat(){
 return !chat.value||chat.value.scrollHeight-chat.value.scrollTop-chat.value.clientHeight<90
}
async function scrollChat(id:string){
 await nextTick()
 if(id===current)chat.value?.scrollTo(0,chat.value.scrollHeight)
}
async function sync(action='',data?:unknown){
 const id=current,n=++serial
 const result:View=await api(id+action,data)
 if(n!==serial||id!==current)return
 const scroll=followsChat()||action==='/chat'
 p.value=result
 const item=list.value.find(item=>item.id===id)
 if(item){item.name=result.name;item.busy=result.busy}
 if(scroll)await scrollChat(id)
}
async function createProject(name:string){
 const project:ProjectSummary=await api('',{name})
 list.value.push({id:project.id,name:project.name,busy:project.busy})
 return project.id
}
function switchProject(id:string){
 current=id
 if(id)location.hash=id
 else history.replaceState(history.state,'',location.pathname+location.search)
 p.value=undefined
 if(projectMenuOpen.value)closeProjectMenu()
 removePending(0,pending.value.length);uploadOwner.value='';suggestion.value=undefined
 pin.value=assetOwner.value=panel.value='';archive.value=[];notes.value={}
 reset();draft.value='';filter.value='全部';tab.value='游戏'
}
async function startNewGame(){
 if(sending.value||!leave())return
 if(current||location.hash)switchProject('')
 else if(projectMenuOpen.value)closeProjectMenu()
 await nextTick()
 composer.value?.focus()
}
async function open(id:string){
 if(p.value?.id===id){closeProjectMenu();return}
 if(sending.value||!leave())return
 sending.value=true
 try{
   switchProject(id)
   await sync()
 }finally{sending.value=false}
}
function nameDialog(){
 title.value=p.value!.name
 dialog.value?.showModal()
}
async function submitName(){
 await sync('/name',{name:title.value})
 dialog.value?.close()
}
function confirmProjectDeletion(project:ProjectSummary){
 deletingProject.value=project
 deleteError.value=''
 deleteDialog.value?.showModal()
}
async function deleteProject(){
 const project=deletingProject.value
 if(!project||sending.value)return
 const wasCurrent=current===project.id
 sending.value=true
 deleteError.value=''
 try{
   const {filesRemoved}=await api(project.id+'/delete',{})
   if(typeof filesRemoved!=='boolean')throw Error('服务未确认删除，请重启 Playloom 后重试。')
   serial++
   list.value=list.value.filter(item=>item.id!==project.id)
   if(wasCurrent)switchProject('')
   deleteDialog.value?.close()
   if(!filesRemoved)report('项目已从列表移除，部分文件未能清理。')
 }catch(e){deleteError.value=e instanceof Error?e.message:String(e)}
 finally{sending.value=false}
 if(wasCurrent&&!current){await nextTick();composer.value?.focus()}
}
async function approve(version:string){
 if(sending.value||p.value?.busy||draft.value.trim()||pending.value.length||!leave())return
 sending.value=true
 try{await sync('/approve',{version,model:model.value||undefined})}
 finally{sending.value=false}
}
async function resumeProduction(){
 if(sending.value||!canResume.value||!leave())return
 sending.value=true
 try{
   await sync('/resume',{model:model.value||undefined})
   panel.value=''
   tab.value='游戏'
 }finally{sending.value=false}
}
function submitConcept(text:string,generateConcept=false){
 draft.value=[text,draft.value.trim()].filter(Boolean).join('\n')
 return send(generateConcept)
}
async function send(generateConcept=false){
 if(!canSend.value||!leave())return
 reset()
 sending.value=true
 try{
   const text=draft.value.trim()?draft.value:'请参考附件。'
   const name=draft.value.trim()?gameTitle(draft.value):pending.value[0].file.name
   if(!current){
     current=await createProject(name)
     location.hash=current
   }
   const images:string[]=[],files:string[]=[]
   uploadOwner.value=pin.value
   for(const item of pending.value){
     const path:string=item.path??=await api(current+'/upload',item.file)
     if(item.preview)images.push(path)
     else files.push(path)
   }
   if(p.value&&p.value.concept.phase!=='approved')tab.value='游戏'
   await sync('/chat',{text,images,files,feature:pin.value,model:model.value||undefined,generateConcept})
   draft.value='';removePending(0,pending.value.length)
 }finally{sending.value=false}
}
function attach(){
 const input=upload.value!
 queueFiles(input.files!)
 input.value=''
}
async function uploadAssets(event:Event){
 const input=event.target as HTMLInputElement
 const files=Array.from(input.files||[])
 input.value=''
 uploadOwner.value=assetOwner.value
 sending.value=true
 try{
   for(const file of files)await api(current+'/upload',file)
   await sync()
 }finally{sending.value=false}
}
async function edit(name:string){
 if(!leave())return
 const id=current
 const text=await api(id+'/file/'+pathUrl(name))
 if(id!==current)return
 selected.value=name;source.value=original.value=text;tab.value='编辑器'
}
async function save(){
 const text=source.value
 await sync('/save',{path:selected.value,text})
 original.value=text
}
function customEditor(){
 if(!leave())return
 reset()
 tab.value='编辑器'
}
function switchTab(name:string){
 tab.value=name
 if(name==='编辑器'&&!selected.value&&!has('editor.html')){
   const file=has('config.json')?'config.json':p.value?.files.find(f=>editable(f.name))?.name
   if(file)edit(file).catch(report)
 }
}
onMounted(async()=>{
 void loadModels()
 let nextListRefresh=0
 async function refreshProjects(){
   nextListRefresh=Date.now()+4000
   const n=serial
   const items:ProjectSummary[]=await api()
   if(n===serial&&!sending.value)list.value=items
 }
 try{
   await refreshProjects()
   const id=list.value.find(x=>x.id===location.hash.slice(1))?.id
   if(id)await open(id)
   else composer.value?.focus()
 }catch(e){report(e)}
 async function poll(){
   try{
     if(p.value?.busy&&!sending.value){
       const id=current,n=serial
       const {messageStart,messages,...progress}:Progress=await api(id+'/progress')
       const project=p.value
       if(current===id&&serial===n&&project){
         if(!progress.busy||messageStart>project.messages.length)await sync()
         else{
           const scroll=followsChat()
           Object.assign(project,progress)
           if(project.messages.length!==messageStart+messages.length||
             messages.some((message,index)=>{
               const old=project.messages[messageStart+index]
               return message.text!==old?.text || message.phase!==old?.phase || (message.tools || message.plan) &&
                 JSON.stringify(message)!==JSON.stringify(old)
             })){
             project.messages.splice(messageStart,project.messages.length-messageStart,...messages)
           }
           if(scroll)await scrollChat(id)
         }
       }
     }
     if(!sending.value&&Date.now()>=nextListRefresh)await refreshProjects()
   }catch(e){report(e)}
   setTimeout(poll,p.value?.busy?280:650)
 }
 poll()
})
</script>
<template>
<header>
 <button ref="projectMenuToggle" class="project-menu-toggle" title="项目菜单" aria-label="项目菜单"
  aria-controls="project-sidebar" :aria-expanded="projectMenuOpen" @click="projectMenuOpen=!projectMenuOpen" @keydown.esc="closeProjectMenu"><PanelLeft/></button>
 <strong><Spool :size="26"/> Playloom</strong>
 <button v-if="p" class="project-title" :title="p.name+' · 重命名'" :aria-label="'重命名 '+p.name" @click="nameDialog()"><span>{{p.name}}</span><Pencil/></button>
 <i></i><button title="切换亮色或暗色" aria-label="切换亮色或暗色" @click="toggleTheme"><SunMoon/></button>
 <button title="设置" aria-label="设置" @click="openSettings"><Settings/></button>
 <button title="Skill 管理" @click="skillsOpen=true"><Sparkles/>Skills</button>
 <button :disabled="sending" @click="startNewGame"><Plus/>新建游戏</button>
 <a v-if="p&&has('index.html')" class="primary" :href="'/api/'+p.id+'/zip'"><Download/>导出游戏</a>
</header>
<Skills v-if="skillsOpen" :project="p?.id" @close="skillsOpen=false"/>
<div class="studio-layout">
<button v-if="projectMenuOpen" class="project-menu-backdrop" aria-label="关闭项目菜单" tabindex="-1" @click="closeProjectMenu"></button>
<aside id="project-sidebar" class="project-sidebar" :class="{open:projectMenuOpen}" @keydown.esc="closeProjectMenu">
 <h2>项目</h2>
 <nav class="project-list" aria-label="项目列表">
  <div v-for="item in projectItems" :key="item.id" class="project-row">
   <button class="project-open" :title="item.name" :aria-current="p?.id===item.id?'true':undefined"
    :disabled="sending&&p?.id!==item.id" @click="open(item.id)">
    <FolderOpen aria-hidden="true"/><span class="project-name">{{item.name}}</span><small v-if="item.busy">制作中</small>
   </button>
   <button class="project-delete" :aria-label="'删除项目 '+item.name" :title="item.busy?'请先停止当前任务':'删除项目'"
    :disabled="sending||item.busy" @click="confirmProjectDeletion(item)"><Trash2 aria-hidden="true"/></button>
  </div>
  <p v-if="!list.length">暂无项目</p>
 </nav>
</aside>
<main v-if="p" :class="{'resizing-conversation':conversationResize}"
 :style="conversationWidth===undefined?undefined:{'--conversation-width':conversationWidth+'px'}">
 <aside>
  <div class="bar"><Sparkles class="accent"/>创作对话<i></i>
   <button @click="showPanel('制作记录')"><Layers/>项目详情</button>
  </div>
  <section ref="chat">
   <article v-if="!p.messages.length">
    <em><Spool/> Playloom</em>
    <h2>{{has('index.html')?'一起打磨「'+p.name+'」':'想做一款什么游戏？'}}</h2>
    <p>{{has('index.html')?'先在右侧试玩，再告诉我你想改变的玩法、画面或操作。':'描述你的想法，或上传参考图。我会在这个项目里制作可试玩的游戏。'}}</p>
    <button class="chip" v-for="idea in has('index.html')?ideas:['横版跑酷','太空射击','海岛合成']" @click="draft=has('index.html')?idea:'制作一款'+idea+'游戏'">{{idea}}</button>
    <button v-if="has('game-design.md')" class="card" @click="edit('game-design.md')"><FileText/>游戏设计文档<i></i>↗</button>
    <button v-if="!has('editor.html') && has('config.json')" class="card" @click="edit('config.json')"><Code2/>玩法参数<i></i>↗</button>
   </article>
   <template v-for="(m,index) in chatMessages" :key="index">
   <ChatActivity v-if="m.tools || m.plan" :message="m" :project="p.id"/>
   <article v-else :class="{user:m.user}">
    <em v-if="!m.user"><Spool/> {{m.task?'Codex · '+m.task:'Playloom'}}
     <small v-if="m.phase" class="phase">{{m.retry?'重试 '+m.retry:''}}{{m.phase==='final_answer'?' 回复':''}}</small>
    </em>
    <a v-for="file in m.files" :key="file" :href="'/api/'+p.id+'/attachment/'+pathUrl(file)" :download="file.split('/').at(-1)?.slice(37)"><Paperclip/>{{file.split('/').at(-1)?.slice(37)}}</a>
    <img v-for="im in m.images" :src="p.url+pathUrl(im)">{{m.text}}
   </article>
   </template>
   <button v-if="has('editor.html')" class="card" @click="customEditor"><Gamepad2/>游戏专用编辑器<i></i>↗</button>
  </section>
  <TaskProgress v-if="p.tasks?.length||p.status||canResume" :key="p.id" :tasks="p.tasks??[]" :status="p.status"
   :busy="!!p.busy" :can-resume="!!canResume" :sending="sending" @details="showTask" @resume="resumeProduction"/>
  <footer>
   <div v-if="feature" class="row feature-actions">
    <details><summary>{{feature.name}}</summary>{{feature.summary||'暂无摘要'}}<small v-if="feature.saverId">存档 {{feature.saverId}}</small></details>
    <button v-if="has('features/'+feature.id+'/design.md')" @click="edit('features/'+feature.id+'/design.md')">设计文档</button>
    <button @click="assetsFor(feature)">查看资源</button>
   </div>
   <PendingFiles :items="pending" :disabled="sending" @remove="removePending"/>
   <textarea @paste="paste" :disabled="sending" v-model="draft"  :placeholder="p.concept.phase==='review'?'描述修改意见，发送后重新生成方案…':p.concept.phase==='questions'?'追问选项、回复偏好或补充要求…':'描述游戏，或告诉我怎么改…'" @keydown.enter.exact="e=>{if(!e.isComposing){e.preventDefault();send().catch(report)}}"></textarea>
   <div class="row"><input hidden multiple ref="upload" type="file" @change="attach">
    <button title="添加素材" :disabled="p.busy||sending" @click="upload?.click()"><Paperclip/></button>
    <ModelPicker v-model="model" :models="models" :error="modelError" :disabled="sending||!!p?.busy" @retry="loadModels"/>
    <select v-model="pin" title="指定本轮维护的功能" :disabled="p.busy||sending"><option value="">自动识别</option><option v-for="f in p.features" :value="f.id">{{f.name}}</option></select>
    <button class="mobile-details" title="项目详情" aria-label="项目详情" @click="showPanel('制作记录')"><Layers/></button><i></i>
    <button v-if="p.busy" class="primary" @click="sync('/stop',{})"><Square/>停止</button>
    <button v-else class="primary round" title="发送" :disabled="!canSend" @click="send()"><ArrowUp/></button>
   </div>
  </footer>
  <div class="conversation-resize" role="separator" aria-orientation="vertical" title="拖动调整对话区宽度"
   @pointerdown="startConversationResize" @pointermove="moveConversationResize" @lostpointercapture="endConversationResize"></div>
 </aside>
 <div class="workspace">
  <div class="bar"><nav><button v-for="[name,icon] in tabs" :class="{active:name===tab}" @click="switchTab(name)"><component :is="icon"/>{{name}}</button></nav><i></i>
   <template v-if="tab==='游戏'">
    <button title="切换预览尺寸" @click="mobile=!mobile"><component :is="mobile?Monitor:Smartphone"/></button>
    <button title="重新加载" @click="frame && (frame.src=frame.src)"><RefreshCw/></button>
    <button title="全屏" @click="screen?.requestFullscreen()"><Maximize/></button>
   </template>
  </div>
  <div v-if="tab==='游戏'" class="stage" ref="screen">
   <ConceptPanel v-if="p.concept.phase!=='approved'" :key="p.id+(p.concept.version||p.concept.phase)"
    :concept="p.concept" :url="p.url" :busy="p.busy||sending" :status="p.status"
    :editing="!!draft.trim()||!!pending.length" @submit="submitConcept" @approve="approve"/>
   <iframe v-else-if="has('index.html')" ref="frame" sandbox="allow-scripts allow-same-origin allow-pointer-lock" :key="p.revision" :src="p.url" :class="{mobile}"></iframe>
   <div v-else class="empty"><Gamepad2 :size="54"/><h2>{{p.busy?'正在制作游戏…':'等待第一个创意'}}</h2>生成 index.html 后将在这里预览</div>
  </div>
  <div v-else-if="tab==='资源'" class="assets">
   <div class="row"><select v-if="p.features?.length" v-model="assetOwner"><option value="">整个项目</option><option v-for="f in p.features" :value="f.id">{{f.name}}</option></select>
   <button v-for="k in kinds" :class="{active:filter===k}" @click="filter=k">{{k}} {{scoped?.filter(f=>k==='全部'||kind(f.name)===k).length}}</button><i></i><input hidden multiple type="file" ref="assetUpload" @change="uploadAssets"><button :disabled="p.busy||sending" @click="assetUpload?.click()"><Plus/>上传</button></div>
   <AssetPreview ref="assetPreview" @edit="edit"/>
   <div class="grid"><button v-for="f in visible" :key="f.name" class="tile" aria-haspopup="dialog"
    :aria-label="'预览 '+f.name" @click="previewAsset(f)">
    <img v-if="kind(f.name)==='图片'" :src="assetUrl(f)" alt="">
    <AudioLines v-else-if="kind(f.name)==='音频'" :size="38"/>
    <component v-else :is="kind(f.name)==='3D 模型'?Box:FileText" :size="38"/>
    <span>{{f.name}}</span>
    <small><b v-if="f.staging">制作中 · </b>{{(f.size/1024).toFixed(1)}} KB</small>
   </button></div><div v-if="!visible?.length" class="empty">暂无资源</div>
  </div>
  <div v-else class="editor">
   <div class="row"><select :value="selected" @change="e=>{const el=e.target as HTMLSelectElement;const val=el.value;el.value=selected;val?edit(val):leave()&&reset()}">
    <option value="" :disabled="!has('editor.html')">{{has('editor.html')?'游戏专用编辑器':'选择文件'}}</option>
    <option v-for="f in p.files.filter(f=>editable(f.name))" :value="f.name">{{f.name}}</option>
   </select><i></i><button v-if="selected" class="primary" :disabled="source===original||p.busy" @click="save"><Save/>保存</button></div>
   <textarea v-if="selected" spellcheck="false" v-model="source"></textarea>
   <iframe v-else-if="has('editor.html')" :key="p.revision" sandbox="allow-scripts allow-same-origin" :src="p.url+'editor.html'"></iframe>
   <div v-else class="empty">还没有可以编辑的文件</div>
  </div>
 </div>
</main>
<div v-else class="welcome">
 <h1>想做一款什么游戏？</h1>
 <div class="first-chat">
   <PendingFiles :items="pending" :disabled="sending" @remove="removePending"/>
  <textarea @paste="paste" ref="composer" v-model="draft" @input="suggestion=undefined" :disabled="sending" placeholder="描述你想要的游戏…" @keydown.enter.exact="e=>{if(!e.isComposing){e.preventDefault();send().catch(report)}}"></textarea>
  <div class="row">
   <input hidden multiple ref="upload" type="file" @change="attach">
   <button title="添加素材" :disabled="sending" @click="upload?.click()"><Plus/></button>
   <button title="换一个游戏灵感" :disabled="sending" @click="suggest(inspire)"><Lightbulb/>灵感</button>
   <button title="随机补充引导和操作反馈" :disabled="sending||!draft.trim()" @click="suggest(polish)"><Sparkles/>润色</button>
   <button v-if="suggestion" title="恢复原文" :disabled="sending" @click="undoSuggestion"><Undo2/></button>
   <i></i><ModelPicker v-model="model" :models="models" :error="modelError" :disabled="sending" @retry="loadModels"/><small v-if="sending&&!deletingProject">正在创建项目…</small>
   <button class="primary round" title="提交需求并调研" :disabled="!canSend" @click="send()"><ArrowUp/></button>
  </div>
 </div>
</div>
</div>
<div v-if="panel&&p" class="mask" @click.self="panel=''"><div class="drawer worklog">
 <div class="row"><h2>{{panel==='任务详情'?panel:p.name}}</h2><i></i><button aria-label="关闭" @click="panel=''"><X/></button></div>
 <div v-if="panel!=='任务详情'" class="row log-tabs">
  <button v-for="page in ['制作记录','项目记忆']" :aria-pressed="panel===page" @click="showPanel(page)">{{page}}</button>
 </div>
 <template v-if="panel==='项目记忆'">
  <p>AI 会在制作过程中整理这款游戏的规则和重要决定，供后续开发参考。</p>
  <section v-for="(label,key) in labels"><b>{{label}}</b><p>{{notes[key]||'暂无记录'}}</p></section>
 </template>
 <template v-else>
  <section v-for="task in displayedTasks" :key="task.id">
   <small>{{new Date(Number(task.id.split('-')[0])).toLocaleString()}} · {{task.feature||'项目'}} · {{task.state}}<span v-if="task.retries"> · 重试 {{task.retries}} 次</span></small>
   <h3>{{task.title}}</h3>
   <small v-if="task.goal">Goal · {{task.goal}}</small>
   <p>{{task.reply||task.status}}</p>
   <div class="row" style="flex-wrap:wrap" v-if="task.screenshots?.length">
    <a v-for="name in task.screenshots" :key="name" :href="'/api/'+p.id+'/reviews/'+task.id+'/'+name" target="_blank" rel="noopener">{{screenshotTitle(name)}} ↗</a>
   </div>
   <details v-if="task.available||task.steps.length||task.note||task.saverId">
   <summary>执行详情</summary>
   <div v-if="task.available" class="usage">
    <small>可用 Skill {{task.available.length}} 个</small>
    <div v-if="task.reads?.length">CLI 读取记录 · {{task.reads.join('、')}}</div>
    <div v-if="task.reported?.length">AI 报告使用 · {{task.reported.join('、')}}</div>
   </div>
   <div v-for="s in task.steps">{{s}}</div><p v-if="task.note">{{task.note}}</p>
   <small v-if="task.saverId">存档 {{task.saverId}}</small>
   </details>
  </section>
  <p v-if="!displayedTasks.length">暂无任务</p>
 </template>
</div></div>
<dialog ref="settingsDialog" class="budget-dialog" aria-labelledby="settings-title">
 <form @submit.prevent="saveSettings">
  <h2 id="settings-title">设置</h2>
  <template v-if="limits">
   <label for="parallelism">每个项目的最大并行任务数</label>
   <input id="parallelism" v-model.number="limits.parallelism" type="number" min="1" required>
   <label for="retries">每项任务的自动重试次数</label>
   <input id="retries" v-model.number="limits.retries" type="number" min="0" required>
   <label for="polish">每次制作的自动打磨轮数</label>
   <input id="polish" v-model.number="limits.polish" type="number" min="0" required>
   <small>开始或继续制作时生效。重试或打磨填 0 可关闭对应步骤。</small>
  </template>
  <label for="goal-budget">每个 Goal 的 Token 上限</label>
  <input id="goal-budget" v-model="budget" inputmode="numeric" placeholder="不限（默认）" aria-describedby="budget-hint" @input="budgetError=''">
  <small id="budget-hint">适用于所有项目新启动的 Goal。留空时 Playloom 不设上限，仍受账户额度限制。达到上限后暂停，可调整预算再继续制作。</small>
  <p v-if="budgetError" role="alert" class="delete-error">{{budgetError}}</p>
  <div class="row"><button type="button" :disabled="savingBudget" @click="limits={...defaultLimits};budget='';budgetError=''">恢复默认</button><i></i>
   <button type="button" :disabled="savingBudget" @click="settingsDialog?.close()">取消</button>
   <button class="primary" :disabled="savingBudget">保存</button>
  </div>
 </form>
</dialog>
<dialog ref="dialog"><form @submit.prevent="submitName"><h2>修改项目名称</h2><input autofocus v-model.trim="title" placeholder="项目名称"><div class="row"><i></i><button type="button" @click="dialog?.close()">取消</button><button class="primary" :disabled="!title">确定</button></div></form></dialog>
<dialog ref="deleteDialog" class="delete-dialog" aria-labelledby="delete-project-title" @close="deletingProject=undefined" @cancel="sending&&$event.preventDefault()">
 <form @submit.prevent="deleteProject">
  <h2 id="delete-project-title">删除项目</h2>
  <p>永久删除「{{deletingProject?.name}}」及其游戏文件、对话和存档？</p>
  <p v-if="deleteError" class="delete-error" role="alert">{{deleteError}}</p>
  <div class="row"><i></i><button autofocus type="button" :disabled="sending" @click="deleteDialog?.close()">取消</button><button class="danger" :disabled="sending">{{sending?'正在删除…':'删除项目'}}</button></div>
 </form>
</dialog>
<button v-if="error" class="toast" @click="error=''">{{error}} <X/></button>
</template>




