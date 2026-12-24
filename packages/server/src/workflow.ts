import {randomUUID} from 'node:crypto'
import {existsSync,mkdirSync,readFileSync,writeFileSync,copyFileSync,realpathSync,readdirSync,rmSync,renameSync} from 'node:fs'
import {join,dirname,resolve,sep} from 'node:path'
import {run,type Session,type Task,type Project,type Feature,type Options} from './codex.ts'
import {catalog} from './skills.ts'

const str={type:'string'}
const object=(properties:Record<string,unknown>)=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false})
const usedSkills={type:'array',items:str}
const planSchema=object({usedSkills,answer:str,tasks:{type:'array',items:object({
 feature:str,title:str,instruction:str,stage:{type:'integer'},files:{type:'array',items:str}
})}})
const memoryKeys=['design','architecture','art','modules','decisions'] as const
const resultSchema=object({usedSkills,reply:str,summary:str,design:str,architecture:str,art:str,modules:str,decisions:str})
type Result={reply:string,summary:string}&Record<typeof memoryKeys[number],string>
type Assignment={feature:string,title:string,instruction:string,stage:number,files:string[]}
type Plan={answer:string,tasks:Assignment[]}

const planner=`你是 Playloom 游戏主控。只读查看游戏目录并分派需求，不能修改文件。按提供的 schema 输出。
纯咨询直接填写 answer 并返回空 tasks。需要制作则填写 tasks。不要因为用户在询问而擅自修改。
feature 是持久功能名。每个独立活动、系统、玩法或独立新功能用独立、简短、稳定名称，如“冰雪节活动”。一个活动的奖励、时间、关卡、修复都归到此活动。结合已有功能列表和近期对话理解“它”“继续”等，命中已有功能必须精确复用原名。一个功能尽量一个任务。新建游戏的核心用“核心玩法”。不要按技术工种拆散同一个活动。
instruction 写清本任务目标、与其他任务的接口。独立任务用相同 stage，依赖前项时递增 stage。files 列出独占写入的相对文件路径，只能是具体文件，不能是目录或通配符。无法确定范围或需要删除文件就用空数组，平台会串行。不要安排额外集成任务，多任务后平台自动集成。`
const contract=`最终按 schema 输出，reply 是给用户的简洁中文结果，注明未验证部分。summary 是本功能的完整最新交接摘要，含关键文件、规则、进度与遗留问题，限 800 字。design 游戏设计、architecture 架构、art 美术、modules 模块索引、decisions 关键决策分别为项目长期记忆。没变化的字段返回空字符串，变化字段给出保留其他功能信息的完整更新版，每项限 1200 字。以实际文件和本轮要求为准，历史信息仅供参考。`

export function memory(base:string){
 const root=join(dirname(base),'.playloom','memory')
 return Object.fromEntries(memoryKeys.map(k=>{
   const file=join(root,k+'.md')
   return [k,existsSync(file)?readFileSync(file,'utf8'):'']
 }))
}
function record(base:string,task:Task){
 const folder=join(dirname(base),'.playloom','tasks')
 mkdirSync(folder,{recursive:true})
 const file=join(folder,task.id+'.json')
 writeFileSync(file+'.tmp',JSON.stringify(task))
 renameSync(file+'.tmp',file)
}
export function history(base:string){
 const folder=join(dirname(base),'.playloom','tasks')
 return existsSync(folder)?readdirSync(folder).filter(n=>n.endsWith('.json')).sort().reverse().map(n=>JSON.parse(readFileSync(join(folder,n),'utf8')) as Task):[]
}
export function interrupt(p:Project,base:string){
 for(const task of p.tasks??[]){
   if(task.state==='执行中'||task.state==='等待'){
     task.state='中断';task.status='服务重启';record(base,task)
   }
 }
 p.busy=false;p.status='上次任务已中断'
}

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

export function start(p:Project,base:string,text:string,images:string[],pin:string|undefined,save:()=>void,launch=run){
 const skills=catalog(dirname(base)).skills.filter(s=>s.enabled)
 const root=join(dirname(base),'.playloom')
 const features=p.features??=[]
 const tasks:Task[]=p.tasks=[]
 const active=new Set<()=>void>()
 let cancelled=false
 p.busy=true;p.status='规划中';p.steps=[]
 function update(){
   p.steps=tasks.map(t=>t.state+' · '+t.title)
   save()
 }
 function add(title:string,stage=0,files:string[]=[],feature?:string){
   const task:Task={id:Date.now()+'-'+randomUUID(),title,feature,stage,files,status:'等待',state:'等待',steps:[]}
   tasks.push(task)
   return task
 }
 function stop(){
   cancelled=true
   for(const cancel of [...active])cancel()
 }
 function call(task:Task,cwd:string,prompt:string,options:Options,thread?:string){
   return new Promise<Session>(resolve=>{
     const session:Session={thread,busy:true,messages:[],steps:[],status:'连接中',revision:0}
     const commentary=new Map<string,Project['messages'][number]>()
     task.available=skills.map(s=>s.name)
     task.state='执行中';task.status=session.status
     update()
     const cancel=launch(session,cwd,prompt,images,()=>{
       const changed=task.thread!==session.thread||task.status!==session.status||task.steps!==session.steps||task.reads!==session.reads
       task.reads=session.reads
       task.thread=session.thread
       task.status=session.status
       task.steps=session.steps
       if(!session.busy){
         active.delete(cancel)
         resolve(session)
       }else if(changed)update()
     },{...options,skills,onCommentary:(id,text)=>{
       const message=commentary.get(id)
       if(message)message.text=text
       else if(text.trim()){
         const entry={text,task:task.title}
         commentary.set(id,entry)
         p.messages.push(entry)
       }
     }})
     active.add(cancel)
   })
 }
 async function execute<T>(task:Task,cwd:string,prompt:string,options:Options,feature?:Feature):Promise<{value:T,session:Session}>{
   try{
     let thread=feature?.thread
     if(thread&&(feature?.context??0)>=.8){
       task.note='上下文达到 80%，已根据功能记忆新建线程'
       thread=undefined
     }
     let session=await call(task,cwd,prompt,options,thread)
     if(session.resumedFailed&&!cancelled){
       task.note='旧线程恢复失败，已根据功能记忆新建线程'
       session=await call(task,cwd,prompt,options)
     }
     if(cancelled||session.status!=='已完成')throw Error(session.status)
     const value=JSON.parse(session.messages.at(-1)?.text||'') as T & {usedSkills?:string[]}
     task.reported=skills.filter(s=>value.usedSkills?.includes(s.name)).map(s=>s.name)
     return {value,session}
   }catch(e){
     task.state=cancelled?'已停止':'失败'
     task.status=cancelled?'已停止':String(e)
     throw e
   }
 }
 function complete(task:Task,reply:string){
   task.state='完成';task.status='已完成';task.reply=reply
   record(base,task)
   update()
 }
 const context=()=>JSON.stringify({项目:p.name,记忆:memory(base),最近对话:p.messages.filter(m=>!m.task).slice(-7).map(m=>[m.user?'用户':'助手',m.text.slice(-1200)])})
 async function processRequest(){
   const control=add('需求分析与任务分派')
   const pinned=features.find(f=>f.id===pin)
   const {value:plan}=await execute<Plan>(control,base,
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
         const cwd=parallel?join(root,'staging',task.id):base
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
         const {value,session}=await execute<Result>(task,cwd,prompt,{schema:resultSchema,
           instructions:parallel?'你是 Playloom 游戏功能开发者。只在本次工作目录写入分配的文件，原工程只读。使用相对资源路径，静态 Web 游戏，无外部依赖。禁止提交。':undefined},feature)
         return {task,cwd,feature,value,session}
       }))
       const failed=outcomes.find(o=>o.status==='rejected')
       if(failed)throw failed.reason
       if(cancelled)throw Error('已停止')
       for(const o of outcomes){
         if(o.status!=='fulfilled')continue
         const {task,cwd,feature,value,session}=o.value
         if(parallel&&feature){
           const folder='features/'+feature.id
           task.files=[...new Set([...task.files,...ownedFiles(join(cwd,folder),folder+'/')])]
           transfer(cwd,base,task.files)
         }
         if(feature){
           feature.thread=session.thread;feature.context=session.context
           feature.summary=value.summary||feature.summary
           const doc=join(base,'features',feature.id,'design.md')
           mkdirSync(join(base,'features',feature.id,'assets'),{recursive:true})
           if(!existsSync(doc))writeFileSync(doc,'# '+feature.name+'\n\n'+feature.summary)
         }
         if(!parallel){
           mkdirSync(join(root,'memory'),{recursive:true})
           for(const key of memoryKeys)if(value[key]?.trim())writeFileSync(join(root,'memory',key+'.md'),value[key])
         }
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
     record(base,task)
   }
   p.busy=false
   update()
 })
 return {stop,done}
}
