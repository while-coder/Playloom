import assert from 'node:assert/strict'
import {test} from 'node:test'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {ProjectManager} from '../src/project/projectManager.ts'
import {toolActivity} from '../src/codex/activity.ts'
import {commandDisplay} from '../../client/src/commandDisplay.ts'
import {conversationTimeline} from '../../client/src/conversationTimeline.ts'
import {replyText} from '../src/codex/transcript.ts'

test('extracts replies from current structured responses',()=>{
 assert.equal(replyText('{"reply":"partial'),'')
 assert.equal(replyText('{"answer":"回复","tasks":[]}'),'回复')
})

test('command records preserve shell invocations and output but omit secrets',()=>{
 const preview=(command,aggregatedOutput)=>toolActivity({type:'commandExecution',id:'1',command,aggregatedOutput,exitCode:0},true,'.')
 const item=preview("/bin/zsh -lc 'pnpm run build'",'x'.repeat(5000)+'完成')
 assert.equal(item.command,"/bin/zsh -lc 'pnpm run build'")
 assert.equal(commandDisplay(item.command).first,'pnpm run build')
 assert.equal(item.output,'x'.repeat(5000)+'完成')
 assert.doesNotMatch(JSON.stringify(preview('pnpm test','Authorization: Bearer abc123')),/abc123/)
 assert.doesNotMatch(JSON.stringify(preview('node check.js --token=private','private')),/private/)
 assert.equal(preview('cat .env','data').output,undefined)
 assert.equal(preview('ls && env','data').output,undefined)
 assert.equal(preview('node --check game.js','SyntaxError: Unexpected token }').output,'SyntaxError: Unexpected token }')
})

test('conversation details merge parallel savers, tool updates and streamed text after restart',t=>{
 const root=mkdtempSync(join(tmpdir(),'playloom-trace-'))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 const projects=new ProjectManager(root)
 const {id}=projects.create('test')
 const project=projects.get(id)
 const open=title=>project.codex.create().saver.open({id:title,taskId:title,title,kind:'chat',startedAt:Date.now(),message:{role:'user',text:title}})
 let time=10
 t.mock.method(Date,'now',()=>time++)
 const a=open('a')
 const b=open('b')
 const item={id:'cmd',type:'commandExecution',command:'pnpm test'}
 a.append({type:'activity',text:'执行命令',tool:toolActivity(item,false,root)})
 b.append({type:'delta',id:'reply',text:'partial'})
 const output='start\n'+'x'.repeat(10000)+'\nend'
 a.append({type:'activity',text:'执行命令',tool:toolActivity({...item,exitCode:1,aggregatedOutput:output},true,root)})
 b.append({type:'message',id:'reply',text:'{"reply":"full"}'})
 a.finish('已完成')
 b.finish('已完成')
 const reopened=new ProjectManager(root).get(id)
 const rows=conversationTimeline(reopened.conversations().map(c=>reopened.conversations(c.id)))
 assert.deepEqual(rows.map(r=>r.message.text),['a','b','执行命令','{"reply":"full"}','已完成','已完成'])
 assert.equal(rows[2].message.tool.output,output)
 assert.equal(rows[2].message.tool.exitCode,1)
})

test('PowerShell scripts show their first line, directory, exit code and error',()=>{
 const command='"C:\\Program Files\\PowerShell\\7\\pwsh.exe" -NoProfile -Command "Get-Content 游戏.js\r\nnode --check 游戏.js"'
 const item=toolActivity({type:'commandExecution',id:'1',cwd:'D:\\test',command,exitCode:1,aggregatedOutput:'SyntaxError'},true,'.')
 assert.equal(item.cwd,'D:\\test')
 assert.equal(item.state,'失败')
 assert.equal(item.exitCode,1)
 assert.equal(item.output,'SyntaxError')
 assert.deepEqual(commandDisplay(item.command),{shell:'PowerShell',count:2,first:'Get-Content 游戏.js',script:'Get-Content 游戏.js\r\nnode --check 游戏.js'})
})
