import {realpathSync} from 'node:fs'
import {relative, isAbsolute} from 'node:path'
import type {ToolActivity} from '../contracts.ts'

const labels: Record<string,string> = {
  commandExecution:'执行命令', fileChange:'修改文件', webSearch:'联网搜索',
  imageView:'查看图片', imageGeneration:'生成图片', mcpToolCall:'调用工具',
  dynamicToolCall:'调用工具', collabAgentToolCall:'协作任务',
}

interface Item {
  id:string
  type:string
  status?:string
  exitCode?:number | null
  command?:string
  cwd?:string
  aggregatedOutput?:string
  commandActions?:{type:string, path?:string, query?:string}[]
  changes?:{path:string, kind?:{type:string}}[]
  tool?:string
  server?:string
  query?:string
  path?:string
}

const sensitive = /(?:(?<!unexpected )token\b|secret\b|password|passwd|authorization|cookie|api[-_]?key|private[-_ ]key|bearer\s|\.env\b|\.ssh\b|\.npmrc|credentials|sk-[\w-]{12}|gh[pousr]_|AKIA[A-Z0-9]{16}|https?:\/\/[^\s/]+@)/i
function sensitiveCommand(command:string) {
  return sensitive.test(command) || /(?:^|[\s;&|'"(])(?:printenv|env\b|set\s*$)|\benv:|\bprocess\.env\b|\bos\.environ\b/i.test(command)
}

function execution(item:Item,cwd:string) {
  const meta = {cwd:item.cwd || cwd,exitCode:item.exitCode ?? undefined}
  const command = item.command
  if (command && sensitiveCommand(command)) return {...meta,command:'已隐藏可能含敏感信息的命令'}
  const raw = item.aggregatedOutput
  if (!raw) return command?{...meta,command}:meta
  if (sensitive.test(raw)) return {...meta,command,output:'已隐藏可能含敏感信息的输出'}
  return {...meta,command,output:raw}
}

export function toolActivity(item:Item, completed:boolean, cwd:string):ToolActivity | undefined {
  if (!Object.hasOwn(labels,item.type) || !item.id) return
  const path = (value:string) => {
    if (!isAbsolute(value)) return value
    let name = relative(cwd,value)
    if (name.startsWith('..')) {
      try {
        const resolved = relative(realpathSync(cwd),value)
        if (resolved.length < name.length) name = resolved
      } catch { /* The task directory may already be gone. */ }
    }
    return name || '.'
  }
  const label = labels[item.type]
  let detail = ''
  if (item.type === 'commandExecution') {
    const actions = sensitiveCommand(item.command || '') ? [] : item.commandActions?.map(action => {
      if (action.type==='read' && action.path) return '读取 '+path(action.path)
      if (action.type==='listFiles') return '列出文件 '+path(action.path || '.')
      if (action.type==='search') return '搜索 '+(action.query || action.path || '')
    }).filter(Boolean)
    const command = item.command?.replace(/^\S*(?:bash|zsh|sh)\s+-\w*c\s+['"]?/, '').trim()
    const executable = command?.match(/^[\w./+-]+(?=\s|$|['"])/)?.[0]
    detail = actions?.join(' · ') || executable || ''
    if (completed && item.exitCode != null) detail += '  退出码 '+item.exitCode
  } else if (item.type === 'fileChange') {
    detail = (item.changes ?? []).map(change => {
      const kind = change.kind?.type
      return (kind==='add'?'新增':kind==='delete'?'删除':'修改')+' '+path(change.path)
    }).join('\n')
  } else if (item.type==='webSearch') detail = item.query || ''
  else if (item.type==='imageView' && item.path) detail = path(item.path)
  else detail = [item.server,item.tool].filter(Boolean).join(' / ')
  const failed = ['failed','declined','error','cancelled'].includes(item.status || '') ||
    (item.exitCode != null && item.exitCode !== 0)
  const result:ToolActivity={...(item.type==='commandExecution' ? execution(item,cwd) : {}),id:item.id,label,detail,
    state:!completed?'执行中':failed?'失败':'完成'}
  if(completed && item.type!=='commandExecution'){
    const raw=JSON.stringify(item,null,2)
    result.output=sensitive.test(raw)?'已隐藏可能含敏感信息的输出':raw
  }
  return result
}
