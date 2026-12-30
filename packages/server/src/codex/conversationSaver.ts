import {randomUUID} from 'node:crypto'
import {
  closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, readSync,
  readdirSync, renameSync, rmSync, writeFileSync,
} from 'node:fs'
import {join} from 'node:path'
import type {CodexConversation, CodexConversationEntry, CodexMessage, CodexRun} from '../contracts.ts'

export type CodexEvent =
  | {type: 'thread', thread: string}
  | {type: 'steer', text: string}
  | {type: 'activity', text:string, tool?:CodexMessage['tool'], plan?:string[]}
  | {type: 'delta', id: string, text: string, phase?: CodexMessage['phase']}
  | {type: 'message', id: string, text: string, phase?: CodexMessage['phase']}

type UserMessage = Pick<CodexMessage,'text'|'images'> & {role: 'user'}
type RunStart = Pick<CodexRun, 'id' | 'taskId' | 'kind' | 'title' | 'startedAt'>
type Start = RunStart & {message: UserMessage}
type AssistantEvent = Extract<CodexEvent, {type: 'delta' | 'message'}>
type MessageEntry = (UserMessage | (AssistantEvent & {role: 'assistant'}) |
  (Extract<CodexEvent,{type:'activity'}> & {role:'activity'})) & {runId:string}

type RunInfo = RunStart & {
  threadId?: string
  status?: string
  finishedAt?: number
}
interface ConversationInfo {
  id: string
  kind: CodexRun['kind']
  title: string
  threadId?: string
  context?: number
  createdAt: number
  updatedAt: number
  runs: RunInfo[]
}

const conversationId = /^[a-z0-9-]{1,128}$/i
const noFollow = constants.O_NOFOLLOW ?? 0

function directory(path: string, create: boolean) {
  if (create) {
    try {
      mkdirSync(path, {mode: 0o700})
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
  }
  const info = lstatSync(path, {throwIfNoEntry: false})
  if (!info) return
  if (!info.isDirectory()) throw Error('Codex 存档目录不可访问')
  return path
}

function fileInfo(path: string) {
  const info = lstatSync(path, {throwIfNoEntry: false})
  if (info && !info.isFile()) throw Error('Codex 存档文件不可访问')
  return info
}

function readText(path: string) {
  if (!fileInfo(path)) return
  const file = openSync(path, constants.O_RDONLY | noFollow)
  try {
    return readFileSync(file, 'utf8')
  } finally {
    closeSync(file)
  }
}

function writeAtomic(path: string, content: string) {
  const temporary = path + '.' + randomUUID() + '.tmp'
  const file = openSync(temporary, 'wx', 0o600)
  try {
    try {
      writeFileSync(file, content)
    } finally {
      closeSync(file)
    }
    renameSync(temporary, path)
  } finally {
    rmSync(temporary, {force: true})
  }
}

function jsonLine(value: unknown) {
  return JSON.stringify(value) + '\n'
}

function* readLines<T>(content: string) {
  for (const line of content.split('\n')) {
    if (!line) continue
    // A service exit can leave a partial record between intact lines.
    try {
      const value = JSON.parse(line)
      if (value && typeof value === 'object') yield value as T
    } catch {}
  }
}

function conversationInfo(id: string, start: RunInfo): ConversationInfo {
  return {
    id, kind: start.kind, title: start.title, threadId: start.threadId,
    createdAt: start.startedAt, updatedAt: start.startedAt, runs: [],
  }
}

export class ConversationSaver {
  readonly id: string
  private readonly root: string

  constructor(root: string, id: string) {
    if (!conversationId.test(id)) throw Error('无效的 Codex 对话 ID')
    this.id = id
    this.root = root
  }

  open(start: Start) {
    const {id} = this
    const parent = directory(this.root, true)!
    const path = directory(join(parent, id), true)!
    const infoPath = join(path, 'info.json')
    const messagePath = join(path, 'message.jsonl')
    const {message, ...metadata} = start
    const saved = readText(infoPath)
    const info: ConversationInfo = saved === undefined ? conversationInfo(id, metadata) : JSON.parse(saved)
    if ((info.context ?? 0) >= 0.8) return
    const threadId = info.threadId
    const run: RunInfo = {...metadata, threadId}
    fileInfo(messagePath)

    info.title = run.title
    info.runs.push(run)
    info.updatedAt = run.startedAt
    const saveInfo = () => writeAtomic(infoPath, JSON.stringify(info, null, 2) + '\n')
    const file = openSync(messagePath, constants.O_RDWR | constants.O_APPEND | constants.O_CREAT | noFollow, 0o600)
    const writeMessage = (entry: MessageEntry) => writeFileSync(file, jsonLine({at:Date.now(),...entry}))
    try {
      const size = fstatSync(file).size
      if (size) {
        const last = Buffer.alloc(1)
        if (readSync(file, last, 0, 1, size - 1) === 1 && last[0] !== 10) writeFileSync(file, '\n')
      }
      saveInfo()
      writeMessage({...message, runId: run.id})
    } catch (error) {
      closeSync(file)
      throw error
    }

    return {
      threadId,
      append(event: CodexEvent) {
        if (event.type === 'thread') {
          if (info.threadId !== event.thread) delete info.context
          info.threadId = run.threadId = event.thread
          info.updatedAt = Date.now()
          saveInfo()
        } else if (event.type === 'steer') {
          writeMessage({role: 'user', text: event.text, runId: run.id})
        } else if (event.type === 'activity') {
          writeMessage({...event,role:'activity',runId:run.id})
        } else {
          writeMessage({...event, role: 'assistant', runId: run.id})
        }
      },
      finish(status: string, context?: number) {
        try {
          if (context !== undefined) info.context = context
          run.status = status
          info.updatedAt = run.finishedAt = Date.now()
          saveInfo()
        } finally {
          closeSync(file)
        }
      },
    }
  }

  static list(root: string): CodexConversationEntry[] {
    const parent = directory(root, false)
    if (!parent) return []
    const entries: CodexConversationEntry[] = []
    for (const entry of readdirSync(parent, {withFileTypes: true})) {
      const id = entry.name
      if (!entry.isDirectory() || !conversationId.test(id)) continue
      const path = directory(join(parent, id), false)
      const info = path && fileInfo(join(path, 'info.json'))
      if (info) {
        entries.push({id, updatedAt: Math.max(info.mtimeMs, fileInfo(join(path, 'message.jsonl'))?.mtimeMs ?? 0)})
      }
    }
    return entries.sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id))
  }

  read(activeRun?: string): CodexConversation | undefined {
    const {id} = this
    const parent = directory(this.root, false)
    if (!parent) return
    const path = directory(join(parent, id), false)
    if (!path) return
    const saved = readText(join(path, 'info.json'))
    if (saved === undefined) return
    const info: ConversationInfo = JSON.parse(saved)
    const content = readText(join(path, 'message.jsonl'))

    const runs = new Map<string, {run: CodexRun, messages: Map<string, CodexMessage>}>()
    for (const {threadId, status, ...entry} of info.runs) {
      const run: CodexRun = {
        ...entry, thread: threadId, status: status ?? (entry.id === activeRun ? '执行中' : '中断'), messages: [],
      }
      runs.set(run.id, {run, messages: new Map()})
    }
    for (const entry of readLines<MessageEntry & {at:number}>(content ?? '')) {
      const saved = runs.get(entry.runId)
      if (!saved) continue
      const {run, messages} = saved
      if (entry.role === 'user') {
        const {runId, ...message} = entry
        run.messages.push(message)
      } else if (entry.role === 'activity') {
        const {tool,plan,text,at}=entry
        const key=tool && 'tool:'+tool.id
        const previous=key ? messages.get(key) : undefined
        if(previous?.tool && tool){
          Object.assign(previous.tool,tool)
        }else{
          const message:CodexMessage={role:'activity',text,at,tool,plan}
          if(key)messages.set(key,message)
          run.messages.push(message)
        }
      } else if (entry.role === 'assistant') {
        let message = messages.get(entry.id)
        if (!message) {
          message = {role: 'assistant', text: '', at:entry.at}
          messages.set(entry.id, message)
          run.messages.push(message)
        }
        message.text = entry.type === 'delta' ? message.text + entry.text : entry.text
        if (entry.phase) message.phase = entry.phase
      }
    }
    for(const {run} of runs.values()){
      if(run.status==='执行中')continue
      for(const {tool} of run.messages){
        if(tool?.state==='执行中')tool.state=run.status==='已停止'?'已停止':'中断'
      }
    }
    return {id, runs: Array.from(runs.values(), ({run}) => run)}
  }
}
