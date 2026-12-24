import {createServer,type IncomingMessage,type ServerResponse} from 'node:http'
import {readFileSync,writeFileSync,existsSync,mkdirSync,readdirSync,realpathSync,statSync,renameSync} from 'node:fs'
import {resolve,join,sep,extname} from 'node:path'
import {randomUUID} from 'node:crypto'
import {zipSync} from 'fflate'
import type {Project} from './codex.ts'
import {history,interrupt,memory,start} from './workflow.ts'
import {catalog,configure} from './skills.ts'

const host='127.0.0.1',port=Number(process.env.PORT||4173)
const root=resolve(process.env.PLAYLOOM_DATA||join(import.meta.dirname,'../../../games'))
const frontend=resolve(import.meta.dirname,'../../..',process.env.PLAYLOOM_DIST||'dist')
const projects=new Map<string,Project>(), stops=new Map<string,()=>void>()
const previews=new Map<string,string>()
const folders=new Map<string,string>()
const dir=(id:string)=>join(folders.get(id)!,'game')
function persist(p:Project){
 const file=join(folders.get(p.id)!,'project.json')
 writeFileSync(file+'.tmp',JSON.stringify(p))
 renameSync(file+'.tmp',file)
}
function create(name:string){
 const id=randomUUID()
 const stem=name.trim().replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').replace(/[. ]+$/,'')||'游戏项目'
 let folder=join(root,stem)
 for(let n=2;existsSync(folder);n++)folder=join(root,stem+' ('+n+')')
 mkdirSync(folder)
 folders.set(id,folder)
 mkdirSync(dir(id))
 const p:Project={id,name,messages:[],busy:false,status:'',steps:[],revision:0}
 projects.set(id,p)
 persist(p)
 return p
}
mkdirSync(root,{recursive:true})
for(const entry of readdirSync(root,{withFileTypes:true})){
 if(!entry.isDirectory())continue
 const folder=join(root,entry.name)
 const file=join(folder,'project.json')
 if(!existsSync(file)||!existsSync(join(folder,'game')))continue
 const p:Project=JSON.parse(readFileSync(file,'utf8'))
 folders.set(p.id,folder)
 if(p.busy){interrupt(p,dir(p.id));persist(p)}
 projects.set(p.id,p)
}

const types:Record<string,string>={html:'text/html',css:'text/css',js:'text/javascript',mjs:'text/javascript',json:'application/json',md:'text/plain',svg:'image/svg+xml',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',png:'image/png',gif:'image/gif',mp3:'audio/mpeg',wav:'audio/wav',ogg:'audio/ogg',glb:'model/gltf-binary',gltf:'model/gltf+json',wasm:'application/wasm',woff2:'font/woff2'}
function files(base:string,path=''):string[]{
 return readdirSync(join(base,path),{withFileTypes:true}).flatMap(e=>{
   if(e.name.startsWith('.')||e.name==='node_modules')return []
   const name=path+e.name
   return e.isDirectory()?files(base,name+'/'):e.isFile()?[name]:[]
 })
}
function local(base:string,path:string){
 const target=resolve(base,path)
 if(!target.startsWith(base+sep)||!realpathSync(target).startsWith(realpathSync(base)+sep))throw Error('文件不可访问')
 return target
}
function serve(res:ServerResponse,base:string,path:string){
 const file=local(base,path||'index.html')
 const mime=types[extname(file).slice(1).toLowerCase()]||'application/octet-stream'
 res.setHeader('Content-Type',mime)
 res.end(readFileSync(file))
}
async function body(req:IncomingMessage){
 const parts=[]
 for await(const chunk of req)parts.push(chunk)
 return Buffer.concat(parts)
}
function listen(num:number,handler:(req:IncomingMessage,res:ServerResponse,path:string)=>Promise<void>){
 const server=createServer(async(req,res)=>{
   res.setHeader('Cache-Control','no-store')
   try{
     const address=server.address() as import('node:net').AddressInfo
     const expected=host+':'+address.port
     if(req.headers.host!==expected||(req.method!=='GET'&&req.headers.origin!=='http://'+expected)){
       res.writeHead(403).end();return
     }
     await handler(req,res,decodeURIComponent(req.url!.split('?')[0].slice(1)))
   }catch(e){
     res.writeHead(400).end((e as Error).message)
   }
 })
 return server.listen(num,host)
}
async function preview(p:Project){
 if(previews.has(p.id))return previews.get(p.id)!
 const base=dir(p.id)
 const server=listen(0,async(req,res,path)=>{
   res.setHeader('Content-Security-Policy',"default-src 'self' data: blob: 'unsafe-inline' 'unsafe-eval'; frame-ancestors http://"+host+":"+port)
   if(req.method==='PUT'&&path==='config.json'){
     const config=JSON.parse((await body(req)).toString())
     if(p.busy)throw Error('制作中')
     writeFileSync(local(base,path),JSON.stringify(config,null,2))
     p.revision++;persist(p);res.end();return
   }
   serve(res,base,path)
 })
 await new Promise<void>(ok=>server.once('listening',ok))
 const url='http://'+host+':'+(server.address() as import('node:net').AddressInfo).port+'/'
 previews.set(p.id,url)
 return url
}

listen(port,async(req,res,path)=>{
 if(!path.startsWith('api/')){
   res.setHeader('X-Frame-Options','DENY')
   serve(res,frontend,path)
   return
 }
 res.setHeader('Content-Type','application/json')
 const [,id,action]=path.split('/')
 const post=req.method==='POST'
 const data=post&&action!=='upload'?JSON.parse((await body(req)).toString()):{}
 if(id==='skills'||action==='skills'){
   const project=id==='skills'?undefined:folders.get(id)
   if(id!=='skills'&&!project)throw Error('项目不存在')
   if(post)configure(data.name,data.enabled,project)
   res.end(JSON.stringify(catalog(project)))
   return
 }
 if(!id){
   res.end(JSON.stringify(post?create(data.name):Array.from(projects.values(),({id,name,busy})=>({id,name,busy}))))
   return
 }
 const p=projects.get(id)
 if(!p)throw Error('项目不存在')
 const base=dir(id)
 if(post){
   if(action==='stop')stops.get(id)?.()
   else if(action==='name')p.name=data.name
   else if(p.busy)throw Error('当前任务尚未完成')
   else if(action==='chat'){
     const images:string[]=data.images||[]
     const paths=images.map(x=>local(base,x))
     p.messages.push({user:true,text:data.text,images})
     const job=start(p,base,data.text,paths,data.feature,()=>{if(!p.busy)stops.delete(id);persist(p)})
     stops.set(id,job.stop)
   }else if(action==='upload'){
     const feature=p.features?.find(f=>f.id===req.headers.feature)
     const prefix=feature?'features/'+feature.id+'/assets/':''
     const name=prefix+randomUUID()+'-'+decodeURIComponent(req.headers.filename as string).replace(/[\\/:*?"<>|]/g,'_')
     const content=await body(req)
     if(p.busy)throw Error('当前任务尚未完成')
     mkdirSync(join(base,prefix),{recursive:true})
     writeFileSync(join(base,name),content,{flag:'wx'})
     p.revision++
     persist(p);res.end(JSON.stringify(name));return
   }else if(action==='save'){
     writeFileSync(local(base,data.path),data.text)
     p.revision++
   }
   persist(p)
 }else if(action==='progress'){
   const messageStart=Math.max(0,p.messages.findLastIndex(message=>message.user))
   res.end(JSON.stringify({busy:p.busy,status:p.status,steps:p.steps,tasks:p.tasks,messageStart,messages:p.messages.slice(messageStart)}))
   return
 }else if(action==='history'){
   res.end(JSON.stringify({tasks:history(base),memory:memory(base)}))
   return
 }else if(action==='zip'){
   res.setHeader('Content-Type','application/zip')
   res.setHeader('Content-Disposition','attachment; filename=game.zip')
   res.end(zipSync(Object.fromEntries(files(base).map(x=>[x,readFileSync(local(base,x))]))))
   return
 }else if(action==='file'){
   res.end(JSON.stringify(readFileSync(local(base,path.slice(('api/'+id+'/file/').length)),'utf8')))
   return
 }
 const url=await preview(p)
 res.end(JSON.stringify({...p,url,files:files(base).map(name=>({name,size:statSync(join(base,name)).size}))}))
}).once('listening',()=>console.log('Playloom http://'+host+':'+port))


