import {memoryKeys} from './projectStore.ts'

export const workInstructions = `直接用中文汇报完成内容、验证结果和遗留问题，允许 Markdown，无需 JSON。简述本功能的关键规则和文件入口，方便后续接手。
如有长期决定需要更新，可以在文末单独写“项目记忆”小节，每行以游戏设计、技术架构、美术规范、模块索引或关键决策加中文冒号开头。仅列变化项，每项保留其他功能的有效信息。`

const labels = ['游戏设计','技术架构','美术规范','模块索引','关键决策']

export function workReport(text:string) {
  const fields = {design:'',architecture:'',art:'',modules:'',decisions:''}
  // Resumed threads may still use the previous report format.
  if(text.startsWith('{')){
    try{
      const value=JSON.parse(text)
      if(typeof value?.reply==='string' && value.reply.trim()){
        for(const key of memoryKeys)if(typeof value[key]==='string')fields[key]=value[key]
        return {...fields,reply:value.reply,summary:typeof value.summary==='string'?value.summary:value.reply.slice(0,800)}
      }
    }catch { /* Treat ordinary text as prose. */ }
  }
  const section=text.split(/^#{0,6}[ \t]*项目记忆[：:]?[ \t]*\r?$/m)
  for(const line of section[1]?.split('\n')??[]){
    const match=line.match(/^\s*[-*]?\s*([^：:]+)[：:]\s*(.+)$/)
    if(!match)continue
    const key=memoryKeys[labels.indexOf(match[1].trim())]
    if(key)fields[key]=match[2].trim()
  }
  return {...fields,reply:text,summary:section[0].trim().slice(0,800)}
}
