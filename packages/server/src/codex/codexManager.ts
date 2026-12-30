import {randomUUID} from 'node:crypto'
import {lstatSync, mkdirSync} from 'node:fs'
import {CodexThread} from './codexThread.ts'
import {ConversationSaver} from './conversationSaver.ts'

export class CodexManager {
  private readonly threads = new Map<string, CodexThread>()
  private readonly root: string
  private readonly cwd: string

  constructor(root: string, cwd: string) {
    mkdirSync(root, {recursive: true, mode: 0o700})
    if (!lstatSync(root).isDirectory()) throw Error('Codex 存档目录不可访问')
    this.root = root
    this.cwd = cwd
  }

  create():CodexThread {
    return this.get(randomUUID())
  }

  get(saverId: string) {
    let thread = this.threads.get(saverId)
    if (!thread) {
      thread = new CodexThread(new ConversationSaver(this.root, saverId), this.cwd,()=>this.create())
      this.threads.set(saverId, thread)
    }
    return thread
  }

  list() {
    return ConversationSaver.list(this.root)
  }

  read(saverId: string) {
    const known = this.threads.has(saverId)
    const history = this.get(saverId).read()
    if (!known && !history) this.threads.delete(saverId)
    return history
  }
}
