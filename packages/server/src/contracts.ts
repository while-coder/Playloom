export interface AssetFile {
 name:string
 size:number
 modified:number
 staging?:string
}
export interface ProductionLimits {
 parallelism:number
 retries:number
 polish:number
}
export interface SkillInfo {
 name:string
 description:string
 source:'内置'|'用户'|'项目'
 path:string
 enabled:boolean
 custom:boolean
}
export interface ToolActivity {
 id:string
 label:string
 detail:string
 command?:string
 cwd?:string
 exitCode?:number
 output?:string
 outputSaver?:string
 outputRun?:string
 state:'执行中'|'完成'|'失败'|'已停止'|'中断'
}
export interface ChatMessage {
 files?:string[]
 user?:boolean
 text:string
 images?:string[]
 task?:string
 phase?:'final_answer'|'retry'
 retry?:number
 planHistory?:string[][]
 tools?:ToolActivity[]
 plan?:string[]
}
export interface Session {
 saverId?:string
 goalStop?:string
 searched?:boolean
 reads?:string[]
 thread?:string
 context?:number
 note?:string
 resumedFailed?:boolean
 messages:ChatMessage[]
 steps:string[]
 status:string
 busy:boolean
 revision:number
}
export interface Concept {
 phase:'research'|'questions'|'review'|'approved'
 research?:string
 sources?:string[]
 questions?:{title:string,options:string[],multiple?:boolean}[]
 proposal?:{engine:string,reason:string,introduction:string,assets:string,visual:string}
 illustrations?:string[]
 version?:string
}
export type ConceptAgent='research'|'design'|'illustration'
export type ProjectAgent=ConceptAgent|'assets'|'planner'|'integration'|'review'|'artReview'|'polish'
export interface Project {
 productionPending?:boolean
 concept:Concept
 agentSaverIds?:Partial<Record<ProjectAgent,string>>
 saverIds:string[]
 messages:Session['messages']
 steps:string[]
 status:string
 busy:boolean
 revision:number
 id:string
 name:string
 features?:Feature[]
 tasks?:Task[]
}
export interface Feature {
 id:string
 name:string
 saverId?:string
 summary:string
}
export interface Task {
 startedAt?:number
 lastActivityAt?:number
 operation?:string
 retries?:number
 goal?:string
 screenshots?:string[]
 available?:string[]
 reads?:string[]
 reported?:string[]
 id:string
 title:string
 feature?:string
 saverId?:string
 stage:number
 files:string[]
 status:string
 state:'等待'|'执行中'|'完成'|'失败'|'已停止'|'中断'|'已跳过'
 note?:string
 reply?:string
 steps:string[]
}

export interface CodexConversationEntry {
 id:string
 updatedAt:number
}

export interface CodexConversation {
 id:string
 runs:CodexRun[]
}

export interface CodexRun {
 id:string
 taskId:string
 kind:'chat'|'feature'|ProjectAgent
 title:string
 thread?:string
 startedAt:number
 finishedAt?:number
 status:string
 messages:CodexMessage[]
}

export interface CodexMessage {
 role:'user'|'assistant'|'activity'
 at:number
 tool?:ToolActivity
 plan?:string[]
 text:string
 images?:string[]
 phase?:'commentary'|'final_answer'
}

