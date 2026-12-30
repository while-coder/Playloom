import {existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import type {Project, Task} from '../contracts.ts'
import type {ProductionCheckpoint} from './projectWorkflow.ts'

export const memoryKeys = ['design', 'architecture', 'art', 'modules', 'decisions'] as const

export class ProjectStore {
  // Only live workers can expose drafts. Never discover workspaces from old runs on disk.
  readonly drafts = new Map<string, {files:string[], prefix?:string}>()
  production?: ProductionCheckpoint
  readonly folder: string
  readonly gameFolder: string
  readonly metadataFolder: string

  constructor(folder: string) {
    this.folder = folder
    this.gameFolder = join(folder, 'game')
    this.metadataFolder = join(folder, '.playloom')
  }

  read(): Project | undefined {
    const path = join(this.folder, 'project.json')
    if (!existsSync(this.gameFolder) || !existsSync(path)) return
    const {production, ...project} = JSON.parse(readFileSync(path, 'utf8'))
    this.production = production
    return project
  }

  save(project: Project) {
    // Publish the task states and their handoff data in the same atomic rename.
    const snapshot = {...project, production:this.production}
    this.writeJSON(join(this.folder, 'project.json'), snapshot)
  }

  saveTask(task: Task) {
    const folder = join(this.metadataFolder, 'tasks')
    mkdirSync(folder, {recursive: true})
    this.writeJSON(join(folder, task.id + '.json'), task)
  }

  history(): Task[] {
    const folder = join(this.metadataFolder, 'tasks')
    if (!existsSync(folder)) return []
    return readdirSync(folder).filter(name => name.endsWith('.json')).sort().reverse()
      .map(name => JSON.parse(readFileSync(join(folder, name), 'utf8')))
  }

  readMemory() {
    const folder = join(this.metadataFolder, 'memory')
    return Object.fromEntries(memoryKeys.map(key => {
      const path = join(folder, key + '.md')
      return [key, existsSync(path) ? readFileSync(path, 'utf8') : '']
    }))
  }

  saveMemory(updates: Record<typeof memoryKeys[number], string>) {
    const folder = join(this.metadataFolder, 'memory')
    mkdirSync(folder, {recursive: true})
    for (const key of memoryKeys) {
      if (updates[key]?.trim()) writeFileSync(join(folder, key + '.md'), updates[key])
    }
  }

  private writeJSON(path: string, value: Project | Task) {
    const temporary = path + '.tmp'
    writeFileSync(temporary, JSON.stringify(value))
    renameSync(temporary, path)
  }
}
