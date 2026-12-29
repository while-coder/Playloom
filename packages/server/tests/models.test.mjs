import assert from 'node:assert/strict'
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {delimiter, join} from 'node:path'
import {test} from 'node:test'
import {listModels} from '../src/codex/models.ts'

test('model discovery prefers live results and only falls back to recent visible models',
  {skip: process.platform === 'win32'}, async t => {
    const home = mkdtempSync(join(tmpdir(), 'playloom-models-'))
    t.after(() => rmSync(home, {recursive: true, force: true}))
    const path = process.env.PATH
    process.env.PATH = home + delimiter + path
    t.after(() => {process.env.PATH = path})
    const previous = process.env.CODEX_HOME
    process.env.CODEX_HOME = home
    t.after(() => {
      if (previous === undefined) delete process.env.CODEX_HOME
      else process.env.CODEX_HOME = previous
    })
    const cache = date => writeFileSync(join(home, 'models_cache.json'), JSON.stringify({
      fetched_at: date, models: [
        {slug: 'cached', visibility: 'list'}, {slug: 'hidden', visibility: 'hide'}
      ]
    }))
    const cli = source => writeFileSync(join(home, 'codex'), '#!/usr/bin/env node\n' + source, {mode: 0o755})
    cache(new Date())
    cli(`require('node:readline').createInterface({input:process.stdin}).on('line', line => {
      const {id} = JSON.parse(line)
      if (id) console.log(JSON.stringify({id, result:{data:[{model:'live',displayName:'Live'}]}}))
    })`)
    assert.deepEqual(await listModels(), [{model:'live',displayName:'Live'}])
    cli('process.stdin.resume()')
    const slow = listModels()
    assert.equal(slow, listModels())
    assert.deepEqual(await slow, [{model:'cached',displayName:'cached'}])
    cli('console.error("offline"); process.exit(1)')
    assert.deepEqual(await listModels(), [{model:'cached',displayName:'cached'}])
    cache(new Date(0))
    await assert.rejects(listModels(), /offline/)
  })
