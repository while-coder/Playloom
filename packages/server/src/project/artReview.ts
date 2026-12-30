const dimensions=['风格与构图','模型与材质','场景与光影','实机清晰度'] as const
const str={type:'string'}
const object=(properties:Record<string,unknown>)=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false})
const finding=object({passed:{type:'boolean'},evidence:str,fix:str,files:{type:'array',items:str}})
export const artSchema=object({
  usedSkills:{type:'array',items:str},
  checks:object(Object.fromEntries(dimensions.map(name=>[name,finding]))),
  resolved:{type:'array',items:object({id:str,screenshot:str,evidence:str})}
})
type Finding={passed:boolean,evidence:string,fix:string,files:string[]}
export type ArtIssue=Finding & {id:string,category:string}
export type ArtReport={
  checks:Record<typeof dimensions[number],Finding>
  resolved:{id:string,screenshot:string,evidence:string}[]
}

export const scenePlan=`3D 项目先做一个代表性实机场景。stage=0 只安排该场景必需的主体、地形、材质与关键特效资源，按文件划分责任。平台随后自动安排场景搭建与独立美术审核，不要另派搭建任务。其余资源、正式玩法和关卡从 stage=1 起按依赖排期，沿用审核通过的相机、灯光、材质和渲染代码。明确代表场景对应哪张效果图、实际游玩距离、目标风格和主要光影特征。`
export const buildScene=`搭建首个代表性 3D 实机场景。使用正式引擎、已交付模型和可复用的运行时代码，在 index.html 直接展示与对应效果图相同视角的实际游玩画面。按目标设备构图，还原主体、环境材质、光影层次、关键动态效果和 HUD。禁止用效果图贴屏或单独制作无法复用的展示页。记录场景入口、视觉规范和复用方式。此阶段只需能观察场景，无需菜单、完整玩法或其他关卡。`
export const artInstructions=`你是独立的 3D 美术审核员，只读。只判断视觉表现，不以功能完成度、资源格式或敌我可辨代替美术达标。逐张匹配相同场景和视角的效果图与当前实机图，按确认的风格判断，允许合理的原创差异。每项 evidence 写明截图名、画面位置与对比结果。半写实目标下，明显的几何占位、重复噪声代替自然材质、缺失的体积与接触阴影、显著锯齿均须在对应项判失败。缺少可比较的实机画面时要求补拍，不能推断通过。失败项给出具体 fix，确需重制源资源时在 files 填对应资源清单中的精确路径，渲染或取景问题留空。旧缺陷仅在本轮截图可证明已修复时写入 resolved，逐条填写原 id、当前截图文件名与变化证据。遗漏或未覆盖的问题继续阻塞。`

export function assessArt(report:ArtReport,previous:ArtIssue[],screenshots:string[],round:number){
  const closed=report.resolved.filter(r=>screenshots.includes(r.screenshot)&&r.evidence.trim())
  const open=previous.filter(issue=>!closed.some(r=>r.id===issue.id))
  const notes=closed.map(r=>r.id+' 已修复 '+r.screenshot+' · '+r.evidence)
  for(const category of dimensions){
    const check=report.checks[category]
    notes.push(category+' · '+check.evidence)
    if(!check.passed&&!open.some(i=>i.category===category&&i.fix===check.fix)){
      open.push({...check,category,id:round+'-'+category})
    }
  }
  for(const issue of open)notes.push(issue.id+' · '+issue.evidence+' → '+issue.fix+' '+issue.files.join('、'))
  if(!screenshots.length)notes.push('缺少实机截图，请修复入口并重新回放。')
  return {open,passed:!!screenshots.length&&!open.length,findings:notes.join('\n')}
}
