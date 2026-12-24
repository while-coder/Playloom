import {readdirSync, realpathSync} from 'node:fs'
import {join, resolve, sep} from 'node:path'

export function listFiles(base: string, prefix = ''): string[] {
  return readdirSync(join(base, prefix), {withFileTypes: true}).flatMap(entry => {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') return []
    const path = prefix + entry.name
    if (entry.isDirectory()) return listFiles(base, path + '/')
    return entry.isFile() ? [path] : []
  })
}

export function localFile(base: string, path: string) {
  const target = resolve(base, path)
  if (!target.startsWith(base + sep) || !realpathSync(target).startsWith(realpathSync(base) + sep)) {
    throw Error('文件不可访问')
  }
  return target
}
