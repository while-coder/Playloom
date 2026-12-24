import {randomUUID} from 'node:crypto'
import {existsSync,mkdirSync,writeFileSync,copyFileSync,realpathSync,readdirSync,rmSync} from 'node:fs'
import {join,dirname,resolve,sep} from 'node:path'
import type {CodexOptions,CodexThread} from '../codex/codexThread.ts'
import type {CodexManager} from '../codex/codexManager.ts'
import type {CodexRun,Session,Task,Project,Feature} from '../contracts.ts'
import {catalog} from '../skills.ts'
import {memoryKeys,type ProjectStore} from './projectStore.ts'

const str={type:'string'}
const object=(properties:Record<string,unknown>)=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false})
const usedSkills={type:'array',items:str}
const planSchema=object({usedSkills,answer:str,tasks:{type:'array',items:object({
 feature:str,title:str,instruction:str,stage:{type:'integer'},files:{type:'array',items:str}
})}})
const resultSchema=object({usedSkills,reply:str,summary:str,design:str,architecture:str,art:str,modules:str,decisions:str})
type Result={reply:string,summary:string}&Record<typeof memoryKeys[number],string>
type Assignment={feature:string,title:string,instruction:string,stage:number,files:string[]}
type Plan={answer:string,tasks:Assignment[]}

const developer=`你是 Playloom 游戏制作助手。用中文简洁沟通。当前目录是独立的游戏项目，只在这里工作，不提交代码。
用户要求制作或修改时，直接交付可玩的原创 Web 游戏，根目录 index.html，通过静态 HTTP 运行，资源相对路径，无构建步骤、无外部依赖。支持窗口缩放及触控。
同步维护 game-design.md。可调参数放在 config.json，游戏启动读取。需要专用关卡编辑器时提供 editor.html，通过相对地址 PUT config.json 写 JSON。只允许编辑器保存这个文件。不要访问平台 API。区分实际验证与未验证的结果。`
const planner=`你是 Playloom 游戏主控。只读查看游戏目录并分派需求，不能修改文件。按提供的 schema 输出。
纯咨询直接填写 answer 并返回空 tasks。需要制作则填写 tasks。不要因为用户在询问而擅自修改。
feature 是持久功能名。每个独立活动、系统、玩法或独立新功能用独立、简短、稳定名称，如“冰雪节活动”。一个活动的奖励、时间、关卡、修复都归到此活动。结合已有功能列表和近期对话理解“它”“继续”等，命中已有功能必须精确复用原名。一个功能尽量一个任务。新建游戏的核心用“核心玩法”。不要按技术工种拆散同一个活动。
instruction 写清本任务目标、与其他任务的接口。独立任务用相同 stage，依赖前项时递增 stage。files 列出独占写入的相对文件路径，只能是具体文件，不能是目录或通配符。无法确定范围或需要删除文件就用空数组，平台会串行。不要安排额外集成任务，多任务后平台自动集成。`
const contract=`最终按 schema 输出，reply 是给用户的简洁中文结果，注明未验证部分。summary 是本功能的完整最新交接摘要，含关键文件、规则、进度与遗留问题，限 800 字。design 游戏设计、architecture 架构、art 美术、modules 模块索引、decisions 关键决策分别为项目长期记忆。没变化的字段返回空字符串，变化字段给出保留其他功能信息的完整更新版，每项限 1200 字。以实际文件和本轮要求为准，历史信息仅供参考。`

function batches(work:Assignment[],features:Feature[]){
 const groups:Assignment[][]=[]
 const locks=(a:Assignment)=>a.files.map(file=>{
   const owner=features.find(f=>file.toLowerCase().startsWith('features/'+f.id+'/'))
   return owner?'feature:'+owner.name:file.toLowerCase()
 }).concat('feature:'+a.feature)
 for(const item of [...work].sort((a,b)=>a.stage-b.stage)){
   const group=groups.at(-1)
   const paths=locks(item)
   if(!group||group.length>=3||group[0].stage!==item.stage||!item.files.length||
      group.some(other=>!other.files.length||locks(other).some(x=>paths.includes(x)))){
     groups.push([item])
   }else group.push(item)
 }
 return groups
}

// Parallel workers write only to their own staging directory. Publish declared files after the whole batch succeeds.
function ownedFiles(folder:string,prefix=''):string[]{
 if(!existsSync(folder))return []
 return readdirSync(folder,{withFileTypes:true}).flatMap(entry=>{
   const path=prefix+entry.name
   if(entry.isDirectory())return ownedFiles(join(folder,entry.name),path+'/')
   return entry.isFile()?[path]:[]
 })
}
function transfer(from:string,to:string,paths:string[]){
 for(const name of paths){
   if(!name||name.split('/').some(part=>!part||part.startsWith('.')||/[\\:*?"<>|]/.test(part)))throw Error('无效任务路径 '+name)
   const source=resolve(from,name),target=resolve(to,name)
   if(!existsSync(source))continue
   if(!realpathSync(source).startsWith(realpathSync(from)+sep))throw Error('文件超出项目范围')
   let ancestor=target
   while(!existsSync(ancestor))ancestor=dirname(ancestor)
   const root=realpathSync(to),actual=realpathSync(ancestor)
   if(actual!==root&&!actual.startsWith(root+sep))throw Error('文件超出项目范围')
   mkdirSync(dirname(target),{recursive:true})
   copyFileSync(source,target)
 }
}

export function startWorkflow(codex:CodexManager,store:ProjectStore,p:Project,request:{text:string,images:string[],paths:string[],feature?:string}){
 const {text,images,paths,feature:pin}=request
 const attachments=paths.map((path,index)=>({path,name:images[index]}))
 const base=store.gameFolder
 const skills=catalog(store.folder).skills.filter(s=>s.enabled)
 const skillGuidance=skills.length
   ? '\n根据当前任务自主选择相关 Skill，先读取对应的 SKILL.md，再按需要读取引用文件。不必逐个读取。usedSkills 仅填写本轮实际采用的 Playloom Skill 名称，未使用则返回空数组。'
   : '\n若结构中有 usedSkills，请返回空数组。'
 const features=p.features??=[]
 const tasks:Task[]=p.tasks=[]
 let cancelled=false
 p.messages.push({user:true,text,images})
 p.busy=true;p.status='规划中';p.steps=[]
 function update(){
   p.steps=tasks.map(t=>t.state+' · '+t.title)
   store.save(p)
 }
 function add(title:string,stage=0,files:string[]=[],feature?:string){
   const task:Task={id:Date.now()+'-'+randomUUID(),title,feature,stage,files,status:'等待',state:'等待',steps:[]}
   tasks.push(task)
   return task
 }
 function stop(){
   cancelled=true
   for(const task of tasks)if(task.state==='执行中'&&task.saverId)codex.get(task.saverId).stop()
 }
 async function call(task:Task,thread:CodexThread,kind:CodexRun['kind'],cwd:string,prompt:string,options:CodexOptions){
   const commentary=new Map<string,Project['messages'][number]>()
   task.available=skills.map(s=>s.name)
   task.state='执行中';task.status='连接中'
   update()
   function sync(session:Session){
     const changed=task.status!==session.status||task.steps!==session.steps||task.reads!==session.reads
     task.reads=session.reads
     if(session.note)task.note=session.note
     task.status=session.status
     task.steps=session.steps
     if(changed&&session.busy)update()
   }
   const session=await thread.send({
     taskId:task.id,kind,title:task.title,
     cwd,prompt,images:attachments,
     options:{...options,skills,instructions:(options.instructions??developer)+skillGuidance},onChange:sync,
     onCommentary:(id,text,completed)=>{
       const message=commentary.get(id)
       if(message)message.text=text
       else if(text.trim()){
         const entry={text,task:task.title}
         commentary.set(id,entry)
         p.messages.push(entry)
       }
       if(completed&&commentary.has(id))store.save(p)
     },
   })
   sync(session)
   return session
 }
 async function execute<T>(task:Task,kind:CodexRun['kind'],cwd:string,prompt:string,options:CodexOptions,feature?:Feature):Promise<T>{
   const thread=feature?.saverId?codex.get(feature.saverId):codex.create()
   const saverId=task.saverId=thread.saverId
   if(feature)feature.saverId=saverId
   if(!p.saverIds.includes(saverId))p.saverIds.push(saverId)
   try{
     const session=await call(task,thread,kind,cwd,prompt,options)
     if(cancelled||session.status!=='已完成')throw Error(session.status)
     const value=JSON.parse(session.messages.findLast(message=>!message.user)?.text||'') as T & {usedSkills?:string[]}
     task.reported=skills.filter(s=>value.usedSkills?.includes(s.name)).map(s=>s.name)
     return value
   }catch(e){
     task.state=cancelled?'已停止':'失败'
     task.status=cancelled?'已停止':String(e)
     throw e
   }
 }
 function complete(task:Task,reply:string){
   task.state='完成';task.status='已完成';task.reply=reply
   store.saveTask(task)
   update()
 }
 const context=()=>JSON.stringify({项目:p.name,记忆:store.readMemory(),最近对话:p.messages.filter(m=>!m.task).slice(-7).map(m=>[m.user?'用户':'助手',m.text.slice(-1200)])})
 async function processRequest(){
   const control=add('需求分析与任务分派')
   const pinned=features.find(f=>f.id===pin)
   const plan=await execute<Plan>(control,'planner',base,
     context()+'\n功能列表（名称、功能目录、摘要）：'+JSON.stringify(features.map(f=>[f.name,'features/'+f.id,f.summary.slice(0,150)]))+
     (pinned?'\n用户指定本次只处理「'+pinned.name+'」，返回一个任务或直接回答。':'')+'\n用户需求：'+text,
     {readonly:true,instructions:planner,schema:planSchema})
   complete(control,plan.answer||plan.tasks.map(a=>a.title).join('、'))
   if(!plan.tasks.length)return plan.answer
   for(const a of plan.tasks){
     const name=a.feature.trim()||'核心玩法'
     a.feature=pinned?.name||features.find(f=>f.name.toLowerCase()===name.toLowerCase())?.name||name
     a.files=a.files.map(x=>x.replaceAll('\\','/').replace(/^\.\//,''))
   }
   const groups=batches(plan.tasks,features)
   const integration:Assignment={feature:'',title:'集成与验证',instruction:'整合上述任务，核对原需求、接口与实际游戏，处理遗漏，验证并汇总。',stage:groups.at(-1)![0].stage+1,files:[]}
   if(plan.tasks.length>1)groups.push([integration])
   const rows=new Map<Assignment,Task>()
   for(const a of groups.flat())rows.set(a,add(a.title,a.stage,a.files,a.feature))
   let result=''
   const reports:string[]=[]
   for(const group of groups){
     if(cancelled)throw Error('已停止')
     const parallel=group.length>1
     p.status=parallel?'并行制作 · '+group.length+' 项':group[0].title
     const staged:string[]=[]
     try{
       const outcomes=await Promise.allSettled(group.map(async a=>{
         const task=rows.get(a)!
         let feature=features.find(f=>f.name===a.feature)
         if(a.feature&&!feature){
           feature={id:randomUUID(),name:a.feature,summary:''}
           features.push(feature)
         }
         const cwd=parallel?join(store.metadataFolder,'staging',task.id):base
         const folder=feature?'features/'+feature.id:''
         if(parallel){
           mkdirSync(cwd,{recursive:true});staged.push(cwd)
           transfer(base,cwd,[...a.files,...ownedFiles(join(base,folder),folder+'/')])
         }
         if(folder)mkdirSync(join(cwd,folder,'assets'),{recursive:true})
         const prompt=[context(),'原始请求：'+text,'当前功能：'+a.feature,'本功能交接：'+(feature?.summary||'首次制作'),
           '已完成的相关工作：'+reports.join('\n'),'只负责本任务：'+a.instruction,
           folder?'本功能专属目录 '+folder+'，维护其中的 design.md（规则、配置、资源和代码入口），专属素材存放在其 assets/。已有引用保持有效。':'',
           ...(parallel?['工作区仅含你的文件。原工程只读路径 '+base+'。仅修改本功能专属目录和当前目录这些文件：'+a.files.join('、')+'。由平台负责合入，不维护其他文档。']:[]),
           contract].join('\n')
         const value=await execute<Result>(task,feature?'feature':'integration',cwd,prompt,{schema:resultSchema,
           instructions:parallel?'你是 Playloom 游戏功能开发者。只在本次工作目录写入分配的文件，原工程只读。使用相对资源路径，静态 Web 游戏，无外部依赖。禁止提交。':undefined},feature)
         return {task,cwd,feature,value}
       }))
       const failed=outcomes.find(o=>o.status==='rejected')
       if(failed)throw failed.reason
       if(cancelled)throw Error('已停止')
       for(const o of outcomes){
         if(o.status!=='fulfilled')continue
         const {task,cwd,feature,value}=o.value
         if(parallel&&feature){
           const folder='features/'+feature.id
           task.files=[...new Set([...task.files,...ownedFiles(join(cwd,folder),folder+'/')])]
           transfer(cwd,base,task.files)
         }
         if(feature){
           feature.summary=value.summary||feature.summary
           const doc=join(base,'features',feature.id,'design.md')
           mkdirSync(join(base,'features',feature.id,'assets'),{recursive:true})
           if(!existsSync(doc))writeFileSync(doc,'# '+feature.name+'\n\n'+feature.summary)
         }
         if(!parallel)store.saveMemory(value)
         result=value.reply
         reports.push(task.title+'：'+value.summary+' '+result.slice(-600))
         p.revision++
         complete(task,result)
       }
     }finally{
       for(const path of staged)rmSync(path,{recursive:true,force:true})
     }
   }
   return result
 }
 const done=processRequest().then(reply=>{
   p.messages.push({text:reply});p.status='已完成'
 }).catch(e=>{
   p.status=cancelled?'已停止':'任务失败'
   p.messages.push({text:cancelled?'任务已停止。':String(e)})
   p.revision++
 }).finally(()=>{
   for(const task of tasks){
     if(task.state==='等待'||task.state==='执行中'){
       task.state='已停止';task.status=cancelled?'已停止':'本批次未完成'
     }
     store.saveTask(task)
   }
   p.busy=false
   update()
 })
 return {stop,done}
}
