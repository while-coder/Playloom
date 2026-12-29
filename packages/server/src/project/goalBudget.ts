import {randomUUID} from 'node:crypto'
import {existsSync,readFileSync,renameSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'

function validate(value:unknown):number|null {
  if(value===null)return null
  if(typeof value!=='number'||!Number.isSafeInteger(value)||value<1)throw Error('Goal 预算请填写正整数，留空表示不限')
  return value
}

export function goalBudget(root:string,update?:unknown){
  const path=join(root,'.playloom-goal-budget.json')
  if(update===undefined)return existsSync(path)?validate(JSON.parse(readFileSync(path,'utf8'))):null
  const value=validate(update)
  const temp=path+'.'+randomUUID()+'.tmp'
  writeFileSync(temp,JSON.stringify(value)+'\n',{flag:'wx',mode:0o600})
  renameSync(temp,path)
  return value
}
