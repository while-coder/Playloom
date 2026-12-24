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
  | {type: 'delta', id: string, text: string, phase?: CodexMessage['phase']}
  | {type: 'message', id: string, text: string, phase?: CodexMessage['phase']}

type UserMessage = CodexMessage & {role: 'user'}
type RunStart = Pick<CodexRun, 'id' | 'taskId' | 'kind' | 'title' | 'thread' | 'startedAt'>
type Start = Omit<RunStart, 'thread'> & {message: UserMessage}
type Finish = {type: 'finish', status: string, context?: number, finishedAt: number}
type RunEvent = CodexEvent | Finish
type AssistantEvent = Extract<CodexEvent, {type: 'delta' | 'message'}>
type MessageEntry = (UserMessage | (AssistantEvent & {role: 'assistant'})) & {runId: string}

type RunInfo = Omit<RunStart, 'thread'> & {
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

type LegacyEntry = ({type: 'start', message: UserMessage} & RunStart) | (RunEvent & {runId: string})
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

function runInfo({thread, ...start}: RunStart): RunInfo {
  return {...start, threadId: thread}
}

function conversationInfo(id: string, start: RunInfo): ConversationInfo {
  return {
    id, kind: start.kind, title: start.title, threadId: start.threadId,
    createdAt: start.startedAt, updatedAt: start.startedAt, runs: [],
  }
}

function readLegacy(parent: string, id: string) {
  const content = readText(join(parent, id + '.jsonl'))
  if (content === undefined) return
  let info: ConversationInfo | undefined
  const messages: MessageEntry[] = []
  const runs = new Map<string, RunInfo>()
  for (const entry of readLines<LegacyEntry>(content)) {
    if (entry.type === 'start') {
      const {type, message, ...start} = entry
      const run = runInfo(start)
      info ??= conversationInfo(id, run)
      info.runs.push(run)
      info.title = run.title
      info.updatedAt = run.startedAt
      runs.set(run.id, run)
      messages.push({...message, runId: run.id})
      continue
    }
    const run = runs.get(entry.runId)
    if (!info || !run) continue
    if (entry.type === 'thread') {
      info.threadId = run.threadId = entry.thread
    } else if (entry.type === 'finish') {
      run.status = entry.status
      info.updatedAt = run.finishedAt = entry.finishedAt
    } else if (entry.type === 'delta' || entry.type === 'message') {
      messages.push({...entry, role: 'assistant'})
    }
  }
  return {info, messages}
}

export class ConversationSaver {
  readonly id: string
  private readonly root: string

  constructor(root: string, id: string) {
    if (!conversationId.test(id)) throw Error('无效的 Codex 对话 ID')
    this.id = id
    this.root = root
  }

  importArchive(source: string, oldId: string, fallback?: {
    name: string, thread?: string, context?: number
  }) {
    const {id} = this
    if (!conversationId.test(oldId)) throw Error('无效的 Codex 对话 ID')
    const path = directory(join(this.root, id), true)!
    const infoPath = join(path, 'info.json')
    if (fileInfo(infoPath)) return
    const from = directory(join(source, oldId), false)
    const saved = from && readText(join(from, 'info.json'))
    const legacy = saved ? undefined : readLegacy(source, oldId)
    const info: ConversationInfo = saved ? JSON.parse(saved) : legacy?.info ?? {
      kind: 'feature', title: fallback?.name ?? oldId, createdAt: Date.now(), updatedAt: Date.now(), runs: [],
    }
    info.id = id
    info.threadId ??= fallback?.thread
    if (fallback?.thread === info.threadId) info.context ??= fallback?.context
    const messages = saved && from ? readText(join(from, 'message.jsonl')) : legacy?.messages.map(jsonLine).join('')
    writeAtomic(join(path, 'message.jsonl'), messages ?? '')
    writeAtomic(infoPath, JSON.stringify(info, null, 2) + '\n')
  }

  open(start: Start, selectThread: (state: Pick<ConversationInfo, 'threadId' | 'context'>) => string | undefined) {
    const {id} = this
    const parent = directory(this.root, true)!
    const path = directory(join(parent, id), true)!
    const infoPath = join(path, 'info.json')
    const messagePath = join(path, 'message.jsonl')
    const {message, ...metadata} = start
    const saved = readText(infoPath)
    const legacy = saved === undefined ? readLegacy(parent, id) : undefined
    const info: ConversationInfo = saved === undefined
      ? legacy?.info ?? conversationInfo(id, metadata)
      : JSON.parse(saved)
    const threadId = selectThread(info)
    const run: RunInfo = {...metadata, threadId}
    fileInfo(messagePath)
    // Publish the migrated messages before info.json, which selects the new layout on reads.
    if (legacy?.info) writeAtomic(messagePath, legacy.messages.map(jsonLine).join(''))

    info.title = run.title
    info.threadId ??= run.threadId
    info.runs.push(run)
    info.updatedAt = run.startedAt
    const saveInfo = () => writeAtomic(infoPath, JSON.stringify(info, null, 2) + '\n')
    const file = openSync(messagePath, constants.O_RDWR | constants.O_APPEND | constants.O_CREAT | noFollow, 0o600)
    const writeMessage = (entry: MessageEntry) => writeFileSync(file, jsonLine(entry))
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
    const candidates = readdirSync(parent).map(name => name.replace(/\.jsonl$/, ''))
    const entries: CodexConversationEntry[] = []
    for (const id of new Set(candidates)) {
      if (!conversationId.test(id)) continue
      const path = directory(join(parent, id), false)
      const info = path && fileInfo(join(path, 'info.json'))
      if (info) {
        entries.push({id, updatedAt: Math.max(info.mtimeMs, fileInfo(join(path, 'message.jsonl'))?.mtimeMs ?? 0)})
      } else {
        const legacy = fileInfo(join(parent, id + '.jsonl'))
        if (legacy) entries.push({id, updatedAt: legacy.mtimeMs})
      }
    }
    return entries.sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id))
  }

  read(activeRun?: string): CodexConversation | undefined {
    const {id} = this
    const parent = directory(this.root, false)
    if (!parent) return
    const path = directory(join(parent, id), false)
    let archive: {info?: ConversationInfo, messages: Iterable<MessageEntry>} | undefined
    if (path) {
      const info = readText(join(path, 'info.json'))
      if (info !== undefined) archive = {
        info: JSON.parse(info),
        messages: readLines<MessageEntry>(readText(join(path, 'message.jsonl')) ?? ''),
      }
    }
    archive ??= readLegacy(parent, id)
    if (!archive) return

    const runs = new Map<string, {run: CodexRun, messages: Map<string, CodexMessage>}>()
    for (const {threadId, status, ...entry} of archive.info?.runs ?? []) {
      const run: CodexRun = {
        ...entry, thread: threadId, status: status ?? (entry.id === activeRun ? '执行中' : '中断'), messages: [],
      }
      runs.set(run.id, {run, messages: new Map()})
    }
    for (const entry of archive.messages) {
      const saved = runs.get(entry.runId)
      if (!saved) continue
      const {run, messages} = saved
      if (entry.role === 'user') {
        const {runId, ...message} = entry
        run.messages.push(message)
      } else if (entry.role === 'assistant') {
        let message = messages.get(entry.id)
        if (!message) {
          message = {role: 'assistant', text: ''}
          messages.set(entry.id, message)
          run.messages.push(message)
        }
        message.text = entry.type === 'delta' ? message.text + entry.text : entry.text
        if (entry.phase) message.phase = entry.phase
      }
    }
    return {id, runs: Array.from(runs.values(), ({run}) => run)}
  }
}
