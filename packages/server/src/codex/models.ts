import {readFile} from 'node:fs/promises'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {codexEnv} from './command.ts'
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'

type Model = {model:string,displayName:string}
let pending:Promise<Model[]>|undefined

export function listModels() {
  return pending ??= queryModels().finally(()=>{pending=undefined})
}

async function cachedModels(): Promise<Model[]> {
  try {
    const home = process.env.CODEX_HOME || join(homedir(), '.codex')
    const cache = JSON.parse(await readFile(join(home, 'models_cache.json'), 'utf8'))
    const age = Date.now() - Date.parse(cache.fetched_at)
    if (!(age >= 0 && age < 24 * 60 * 60 * 1000) || !Array.isArray(cache.models)) return []
    const models: Model[] = []
    for (const item of cache.models) {
      if (item?.visibility !== 'list' || typeof item.slug !== 'string' || !item.slug.trim()) continue
      const displayName = typeof item.display_name === 'string' && item.display_name || item.slug
      models.push({model: item.slug, displayName})
    }
    return models
  } catch {
    return []
  }
}

function queryModels():Promise<Model[]> {
  return new Promise((resolve,reject)=>{
    const child=spawn('codex',['app-server','--listen','stdio://'],{env:codexEnv(),windowsHide:true})
    const results:Model[]=[]
    const timer=setTimeout(()=>finish(Error('读取 Codex 模型超时')),30000)
    const fallback=setTimeout(()=>void useCache(),2000)
    async function useCache(error?:Error){
      const cached=await cachedModels()
      if(done)return
      if(cached.length)finish(undefined,cached)
      else if(error)finish(error)
    }
    let done=false
    function finish(error?:Error, models=results){
      if(done)return
      done=true
      clearTimeout(timer)
      clearTimeout(fallback)
      child.stdin.end()
      child.kill()
      if(error)reject(error)
      else resolve(models)
    }
    function send(message:unknown){
      child.stdin.write(JSON.stringify(message)+'\n')
    }
    function page(cursor?:string){
      send({id:2,method:'model/list',params:{cursor}})
    }
    let stderr=''
    child.stderr.on('data',chunk=>{stderr=(stderr+chunk).slice(-500)})
    child.on('error',(error:NodeJS.ErrnoException)=>finish(error.code==='ENOENT'?Error('找不到 Codex CLI，请检查安装路径和 PATH'):error))
    child.stdin.on('error',error=>void useCache(error))
    child.on('close',()=>{if(!done)void useCache(Error(stderr.trim()||'Codex 模型服务已退出'))})
    createInterface({input:child.stdout}).on('line',line=>{
      if(done)return
      try{
        const {id,result,error}=JSON.parse(line)
        if(error)return finish(Error(error.message))
        if(id===1){
          send({method:'initialized',params:{}})
          page()
        }else if(id===2){
          for(const {model,displayName} of result.data)results.push({model,displayName})
          if(result.nextCursor)page(result.nextCursor)
          else if(results.length)finish()
          else void useCache(Error('Codex 未返回可用模型'))
        }
      }catch(error){finish(error as Error)}
    })
    send({id:1,method:'initialize',params:{clientInfo:{name:'playloom',version:'1.0.0'}}})
  })
}
