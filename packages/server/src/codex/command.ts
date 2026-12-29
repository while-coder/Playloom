import {homedir} from 'node:os'
import {delimiter, join} from 'node:path'

// GUI launches may omit the standalone CLI's install directory.
export function codexEnv() {
  if (process.platform === 'win32') return process.env
  const path = process.env.PATH || '/usr/bin:/bin'
  return {...process.env, PATH: path + delimiter + join(homedir(), '.local', 'bin')}
}
