import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'

type Model = {model:string,displayName:string}
let pending:Promise<Model[]>|undefined

export function listModels() {
  return pending ??= queryModels().finally(()=>{pending=undefined})
}

function queryModels():Promise<Model[]> {
  return new Promise((resolve,reject)=>{
    const child=spawn('codex',['app-server','--listen','stdio://'],{windowsHide:true})
    const results:Model[]=[]
    const timer=setTimeout(()=>finish(Error('读取 Codex 模型超时')),15000)
    let done=false
    function finish(error?:Error){
      if(done)return
      done=true
      clearTimeout(timer)
      child.stdin.end()
      child.kill()
      if(error)reject(error)
      else resolve(results)
    }
    function send(message:unknown){
      child.stdin.write(JSON.stringify(message)+'\n')
    }
    function page(cursor?:string){
      send({id:2,method:'model/list',params:{cursor}})
    }
    child.stderr.resume()
    child.on('error',finish)
    child.stdin.on('error',finish)
    child.on('close',()=>finish(Error('Codex 模型服务已退出')))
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
          else finish()
        }
      }catch(error){finish(error as Error)}
    })
    send({id:1,method:'initialize',params:{clientInfo:{name:'playloom',version:'1.0.0'}}})
  })
}
