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
  commandActions?:{type:string, path?:string, query?:string}[]
  changes?:{path:string, kind?:{type:string}}[]
  tool?:string
  server?:string
  query?:string
  path?:string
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
    const actions = item.commandActions?.map(action => {
      if (action.type==='read' && action.path) return '读取 '+path(action.path)
      if (action.type==='listFiles') return '列出文件 '+path(action.path || '.')
      if (action.type==='search') return '搜索 '+(action.query || action.path || '')
    }).filter(Boolean)
    // Keep shell bodies, environment assignments and output out of project history.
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
  return {id:item.id,label,detail:detail.length>800?detail.slice(0,800)+'…':detail,
    state:!completed?'执行中':failed?'失败':'完成'}
}
