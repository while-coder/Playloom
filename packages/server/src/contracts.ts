export interface SkillInfo {
 name:string
 description:string
 source:'内置'|'用户'|'项目'
 path:string
 enabled:boolean
 custom:boolean
}
export interface Session {
 reads?:string[]
 thread?:string
 context?:number
 resumedFailed?:boolean
 messages:{user?:boolean,text:string,images?:string[],task?:string}[]
 steps:string[]
 status:string
 busy:boolean
 revision:number
}
export interface Project extends Omit<Session,'thread'|'context'|'resumedFailed'> {
 id:string
 name:string
 features?:Feature[]
 tasks?:Task[]
}
export interface Feature {
 id:string
 name:string
 thread?:string
 context?:number
 summary:string
}
export interface Task {
 available?:string[]
 reads?:string[]
 reported?:string[]
 id:string
 title:string
 feature?:string
 thread?:string
 stage:number
 files:string[]
 status:string
 state:'等待'|'执行中'|'完成'|'失败'|'已停止'|'中断'
 note?:string
 reply?:string
 steps:string[]
}

