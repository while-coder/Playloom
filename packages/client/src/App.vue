<script setup lang="ts">
import {ref,computed,nextTick,onMounted,getCurrentInstance} from 'vue'
import {Spool,Layers,Plus,ArrowUp,Square,Paperclip,ChevronDown,Download,Monitor,Smartphone,Maximize,RefreshCw,FileText,Gamepad2,Code2,FolderOpen,X,Save,Box,Sparkles,Pencil,PanelLeft} from 'lucide-vue-next'
import type {Project,Task,Feature} from '@playloom/server/contracts'
import {inspire,polish} from './inspiration'
import {Lightbulb,Undo2} from 'lucide-vue-next'
import {gameTitle} from './gameTitle'
import ChatActivity from './ChatActivity.vue'
import ConceptPanel from './ConceptPanel.vue'
import Skills from './Skills.vue'
const skillsOpen=ref(false)
type View=Project & {url:string,files:{name:string,size:number}[]}
type Progress=Pick<Project,'busy'|'status'|'steps'|'tasks'|'messages'> & {messageStart:number}
const p=ref<View>(),list=ref<Pick<Project,'id'|'name'|'busy'>[]>([])
const drawer=ref(false),tab=ref('游戏'),filter=ref('全部'),mobile=ref(false)
const draft=ref(''),images=ref<string[]>([]),upload=ref<HTMLInputElement>(),sending=ref(false)
const uploadOwner=ref(''),pin=ref(''),panel=ref(''),assetOwner=ref('')
const archive=ref<Task[]>([]),notes=ref<Record<string,string>>({})
const labels:Record<string,string>={design:'游戏设计',architecture:'技术架构',art:'美术规范',modules:'模块索引',decisions:'关键决策'}
const scoped=computed(()=>p.value?.files.filter(f=>!assetOwner.value||f.name.startsWith('features/'+assetOwner.value+'/')))
async function showPanel(page:string){
 panel.value=page
 if(page==='制作记录'||page==='项目记忆'){
   const id=current
   const history=await api(id+'/history')
   if(current===id){archive.value=history.tasks;notes.value=history.memory}
 }
}
function assetsFor(feature:Feature){
 assetOwner.value=feature.id;filter.value='全部';panel.value='';tab.value='资源'
}
const selected=ref(''),source=ref(''),original=ref(''),error=ref('')
const chat=ref<HTMLElement>(),screen=ref<HTMLElement>(),frame=ref<HTMLIFrameElement>()
const dialog=ref<HTMLDialogElement>(),title=ref('')
const composer=ref<HTMLTextAreaElement>(),pending=ref<File[]>([])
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
let current='',serial=0
async function api(path='',data?:unknown){
 const options=data instanceof File?{method:'POST',headers:{filename:encodeURIComponent(data.name),feature:uploadOwner.value},body:data}:data!==undefined?{method:'POST',body:JSON.stringify(data)}:{}
 const res=await fetch('/api/'+path,options)
 if(!res.ok)throw Error(await res.text())
 return res.json()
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
 if(scroll)await scrollChat(id)
}
const defaultTitle='未命名游戏'
async function open(id=''){
 if(sending.value||!leave())return
 sending.value=true
 try{
   if(!id)id=(await api('',{name:defaultTitle})).id
   current=id;location.hash=id;drawer.value=false;p.value=undefined
   pending.value=[];uploadOwner.value='';suggestion.value=undefined
   pin.value=assetOwner.value=panel.value='';archive.value=[];notes.value={}
   reset();draft.value='';images.value=[];filter.value='全部';tab.value='游戏'
   await sync()
 }finally{sending.value=false}
}
async function projects(){list.value=await api();drawer.value=true}
function nameDialog(){
 title.value=p.value!.name
 dialog.value?.showModal()
}
async function submitName(){
 await sync('/name',{name:title.value})
 dialog.value?.close()
}
async function approve(version:string){
 if(sending.value||p.value?.busy||draft.value.trim()||images.value.length||!leave())return
 sending.value=true
 try{await sync('/approve',{version})}
 finally{sending.value=false}
}
function submitConcept(text:string){
 draft.value=[text,draft.value.trim()].filter(Boolean).join('\n')
 return send()
}
async function send(){
 if(!draft.value.trim()||sending.value||p.value?.busy||!leave())return
 reset()
 sending.value=true
 try{
   if(!current){
     const project=await api('',{name:gameTitle(draft.value)})
     current=project.id
     location.hash=current
   }else if(p.value?.name===defaultTitle&&!p.value.messages.length){
     await sync('/name',{name:gameTitle(draft.value)})
   }
   while(pending.value.length){
     await uploadFile(pending.value[0])
     pending.value.shift()
   }
   if(p.value?.concept&&p.value.concept.phase!=='approved')tab.value='游戏'
   await sync('/chat',{text:draft.value,images:images.value,feature:pin.value})
   draft.value='';images.value=[]
 }finally{sending.value=false}
}
async function uploadFile(file:File){
 const name=await api(current+'/upload',file)
 if(/^image\/(jpeg|png|webp)$/.test(file.type))images.value.push(name)
 else draft.value+=' @'+name+' '
}
async function attach(){
 const input=upload.value!
 const files=Array.from(input.files||[])
 input.value=''
 if(!p.value){pending.value.push(...files);return}
 sending.value=true
 try{
   for(const file of files)await uploadFile(file)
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
 list.value=await api()
 const id=list.value.find(x=>x.id===location.hash.slice(1))?.id
 if(id)await open(id)
 else composer.value?.focus()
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
               return message.text!==old?.text || (message.tools || message.plan) &&
                 JSON.stringify(message)!==JSON.stringify(old)
             })){
             project.messages.splice(messageStart,project.messages.length-messageStart,...messages)
           }
           if(scroll)await scrollChat(id)
         }
       }
     }
   }catch(e){report(e)}
   setTimeout(poll,p.value?.busy?280:650)
 }
 poll()
})
</script>
<template>
<header :class="{fresh:!p}">
 <strong><Spool :size="26"/> Playloom</strong><button title="我的项目" :disabled="sending" @click="projects"><PanelLeft/> {{p?.name||'我的项目'}} <ChevronDown/></button>
 <button v-if="p" title="重命名" @click="nameDialog()"><Pencil/></button>
 <i></i><button title="Skill 管理" @click="skillsOpen=true"><Sparkles/>Skills</button>
 <button :disabled="sending" @click="open()"><Plus/>新建游戏</button>
 <a v-if="p&&has('index.html')" class="primary" :href="'/api/'+p.id+'/zip'"><Download/>导出游戏</a>
</header>
<Skills v-if="skillsOpen" :project="p?.id" @close="skillsOpen=false"/>
<main v-if="p">
 <aside>
  <div class="bar"><Sparkles class="accent"/>创作对话<i></i><button @click="showPanel('功能')"><Layers/>功能与记忆</button></div>
  <section ref="chat">
   <article v-if="!p.messages.length">
    <em><Spool/> Playloom</em>
    <h2>{{has('index.html')?'一起打磨「'+p.name+'」':'想做一款什么游戏？'}}</h2>
    <p>{{has('index.html')?'先在右侧试玩，再告诉我你想改变的玩法、画面或操作。':'描述你的想法，或上传参考图。我会在这个项目里制作可试玩的游戏。'}}</p>
    <button class="chip" v-for="idea in has('index.html')?ideas:['横版跑酷','太空射击','海岛合成']" @click="draft=has('index.html')?idea:'制作一款'+idea+'游戏'">{{idea}}</button>
    <button v-if="has('game-design.md')" class="card" @click="edit('game-design.md')"><FileText/>游戏设计文档<i></i>↗</button>
    <button v-if="!has('editor.html') && has('config.json')" class="card" @click="edit('config.json')"><Code2/>玩法参数<i></i>↗</button>
   </article>
   <template v-for="(m,index) in p.messages" :key="index">
   <ChatActivity v-if="m.tools || m.plan" :message="m"/>
   <article v-else :class="{user:m.user}">
    <em v-if="!m.user"><Spool/> {{m.task?'Codex · '+m.task:'Playloom'}}</em>
    <img v-for="im in m.images" :src="p.url+pathUrl(im)">{{m.text}}
   </article>
   </template>
   <div v-if="p.busy" class="chat-progress">
    <div v-for="task in p.tasks?.filter(t=>t.state==='执行中')" :key="task.id">
     <span class="pulse"/> {{task.title}} · {{task.status}}
     <div v-for="step in task.steps.filter(s=>s.startsWith('›'))">{{step}}</div>
    </div>
   </div>
   <button v-if="has('editor.html')" class="card" @click="customEditor"><Gamepad2/>游戏专用编辑器<i></i>↗</button>
  </section>
  <button v-if="p.status" class="progress" @click="showPanel('当前任务')"><span :class="{pulse:p.busy}"></span>{{p.status}}<i></i>{{p.tasks?.filter(t=>t.state==='完成').length}} / {{p.tasks?.length}} <ChevronDown/></button>
  <footer>
   <button v-for="(im,j) in images" @click="images.splice(j,1)"><img :src="p.url+pathUrl(im)"><X/></button>
   <textarea :disabled="sending" v-model="draft"  :placeholder="p.concept?.phase==='review'?'描述修改意见，发送后重新生成方案…':p.concept?.phase==='questions'?'回复你的偏好，或补充要求…':'描述游戏，或告诉我怎么改…'" @keydown.enter.exact="e=>{if(!e.isComposing){e.preventDefault();send().catch(report)}}"></textarea>
   <div class="row"><input hidden multiple ref="upload" type="file" @change="attach">
    <button title="添加素材" :disabled="p.busy||sending" @click="uploadOwner=pin;upload?.click()"><Paperclip/></button>
    <select v-model="pin" title="指定本轮维护的功能" :disabled="p.busy||sending"><option value="">自动识别</option><option v-for="f in p.features" :value="f.id">{{f.name}}</option></select>
    <button title="功能与记忆" @click="showPanel('功能')"><Layers/></button><i></i>
    <button v-if="p.busy" class="primary" @click="sync('/stop',{})"><Square/>停止</button>
    <button v-else class="primary round" title="发送" :disabled="!draft.trim()||sending" @click="send"><ArrowUp/></button>
   </div>
  </footer>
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
   <ConceptPanel v-if="p.concept&&p.concept.phase!=='approved'" :key="p.id+(p.concept.version||p.concept.phase)"
    :concept="p.concept" :url="p.url" :busy="p.busy||sending" :status="p.status"
    :editing="!!draft.trim()||!!images.length" @submit="submitConcept" @approve="approve"/>
   <iframe v-else-if="has('index.html')" ref="frame" sandbox="allow-scripts allow-same-origin allow-pointer-lock" :key="p.revision" :src="p.url" :class="{mobile}"></iframe>
   <div v-else class="empty"><Gamepad2 :size="54"/><h2>{{p.busy?'正在制作游戏…':'等待第一个创意'}}</h2>生成 index.html 后将在这里预览</div>
  </div>
  <div v-else-if="tab==='资源'" class="assets">
   <div class="row"><select v-if="p.features?.length" v-model="assetOwner"><option value="">整个项目</option><option v-for="f in p.features" :value="f.id">{{f.name}}</option></select>
   <button v-for="k in kinds" :class="{active:filter===k}" @click="filter=k">{{k}} {{scoped?.filter(f=>k==='全部'||kind(f.name)===k).length}}</button><i></i><button :disabled="p.busy" @click="uploadOwner=assetOwner;upload?.click()"><Plus/>上传</button></div>
   <div class="grid"><div v-for="f in visible" class="tile">
    <img v-if="kind(f.name)==='图片'" :src="p.url+pathUrl(f.name)">
    <audio v-else-if="kind(f.name)==='音频'" controls :src="p.url+pathUrl(f.name)"></audio>
    <component v-else :is="kind(f.name)==='3D 模型'?Box:FileText" :size="38"/>
    <button v-if="editable(f.name)" @click="edit(f.name)">{{f.name}}</button><a v-else :href="p.url+pathUrl(f.name)" target="_blank" rel="noreferrer">{{f.name}}</a>
    <small>{{(f.size/1024).toFixed(1)}} KB</small>
   </div></div><div v-if="!visible?.length" class="empty">暂无资源</div>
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
  <div class="row"><button v-for="(file,j) in pending" :disabled="sending" @click="pending.splice(j,1)">{{file.name}} <X/></button></div>
  <textarea ref="composer" v-model="draft" @input="suggestion=undefined" :disabled="sending" placeholder="描述你想要的游戏…" @keydown.enter.exact="e=>{if(!e.isComposing){e.preventDefault();send().catch(report)}}"></textarea>
  <div class="row">
   <input hidden multiple ref="upload" type="file" @change="attach">
   <button title="添加素材" :disabled="sending" @click="upload?.click()"><Plus/></button>
   <button title="换一个游戏灵感" :disabled="sending" @click="suggest(inspire)"><Lightbulb/>灵感</button>
   <button title="随机补充引导和操作反馈" :disabled="sending||!draft.trim()" @click="suggest(polish)"><Sparkles/>润色</button>
   <button v-if="suggestion" title="恢复原文" :disabled="sending" @click="undoSuggestion"><Undo2/></button>
   <i></i><small v-if="sending">正在创建项目…</small>
   <button class="round" title="提交需求并调研" :disabled="sending||!draft.trim()" @click="send"><ArrowUp/></button>
  </div>
 </div>
</div>
<div v-if="panel&&p" class="mask" @click.self="panel=''"><div class="drawer worklog">
 <div class="row"><h2>{{p.name}}</h2><i></i><button @click="panel=''"><X/></button></div>
 <div class="row"><button v-for="page in ['功能','当前任务','制作记录','项目记忆']" :class="{active:panel===page}" @click="showPanel(page)">{{page}}</button></div>
 <template v-if="panel==='功能'">
  <p v-if="!p.features?.length">首次制作时自动建立功能线程。之后可以在聊天框指定要继续维护的功能。</p>
  <section v-for="f in p.features" :key="f.id">
   <b>{{f.name}}</b><p>{{f.summary}}</p><small>{{f.saverId?'存档 '+f.saverId:'暂无存档'}}</small>
   <div class="row"><button @click="pin=f.id;panel=''">继续维护</button>
    <button v-if="has('features/'+f.id+'/design.md')" @click="panel='';edit('features/'+f.id+'/design.md')">设计文档</button>
    <button @click="assetsFor(f)">查看资源</button></div>
  </section>
 </template>
 <template v-else-if="panel==='项目记忆'"><section v-for="(label,key) in labels"><b>{{label}}</b><p>{{notes[key]||'暂无记录'}}</p></section></template>
 <template v-else>
  <section v-for="task in panel==='当前任务'?p.tasks:archive" :key="task.id">
   <small>{{new Date(Number(task.id.split('-')[0])).toLocaleString()}} · {{task.feature||'项目'}} · {{task.state}}</small>
   <h3>{{task.title}}</h3>
   <small v-if="task.goal">Goal · {{task.goal}}</small>
   <p>{{task.reply||task.status}}</p>
   <div class="row" v-if="task.screenshots?.length">
    <a v-for="name in task.screenshots" :key="name" :href="'/api/'+p.id+'/reviews/'+task.id+'/'+name" target="_blank" rel="noopener">{{name==='opening.png'?'开场截图':'操作后截图'}} ↗</a>
   </div>
   <div v-if="task.available" class="usage">
    <small>可用 Skill {{task.available.length}} 个</small>
    <div v-if="task.reads?.length">CLI 读取记录 · {{task.reads.join('、')}}</div>
    <div v-if="task.reported?.length">AI 报告使用 · {{task.reported.join('、')}}</div>
   </div>
   <div v-for="s in task.steps">{{s}}</div><p v-if="task.note">{{task.note}}</p>
   <small v-if="task.saverId">存档 {{task.saverId}}</small>
  </section>
  <p v-if="!(panel==='当前任务'?p.tasks:archive)?.length">暂无任务</p>
 </template>
</div></div>
<div v-if="drawer" class="mask" @click.self="drawer=false"><div class="drawer"><h2>我的项目</h2><button v-for="item in list" @click="open(item.id)" :class="{active:p?.id===item.id}"><FolderOpen/>{{item.name}}<i></i>{{item.busy?'制作中':''}}</button></div></div>
<dialog ref="dialog"><form @submit.prevent="submitName"><h2>修改项目名称</h2><input autofocus v-model.trim="title" placeholder="项目名称"><div class="row"><i></i><button type="button" @click="dialog?.close()">取消</button><button class="primary" :disabled="!title">确定</button></div></form></dialog>
<button v-if="error" class="toast" @click="error=''">{{error}} <X/></button>
</template>




