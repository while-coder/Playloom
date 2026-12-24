import {resolve} from 'node:path'
import {PlayloomServer} from './httpServer.ts'
import {ProjectManager} from './project/projectManager.ts'

const application = resolve(import.meta.dirname, '../../..')
const root = resolve(process.env.PLAYLOOM_DATA || resolve(application, 'games'))
const frontend = resolve(application, process.env.PLAYLOOM_DIST || 'dist')
const projects = new ProjectManager(root)
new PlayloomServer(projects, frontend).start(Number(process.env.PORT || 4173))
