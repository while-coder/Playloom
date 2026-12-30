import {chromium,type Page} from 'playwright-core'
import {mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {localFile} from '../files.ts'

export interface PlayAction {
  action: 'click'|'drag'|'key'|'wait'|'screenshot'|'device'
  key: string
  x: number
  y: number
  toX: number
  toY: number
  ms: number
}

export async function playtest(base:string, folder:string, actions:PlayAction[], signal:AbortSignal, onActivity?:(operation:string)=>void) {
  const origin='http://127.0.0.1'
  const devices=new Map([
    ['desktop',{width:1280,height:800}],['portrait',{width:390,height:844}],
    ['landscape',{width:844,height:390}],['tablet',{width:1024,height:768}],
  ])
  const images:{path:string,name:string}[]=[]
  const errors=new Set<string>()
  const browser=await chromium.launch({channel:process.env.PLAYLOOM_BROWSER || 'chrome',chromiumSandbox:true})
  const close=()=>{void browser.close()}
  signal.addEventListener('abort',close)
  try {
    signal.throwIfAborted()
    mkdirSync(folder,{recursive:true})
    let page!:Page
    let viewport=devices.get('desktop')!
    let prefix='',session=0
    async function start(device:string){
      viewport=devices.get(device)!
      const mobile=device!=='desktop'
      prefix=device+'-'+(++session)+'-'
      page=await browser.newPage({viewport,serviceWorkers:'block',isMobile:mobile,hasTouch:mobile})
      page.setDefaultTimeout(60000)
      // Serve only the game's own files. Never expose Studio or the live player profile.
      await page.context().route('**/*',async route=>{
        const url=new URL(route.request().url())
        if(url.origin!==origin || route.request().method()!=='GET')return route.abort()
        try{
          const file=localFile(base,decodeURIComponent(url.pathname.slice(1))||'index.html')
          await route.fulfill({path:file,headers:{
            'Content-Security-Policy':"default-src 'self' data: blob: 'unsafe-inline' 'unsafe-eval'; connect-src 'self' data: blob:",
          }})
        }catch{
          await route.fulfill({status:404})
        }
      })
      page.on('pageerror',error=>errors.add(error.message))
      page.on('response',res=>{if(res.status()>=400)errors.add(res.status()+' '+res.url())})
      page.on('requestfailed',req=>errors.add('加载失败 '+req.url()))
      await page.goto(origin+'/index.html',{waitUntil:'load'})
      await page.evaluate(()=>document.fonts.ready.then(()=>true))
      await shot('opening.png')
    }
    async function shot(file:string){
      const name=prefix+file
      const path=join(folder,name)
      await page.screenshot({path,timeout:30000})
      images.push({name,path})
      onActivity?.('已截图 · '+name)
    }
    const x=(value:number)=>value*viewport.width
    const y=(value:number)=>value*viewport.height
    if(actions[0]?.action!=='device')await start('desktop')
    for(const [index,a] of actions.entries()){
      signal.throwIfAborted()
      onActivity?.('浏览器回放 · 第 '+(index+1)+'/'+actions.length+' 步')
      const ms=Math.max(0,Math.min(a.ms,30000))
      if(a.action==='device'){
        if(session){
          await shot('gameplay.png')
          await page.close()
        }
        await start(a.key)
      }
      if(a.action==='click'){
        if(prefix.startsWith('desktop-'))await page.mouse.click(x(a.x),y(a.y))
        else await page.touchscreen.tap(x(a.x),y(a.y))
      }
      if(a.action==='drag'){
        if(prefix.startsWith('desktop-')){
          await page.mouse.move(x(a.x),y(a.y))
          await page.mouse.down()
          await page.mouse.move(x(a.toX),y(a.toY),{steps:20})
          await page.mouse.up()
        }else{
          const cdp=await page.context().newCDPSession(page)
          for(let i=0;i<=20;i++){
            await cdp.send('Input.dispatchTouchEvent',{type:i?'touchMove':'touchStart',
              touchPoints:[{x:x(a.x+(a.toX-a.x)*i/20),y:y(a.y+(a.toY-a.y)*i/20)}]})
          }
          await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
          await cdp.detach()
        }
      }
      if(a.action==='key')await page.keyboard.down(a.key)
      await page.waitForTimeout(ms)
      if(a.action==='key')await page.keyboard.up(a.key)
      if(a.action==='screenshot')await shot('step-'+(index+1)+'.png')
    }
    await shot('gameplay.png')
    return {images,errors:[...errors]}
  } catch(error) {
    if(signal.aborted||!errors.size)throw error
    return {images,errors:[...errors,String(error)]}
  } finally {
    signal.removeEventListener('abort',close)
    await browser.close()
  }
}
