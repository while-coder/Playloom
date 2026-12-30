import {spawn, type ChildProcessWithoutNullStreams} from 'node:child_process'
import {join, resolve} from 'node:path'
import {createInterface} from 'node:readline'
import {codexEnv} from './command.ts'
import {toolActivity} from './activity.ts'
import type {ToolActivity, CodexMessage, Session, SkillInfo} from '../contracts.ts'
import type {CodexEvent} from './conversationSaver.ts'

export interface CodexOptions {
  model?: string
  goal?: string
  tokenBudget?: number | null
  skills?: SkillInfo[]
  readonly?: boolean
  search?: boolean
  instructions?: string
  schema?: unknown
}

export interface TurnInput {
  cwd: string
  outputRef?: {outputSaver:string,outputRun:string}
  prompt: string
  images: {path: string, name: string}[]
  options: CodexOptions
  onChange?: (session: Session) => void
  onOutput?: () => void
  onTool?: (activity: ToolActivity) => void
  onFinal?: (id: string, text: string) => void
  onCommentary?: (id: string, text: string, completed: boolean) => void
}

const itemStatus: Record<string, string> = {
  commandExecution: '执行命令',
  fileChange: '修改文件',
  agentMessage: '正在回复',
  reasoning: '正在思考',
}

export class CodexTurn {
  readonly done: Promise<Session>
  private readonly input: TurnInput
  private readonly record: (event: CodexEvent) => void
  private readonly child: ChildProcessWithoutNullStreams
  private readonly session: Session
  private readonly skills: SkillInfo[]
  private readonly output = new Map<string, Session['messages'][number]>()
  private readonly phases = new Map<string, CodexMessage['phase']>()
  private readonly commands = new Map<string,{id:string,type:string,command:string,cwd?:string,aggregatedOutput:string}>()
  private turn = ''
  private nextRequestId = 8
  private hasFinal = false
  private goalPhase: 'start' | 'working' | 'report' = 'start'
  private continuationTimer?: NodeJS.Timeout
  private readonly steers = new Map<number, {
    text: string
    resolve: () => void
    reject: (error: Error) => void
  }>()
  stopping = false
  private interruptTimer?: NodeJS.Timeout
  private exitTimer?: NodeJS.Timeout

  constructor(input: TurnInput, thread: string | undefined, record: (event: CodexEvent) => void) {
    this.input = input
    this.record = record
    this.session = {thread, busy: true, messages: [], steps: [], status: '连接中', revision: 0}
    this.skills = input.options.skills ?? []
    this.child = spawn('codex', ['app-server', '--listen', 'stdio://',
      ...(input.options.search ? ['-c', 'web_search="live"'] : [])], {cwd: input.cwd, env: codexEnv(), windowsHide: true})
    const child = this.child
    let stderr = ''

    child.stderr.on('data', chunk => { stderr += chunk })
    child.on('error', error => this.finish(error.message))
    child.stdin.on('error', error => this.finish(error.message))
    this.done = new Promise(resolve => {
      child.on('close', code => {
        this.finish(this.stopping ? '已停止' : stderr || 'Codex 意外退出 ' + code)
        clearTimeout(this.exitTimer)
        resolve(this.session)
      })
    })
    const lines = createInterface({input: child.stdout})
    lines.on('error', error => this.finish(error.message))
    lines.on('line', line => this.read(line))
    this.request(1, 'initialize', {clientInfo: {name: 'playloom', version: '1.0.0'}, capabilities: {experimentalApi: true}})
  }

  async steer(text: string): Promise<void> {
    if (!this.session.busy || this.stopping) throw Error('当前任务已结束或正在停止')
    return new Promise<void>((resolve, reject) => {
      const id = this.nextRequestId++
      this.steers.set(id, {text, resolve, reject})
      if (this.turn) this.sendSteer(id, text)
    })
  }

  private sendSteer(id: number, text: string) {
    this.request(id, 'turn/steer', {
      threadId: this.session.thread, expectedTurnId: this.turn, input: [{type: 'text', text}],
    })
  }

  private started(turnId: string) {
    // Both the start response and turn/started can announce the same turn.
    if (this.turn || this.stopping) return
    clearTimeout(this.continuationTimer)
    this.turn = turnId
    this.hasFinal = false
    if (this.input.options.goal && this.goalPhase === 'start') {
      this.goalPhase = 'working'
      this.request(6, 'thread/goal/set', {
        threadId: this.session.thread, objective: this.input.options.goal, status: 'active',
        origin: 'automatic', tokenBudget: this.input.options.tokenBudget ?? null,
      })
    }
    for (const [id, pending] of this.steers) this.sendSteer(id, pending.text)
  }

  stop() {
    if (this.stopping) return
    this.stopping = true
    if (!this.session.busy) return
    if (!this.turn) {
      this.finish('已停止')
      return
    }
    this.request(4, 'turn/interrupt', {threadId: this.session.thread, turnId: this.turn})
    this.interruptTimer = setTimeout(() => this.finish('已停止'), 4000).unref()
  }

  private finish(status: string) {
    if (!this.session.busy) return
    for (const item of this.commands.values()) {
      const tool=toolActivity(item,false,this.input.cwd)
      if(tool?.output)this.record({type:'activity',text:tool.label,tool})
    }
    this.commands.clear()
    clearTimeout(this.interruptTimer)
    clearTimeout(this.continuationTimer)
    this.session.busy = false
    for (const pending of this.steers.values()) pending.reject(Error('任务已结束，追加指令未获确认'))
    this.steers.clear()
    this.session.status = status
    this.session.revision++
    const child = this.child
    child.stdin.end()
    if (child.exitCode === null && child.signalCode === null && child.pid) {
      child.kill()
      this.exitTimer = setTimeout(() => child.kill('SIGKILL'), 2000).unref()
    }
  }

  private send(message: unknown) {
    this.child.stdin.write(JSON.stringify(message) + '\n')
  }

  private request(id: number, method: string, params: unknown) {
    this.send({id, method, params})
  }

  private read(line: string) {
    if (!this.session.busy) return
    let message
    try { message = JSON.parse(line) } catch { return }
    try {
      this.handle(message)
    } catch (error) {
      this.finish((error as Error).message)
    }
  }

  private openThread() {
    const {cwd, options} = this.input
    const {thread} = this.session
    this.request(2, thread ? 'thread/resume' : 'thread/start', {
      cwd, threadId: thread, model: options.model, sandbox: options.readonly ? 'read-only' : 'danger-full-access', approvalPolicy: 'never',
      developerInstructions: options.instructions, excludeTurns: thread ? true : undefined,
    })
  }

  private startTurn(text: string, images: TurnInput['images'], outputSchema?: unknown) {
    const {cwd, options} = this.input
    this.request(3, 'turn/start', {
      threadId: this.session.thread, cwd, model: options.model, outputSchema,
      sandboxPolicy: options.readonly ? {type: 'readOnly', networkAccess: false} : {type: 'dangerFullAccess'},
      input: [{type: 'text', text}, ...images.map(({path}) => ({type: 'localImage', path}))],
    })
  }

  private handle(message: any) {
    const {id, method, result, params} = message
    const session = this.session
    if (method && id != null) {
      this.send({id, error: {code: -32601, message: 'Unsupported request'}})
      return
    }
    const pending = this.steers.get(id)
    if (pending) {
      if (message.error) pending.reject(Error(message.error.message))
      else if (!this.turn || result?.turnId !== this.turn) pending.reject(Error('追加指令的执行 ID 不匹配'))
      else {
        this.record({type: 'steer', text: pending.text})
        session.messages.push({user: true, text: pending.text})
        pending.resolve()
      }
      this.steers.delete(id)
      return
    }
    if (message.error) {
      if (id === 2 && session.thread) session.resumedFailed = true
      this.finish(message.error.message)
      return
    }
    if (params?.threadId && params.threadId !== session.thread) return
    if (this.turn && params?.turnId && params.turnId !== this.turn) return

    if (id === 1) {
      this.send({method: 'initialized', params: {}})
      if (this.skills.length) {
        this.request(5, 'skills/extraRoots/set', {extraRoots: this.skills.map(skill => skill.path)})
        return
      }
    }
    if (id === 1 || id === 5) {
      this.openThread()
    } else if (id === 2) {
      const {prompt, images, options} = this.input
      const thread = result.thread.id
      session.thread = thread
      this.record({type: 'thread', thread})
      session.status = '正在构思'
      this.startTurn(prompt, images, options.goal ? undefined : options.schema)
    } else if (id === 7) {
      const status = result.goal?.status
      if (status === 'active') {
        // App Server schedules the next turn while a goal is active.
        if (!this.turn) this.continuationTimer = setTimeout(() => this.finish('Goal 未自动续执行，请重试'), 120000)
      } else if (status === 'complete') {
        if (!this.input.options.schema && this.hasFinal) {
          this.finish('已完成')
          return
        }
        this.goalPhase = 'report'
        const text = this.input.options.schema
          ? '仅按指定结构返回刚才的中文结果 reply 和实机回放操作 actions，不执行新工作。'
          : '用中文简述实际交付、验证结果和遗留问题，不执行新工作。'
        this.record({type: 'steer', text})
        this.startTurn(text, [], this.input.options.schema)
      } else {
        session.goalStop = status
        this.finish('Goal 未完成（' + (status ?? '目标不存在') + '）')
      }
    } else if (id === 3) {
      this.started(result.turn.id)
    } else if (method === 'turn/started') {
      this.started(params.turn.id)
    } else if (method === 'thread/tokenUsage/updated' && params.tokenUsage.modelContextWindow) {
      session.context = params.tokenUsage.last.totalTokens / params.tokenUsage.modelContextWindow
    } else if (method === 'item/started') {
      const item = params.item
      if(item.type==='commandExecution')this.commands.set(item.id,{...item,aggregatedOutput:''})
      if (item.type === 'agentMessage' && item.phase) this.phases.set(item.id, item.phase)
      const activity = toolActivity(item, false, this.input.cwd)
      if (activity) this.activity(activity)
      session.status = activity?.label || itemStatus[item.type] || '制作中'
    } else if (method === 'item/commandExecution/outputDelta') {
      const command=this.commands.get(params.itemId)
      if(command && params.delta){
        command.aggregatedOutput+=params.delta
        this.input.onOutput?.()
      }
      return
    } else if (method === 'item/agentMessage/delta') {
      this.message({type: 'delta', id: params.itemId, text: params.delta})
    } else if (method === 'turn/plan/updated') {
      session.steps = params.plan.map((step: {status: string, step: string}) =>
        (step.status === 'completed' ? '✓ ' : step.status === 'inProgress' ? '› ' : '○ ') + step.step)
      this.record({type:'activity',text:params.explanation || '执行计划',plan:session.steps})
    } else if (method === 'item/completed') {
      const item = params.item
      const command=this.commands.get(item.id)
      if(command){
        item.command ||= command.command
        item.aggregatedOutput ||= command.aggregatedOutput
        this.commands.delete(item.id)
      }
      const activity = toolActivity(item, true, this.input.cwd)
      if (activity) this.activity(activity)
      if(item.type==='plan' && item.text)this.record({type:'activity',text:item.text})
      if (item.type === 'webSearch') session.searched = true
      else if (item.type === 'agentMessage') this.message({type: 'message', id: item.id, text: item.text, phase: item.phase})
      else if (item.type === 'commandExecution' && item.exitCode === 0) this.recordSkillReads(item)
      else if (item.type === 'fileChange') session.revision++
      else return
    } else if (method === 'turn/completed') {
      const {error, status} = params.turn
      if (this.goalPhase === 'working' && status === 'completed' && !error && !this.stopping) {
        this.turn = ''
        session.status = '检查 Goal 进度'
        this.request(7, 'thread/goal/get', {threadId: session.thread})
        this.input.onChange?.(session)
        return
      }
      this.finish(error?.message || (status === 'completed' ? '已完成' : status === 'interrupted' ? '已停止' : '生成失败'))
      return
    } else return
    this.input.onChange?.(session)
  }

  private activity(tool:ToolActivity) {
    this.record({type:'activity',text:tool.label,tool})
    const {output}=tool
    this.input.onTool?.(output && output.length>4096
      ? {...tool,...this.input.outputRef,output:'…（仅显示末尾 4096 个字符）\n'+output.slice(-4096)}
      : tool)
  }

  private message(event: Extract<CodexEvent, {type: 'delta' | 'message'}>) {
    const phase = event.phase ?? this.phases.get(event.id)
    let message = this.output.get(event.id)
    if (!message) {
      message = {text: ''}
      this.output.set(event.id, message)
      this.session.messages.push(message)
    }
    const completed = event.type === 'message'
    message.text = completed ? event.text : message.text + event.text
    if (completed && phase !== 'commentary' && message.text.trim()) this.hasFinal = true
    this.record({...event, phase})
    if (phase === 'commentary' || (completed && !phase && !/^(?:[\[{]|```)/.test(message.text.trimStart()))) {
      this.input.onCommentary?.(event.id, message.text, completed)
    } else if (completed) this.input.onFinal?.(event.id, message.text)
  }

  private recordSkillReads(item: {cwd?: string, commandActions?: {type: string, path?: string}[]}) {
    for (const action of item.commandActions ?? []) {
      if (action.type !== 'read' || !action.path) continue
      const path = resolve(item.cwd || this.input.cwd, action.path).toLowerCase()
      const skill = this.skills.find(skill => join(skill.path, 'SKILL.md').toLowerCase() === path)
      if (skill && !this.session.reads?.includes(skill.name)) this.session.reads = [...this.session.reads ?? [], skill.name]
    }
  }
}
