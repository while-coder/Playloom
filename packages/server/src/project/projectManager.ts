import {randomUUID} from 'node:crypto'
import {lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmdirSync, rmSync, statSync, writeFileSync} from 'node:fs'
import {dirname, join, resolve} from 'node:path'
import {zipSync} from 'fflate'
import log4js from 'log4js'
import {restoreReplies} from '../codex/transcript.ts'
import {CodexManager} from '../codex/codexManager.ts'
import type {Project} from '../contracts.ts'
import {listFiles, localFile} from '../files.ts'
import {migrateSavers} from '../migrateSavers.ts'
import {goalBudget} from './goalBudget.ts'
import {ProjectStore} from './projectStore.ts'
import {startWorkflow} from './projectWorkflow.ts'

const logger = log4js.getLogger('projectManager')

export class ManagedProject {
  readonly state: Project
  readonly store: ProjectStore
  readonly codex: CodexManager
  private job?: ReturnType<typeof startWorkflow>

  constructor(state: Project, store: ProjectStore) {
    this.state = state
    this.store = store
    mkdirSync(store.metadataFolder, {recursive: true, mode: 0o700})
    if (!lstatSync(store.metadataFolder).isDirectory()) throw Error('项目元数据目录不可访问')
    this.codex = new CodexManager(join(store.metadataFolder, 'savers'), store.gameFolder)
    if (!state.saverIds) migrateSavers(state, store, this.codex)
    if (!state.transcriptVersion) {
      const runs = state.saverIds.flatMap(id => {
        try { return this.codex.read(id)?.runs ?? [] }
        catch { logger.warn('无法读取旧对话', id); return [] }
      })
      restoreReplies(state, runs)
      state.transcriptVersion = 1
      if (!state.busy && runs.length) store.save(state)
    }
    if (!state.busy) return

    for (const task of state.tasks ?? []) {
      if (task.state === '执行中' || task.state === '等待') {
        task.state = '中断'
        task.status = '服务重启'
        store.saveTask(task)
      }
    }
    for (const message of state.messages) {
      for (const tool of message.tools ?? []) {
        if (tool.state === '执行中') tool.state = '中断'
      }
    }
    state.busy = false
    state.status = '上次任务已中断'
    store.save(state)
  }

  rename(name: string) {
    this.state.name = name
    this.store.save(this.state)
  }

  approve(version: string, model?: string) {
    this.requireIdle()
    const concept = this.state.concept
    if (concept?.phase !== 'review' || !version || version !== concept.version || !concept.proposal) {
      throw Error('方案已更新，请刷新后重新确认')
    }
    localFile(this.store.gameFolder, 'concept.png')
    this.chat('确认当前游戏介绍和效果图，开始制作。', [], undefined, {approved:true, model})
  }

  resume(model?: string) {
    this.requireIdle()
    if (!this.state.productionPending || this.state.concept?.phase !== 'approved') throw Error('没有待继续的制作任务')
    const saved = this.store.production
    this.chat('继续制作', saved?.images ?? [], saved?.feature, {resume:true, model:model || saved?.model})
  }

  chat(text: string, images: string[], feature?: string, {approved=false,generateConcept=false,model,files,resume}: {approved?:boolean,generateConcept?:boolean,model?:string,files?:string[],resume?:boolean} = {}) {
    this.requireIdle()
    const concept = this.state.concept
    const references = concept && concept.phase !== 'approved'
      ? [...new Set([...this.state.messages.flatMap(m => m.user ? m.images ?? [] : []), ...images])]
      : images
    const paths = references.map(name => localFile(this.store.gameFolder, name))
    const job = startWorkflow(this.codex, this.store, this.state, {text, images, paths, references, feature, approved, generateConcept, model, files, resume})
    this.job = job
    void job.done.catch(error => {
      this.state.busy = false
      this.state.status = '保存制作记录失败'
      logger.error('保存制作记录失败', error)
    }).finally(() => {
      if (this.job === job) this.job = undefined
    })
  }

  stop() {
    this.job?.stop()
  }

  requireIdle(message = '当前任务尚未完成') {
    if (this.state.busy) throw Error(message)
  }

  progress() {
    const {busy, status, steps, tasks, messages} = this.state
    const messageStart = Math.max(0, messages.findLastIndex(message => message.user))
    return {busy, status, steps, tasks, messageStart, messages: messages.slice(messageStart)}
  }

  history() {
    return {tasks: this.store.history(), memory: this.store.readMemory()}
  }

  conversations(id?: string) {
    return id ? this.codex.read(id) : this.codex.list()
  }

  files() {
    const base = this.store.gameFolder
    return listFiles(base).map(name => ({name, size: statSync(join(base, name)).size}))
  }

  readFile(name: string) {
    return readFileSync(localFile(this.store.gameFolder, name), 'utf8')
  }

  saveFile(name: string, text: string) {
    this.requireIdle()
    if (this.state.concept && this.state.concept.phase !== 'approved' && name === 'game-intro.md') {
      throw Error('请通过对话修改待确认的方案')
    }
    this.writeGameFile(name, text)
  }

  saveConfig(config: unknown) {
    this.requireIdle('制作中')
    this.writeGameFile('config.json', JSON.stringify(config, null, 2))
  }

  upload(filename: string, content: Buffer, featureId?: string | string[]) {
    this.requireIdle()
    const feature = this.state.features?.find(entry => entry.id === featureId)
    const prefix = feature ? 'features/' + feature.id + '/assets/' : ''
    const name = prefix + randomUUID() + '-' + filename.replace(/[\\/:*?"<>|]/g, '_')
    const base = this.store.gameFolder
    mkdirSync(join(base, prefix), {recursive: true})
    writeFileSync(join(base, name), content, {flag: 'wx'})
    this.changed()
    return name
  }

  exportZip() {
    const base = this.store.gameFolder
    return zipSync(Object.fromEntries(listFiles(base).map(name => [name, readFileSync(localFile(base, name))])))
  }

  private writeGameFile(name: string, text: string) {
    writeFileSync(localFile(this.store.gameFolder, name), text)
    this.changed()
  }

  private changed() {
    this.state.revision++
    this.store.save(this.state)
  }
}

export class ProjectManager {
  private readonly root: string
  private readonly projects = new Map<string, ManagedProject>()

  constructor(root: string) {
    this.root = resolve(root)
    mkdirSync(this.root, {recursive: true})
    for (const entry of readdirSync(this.root, {withFileTypes: true})) {
      if (!entry.isDirectory()) continue
      const store = new ProjectStore(join(this.root, entry.name))
      const state = store.read()
      if (!state) continue
      this.projects.set(state.id, new ManagedProject(state, store))
    }
  }

  goalBudget(value?:unknown) {
    return goalBudget(this.root,value)
  }

  get(id: string) {
    const project = this.projects.get(id)
    if (!project) throw Error('项目不存在')
    return project
  }

  list() {
    return Array.from(this.projects.values(), ({state: {id, name, busy}}) => ({id, name, busy}))
  }

  create(name: string) {
    const id = randomUUID()
    const store = new ProjectStore(join(this.root, id))
    mkdirSync(store.folder)
    mkdirSync(store.gameFolder)
    const state: Project = {id, name, transcriptVersion:1, concept:{phase:"research"}, saverIds: [], messages: [], busy: false, status: '', steps: [], revision: 0}
    store.save(state)
    this.projects.set(id, new ManagedProject(state, store))
    return state
  }

  delete(id: string) {
    const project = this.get(id)
    project.requireIdle('请先停止当前任务，再删除项目')
    const folder = project.store.folder
    if (dirname(folder) !== this.root || !lstatSync(folder).isDirectory()) throw Error('项目目录不可删除')

    // Move the project out of the list of active directories before removing its contents.
    const staging = mkdtempSync(join(this.root, '.deleted-'))
    try {
      renameSync(folder, join(staging, 'project'))
    } catch (error) {
      rmdirSync(staging)
      throw error
    }

    this.projects.delete(id)
    try {
      rmSync(staging, {recursive: true, maxRetries: 2})
      return {filesRemoved: true}
    } catch (error) {
      logger.error('清理项目目录失败', error)
      return {filesRemoved: false}
    }
  }
}
