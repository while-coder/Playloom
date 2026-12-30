import assert from 'node:assert/strict'
import childProcess from 'node:child_process'
import {syncBuiltinESMExports} from 'node:module'
import {existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {test} from 'node:test'
import {setTimeout as delay} from 'node:timers/promises'
import {ProjectManager} from '../src/project/projectManager.ts'
import {PlayloomServer} from '../src/httpServer.ts'

function setup(t) {
  const root = mkdtempSync(join(tmpdir(), 'playloom-'))
  t.after(() => rmSync(root, {recursive: true, force: true}))
  const games = join(root, 'games')
  return {root, games, projects: new ProjectManager(games)}
}

test('production resumes failed parallel work without rerunning successful peers', {timeout:10000}, async t => {
  const {games,projects}=setup(t)
  const id=projects.create('resume').id
  const project=projects.get(id)
  Object.assign(project.state,{concept:{phase:'approved'},productionPending:true})
  const calls=[]
  const assignment=name=>({kind:'feature',feature:name,title:name,instruction:'build '+name,files:[name+'.js'],stage:1})
  const success=value=>({status:'已完成',messages:[{text:JSON.stringify(value)}],steps:[]})
  const mockThread={
    async send({kind,title,prompt,cwd,options}){
      calls.push(title)
      if(kind==='planner'){
        assert.equal(options.goal,undefined)
        if(calls.length===1)return success({tasks:[]})
        return success({tasks:[assignment('left'),assignment('right')]})
      }
      if(title==='right'){
        writeFileSync(join(cwd,'right.js'),'partial')
        throw Error('offline')
      }
      writeFileSync(join(cwd,'left.js'),'left')
      return success({reply:'done',summary:'left finished'})
    },
  }
  t.mock.method(project.codex,'get',saverId=>({...mockThread,saverId}))
  project.resume()
  while(project.state.busy)await delay(5)
  assert.deepEqual(calls,['需求分析与任务分派','需求分析与任务分派','left','right','right','right','right'])
  assert.deepEqual(project.state.messages.filter(m=>m.phase==='retry' && m.task==='right').map(m=>m.retry),[1,2,3])
  assert.equal(project.state.tasks[0].retries,1)
  assert.equal(project.state.tasks[0].state,'完成')
  assert.equal(existsSync(join(project.store.gameFolder,'left.js')),false)
  const resumed=new ProjectManager(games).get(id)
  calls.length=0
  let interrupt
  t.mock.method(resumed.codex,'get',saverId=>({
    saverId,
    async send({title,kind,cwd,prompt}){
      calls.push(title)
      if(kind==='integration'){
        assert.match(prompt,/left finished/)
        return new Promise(resolve=>{interrupt=()=>resolve({status:'已停止',steps:[]})})
      }
      assert.equal(readFileSync(join(cwd,'right.js'),'utf8'),'partial')
      writeFileSync(join(cwd,'right.js'),'right')
      return success({reply:'done',summary:'right finished'})
    },
    stop(){interrupt()},
  }))
  resumed.resume()
  while(resumed.state.busy&&!interrupt)await delay(5)
  resumed.stop()
  while(resumed.state.busy)await delay(5)
  assert.equal(resumed.state.status,'已停止')
  assert.deepEqual(calls,['right','集成与验证'])
  assert.equal(resumed.readFile('left.js'),'left')
  assert.deepEqual(resumed.history().tasks.filter(t=>t.title==='right').map(t=>t.state).sort(),['失败','完成'].sort())
  assert.equal(resumed.readFile('right.js'),'right')
})

test('workflows link savers across restarts and moves', {timeout: 60000}, async t => {
  const {root, games, projects} = setup(t)
  const codex = projects.get(projects.create('left').id).codex
  const right = projects.get(projects.create('right').id)
  assert.notEqual(codex, right.codex)
  const fixture = join(root, 'codex.cjs')
  const spawn = childProcess.spawn
  const mock = t.mock.method(childProcess, 'spawn', (command, args, options) => {
    if(command!=='codex')return spawn(command,args,options)
    return spawn(process.execPath, [fixture, ...args], options)
  })
  syncBuiltinESMExports()
  t.after(() => {mock.mock.restore(); syncBuiltinESMExports()})
  writeFileSync(fixture, `
const send = msg => console.log(JSON.stringify(msg))
const assignment = {kind:'feature',feature:'game',title:'work',instruction:'build',files:[],stage:1}
let thread, goal, resumed, sandbox, continued=false
require('node:readline').createInterface({input:process.stdin}).on('line', async line => {
  const {id,method,params} = JSON.parse(line)
  if(process.env.PLAYLOOM_TEST_MODEL && (id===2||id===3) && params.model!==process.env.PLAYLOOM_TEST_MODEL)
    throw Error('wrong model for '+method)
  if (id===1 || id===5) send({id,result:{}})
  if (id===2) {
    sandbox=params.sandbox
    if(params.approvalPolicy!=='never')throw Error('wrong approval policy')
    resumed=!!params.threadId
    if (params.threadId === 'expired') return send({id,error:{message:'expired'}})
    thread = params.threadId || require('node:crypto').randomUUID()
    send({id,result:{thread:{id:thread}}})
  }
  if (method==='turn/interrupt') {
    send({method:'turn/completed',params:{turn:{status:'interrupted'}}})
  }
  if (method==='turn/steer') {
    const text = params.input[0].text
    if (params.threadId!==thread || params.expectedTurnId!=='active' || params.input[0].type!=='text')
      return send({id,error:{message:'wrong target'}})
    if (text==='reject') return send({id,error:{message:'steer rejected'}})
    if (text==='stale') return send({id,result:{turnId:'old'}})
    if (text==='hold') return
    send({id,result:{turnId:'active'}})
    if (text==='finish') {
      send({method:'item/completed',params:{item:{type:'agentMessage',id:'message',text:'done'}}})
      send({method:'turn/completed',params:{turn:{status:'completed'}}})
    }
  }
  if (method==='thread/goal/set') {
    if(params.tokenBudget!==(params.objective==='limited'?12345:null))throw Error('wrong budget')
    goal=params
    if(goal.objective.startsWith('角色资源')){
      const fs=require('node:fs')
      fs.mkdirSync('assets',{recursive:true})
      fs.writeFileSync('assets/hero.png','hero')
    }
    send({id,result:{goal}})
    send({method:'turn/completed',params:{turn:{id:'work',status:'completed'}}})
    return
  }
  if (method==='thread/goal/get') {
    if(goal.objective==='limited')return send({id,result:{goal:{status:'budgetLimited'}}})
    if(goal.objective==='blocked')return send({id,result:{goal:{status:'blocked'}}})
    if(!continued){
      continued=true
      send({id,result:{goal:{status:'active'}}})
      send({method:'turn/started',params:{turn:{id:'continue'}}})
      send({method:'item/completed',params:{item:{type:'agentMessage',id:'final',phase:'final_answer',text:'已完成实际开发'}}})
      send({method:'turn/completed',params:{turn:{id:'continue',status:'completed'}}})
    }else send({id,result:{goal:{status:'complete'}}})
    return
  }
  if (id===3) {
    const fields=params.outputSchema?.properties
    const readOnly=!!(fields?.questions||fields?.engine||fields?.tasks||fields?.passed)
    if(sandbox!==(readOnly?'read-only':'danger-full-access'))throw Error('wrong thread sandbox')
    if(params.sandboxPolicy?.type!==(readOnly?'readOnly':'dangerFullAccess'))throw Error('wrong turn sandbox')
    if(readOnly && params.sandboxPolicy.networkAccess!==false)throw Error('wrong read-only network policy')
    if(params.input[0].text.includes('原生 Goal')||['blocked','limited'].includes(params.input[0].text)){
      send({id,result:{turn:{id:'work'}}})
      return
    }
    if (params.input[0].text === 'pause') return
    if (params.input[0].text === 'steer-test') {
      send({method:'turn/started',params:{threadId:thread,turn:{id:'active'}}})
      send({id,result:{turn:{id:'active'}}})
      return
    }
    const schema = params.outputSchema?.properties
    if(goal&&!schema)throw Error('unexpected extra report')
    const plan = schema?.tasks
    if (schema?.questions && process.argv.includes('web_search="live"')) {
      const item={type:'commandExecution',id:'cmd',command:'node check.js --token=private'}
      send({method:'turn/plan/updated',params:{plan:[{step:'检查素材',status:'inProgress'}]}})
      send({method:'item/started',params:{item}})
      if(params.input[0].text.includes('stop-tools')) return
      await new Promise(resolve=>setTimeout(resolve,100))
      send({method:'item/completed',params:{item:{...item,exitCode:1,aggregatedOutput:'private'}}})
      if (!schema.reply) send({method:'item/completed',params:{item:{type:'webSearch',id:'search',query:'游戏玩法'}}})
      send({method:'item/completed',params:{item:{type:'fileChange',id:'files',changes:[{kind:{type:'add'},path:process.cwd()+'/game.js'}]}}})
      send({method:'turn/plan/updated',params:{plan:[{step:'检查素材',status:'completed'}]}})
      send({method:'item/completed',params:{item:{type:'agentMessage',phase:'commentary',id:'progress',text:'已检查素材'}}})
    }
    if (schema?.note && !schema.files && !process.env.PLAYLOOM_TEST_NO_IMAGE) {
      require('node:fs').writeFileSync('concept.png', Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64'))
    }
    const value = schema?.questions ? {research:'参考玩法',sources:['https://example.org','javascript:bad'],questions:[
      {title:'视角',options:['2D','3D'],multiple:false},
      {title:'目标设备',options:['手机','电脑'],multiple:true},
    ]} :
      schema?.engine ? {engine:'Phaser',reason:'2D',introduction:'跳跃',assets:'精灵',visual:'剪纸'} :
      schema?.note ? {files:[],note:'绘制'} : plan ? {tasks:[assignment],answer:''} : {summary:'ok',reply:'done'}
    if(plan && goal)throw Error('planner must use direct structured output')
    if(plan && params.input[0].text.includes('必须安排 feature'))value.tasks.unshift({kind:'resource',feature:'美术',title:'角色资源',instruction:'hero',files:['assets/hero.png'],stage:0})
    if(plan && process.env.PLAYLOOM_EMPTY_PLAN)value.tasks=[]
    if (schema?.questions && schema.reply) {
      value.reply = '已补充平板选项。'
      value.research = ''
      value.sources = ['https://example.net']
      value.questions[1].options.push('平板')
    }
    if (plan && params.input[0].text.includes('multi-task')) {
      value.tasks.push({...value.tasks[0],feature:'shop',title:'shop'})
    }
    if(schema?.actions){
      if(!goal||!continued)throw Error('expected completed Goal')
      require('node:fs').writeFileSync('index.html','<button onclick="document.body.textContent=123">start</button>')
      value.actions=[{action:'click',x:0.02,y:0.02,ms:10}]
    }
    if(schema?.passed){
      const images=params.input.filter(i=>i.type==='localImage')
      const fs=require('node:fs')
      const shots=images.slice(-2).map(i=>fs.readFileSync(i.path))
      if(images.length!==3||shots[0].equals(shots[1]))throw Error('missing screenshot evidence')
      value.passed=resumed && !process.env.PLAYLOOM_FAIL_REVIEW
      value.observations='实机画面'
      value.issues=value.passed?[]:[{category:'美术',evidence:'轮廓相同',fix:'调整造型'}]
    }
    send({method:'thread/tokenUsage/updated',params:{tokenUsage:{last:{totalTokens:params.input[0].text.includes('rotate')?85:20},modelContextWindow:100}}})
    send({method:'item/completed',params:{item:{type:'agentMessage',id:'message',text:schema?JSON.stringify(value):'已完成修改'}}})
    send({method:'turn/completed',params:{turn:{status:'completed'}}})
  }
})
`, {mode: 0o755})
  const blocked=await codex.create().send({kind:'feature',title:'blocked',taskId:'blocked',cwd:root,prompt:'blocked',images:[],options:{goal:'blocked'}})
  assert.equal(blocked.goalStop,'blocked')
  assert.match(blocked.status,/blocked/)
  const limited=await codex.create().send({kind:'feature',title:'limited',taskId:'limited',cwd:root,prompt:'limited',images:[],options:{goal:'limited',tokenBudget:12345}})
  assert.equal(limited.goalStop,'budgetLimited')
  const guided = codex.create()
  await assert.rejects(guided.steer('idle'), /没有正在执行/)
  const work = guided.send('steer-test')
  await Promise.all([guided.steer('first'), guided.steer('second')])
  await assert.rejects(guided.steer(' '), /不能为空/)
  await assert.rejects(guided.steer('reject'), /steer rejected/)
  await assert.rejects(guided.steer('stale'), /不匹配/)
  await guided.steer('finish')
  assert.equal((await work).status, '已完成')
  const saved = guided.read().runs
  assert.equal(saved.length, 1)
  assert.deepEqual(saved[0].messages.map(m => [m.role, m.text]), [
    ['user','steer-test'], ['user','first'], ['user','second'], ['user','finish'], ['assistant','done'],
  ])
  const next = guided.send('steer-test')
  await guided.steer('ready')
  const unconfirmed = assert.rejects(guided.steer('hold'), /未获确认/)
  guided.stop()
  await assert.rejects(guided.steer('late'), /正在停止|没有正在执行/)
  await unconfirmed
  assert.equal((await next).status, '已停止')
  assert.deepEqual(guided.read().runs[1].messages.map(m => m.text), ['steer-test', 'ready'])
  const request = {
    kind:'planner', title:'test', taskId:'task', cwd:root, prompt:'pause', images:[], options:{},
    onChange() {}, onCommentary() {},
  }
  const thread = codex.get('paused')
  const running = thread.send(request)
  assert.equal(thread.read().runs[0].status, '执行中')
  await assert.rejects(codex.get('paused').send(request), /正在运行/)
  const other = right.codex.get('paused').send('finish')
  thread.stop()
  assert.equal((await running).status, '已停止')
  assert.equal((await other).status, '已完成')
  assert.equal(right.conversations('paused').runs[0].messages[0].text, 'finish')
  assert.equal(codex.read('paused').runs[0].messages[0].text, 'pause')
  assert.equal(thread, codex.get('paused'))
  assert.notEqual(thread.saver, right.codex.get('paused').saver)
  assert.equal((await thread.send('first')).status, '已完成')
  assert.equal((await thread.send('second')).status, '已完成')
  const history = thread.read().runs
  assert.equal(history.length, 3)
  assert.ok(history[1].thread)
  assert.equal(history[1].thread, history[2].thread)
  const {id} = projects.create('first')
  async function chat(project, text) {
    project.chat(text, [])
    while (project.state.busy) await delay(10)
    assert.equal(project.state.status, '已完成', JSON.stringify(project.state.messages))
  }
  const first = projects.get(id)
  async function settle(project, phase) {
    while (project.state.busy) await delay(10)
    assert.equal(project.state.concept.phase,phase,JSON.stringify(project.state.messages))
    assert.equal(project.state.features?.length ?? 0,0)
    assert.equal(existsSync(join(project.store.gameFolder,'index.html')),false)
  }
  assert.throws(() => first.approve('fake'), /方案已更新/)
  const attachment=first.upload('设计要求.txt',Buffer.from('build'))
  process.env.PLAYLOOM_TEST_MODEL='test-research'
  t.after(()=>{delete process.env.PLAYLOOM_TEST_MODEL})
  first.chat('build', [],undefined,{model:'test-research',files:[attachment]})
  while(first.state.busy && !first.progress().messages.some(m=>m.tools)) await delay(5)
  const live=first.progress().messages
  assert.equal(live.find(m=>m.tools).tools[0].state,'执行中')
  assert.deepEqual(live.find(m=>m.plan).plan,['› 检查素材'])
  await settle(first,'questions')
  delete process.env.PLAYLOOM_TEST_MODEL
  assert.deepEqual(first.state.messages[0].files,[attachment])
  assert.ok(first.conversations(first.state.agentSaverIds.research).runs[0].messages[0].text.includes(attachment))
  const archived=first.conversations(first.state.agentSaverIds.research).runs[0].messages
  assert.equal(archived.filter(m=>m.tool).length,3)
  assert.equal(archived.find(m=>m.tool).tool.exitCode,1)
  assert.equal(archived.filter(m=>m.plan).length,2)
  assert.doesNotMatch(JSON.stringify(archived),/--token=private|"private"/)
  const messages=first.state.messages
  const group=messages.find(m=>m.tools)
  assert.deepEqual(group.tools.map(t=>t.state),['失败','完成','完成'])
  assert.match(group.tools[0].detail,/node.*退出码 1/)
  assert.equal(group.tools[2].detail,'新增 game.js')
  assert.doesNotMatch(JSON.stringify(group),/private/)
  assert.deepEqual(messages.filter(m=>m.plan).map(m=>m.plan),[['✓ 检查素材']])
  assert.equal(messages.at(-3).text,'已检查素材')
  assert.equal(messages.at(-2).phase,'final_answer')
  assert.equal(messages.at(-2).text,'参考玩法')
  assert.deepEqual(messages.find(m=>m.plan).planHistory,[['› 检查素材']])
  assert.deepEqual(new ProjectManager(games).get(id).state.messages,messages)
  assert.deepEqual(first.state.concept.sources,['https://example.org'])
  assert.deepEqual(new ProjectManager(games).get(id).state.concept.questions.map(question=>question.multiple),[false,true])
  first.chat('多来几个选项', [])
  await settle(first,'questions')
  assert.equal(first.state.messages.at(-1).text,'已补充平板选项。')
  assert.deepEqual(first.state.concept.questions[1].options,['手机','电脑','平板'])
  assert.equal(first.state.concept.research,'参考玩法')
  assert.deepEqual(first.state.concept.sources,['https://example.org'])
  assert.equal(first.state.agentSaverIds.design,undefined)
  assert.equal(first.state.agentSaverIds.illustration,undefined)
  first.chat('2D', [],undefined,{generateConcept:true})
  await settle(first,'review')
  const oldVersion = first.state.concept.version
  assert.ok(first.readFile('game-intro.md').includes('Phaser'))
  assert.ok(existsSync(join(first.store.gameFolder,'concept.png')))
  process.env.PLAYLOOM_TEST_NO_IMAGE='1'
  try {
    first.chat('调整画面', [])
    await settle(first,'questions')
    assert.equal(first.state.status,'任务失败')
    assert.throws(() => first.approve(oldVersion), /方案已更新/)
  } finally {
    delete process.env.PLAYLOOM_TEST_NO_IMAGE
  }
  first.chat('换一个方案', [],undefined,{generateConcept:true})
  await settle(first,'review')
  assert.throws(() => first.approve(oldVersion), /方案已更新/)
  const reopenedProject = new ProjectManager(games).get(id)
  assert.equal(reopenedProject.state.concept.version,first.state.concept.version)
  const agents=first.state.agentSaverIds
  assert.equal(first.conversations().length,3)
  assert.equal(first.conversations(agents.research).runs.length,2)
  assert.equal(first.conversations(agents.design).runs.length,3)
  assert.equal(first.conversations(agents.illustration).runs.length,3)
  process.env.PLAYLOOM_TEST_MODEL='test-production'
  first.approve(reopenedProject.state.concept.version,'test-production')
  while (first.state.busy) await delay(10)
  delete process.env.PLAYLOOM_TEST_MODEL
  assert.equal(first.state.status,'已完成',JSON.stringify(first.state.messages))
  assert.equal(first.state.concept.phase,'approved')
  assert.throws(() => first.approve(reopenedProject.state.concept.version), /方案已更新/)
  assert.equal(first.state.tasks[0].title,'需求分析与任务分派')
  assert.equal(first.readFile('assets/hero.png'),'hero')
  assert.equal(first.state.productionPending,false)
  assert.equal(first.conversations(agents.review).runs.length,2)
  assert.equal(first.conversations(agents.polish).runs.length,1)
  assert.equal(first.state.tasks[2].reply,'已完成实际开发')
  assert.equal(first.state.tasks[0].goal,undefined)
  assert.equal(first.state.tasks.filter(t=>t.goal).length,4)
  assert.throws(()=>first.resume(),/没有待继续/)
  const check=first.state.tasks.at(-1)
  assert.deepEqual(check.screenshots,['desktop-1-opening.png','desktop-1-gameplay.png'])
  const server=new PlayloomServer(projects,root).start(0)
  await new Promise(resolve=>server.once('listening',resolve))
  try{
    const url='http://127.0.0.1:'+server.address().port+'/api/'+id+'/reviews/'+check.id+'/'
    for(const name of check.screenshots){
      const response=await fetch(url+name)
      assert.equal(response.headers.get('content-type'),'image/png')
      assert.deepEqual(Buffer.from(await response.arrayBuffer()),readFileSync(join(first.store.metadataFolder,'reviews',check.id,name)))
    }
  }finally{server.close()}
  const feature = first.state.features[0]
  assert.notEqual(feature.saverId, feature.id)
  assert.equal(first.state.tasks[2].saverId, feature.saverId)
  const archive = join(first.store.folder, '.playloom', 'savers', feature.saverId)
  for (const file of ['info.json', 'message.jsonl']) assert.ok(existsSync(join(archive, file)))
  renameSync(first.store.folder, join(games, 'moved'))
  const moved = new ProjectManager(games).get(id)
  await chat(moved, 'rotate')
  assert.equal(moved.state.messages.at(-1).text,'已完成修改')
  await chat(moved, 'again')
  const {runs} = moved.conversations(feature.saverId)
  assert.equal(runs.length, 2)
  assert.equal(runs[0].thread, runs[1].thread)
  const current=moved.state.features.find(f=>f.id===feature.id).saverId
  assert.notEqual(current,feature.saverId)
  assert.notEqual(runs[1].thread,moved.conversations(current).runs[0].thread)
  assert.ok(moved.state.saverIds.includes(feature.saverId))
  assert.ok(moved.state.saverIds.includes(current))
  const allRuns=(project,kind)=>project.conversations().flatMap(entry=>project.conversations(entry.id).runs).filter(run=>run.kind===kind)
  assert.equal(allRuns(moved,'planner').length,3)
  assert.equal(allRuns(moved,'assets').length,1)
  await chat(moved,'multi-task')
  const integration=moved.state.agentSaverIds.integration
  const reopened=new ProjectManager(games).get(id)
  await chat(reopened,'multi-task')
  assert.ok(reopened.state.saverIds.includes(integration))
  assert.equal(allRuns(reopened,'integration').length,3)
  assert.equal(new Set([...Object.values(reopened.state.agentSaverIds),...reopened.state.features.map(f=>f.saverId)]).size,9)
  assert.equal(reopened.state.tasks.some(task=>task.goal),false)
  projects.settings(null,{parallelism:2,retries:2,polish:2})
  const rejected=projects.get(projects.create('rejected').id)
  rejected.chat('build',[])
  await settle(rejected,'questions')
  rejected.chat('2D',[],undefined,{generateConcept:true})
  await settle(rejected,'review')
  process.env.PLAYLOOM_EMPTY_PLAN='1'
  try{
    rejected.approve(rejected.state.concept.version)
    while(rejected.state.busy)await delay(10)
    assert.equal(rejected.state.status,'任务失败')
    assert.equal(rejected.state.tasks.at(-1).retries,2)
    assert.equal(rejected.conversations(rejected.state.agentSaverIds.planner).runs.length,3)
  }finally{
    delete process.env.PLAYLOOM_EMPTY_PLAN
  }
  const resumed=new ProjectManager(games).get(rejected.state.id)
  process.env.PLAYLOOM_FAIL_REVIEW='1'
  try{
    resumed.resume()
    assert.throws(()=>resumed.resume(),/尚未完成/)
    while(resumed.state.busy)await delay(10)
    assert.equal(resumed.state.status,'任务失败')
    assert.match(resumed.state.messages.at(-1).text,/审核仍未通过/)
    assert.equal(allRuns(resumed,'assets').length,1)
    assert.equal(resumed.conversations(resumed.state.agentSaverIds.polish).runs.length,2)
    assert.equal(resumed.conversations(resumed.state.agentSaverIds.review).runs.length,3)
  }finally{
    delete process.env.PLAYLOOM_FAIL_REVIEW
  }
  const finishing=new ProjectManager(games).get(rejected.state.id)
  assert.equal(finishing.state.productionPending,true)
  finishing.resume()
  while(finishing.state.busy)await delay(10)
  assert.equal(finishing.state.status,'已完成')
  assert.ok(finishing.state.tasks.every(task=>task.state==='完成'))
  assert.equal(finishing.conversations(finishing.state.agentSaverIds.integration).runs.length,1)
  assert.equal(finishing.conversations(finishing.state.agentSaverIds.planner).runs.length,4)
  assert.equal(finishing.conversations(finishing.state.agentSaverIds.polish).runs.length,3)
  assert.equal(finishing.store.production,undefined)
  right.chat('stop-tools', [])
  while(right.state.busy && !right.progress().messages.some(m=>m.tools)) await delay(5)
  const active=right.progress().tasks.find(t=>t.state==='执行中')
  assert.ok(active.startedAt>0 && active.lastActivityAt>=active.startedAt)
  assert.match(active.operation,/执行命令/)
  assert.doesNotMatch(active.operation,/private/)
  const observed=active.lastActivityAt
  await delay(5)
  assert.equal(right.progress().tasks.find(t=>t.id===active.id).lastActivityAt,observed)
  right.stop()
  while(right.state.busy) await delay(5)
  assert.equal(right.state.messages.find(m=>m.tools).tools[0].state,'已停止')
  const retry = codex.get('retry')
  const expired=retry.saver.open({id:'expired-run',taskId:'test',title:'retry',kind:'chat',startedAt:Date.now(),message:{role:'user',text:'first'}})
  expired.append({type:'thread',thread:'expired'})
  expired.finish('已完成')
  const retried = await retry.send('finish')
  assert.equal(retried.status, '已完成')
  assert.equal(codex.read('retry').runs.length, 2)
  assert.notEqual(retried.saverId,'retry')
  assert.equal(codex.read(retried.saverId).runs[0].status,'已完成')
  assert.doesNotMatch(readFileSync(join(games, 'moved', 'project.json'), 'utf8'), /"thread"|"context"/)
  assert.ok(moved.history().tasks.every(task => task.saverId && !task.thread))
})
