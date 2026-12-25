import {time} from './types'
import {checkpoint,kinds,waitForMedia} from './resume'
import type {RegionsConfig} from './Regions'

type Line={text:string;box:number[];score:number;key?:'comment'|'text'|'online'|'metrics'}
export type Frame={t:number;width:number;height:number;lines:Line[]}
function detector(){
  let worker:Worker|undefined
  let closed=false
  let cancel:(()=>void)|undefined
  return {
    close(){closed=true;cancel?.();worker?.terminate()},
    async read(canvas:HTMLCanvasElement){
      const image=await createImageBitmap(canvas)
      if(closed){image.close();return []}
      return new Promise<Line[]>((resolve,reject)=>{
        worker??=new Worker('/ocr.js',{type:'module'})
        const timer=setTimeout(()=>reject(Error('OCR 超时')),120000)
        cancel=()=>{clearTimeout(timer);resolve([])}
        worker.onmessage=({data})=>{
          clearTimeout(timer)
          if(data.error)reject(Error(data.error))
          else resolve(data.lines)
        }
        worker.onerror=()=>{clearTimeout(timer);reject(Error('识别组件加载失败'))}
        worker.postMessage(image,[image])
      }).finally(()=>{cancel=undefined;image.close()})
    }
  }
}

export function observeWindow(video:HTMLVideoElement,started:number,read:(frame:Frame)=>Promise<void>,fail:()=>void){
  const canvas=document.createElement('canvas')
  const context=canvas.getContext('2d')!
  const model=detector()
  let stopped=false,timer=0
  function stop(){stopped=true;clearTimeout(timer);model.close()}
  async function tick(){
    try{
      const scale=Math.min(1,1280/Math.max(video.videoWidth,video.videoHeight))
      const width=canvas.width=Math.round(video.videoWidth*scale)
      const height=canvas.height=Math.round(video.videoHeight*scale)
      const t=Math.round(performance.now()-started)/1000
      const track=(video.srcObject as MediaStream)?.getVideoTracks()[0]
      if(!track||track.readyState==='ended')throw Error('共享已结束')
      if(!track.muted&&video.readyState>=2&&width&&height){
        context.drawImage(video,0,0,width,height)
        const lines=await model.read(canvas)
        if(!stopped)await read({t,width,height,lines})
      }
      if(!stopped)timer=window.setTimeout(tick,Math.max(0,2000-(performance.now()-started-t*1000)))
    }catch{if(!stopped)fail();stop()}
  }
  void tick()
  return stop
}
export async function scan(media:File,duration:number,progress:(s:string)=>void,mode='own',regions?:RegionsConfig){
  const work=await checkpoint<Frame>(media,mode,'ocr',progress,regions)
  if(work.done)return work.items
  const start=work.next*2
  if(start)progress('继续画面识别 · '+time(start)+' / '+time(duration))
  const video=document.createElement('video')
  const model=detector()
  const url=URL.createObjectURL(media)
  const wait=(event:string)=>new Promise<void>((resolve,reject)=>{
    const clear=()=>{
      clearTimeout(timer)
      video.removeEventListener(event,ready)
      video.onerror=null
    }
    const ready=()=>{clear();resolve()}
    const timer=setTimeout(()=>{clear();reject(Error('画面解码超时'))},30000)
    video.addEventListener(event,ready)
    video.onerror=()=>{clear();reject(Error('画面解码失败'))}
  })
  try{
    video.muted=true
    video.playsInline=true
    video.preload='auto'
    const ready=wait('loadeddata')
    video.src=url
    await ready
    const scale=Math.min(1,1280/Math.max(video.videoWidth,video.videoHeight))
    const width=Math.round(video.videoWidth*scale),height=Math.round(video.videoHeight*scale)
    const canvas=document.createElement('canvas')
    const ctx=canvas.getContext('2d')!
    const crops:{key:Line['key'];x:number;y:number;w:number;h:number}[]=kinds.flatMap(kind=>{
      const r=regions?.[kind]
      if(!r)return []
      return [{key:kind,x:Math.round(width*r.x/100),y:Math.round(height*r.y/100),
        w:Math.max(1,Math.round(width*r.w/100)),h:Math.max(1,Math.round(height*r.h/100))}]
    })
    if(!crops.length)crops.push({key:undefined,x:0,y:0,w:width,h:height})
    for(let t=start;t<duration;t+=2){
      await waitForMedia()
      if(t){
        const seek=wait('seeked')
        video.currentTime=t
        await seek
      }
      progress('PP-OCRv5 · 识别弹幕、字幕与可见指标　'+time(t)+' / '+time(duration))
      const lines:Line[]=[]
      for(const {key,x,y,w,h} of crops){
        canvas.width=w
        canvas.height=h
        ctx.drawImage(video,x/scale,y/scale,w/scale,h/scale,0,0,w,h)
        const detected=await model.read(canvas)
        for(const line of detected){
          if(key)line.key=key
          const [l,top,r,b]=line.box
          line.box=[l+x,top+y,r+x,b+y]
          lines.push(line)
        }
      }
      await work.save([{t,width,height,lines}],t+2>=duration)
    }
    return work.items
  }finally{
    model.close()
    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(url)
  }
}
