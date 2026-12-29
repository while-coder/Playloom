import type {ChatMessage, CodexRun, Project} from '../contracts.ts'

// Only expose player-facing fields. The structured report also contains internal
// instructions, project memory and replay data that belong outside the chat.
export function replyText(raw: string): string {
  const text = raw.trim()
  if (!/^(?:\{|\[\s*(?:[{"\]]|$)|```(?:json)?\s*[\[{])/.test(text)) return text
  try {
    const value = JSON.parse(text.replace(/^```(?:json)?\s*/, '').replace(/\s*```$/, ''))
    for (const field of ['reply', 'answer', 'note', 'observations', 'introduction', 'research']) {
      const result = value?.[field]
      if (typeof result === 'string' && result.trim()) return result.trim()
    }
    if (Array.isArray(value?.tasks)) return value.tasks.map((t: any) => t?.title).filter(Boolean).join('\n')
  } catch { /* An interrupted structured response may end mid-field. */ }
  return ''
}

// Older archives lack timestamps on individual messages. Anchor replies to
// matching commentary in task order, leaving unrelated parallel tasks intact.
export function restoreReplies(project: Project, runs: CodexRun[]) {
  const messages = project.messages
  const cursors = new Map<string,number>()
  const attempts = new Map<string,number>()
  const inserts = new Map<number,ChatMessage[]>()
  for (const run of runs.sort((a,b)=>a.startedAt-b.startedAt)) {
    const task = run.title
    const retry = attempts.get(run.taskId) ?? 0
    attempts.set(run.taskId,retry+1)
    let cursor = cursors.get(task) ?? -1
    let anchored = false
    for (const message of run.messages) {
      if (message.role !== 'assistant') continue
      const {text,phase} = message
      if (typeof text !== 'string') continue
      if (phase === 'commentary' || (!phase && !/^(?:[\[{]|```)/.test(text.trimStart()))) {
        const index = messages.findIndex((m,i)=>i>cursor && m.task===task && m.text===text)
        if (index>=0) {
          cursor=index
          anchored=true
        }
        continue
      }
      const reply = replyText(text)
      if (!reply) continue
      if (!anchored) {
        const index = messages.findIndex((m,i)=>i>cursor && m.task===task)
        if (index>=0) cursor=index
        else if (!project.tasks?.some(t=>t.id===run.taskId)) {
          // Older tasks with no surviving activity have no reliable insertion point.
          if (!messages.some(m=>!m.user && m.text===reply)) {
            const batch=inserts.get(messages.length)??[]
            batch.push({task:'历史回复 · '+task,text:reply,phase:'final_answer',retry})
            inserts.set(messages.length,batch)
          }
          continue
        }
        else cursor=messages.findLastIndex(m=>m.user)
        anchored=true
      }
      for (let i=cursor+1;i<messages.length;i++) {
        const m=messages[i]
        if (!m.task) break
        if (m.task!==task) continue
        if (!m.tools && !m.plan) break
        cursor=i
      }
      if (messages[cursor+1]?.text===reply && !messages[cursor+1].user) continue
      const batch=inserts.get(cursor+1)??[]
      batch.push({task,text:reply,phase:'final_answer',retry})
      inserts.set(cursor+1,batch)
    }
    cursors.set(task,cursor)
  }
  for (const [index,batch] of [...inserts].sort(([a],[b])=>b-a)) messages.splice(index,0,...batch)
}
