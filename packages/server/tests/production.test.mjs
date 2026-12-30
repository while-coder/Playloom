import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync,existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {ProjectManager} from '../src/project/projectManager.ts'
import {playtest} from '../src/project/playtest.ts'
import {assessArt} from '../src/project/artReview.ts'

function artReport(failed=false,resolved=[]){
 const checks={}
 for(const name of ['风格与构图','模型与材质','场景与光影','实机清晰度']){
   const pass=!failed||name!=='模型与材质'
   checks[name]={passed:pass,evidence:pass?'主体清晰':'岩石重复',fix:pass?'':'重做岩石',files:pass?[]:['assets/rock.png']}
 }
 return {checks,resolved}
}

test('art issues survive omitted findings and unverified closures',()=>{
 const shots=['current.png']
 const {open}=assessArt(artReport(true),[],shots,1)
 const fix={id:open[0].id,screenshot:'old.png',evidence:'岩石已重做'}
 assert.equal(assessArt(artReport(),open,shots,2).passed,false)
 assert.equal(assessArt(artReport(false,[fix]),open,shots,2).passed,false)
 assert.equal(assessArt(artReport(false,[{...fix,screenshot:shots[0]}]),open,shots,2).passed,true)
 assert.equal(assessArt(artReport(),[],[],2).passed,false)
})

test('3D production repairs assets before bulk work and blocks final visual regression despite gameplay approval',{timeout:45000},async t=>{
 const {manager,project,root}=setup(t)
 project.state.concept.proposal={engine:'Three.js'}
 manager.settings(null,{parallelism:1,retries:0,polish:1})
 const calls=[]
 let reviews=0,owner
 t.mock.method(project.codex,'get',saverId=>({saverId,async send({kind,cwd,images,prompt,options}){
   const readOnly=['planner','review','artReview'].includes(kind)
   assert.equal(!!options.readonly,readOnly)
   assert.equal(options.instructions.includes('本轮使用完全访问模式'),!readOnly)
   calls.push(kind)
   if(kind==='planner')return success(JSON.stringify({tasks:[job('rock','resource',0),job('game')]}))
   if(kind==='assets'){
     owner??=saverId
     assert.equal(saverId,owner)
     mkdirSync(join(cwd,'assets'),{recursive:true})
     writeFileSync(join(cwd,'assets/rock.png'),reviews?'fixed':'old')
     const rock=project.assets().filter(f=>f.name==='assets/rock.png')
     assert.equal(rock.length,1)
     assert.ok(rock[0].staging)
     if(reviews)assert.equal(readFileSync(join(project.store.gameFolder,'assets/rock.png'),'utf8'),'old')
     return success('岩石')
   }
   if(kind==='artReview'){
     reviews++
     if(reviews===2){
       assert.match(prompt,/1-模型与材质/)
       return success(JSON.stringify(artReport(false,[{id:'1-模型与材质',screenshot:images.at(-1).name,evidence:'岩石不再重复'}])))
     }
     if(reviews===3)assert.equal(images.length,4)
     return success(JSON.stringify(artReport(true)))
   }
   if(kind==='feature'){
     assert.equal(readFileSync(join(cwd,'assets/rock.png'),'utf8'),'fixed')
     return success('game')
   }
   if(kind==='review')return success(JSON.stringify({passed:true,observations:'可玩',issues:[]}))
   writeFileSync(join(cwd,'index.html'),'<main>scene</main>')
   return success(JSON.stringify({reply:'done',actions:[]}))
 }}))
 await run(project)
 assert.deepEqual(calls,['planner','assets','integration','artReview','assets','polish','artReview','feature','integration','artReview','review'])
 assert.equal(project.state.status,'任务失败')
 assert.match(project.state.messages.at(-1).text,/重做岩石/)
 assert.equal(project.state.productionPending,true)
 const resumed=new ProjectManager(root).get(project.state.id)
 const resumedCalls=[]
 t.mock.method(resumed.codex,'get',saverId=>({saverId,async send({kind,images,prompt}){
   resumedCalls.push(kind)
   if(kind==='assets'){
     assert.equal(saverId,owner)
     return success('修复')
   }
   if(kind==='polish')return {goalStop:'budgetLimited',messages:[],steps:[]}
   throw Error('重复执行 '+kind)
 }}))
 await run(resumed)
 assert.equal(resumed.state.status,'制作暂停')
 const finish=new ProjectManager(root).get(project.state.id)
 t.mock.method(finish.codex,'get',saverId=>({saverId,async send({kind,images,prompt}){
   resumedCalls.push(kind)
   if(kind==='polish')return success(JSON.stringify({reply:'done',actions:[]}))
   if(kind==='artReview'){
     assert.match(prompt,/1-模型与材质/)
     return success(JSON.stringify(artReport(false,[{id:'1-模型与材质',screenshot:images.at(-1).name,evidence:'重新制作岩石'}])))
   }
   return success(JSON.stringify({passed:true,observations:'可玩',issues:[]}))
 }}))
 await run(finish)
 assert.deepEqual(resumedCalls,['assets','polish','polish','artReview','review'])
 assert.equal(finish.state.status,'已完成')
 assert.equal(finish.state.productionPending,false)
})

function setup(t){
 const root=mkdtempSync(join(tmpdir(),'playloom-limits-'))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 const manager=new ProjectManager(root)
 const project=manager.get(manager.create('test').id)
 Object.assign(project.state,{concept:{phase:'approved'},productionPending:true})
 return {root,manager,project}
}
function job(name,kind='feature',stage=1){
 return {feature:name,title:name,kind,stage,instruction:name,files:[kind==='feature'?name+'.js':'assets/'+name+'.png']}
}
const success=text=>({status:'已完成',steps:[],messages:[{text}]})
async function run(project){
 project.resume()
 while(project.state.busy)await delay(5)
}

test('settings persist, workers refill free slots and optional resource failures stay isolated',{timeout:10000},async t=>{
 const {manager,root,project}=setup(t)
 assert.deepEqual(manager.settings().limits,{parallelism:6,retries:3,polish:5})
 const limits={parallelism:2,retries:0,polish:0}
 manager.settings(123,limits)
 assert.deepEqual(new ProjectManager(root).settings().limits,limits)
 const jobs=[job('hero','resource'),job('sound','optionalResource'),job('ui'),job('game','feature',2)]
 const calls=[]
 let active=0,peak=0,uiSawHero=false
 let release
 const gate=new Promise(resolve=>{release=resolve})
 const long='x'.repeat(5000)+'保留末尾'
 project.state.messages.push({user:true,text:long})
 t.mock.method(project.codex,'get',saverId=>({saverId,async send({kind,title,prompt,cwd}){
   calls.push(title)
   if(kind==='planner'){
     assert.ok(prompt.includes(long))
     return success(JSON.stringify({tasks:jobs}))
   }
   active++
   peak=Math.max(active,peak)
   try{
     if(kind==='assets'){
       mkdirSync(join(cwd,'assets'),{recursive:true})
       writeFileSync(join(cwd,'assets',title+'.png'),title)
       if(title==='sound')return {goalStop:'blocked',steps:[],messages:[]}
       await gate
       return success(long)
     }
     if(title==='ui'){
       uiSawHero=active===2
       release()
       writeFileSync(join(cwd,'internal.txt'),'private')
       const drafts=project.assets().filter(f=>f.staging)
       assert.deepEqual(drafts.map(f=>f.name),['assets/hero.png'])
       assert.throws(()=>project.draftFolder(drafts[0].staging,'internal.txt'))
       assert.throws(()=>project.draftFolder(drafts[0].staging,'../project.json'))
       assert.ok(!project.files().some(f=>f.name==='assets/hero.png'))
       writeFileSync(join(cwd,'ui.js'),'ui')
       return success('ui')
     }
     if(title==='game'){
       assert.ok(prompt.includes(long))
       assert.match(prompt,/可选资源已跳过/)
       assert.equal(project.store.drafts.size,0)
       assert.ok(project.assets().some(f=>f.name==='assets/hero.png'&&!f.staging))
       assert.equal(readFileSync(join(cwd,'assets/hero.png'),'utf8'),'hero')
       assert.equal(existsSync(join(cwd,'assets/sound.png')),false)
       return success('done')
     }
     return {goalStop:'budgetLimited',steps:[],messages:[]}
   }finally{active--}
 }}))
 await run(project)
 assert.equal(peak,2)
 assert.ok(uiSawHero)
 assert.deepEqual(calls,['需求分析与任务分派','hero','sound','ui','game','集成与验证'])
 assert.equal(project.state.tasks.find(t=>t.title==='sound').state,'已跳过')
 assert.equal(project.state.status,'制作暂停')
 assert.equal(project.state.tasks.at(-1).state,'已停止')
})

test('optional resources cannot bypass budget, usage or user pauses; required assets block',{timeout:10000},async t=>{
 for(const reason of ['budgetLimited','usageLimited','paused','blocked']){
   const {project}=setup(t)
   const jobs=[job('sprite',reason==='blocked'?'resource':'optionalResource'),job('game','feature',2)]
   t.mock.method(project.codex,'get',saverId=>({saverId,async send({kind}){
     if(kind==='planner')return success(JSON.stringify({tasks:jobs}))
     return {goalStop:reason,steps:[],messages:[]}
   }}))
   await run(project)
   assert.equal(project.state.status,'制作暂停')
   assert.equal(project.state.tasks[1].state,'已停止')
   assert.equal(project.state.tasks[2].saverId,undefined)
 }
})

test('replay supports touch, multiple screens and evidence beyond step 16',{timeout:30000},async t=>{
 const {root}=setup(t)
 writeFileSync(join(root,'index.html'),'<meta name="viewport" content="width=device-width"><style>body{margin:0;background:white}</style><script>document.ontouchstart=()=>document.body.style.background="red"</script>')
 const actions=Array.from({length:18},()=>({action:'wait',ms:0}))
 actions.push({action:'screenshot',ms:0},{action:'device',key:'portrait',ms:0},{action:'click',x:.5,y:.5,ms:50},
   {action:'drag',x:.5,y:.5,toX:.3,toY:.3,ms:0},{action:'screenshot',ms:0})
 const {images,errors}=await playtest(root,join(root,'shots'),actions,new AbortController().signal)
 assert.deepEqual(errors,[])
 assert.equal(images.length,6)
 assert.equal(images[1].name,'desktop-1-step-19.png')
 assert.equal(readFileSync(images[0].path).readUInt32BE(16),1280)
 assert.equal(readFileSync(images[3].path).readUInt32BE(16),390)
 assert.notDeepEqual(readFileSync(images[3].path),readFileSync(images[4].path))
})

test('blocked mixed asset jobs preserve independent work and resume in place with scoped code permissions',{timeout:10000},async t=>{
 const {project,manager,root}=setup(t)
 manager.settings(null,{parallelism:1,retries:1,polish:0})
 const ocean=job('ocean','resource')
 ocean.files.push('assets/ocean.js')
 const jobs=[ocean,job('boat','resource'),job('game','feature',2)]
 const calls=[]
 t.mock.method(project.codex,'get',saverId=>({saverId,async send({kind,title,cwd,options}){
   if(kind==='planner')return success(JSON.stringify({tasks:jobs}))
   calls.push(title)
   mkdirSync(join(cwd,'assets'),{recursive:true})
   writeFileSync(join(cwd,'assets',title+'.png'),title)
   if(title==='ocean')return {goalStop:'blocked',steps:[],messages:[{text:'缺少模块'}]}
   assert.match(options.instructions,/编写和运行代码/)
   assert.doesNotMatch(options.instructions,/不写代码/)
   writeFileSync(join(cwd,'helper.js'),'temporary')
   return success('boat')
 }}))
 await run(project)
 assert.deepEqual(calls,['ocean','boat'])
 assert.equal(project.state.status,'制作暂停')
 assert.equal(project.state.tasks[2].status,'等待同批任务合入')
 assert.equal(existsSync(join(project.store.gameFolder,'assets/boat.png')),false)
 const resumed=new ProjectManager(root).get(project.state.id)
 t.mock.method(resumed.codex,'get',saverId=>({saverId,async send({kind,title,cwd,options,prompt}){
   calls.push(title)
   if(kind==='feature'){
     assert.equal(existsSync(join(cwd,'helper.js')),false)
     assert.equal(readFileSync(join(cwd,'assets/boat.png'),'utf8'),'boat')
     assert.equal(readFileSync(join(cwd,'assets/ocean.js'),'utf8'),'export {}')
     return {goalStop:'paused',steps:[],messages:[]}
   }
   assert.match(options.instructions,/在工作区安装所需依赖/)
   assert.match(prompt,/assets\/ocean.js/)
   assert.doesNotMatch(options.instructions,/不写代码/)
   assert.equal(readFileSync(join(cwd,'assets/ocean.png'),'utf8'),'ocean')
   if(calls.length===4){
     assert.match(prompt,/未交付配套代码/)
     writeFileSync(join(cwd,'assets/ocean.js'),'export {}')
   }
   return success('ocean')
 }}))
 await run(resumed)
 assert.deepEqual(calls,['ocean','boat','ocean','ocean','game'])
 assert.equal(resumed.state.tasks[1].retries,1)
 assert.equal(resumed.state.tasks[2].state,'完成')
 assert.equal(resumed.state.status,'制作暂停')
})
