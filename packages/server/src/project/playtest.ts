import {chromium} from 'playwright-core'
import {mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {localFile} from '../files.ts'

export interface PlayAction {
  action: 'click'|'drag'|'key'|'wait'
  key: string
  x: number
  y: number
  toX: number
  toY: number
  ms: number
}

export async function playtest(base:string, folder:string, actions:PlayAction[], signal:AbortSignal) {
  const origin='http://127.0.0.1'
  const viewport={width:1280,height:800}
  const images:{path:string,name:string}[]=[]
  const errors=new Set<string>()
  const browser=await chromium.launch({channel:process.env.PLAYLOOM_BROWSER || 'chrome',chromiumSandbox:true})
  const close=()=>{void browser.close()}
  signal.addEventListener('abort',close)
  try {
    signal.throwIfAborted()
    mkdirSync(folder,{recursive:true})
    const page=await browser.newPage({viewport,serviceWorkers:'block'})
    page.setDefaultTimeout(12000)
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
    page.on('requestfailed',req=>errors.add('加载失败 '+req.url().slice(0,200)))
    async function shot(name:string){
      const path=join(folder,name)
      await page.screenshot({path,timeout:10000})
      images.push({name,path})
    }
    try{
      await page.goto(origin+'/index.html')
    }catch(error){
      if(!errors.size)throw error
      return {images,errors:[...errors]}
    }
    await page.waitForTimeout(900)
    await shot('opening.png')
    const x=(value:number)=>value*viewport.width
    const y=(value:number)=>value*viewport.height
    for(const a of actions.slice(0,16)){
      signal.throwIfAborted()
      const ms=Math.max(0,Math.min(a.ms,3000))
      if(a.action==='click')await page.mouse.click(x(a.x),y(a.y))
      if(a.action==='drag'){
        await page.mouse.move(x(a.x),y(a.y))
        await page.mouse.down()
        await page.mouse.move(x(a.toX),y(a.toY),{steps:20})
        await page.mouse.up()
      }
      if(a.action==='key')await page.keyboard.down(a.key)
      await page.waitForTimeout(ms)
      if(a.action==='key')await page.keyboard.up(a.key)
    }
    await page.waitForTimeout(500)
    await shot('gameplay.png')
    return {images,errors:[...errors].slice(0,10)}
  } finally {
    signal.removeEventListener('abort',close)
    await browser.close()
  }
}
