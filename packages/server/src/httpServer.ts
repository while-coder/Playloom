import {once} from 'node:events'
import {readFileSync} from 'node:fs'
import {createServer, type IncomingMessage, type Server, type ServerResponse} from 'node:http'
import type {AddressInfo} from 'node:net'
import {extname} from 'node:path'
import log4js from 'log4js'
import {localFile} from './files.ts'
import type {ManagedProject, ProjectManager} from './project/projectManager.ts'
import {catalog, configure} from './skills.ts'
import {listModels} from './codex/models.ts'

const logger = log4js.getLogger('httpServer')
const host = '127.0.0.1'
const types: Record<string, string> = {
  html: 'text/html', css: 'text/css', js: 'text/javascript', mjs: 'text/javascript', json: 'application/json',
  md: 'text/plain', svg: 'image/svg+xml', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp',
  png: 'image/png', gif: 'image/gif', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg',
  glb: 'model/gltf-binary', gltf: 'model/gltf+json', wasm: 'application/wasm', woff2: 'font/woff2',
}

function serve(res: ServerResponse, base: string, path: string) {
  const file = localFile(base, path || 'index.html')
  res.setHeader('Content-Type', types[extname(file).slice(1).toLowerCase()] || 'application/octet-stream')
  res.end(readFileSync(file))
}

async function body(req: IncomingMessage) {
  const parts: Buffer[] = []
  for await (const chunk of req) parts.push(chunk)
  return Buffer.concat(parts)
}

function listen(port: number, handle: (req: IncomingMessage, res: ServerResponse, path: string) => Promise<void>) {
  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    try {
      const expected = host + ':' + (server.address() as AddressInfo).port
      if (req.headers.host !== expected || (req.method !== 'GET' && req.headers.origin !== 'http://' + expected)) {
        res.writeHead(403).end()
        return
      }
      await handle(req, res, decodeURIComponent(req.url!.split('?')[0].slice(1)))
    } catch (error) {
      res.writeHead(400).end((error as Error).message)
    }
  })
  return server.listen(port, host)
}

export class PlayloomServer {
  private readonly projects: ProjectManager
  private readonly frontend: string
  private readonly previews = new Map<ManagedProject, Promise<Server>>()

  constructor(projects: ProjectManager, frontend: string) {
    this.projects = projects
    this.frontend = frontend
  }

  start(port: number) {
    const server = listen(port, (req, res, path) => this.handle(req, res, path, origin()))
    const origin = () => 'http://' + host + ':' + (server.address() as AddressInfo).port
    server.once('listening', () => logger.info('Playloom ' + origin()))
    return server
  }

  private preview(project: ManagedProject, origin: string) {
    let pending = this.previews.get(project)
    if (!pending) {
      pending = this.openPreview(project, origin).catch(error => {
        this.previews.delete(project)
        throw error
      })
      this.previews.set(project, pending)
    }
    return pending
  }

  private async openPreview(project: ManagedProject, origin: string) {
    const preview = listen(0, async (req, res, path) => {
      if (req.method === 'GET') res.setHeader('Access-Control-Allow-Origin', origin)
      res.setHeader('Content-Security-Policy', "default-src 'self' data: blob: 'unsafe-inline' 'unsafe-eval'; frame-ancestors " + origin)
      if (req.method === 'PUT' && path === 'config.json') {
        const config = JSON.parse((await body(req)).toString())
        this.projects.get(project.state.id).saveConfig(config)
        res.end()
        return
      }
      serve(res, project.store.gameFolder, path)
    })
    await once(preview, 'listening')
    return preview
  }

  private async handle(req: IncomingMessage, res: ServerResponse, path: string, origin: string) {
    if (!path.startsWith('api/')) {
      res.setHeader('X-Frame-Options', 'DENY')
      serve(res, this.frontend, path)
      return
    }

    res.setHeader('Content-Type', 'application/json')
    const [, id, action, saverId, ...extra] = path.split('/')
    const post = req.method === 'POST'
    if (!post && id === 'models') {
      res.end(JSON.stringify(await listModels()))
      return
    }
    const data = post && action !== 'upload' ? JSON.parse((await body(req)).toString()) : {}
    if (id === 'goal-budget' && action === undefined) {
      if (post && data.tokenBudget===undefined) throw Error('缺少 Goal 预算')
      res.end(JSON.stringify(this.projects.settings(data.tokenBudget,data.limits)))
      return
    }
    if (id === 'skills' || action === 'skills') {
      const folder = id === 'skills' ? undefined : this.projects.get(id).store.folder
      if (post) configure(data.name, data.enabled, folder)
      res.end(JSON.stringify(catalog(folder)))
      return
    }
    if (!id) {
      res.end(JSON.stringify(post ? this.projects.create(data.name) : this.projects.list()))
      return
    }

    const project = this.projects.get(id)
    if (post) {
      if (action === 'stop') project.stop()
      else if (action === 'name') project.rename(data.name)
      else if (action === 'delete' && saverId === undefined) {
        const result = this.projects.delete(id)
        const preview = this.previews.get(project)
        this.previews.delete(project)
        void preview?.then(server => { server.close() }, () => {})
        res.end(JSON.stringify(result))
        return
      } else {
        project.requireIdle()
        if (action === 'chat') project.chat(data.text, data.images || [], data.feature, {model:data.model, files:data.files, generateConcept:data.generateConcept === true})
        else if (action === 'approve') project.approve(data.version, data.model)
        else if (action === 'resume') project.resume(data.model)
        else if (action === 'upload') {
          const name = decodeURIComponent(req.headers.filename as string)
          const content = await body(req)
          res.end(JSON.stringify(this.projects.get(id).upload(name, content, req.headers.feature)))
          return
        } else if (action === 'save') project.saveFile(data.path, data.text)
      }
    } else if (action === 'reviews' && extra.length === 1 && /^\d+-[a-f0-9-]+$/.test(saverId) && /^(?:desktop|portrait|landscape|tablet)-\d+-(?:opening|gameplay|step-\d+)\.png$/.test(extra[0])) {
      serve(res, project.store.metadataFolder, 'reviews/' + saverId + '/' + extra[0])
      return
    } else if (req.method === 'GET' && action === 'assets') {
      res.end(JSON.stringify(project.assets()))
      return
    } else if (req.method === 'GET' && action === 'draft') {
      const name = extra.join('/')
      res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'")
      res.setHeader('X-Content-Type-Options', 'nosniff')
      serve(res, project.draftFolder(saverId,name), name)
      return
    } else if (action === 'progress') {
      res.end(JSON.stringify(project.progress()))
      return
    } else if (action === 'history') {
      res.end(JSON.stringify(project.history()))
      return
    } else if (req.method === 'GET' && action === 'conversations') {
      if(extra[0]==='output' && extra.length===3){
        const run=project.codex.read(saverId)?.runs.find(entry=>entry.id===extra[1])
        const output=run?.messages.find(message=>message.tool?.id===extra[2])?.tool?.output
        if(output===undefined)throw Error('未找到对应的命令输出')
        res.end(JSON.stringify(output))
        return
      }
      if (extra.length) throw Error('无效的 Codex 存档路径')
      const result = project.conversations(saverId)
      if (!result) res.statusCode = 404
      res.end(JSON.stringify(result ?? {error: 'Codex 对话不存在'}))
      return
    } else if (action === 'zip') {
      res.setHeader('Content-Type', 'application/zip')
      res.setHeader('Content-Disposition', 'attachment; filename=game.zip')
      res.end(project.exportZip())
      return
    } else if (action === 'attachment') {
      const file = localFile(project.store.gameFolder, path.slice(('api/' + id + '/attachment/').length))
      res.setHeader('Content-Type', 'application/octet-stream')
      res.setHeader('Content-Disposition', 'attachment')
      res.end(readFileSync(file))
      return
    } else if (action === 'file') {
      res.end(JSON.stringify(project.readFile(path.slice(('api/' + id + '/file/').length))))
      return
    }

    const preview = await this.preview(project, origin)
    if (!preview.listening) throw Error('项目预览已关闭')
    const url = 'http://' + host + ':' + (preview.address() as AddressInfo).port + '/'
    res.end(JSON.stringify({...project.state, url, files: project.files()}))
  }
}
