import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'

import type {Session,SkillInfo} from './contracts.ts'
import {join,resolve} from 'node:path'
export type {Session,Project,Task,Feature} from './contracts.ts'
export interface Options {
 skills?:SkillInfo[]
 readonly?:boolean
 instructions?:string
 schema?:unknown
 onCommentary?:(id:string,text:string)=>void
}

const instructions = `你是 Playloom 游戏制作助手。用中文简洁沟通。当前目录是独立的游戏项目，只在这里工作，不提交代码。
用户要求制作或修改时，直接交付可玩的原创 Web 游戏，根目录 index.html，通过静态 HTTP 运行，资源相对路径，无构建步骤、无外部依赖。支持窗口缩放及触控。
同步维护 game-design.md。可调参数放在 config.json，游戏启动读取。需要专用关卡编辑器时提供 editor.html，通过相对地址 PUT config.json 写 JSON。只允许编辑器保存这个文件。不要访问平台 API。区分实际验证与未验证的结果。`

export function run(p:Session,cwd:string,prompt:string,images:string[],save:()=>void,options:Options={}){
 const child=spawn('codex',['app-server','--listen','stdio://'],{cwd,windowsHide:true})
 const send=(msg:unknown)=>child.stdin.write(JSON.stringify(msg)+'\n')
 const request=(id:number,method:string,params:unknown)=>send({id,method,params})
 let error='', done=false, turn='', stopping=false
 const output=new Map<string,number>()
 const commentary=new Set<string>()
 const skills=options.skills??[]
 const guidance=skills.length?'\n根据当前任务自主选择相关 Skill，先读取对应的 SKILL.md，再按需要读取引用文件。不必逐个读取。usedSkills 仅填写本轮实际采用的 Playloom Skill 名称，未使用则返回空数组。':'\n若结构中有 usedSkills，请返回空数组。'
 function finish(status:string){
   if(done)return
   done=true
   p.busy=false
   p.status=status
   p.revision++
   child.stdin.end()
   if(child.exitCode===null)child.kill()
   save()
 }
 child.stderr.on('data',b=>error=(error+b).slice(-500))
 child.on('error',e=>finish(e.message))
 child.stdin.on('error',e=>finish(e.message))
 child.on('close',code=>finish(stopping?'已停止':error||'Codex 意外退出 '+code))
 createInterface({input:child.stdout}).on('line',line=>{
   if(done)return
   let m
   try{m=JSON.parse(line)}catch{return}
   const {id,method,result,params:a}=m
   if(method && id!=null){
     send({id,error:{code:-32601,message:'Unsupported request'}})
     return
   }
   if(m.error){
     if(id===2&&p.thread)p.resumedFailed=true
     return finish(m.error.message)
   }
   if(a?.threadId&&a.threadId!==p.thread)return
   if(turn&&a?.turnId&&a.turnId!==turn)return
   if(id===1){
     send({method:'initialized',params:{}})
     if(skills.length){
       request(5,'skills/extraRoots/set',{extraRoots:skills.map(s=>s.path)})
       return
     }
   }
   if(id===1||id===5){
     request(2,p.thread?'thread/resume':'thread/start',{
       cwd,threadId:p.thread,sandbox:options.readonly?'read-only':'workspace-write',approvalPolicy:'never',
       developerInstructions:(options.instructions??instructions)+guidance,excludeTurns:p.thread?true:undefined
     })
   }else if(id===2){
     p.thread=result.thread.id
     p.status='正在构思'
     request(3,'turn/start',{threadId:p.thread,cwd,outputSchema:options.schema,input:[{type:'text',text:prompt},...images.map(path=>({type:'localImage',path}))]})
   }else if(id===3)turn=result.turn.id
   else if(method==='thread/tokenUsage/updated'&&a.tokenUsage.modelContextWindow){
     p.context=a.tokenUsage.last.totalTokens/a.tokenUsage.modelContextWindow
   }else if(method==='item/started'){
     const item=a.item
     if(item.type==='agentMessage'&&item.phase==='commentary')commentary.add(item.id)
     p.status=({commandExecution:'执行命令',fileChange:'修改文件',agentMessage:'正在回复',reasoning:'正在思考'} as Record<string,string>)[item.type]||'制作中'
   }else if(method==='item/agentMessage/delta'||(method==='item/completed'&&a.item.type==='agentMessage')){
     const key=a.itemId??a.item.id
     if(!output.has(key))output.set(key,p.messages.push({text:''})-1)
     const msg=p.messages[output.get(key)!]
     msg.text=a.delta!=null?msg.text+a.delta:a.item.text
     const completed=method==='item/completed'
     const phase=completed?a.item.phase:undefined
     if(commentary.has(key)||phase==='commentary'||(completed&&!phase&&!/^(?:[\[{]|```)/.test(msg.text.trimStart()))){
       options.onCommentary?.(key,msg.text)
     }
   }else if(method==='turn/plan/updated'){
     p.steps=a.plan.map((s:any)=>(s.status==='completed'?'✓ ':'○ ')+s.step)
   }else if(method==='item/completed'&&a.item.type==='commandExecution'&&a.item.exitCode===0){
     for(const action of a.item.commandActions??[]){
       if(action.type!=='read'||!action.path)continue
       const path=resolve(a.item.cwd||cwd,action.path).toLowerCase()
       const skill=skills.find(s=>join(s.path,'SKILL.md').toLowerCase()===path)
       if(skill&&!p.reads?.includes(skill.name))p.reads=[...p.reads??[],skill.name]
     }
   }else if(method==='item/completed' && a.item.type==='fileChange'){
     p.revision++
   }else if(method==='turn/completed'){
     return finish(a.turn.error?.message||(a.turn.status==='completed'?'已完成':a.turn.status==='interrupted'?'已停止':'生成失败'))
   }else return
   save()
 })
 request(1,'initialize',{clientInfo:{name:'playloom',version:'1.0.0'},capabilities:{experimentalApi:true}})
 return ()=>{
   stopping=true
   if(!turn)return finish('已停止')
   request(4,'turn/interrupt',{threadId:p.thread,turnId:turn})
   setTimeout(()=>finish('已停止'),4000).unref()
 }
}

