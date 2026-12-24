import {randomUUID} from 'node:crypto'
import type {CodexRun, Session} from '../contracts.ts'
import {CodexTurn, type TurnInput} from './codexTurn.ts'
import type {ConversationSaver} from './conversationSaver.ts'

export type {CodexOptions} from './codexTurn.ts'

interface Request extends TurnInput {
  taskId: string
  kind: CodexRun['kind']
  title: string
}

export class CodexThread {
  readonly saver: ConversationSaver
  private readonly cwd: string
  private active?: {id: string, turn: CodexTurn}

  constructor(saver: ConversationSaver, cwd: string) {
    this.saver = saver
    this.cwd = cwd
  }

  get saverId() {
    return this.saver.id
  }

  read() {
    return this.saver.read(this.active?.id)
  }

  async steer(text: string): Promise<void> {
    if (!this.active) throw Error('当前对话没有正在执行的任务')
    if (!text.trim()) throw Error('追加指令不能为空')
    await this.active.turn.steer(text)
  }

  stop() {
    this.active?.turn.stop()
  }

  async send(input: string | Request): Promise<Session> {
    if (this.active) throw Error('该 Codex 对话正在运行')
    const request: Request = typeof input === 'string' ? {
      prompt: input, cwd: this.cwd, title: input.slice(0, 60), kind: 'chat',
      taskId: randomUUID(), images: [], options: {},
    } : input
    try {
      const {session, turn} = await this.run(request, false)
      if (!session.resumedFailed || turn.stopping) return session
      return (await this.run(request, true)).session
    } finally {
      this.active = undefined
    }
  }

  private async run(request: Request, retry: boolean) {
    const id = randomUUID()
    const {taskId, kind, title, prompt, images} = request
    let note = retry ? '旧线程恢复失败，已新建线程' : undefined
    const log = this.saver.open({
      id, taskId, kind, title, startedAt: Date.now(),
      message: {role: 'user', text: prompt, images: images.map(image => image.name)},
    }, ({threadId, context}) => {
      if (retry) return
      if ((context ?? 0) < 0.8) return threadId
      note = '上下文达到 80%，已新建线程'
    })
    let session: Session | undefined
    let status = '中断'
    try {
      const turn = new CodexTurn(request, log.threadId, log.append)
      this.active = {id, turn}
      session = await turn.done
      status = session.status
      if (note) session.note = note
      return {session, turn}
    } catch (error) {
      status = String(error)
      throw error
    } finally {
      log.finish(status, session?.context)
    }
  }
}
