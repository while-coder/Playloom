import { readlinkSync, unlinkSync } from 'node:fs'
import { hostname } from 'node:os'

// VS Code checks for SingletonLock before Chrome can recover a stale lock.
function clearStaleLock(lock) {
  let target
  try {
    target = readlinkSync(lock)
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'EINVAL') return
    throw error
  }

  const match = /^(.*)-([1-9]\d*)$/.exec(target)
  if (!match || match[1] !== hostname()) return
  const pid = Number(match[2])
  if (pid > 0x7fffffff) return
  try {
    process.kill(pid, 0)
  } catch (error) {
    if (error.code !== 'ESRCH') return
    // A new browser may have taken ownership during the process check.
    try {
      if (readlinkSync(lock) === target) unlinkSync(lock)
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
  }
}

if (process.platform !== 'win32') {
  clearStaleLock(new URL('../.debug/chrome/SingletonLock', import.meta.url))
}
