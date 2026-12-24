import {createHash} from 'node:crypto'
import {join} from 'node:path'
import type {CodexManager} from './codex/codexManager.ts'
import {ConversationSaver} from './codex/conversationSaver.ts'
import type {Feature, Project, Task} from './contracts.ts'
import type {ProjectStore} from './project/projectStore.ts'

type OldFeature = Feature & {thread?: string, context?: number}
type OldTask = Task & {thread?: string, conversationId?: string}

// Use stable IDs so a restart during import cannot duplicate or overwrite an archive.
export function migrateSavers(project: Project, store: ProjectStore, codex: CodexManager) {
  const source = join(store.metadataFolder, 'conversations')
  const ids = new Map<string, string>()
  const features: OldFeature[] = project.features ?? []
  const archives = new Set(ConversationSaver.list(source).map(entry => entry.id))
  function link(oldId: string, feature?: Pick<OldFeature, 'name' | 'thread' | 'context'>) {
    const existing = ids.get(oldId)
    if (existing) return existing
    const id = createHash('sha256').update(JSON.stringify([project.id, oldId])).digest('hex')
    codex.get(id).saver.importArchive(source, oldId, feature)
    ids.set(oldId, id)
    return id
  }
  const featuresByThread = new Map<string, Feature>()
  for (const feature of features) {
    if (feature.thread) featuresByThread.set(feature.thread, feature)
    if (feature.thread || archives.has(feature.id)) feature.saverId = link(feature.id, feature)
    delete feature.thread
    delete feature.context
  }
  for (const id of archives) link(id)
  function convert(task: OldTask) {
    const feature = task.thread && featuresByThread.get(task.thread)
    if (task.conversationId) task.saverId = link(task.conversationId, {name: task.title, thread: task.thread})
    else if (feature) task.saverId = feature.saverId
    else if (task.thread) task.saverId = link(task.id, {name: task.title, thread: task.thread})
    delete task.conversationId
    delete task.thread
  }
  for (const task of project.tasks ?? []) convert(task)
  const linked = new Set(ids.values())
  for (const task of store.history() as OldTask[]) {
    if (task.conversationId || task.thread) {
      convert(task)
      store.saveTask(task)
    }
    if (task.saverId) linked.add(task.saverId)
  }
  project.saverIds = [...linked]
  store.save(project)
}
