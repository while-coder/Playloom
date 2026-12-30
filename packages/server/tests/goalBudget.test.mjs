import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {ProjectManager} from '../src/project/projectManager.ts'
import {workReport} from '../src/project/workReport.ts'

test('budget defaults to null, persists and validates before saving',t=>{
 const root=mkdtempSync(join(tmpdir(),'playloom-budget-'))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 const projects=new ProjectManager(root)
 assert.equal(projects.goalBudget(),null)
 projects.goalBudget(200000)
 for(const invalid of [0,-1,1.5,Number.MAX_SAFE_INTEGER+1,'1000',false])assert.throws(()=>projects.goalBudget(invalid))
 assert.equal(new ProjectManager(root).goalBudget(),200000)
 projects.goalBudget(null)
 assert.equal(new ProjectManager(root).goalBudget(),null)
})

test('accept prose and optional memory',()=>{
 assert.equal(workReport('完成修改').reply,'完成修改')
 assert.equal(workReport('完成修改\n## 项目记忆\n关键决策：自动开火').decisions,'自动开火')
})

test('budget and dependency pauses do not retry or mark unfinished work complete',{timeout:5000},async t=>{
 const root=mkdtempSync(join(tmpdir(),'playloom-pause-'))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 const projects=new ProjectManager(root)
 const p=projects.get(projects.create('game').id)
 Object.assign(p.state,{concept:{phase:'approved'},productionPending:true})
 const calls=[]
 t.mock.method(p.codex,'get',saverId=>({saverId,async send({options,kind}){
   if(kind==='planner')return {status:'已完成',steps:[],messages:[{text:JSON.stringify({tasks:[{kind:'feature',feature:'核心玩法',title:'任务',instruction:'制作',files:[],stage:1}]})}]}
   calls.push(options.tokenBudget)
   return {goalStop:calls.length===1?'budgetLimited':'blocked',status:'未完成',steps:[],messages:[{text:'还有工作'}]}
 }}))
 for(const limit of [1000,null]){
   projects.goalBudget(limit)
   p.resume()
   while(p.state.busy)await delay(5)
   assert.equal(p.state.status,'制作暂停')
   assert.equal(p.state.productionPending,true)
   assert.equal(p.state.tasks[1].state,'已停止')
   assert.equal(p.state.tasks[1].retries,undefined)
 }
 assert.deepEqual(calls,[1000,null])
})
