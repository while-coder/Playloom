export function gameTitle(message:string){
 const text=message.trim()
 const explicit=text.match(/《([^》\n]+)》/)?.[1]
   ??text.match(/(?:游戏名(?:称)?(?:是|为)?|叫做|取名为?|命名为|名为|叫)\s*[:：]?\s*[“"「']?([^，。！？、,;；\n”"」']+)/)?.[1]
 const topic=text.replace(/^(?:请|我想要?|我要|帮我|给我|来|请你|想要|你帮我|做|制作|开发|创建|设计|生成|一个|一款|个|款|\s)+/u,'')
   .split(/[，。！？；,;!\n]/)[0].split(/(?:要求|支持|需要|玩法是|场景风格)/)[0]
 const short=Array.from(explicit?.trim()||topic.trim()||text).slice(0,24).join('')
 const name=short.replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').replace(/[. ]+$/,'')
 return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name)?name+'游戏':name||'游戏项目'
}
