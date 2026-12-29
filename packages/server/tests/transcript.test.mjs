import assert from 'node:assert/strict'
import {test} from 'node:test'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {ProjectManager} from '../src/project/projectManager.ts'
import {toolActivity} from '../src/codex/activity.ts'
import {replyText} from '../src/codex/transcript.ts'

test('restores completed replies across goals and retries exactly once with parallel tasks',t=>{
 const root=mkdtempSync(join(tmpdir(),'playloom-history-'))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 const projects=new ProjectManager(root)
 const state=projects.create('历史')
 delete state.transcriptVersion
 const project=projects.get(state.id)
 const saver=project.codex.create().saver
 state.saverIds.push(saver.id)
 state.messages=[{user:true,text:'开始'},{task:'音效',text:'检查'}, {task:'战机',text:'并行'},
   {task:'音效',text:'工具调用',tools:[]},{task:'音效',text:'再试'},{text:'总评'}]
 for(const [i,comment] of ['检查','再试'].entries()){
   const log=saver.open({id:String(i),taskId:'a',title:'音效',kind:'feature',startedAt:i,
     message:{role:'user',text:'internal prompt'}},()=>undefined)
   log.append({type:'message',phase:'commentary',text:comment,id:'c'})
   log.append({type:'delta',phase:'final_answer',text:'{"reply":',id:'f'})
   log.append({type:'message',phase:'final_answer',text:JSON.stringify({reply:'结果'+i,design:'private'}),id:'f'})
   if(!i)log.append({type:'message',phase:'final_answer',text:'仍需检查',id:'g'})
   log.finish(i?'已完成':'Goal 未完成（blocked）')
 }
 project.store.save(state)
 const restored=new ProjectManager(root).get(state.id).state.messages
 assert.deepEqual(restored.map(m=>m.text),['开始','检查','并行','工具调用','结果0','仍需检查','再试','结果1','总评'])
 assert.deepEqual(restored.filter(m=>m.phase).map(m=>m.retry),[0,0,1])
 assert.deepEqual(new ProjectManager(root).get(state.id).state.messages,restored)
 assert.equal(replyText('{"reply":"partial'),'')
 assert.equal(replyText('{"answer":"回复","tasks":[]}'),'回复')
})

test('safe command previews have bounded output and omit secrets and arbitrary scripts',()=>{
 const preview=(command,aggregatedOutput)=>toolActivity({type:'commandExecution',id:'1',command,aggregatedOutput,exitCode:0},true,'.')
 const item=preview("/bin/zsh -lc 'pnpm run build'",'x'.repeat(5000)+'完成')
 assert.equal(item.command,'pnpm run build')
 assert.match(item.output,/仅显示末尾.*\n.*完成$/)
 assert.doesNotMatch(JSON.stringify(preview('pnpm test','Authorization: Bearer abc123')),/abc123/)
 assert.doesNotMatch(JSON.stringify(preview('node check.js --token=private','private')),/private/)
 assert.equal(preview('cat .env','data').output,undefined)
 assert.equal(preview('ls && env','data').output,undefined)
})
