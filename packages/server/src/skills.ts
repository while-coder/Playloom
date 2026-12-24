import {existsSync,mkdirSync,readFileSync,readdirSync,writeFileSync} from 'node:fs'
import {homedir} from 'node:os'
import {join,resolve} from 'node:path'
import {parse} from 'yaml'
import type {SkillInfo} from './contracts.ts'

const application=resolve(import.meta.dirname,'../../..')
export function catalog(project?:string,app=application,user=join(homedir(),'.playloom','skills')){
 const global=join(app,'.playloom')
 const local=project?join(project,'.playloom'):undefined
 const sources=[
   ['内置',join(app,'skills')],
   ['用户',user],
   ['项目',local&&join(local,'skills')]
 ] as const
 const dirs=new Map<string,{source:SkillInfo['source'],path:string,description:string}>()
 const errors:string[]=[]
 for(const [source,root] of sources){
   if(!root||!existsSync(root))continue
   for(const entry of readdirSync(root,{withFileTypes:true})){
     const path=join(root,entry.name)
     const file=join(path,'SKILL.md')
     if(!entry.isDirectory()||!existsSync(file))continue
     try{
       const front=readFileSync(file,'utf8').match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)
       const meta=front&&parse(front[1])
       if(!meta?.name||typeof meta.name!=='string'||typeof meta.description!=='string')throw Error('缺少 name 或 description')
       dirs.set(meta.name,{source,path,description:meta.description})
     }catch(e){errors.push(file+' '+String(e))}
   }
 }
 const file=(dir:string)=>join(dir,'skills.json')
 function overrides(dir?:string):Record<string,boolean>{
   return dir&&existsSync(file(dir))?JSON.parse(readFileSync(file(dir),'utf8')):{}
 }
 const defaults=overrides(global),changes=overrides(local)
 const skills:SkillInfo[]=Array.from(dirs,([name,info])=>({
   name,...info,enabled:changes[name]??defaults[name]??true,custom:changes[name]!=null
 }))
 return {skills,errors}
}

export function configure(name:string,enabled:boolean|null,project?:string,app=application){
 const dir=join(project||app,'.playloom')
 const file=join(dir,'skills.json')
 const settings=existsSync(file)?JSON.parse(readFileSync(file,'utf8')):{}
 if(enabled===null)delete settings[name]
 else settings[name]=enabled
 mkdirSync(dir,{recursive:true})
 writeFileSync(file,JSON.stringify(settings,null,2))
}
