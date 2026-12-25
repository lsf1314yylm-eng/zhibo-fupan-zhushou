import {time} from './types'
import {checkpoint,kinds,waitForMedia} from './resume'
import type {RegionsConfig} from './Regions'

type Line={text:string;box:number[];score:number;key?:'comment'|'text'|'online'|'metrics'}
export type Frame={role?:Monitor;sample?:number;t:number;width:number;height:number;lines:Line[]}
function detector(timeout=120000){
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
        const timer=setTimeout(()=>reject(Error('OCR 超时')),timeout)
        cancel=()=>{clearTimeout(timer);resolve([])}
        worker.onmessage=({data})=>{
          clearTimeout(timer)
          if(data.error)reject(Error(data.error))
          else resolve(data.lines)
        }
        worker.onerror=()=>{clearTimeout(timer);reject(Error('识别组件加载失败'))}
        worker.postMessage(image,[image])
      }).catch(error=>{
        // A late reply from a timed-out worker must never be assigned to the next window.
        worker?.terminate()
        worker=undefined
        throw error
      }).finally(()=>{cancel=undefined;image.close()})
    }
  }
}

export type Monitor='dashboard'|'ads'|'stream'
export function prepareMonitor(){
  const model=detector(300000)
  const blank=document.createElement('canvas')
  // Load both OCR models and WebAssembly without reading any shared content.
  const ready=model.read(blank).catch(()=>model.read(blank)).then(()=>true,()=>false)
  return {model,ready}
}
export function observeWindows(monitor:ReturnType<typeof prepareMonitor>,videos:Partial<Record<Monitor,HTMLVideoElement>>,started:number,
    read:(role:Monitor,frame:Frame)=>Promise<void>,fail:(role:Monitor)=>void,miss:()=>void){
  const {model,ready}=monitor
  let stopped=false,timer=0,pending=0
  let work=ready.then(()=>{})
  function tick(){
    const t=Math.round(performance.now()-started)/1000
    const slot=Math.floor(t/2)*2
    const sample=t-slot<1&&slot%30===0
    for(const role of Object.keys(videos) as Monitor[]){
      const video=videos[role]!
      const track=(video.srcObject as MediaStream|null)?.getVideoTracks()[0]
      if(!track||track.readyState==='ended')continue
      if(role==='ads'&&!sample||role==='stream'&&slot%6!==0)continue
      if(track.muted||video.readyState<2||!video.videoWidth||pending>=(sample?18:3)){
        if(sample||role==='stream')miss()
        continue
      }
      // Freeze every source before any recognition. OCR latency cannot move the observation.
      const canvas=document.createElement('canvas')
      const scale=Math.min(1,1600/Math.max(video.videoWidth,video.videoHeight))
      const width=canvas.width=Math.round(video.videoWidth*scale)
      const height=canvas.height=Math.round(video.videoHeight*scale)
      canvas.getContext('2d')!.drawImage(video,0,0,width,height)
      pending++
      work=work.then(async()=>{
        if(stopped)return
        // Retry the frozen sample, not the live image. Losing t=0 loses every first delta.
        let lines:Line[]|undefined
        for(let attempt=0;attempt<3&&!stopped;attempt++){
          try{
            lines??=await model.read(canvas)
            if(!stopped)await read(role,{t,width,height,lines,role,sample:role==='stream'?t:sample?slot:undefined})
            return
          }catch(error){
            if(attempt===2)throw error
            await new Promise(done=>setTimeout(done,750*(attempt+1)))
          }
        }
      }).catch(()=>fail(role)).finally(()=>{pending--})
    }
    timer=window.setTimeout(tick,Math.max(2,(slot+2)*1000-(performance.now()-started)+5))
  }
  tick()
  return async()=>{
    clearTimeout(timer)
    let limit=0
    await Promise.race([work,new Promise<void>(done=>{
      limit=window.setTimeout(()=>{miss();done()},300000)
    })])
    clearTimeout(limit)
    stopped=true
    model.close()
  }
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
