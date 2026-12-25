import type {Session,Input,HistoryItem,ReviewBook,Row,Mode,Bin,Report,Correction} from './types'
import {clearProgress,savedRegions,waitForMedia} from './resume'
import type {Scope,TopicRow} from './topics'
import {clip} from './record'

let progress=(text:string)=>{}
let worker:Worker|undefined
let seq=0
const jobs=new Map<number,{resolve:(result:any)=>void;reject:(error:Error)=>void}>()
function run<T>(action:string,payload:object,files:File[]=[]):Promise<T>{
  if(!worker){
    worker=new Worker('/engine.js',{type:'module'})
    worker.onmessage=({data})=>{
      const job=jobs.get(data.id)
      jobs.delete(data.id)
      if(data.reset){
        worker?.terminate()
        worker=undefined
        for(const pending of jobs.values())pending.reject(Error(data.error))
        jobs.clear()
      }
      if(data.error) job?.reject(Error(data.error))
      else job?.resolve(data.result)
    }
    worker.onerror=()=>{
      for(const job of jobs.values()) job.reject(Error('本地计算模块加载失败，请刷新页面。'))
      jobs.clear()
      worker?.terminate()
      worker=undefined
    }
  }
  return new Promise((resolve,reject)=>{
    const id=++seq
    jobs.set(id,{resolve,reject})
    worker!.postMessage({id,payload:{...payload,action},files})
  })
}

type Entry=Omit<Session,'video'|'book'> & {items:TopicRow[];media?:File;tables:File[];observations?:Row[];edits?:Correction[]}
type Analysis=Pick<Entry,'duration'|'rows'|'report'|'warnings'|'items'|'briefs'>
const db=new Promise<IDBDatabase>((resolve,reject)=>{
  const request=indexedDB.open('zhuke-v1',1)
  request.onupgradeneeded=()=>request.result.createObjectStore('review')
  request.onsuccess=()=>resolve(request.result)
  request.onerror=()=>reject(Error('无法使用浏览器本地存储，请允许本站保存数据。'))
})
async function read<T>(key:string):Promise<T|undefined>{
  const database=await db
  return new Promise((resolve,reject)=>{
    const request=database.transaction('review').objectStore('review').get(key)
    request.onsuccess=()=>resolve(request.result)
    request.onerror=()=>reject(request.error)
  })
}
async function write(items:Record<string,unknown>){
  const database=await db
  await new Promise<void>((resolve,reject)=>{
    const tx=database.transaction('review','readwrite')
    const store=tx.objectStore('review')
    for(const [k,value] of Object.entries(items)){
      if(value===undefined) store.delete(k)
      else store.put(value,k)
    }
    tx.oncomplete=()=>resolve()
    tx.onabort=()=>reject(Error('浏览器存储空间不足或被禁用，请清理空间后重试。'))
  })
}
const demo=fetch('/demo.json').then(r=>r.json() as Promise<Entry>)
const history=async()=>await read<HistoryItem[]>('history')??[]
const stars=async(scope:Scope)=>await read<string[]>('stars-'+scope)??[]
const book=async(id:string)=>await read<ReviewBook>('book-'+id)??{notes:[],done:[]}
export async function previousWork(room:HistoryItem,list:HistoryItem[]){
  if(room.id==='demo'||room.mode!=='own'||!room.start)return
  const prior=list.filter(h=>h.id!==room.id&&h.mode==='own'&&h.platform===room.platform&&Date.parse(h.start)<Date.parse(room.start))
    .sort((a,b)=>Date.parse(b.start)-Date.parse(a.start))[0]
  if(!prior)return
  const items=(await book(prior.id)).plans?.filter(p=>!p.verdict)
  if(items?.length)return {id:prior.id,title:prior.title,items}
}
// An oversized File can exceed IndexedDB quota even when the compact report fits.
const playback=new Map<string,File>()
async function entry(id:string){
  const data=id==='demo'?await demo:await read<Entry>('session-'+id)
  if(!data) throw Error('该场次已被删除，请刷新页面')
  if(!data.briefs&&id!=='demo'){
    // Reindex older reviews from stored facts without downloading any model.
    const extra=(await book(id)).markers??[]
    const result=await run<Analysis>('finalize',{...base(data),markers:[...(data.markers??[]),...extra],warnings:data.warnings})
    Object.assign(data,result,{ai:'rules',insights:[],warnings:[...result.warnings,'已按销售片段重新整理历史场次。可在补传与校准中重新运行千问。']})
    await write({['session-'+id]:data})
  }

  return data
}
const base=(s:Entry,mode=s.mode)=>({mode,rows:s.rows,duration:s.duration})
const meta=({id,title,platform,mode,start,duration}:Entry)=>({id,title,platform,mode,start,duration})
let currentUrl='',currentId=''
async function get(id:string,step=30,compare=false,publicOnly=false):Promise<Session>{
  const s=await entry(id),mode:Mode=publicOnly?'peer':s.mode
  const report=step===30&&mode===s.mode?s.report:await run<Report>('report',{...base(s,mode),step})
  if(compare){
    const rows=s.rows.filter(r=>r.quality!=='low').map(({t,text,online,comment,source})=>({t,text,online,comment,source}))
    return {...meta(s),mode,step,report,rows,files:[],video:'',warnings:[],book:{notes:[],done:[]},insights:[]}
  }
  if(currentId!==id){
    if(currentUrl) URL.revokeObjectURL(currentUrl)
    const file=s.media??playback.get(id)
    currentUrl=file?URL.createObjectURL(file):''
    currentId=id
  }
  const {tables,media,items,observations,edits,...data}=s
  return {...data,report,step,video:currentUrl,book:await book(id)}
}
const selected=new Map<string,File>()
export function remember(file:File){
  const path=crypto.randomUUID()+'/'+file.name
  selected.set(path,file)
  return path
}
export function resetFiles(){selected.clear()}
export const selectedFile=(path:string)=>selected.get(path)
export async function existingVideo(id:string){return (await entry(id)).media}
function pick(kind:'video'|'table'):Promise<string[]>{
  return new Promise(resolve=>{
    const el=document.createElement('input')
    el.type='file'
    el.multiple=kind==='table'
    el.accept=kind==='table'?'.csv,.xlsx,.srt,.vtt,.json':'video/*,.mp4,.mov,.mkv,.webm'
    el.onchange=()=>resolve(Array.from(el.files??[],remember))
    el.oncancel=()=>resolve([])
    el.click()
  })
}
async function durationOf(file:File){
  if(!file.size)throw Error('录像文件为空，请确认已录制完成。')
  let timer:number|undefined
  const el=document.createElement('video')
  el.preload='metadata'
  el.src=URL.createObjectURL(file)
  try{
    return await new Promise<number>((resolve,reject)=>{
      timer=window.setTimeout(()=>reject(Error('读取录像时长超时，请检查录像是否完整，或使用桌面版自动修复录屏索引。')),25000)
      const done=()=>{if(Number.isFinite(el.duration)&&el.duration>0) resolve(el.duration)}
      el.onerror=()=>reject(Error('浏览器无法播放该录像，请换用 MP4（H.264 + AAC）或只导入表格。'))
      el.onloadedmetadata=()=>{if(!Number.isFinite(el.duration)||el.duration<=0){
        el.currentTime=1e9
        void import('mediabunny').then(async({Input,ALL_FORMATS,BlobSource})=>{
          const source=new Input({formats:ALL_FORMATS,source:new BlobSource(file)})
          try{const n=await source.computeDuration();if(n>0&&Number.isFinite(n))resolve(n)}
          finally{source.dispose()}
        }).catch(()=>{})
      }else done()}
      el.ondurationchange=done
    })
  }finally{clearTimeout(timer);URL.revokeObjectURL(el.src)}
}
export type SpeechView={status:string;rows:Row[];draft:boolean;seconds:number;duration:number;ready:boolean}
let showSpeech:(value?:SpeechView)=>void=()=>{}
export function onSpeech(fn:typeof showSpeech){
  showSpeech=fn
  return ()=>{showSpeech=()=>{}}
}
let activeSpeech:{file:File;mode:Mode;cancel:AbortController;result:Promise<Row[]>;submitted:boolean}|undefined
export function stopSpeech(){
  activeSpeech?.cancel.abort()
  activeSpeech=undefined
  showSpeech()
}
export function beginSpeech(file:File,mode:Mode){
  if(activeSpeech?.file===file&&activeSpeech.mode===mode)return activeSpeech
  stopSpeech()
  const cancel=new AbortController(),draft=new AbortController()
  cancel.signal.addEventListener('abort',()=>draft.abort(),{once:true})
  let view:SpeechView={status:'正在读取本机音轨…',rows:[],draft:false,seconds:0,duration:0,ready:false}
  function render(change:Partial<SpeechView>){
    if(cancel.signal.aborted)return
    view={...view,...change}
    showSpeech(view)
    if(activeSpeech?.submitted&&change.status)progress(change.status)
  }
  render({})
  const result=(async()=>{
    const [{transcribe},duration]=await Promise.all([import('./transcribe'),durationOf(file)])
    cancel.signal.throwIfAborted()
    render({duration,status:'正在准备中文语音转写…'})
    // Only cold starts need a second, temporary recognizer. Never pass its rows to analysis.
    async function previewSpeech(){
      const cache=await window.caches?.open('zhuke-sense-int8-v1').catch(()=>undefined)
      const parts=await cache?.keys().catch(()=>undefined)
      if(draft.signal.aborted||parts?.length===20)return
      await transcribe(file,duration,()=>{},mode,{draft:true,signal:draft.signal,update:(items,seconds)=>{
        if(!draft.signal.aborted&&items.length)render({rows:items.slice(),seconds,draft:true})
      }})
    }
    void previewSpeech().catch(()=>{/* The standard recognizer still runs if preview is unavailable. */})
    try{
      const rows=await transcribe(file,duration,status=>render({status}),mode,{
        signal:cancel.signal,fallback:()=>draft.abort(),update:(items,seconds)=>{
          if(!items.length)return
          draft.abort()
          const remaining=view.draft?view.rows.filter(r=>r.asr==='Whisper Tiny'&&r.t>=seconds):[]
          render({rows:[...items,...remaining],seconds,draft:!!remaining.length})
        }
      })
      cancel.signal.throwIfAborted()
      if(!rows.length)throw Error('未识别出语音，请核对音轨或补传字幕。')
      render({rows,seconds:duration,ready:true,draft:false,status:'语音转写完成'})
      return rows
    }finally{draft.abort()}
  })()
  const job=activeSpeech={file,mode,cancel,result,submitted:false}
  void result.catch(e=>{
    if(activeSpeech!==job)return
    render({status:e instanceof Error?e.message:'转写失败，请重试。'})
    activeSpeech=undefined
  })
  return job
}
type Parsed={rows:Row[];warnings:string[];columns:Record<string,string|null>[]}
export function liveScreen(frame:import('./ocr').Frame,mode:Mode,state:object){
  return run<{rows:Row[];state:object}>('window',{frame,mode,state})
}
export async function simulatePlatform(platform:string,packet:object,mode:Mode){
  const file=new File([JSON.stringify(packet)],'模拟联调.json')
  const parsed=await run<Parsed>('parse',{platform,mode,files:[{path:file.name,offset:0}]},[file])
  return run<Analysis>('finalize',{mode,duration:180,rows:parsed.rows,warnings:parsed.warnings})
}
async function sources(input:Input){
  const old=input.id?await entry(input.id):undefined
  const media=selected.get(input.video)??old?.media??playback.get(input.id??'')
  const tables=input.files.map(({path})=>{
    const file=selected.get(path)??old?.tables[old.files.findIndex(f=>f.path===path)]
    if(!file) throw Error('请重新选择数据文件。')
    if(file.size>60*1024*1024) throw Error('单份表格或字幕需小于 60 MB，请拆分文件。')
    return file
  })
  const files=input.files.map((f,i)=>({...f,path:tables[i].name}))
  if(new Set(files.map(f=>f.path)).size!==files.length)throw Error('数据文件重名，请移除重复项或重命名后导入。')
  const duration=media?await durationOf(media):undefined
  const {mode,start}=input
  const {rows,warnings,columns}=tables.length?await run<Parsed>('parse',{files,mode,start,platform:input.platform},tables):{rows:[],warnings:[] as string[],columns:[]}
  warnings.push(...(input.warnings??[]))
  return {old,media,tables,files,duration,rows,warnings,columns}
}
export async function preview(input:Input){
  const {old,duration,rows,warnings,columns}=await sources(input)
  if(!rows.length&&!duration)return {columns,rows,duration:0,warnings:warnings.length?warnings:['没有可用记录，请检查表头和时间。']}
  if(!rows.some(r=>r.text))rows.push(...old?.rows.filter(r=>r.source==='本地转写')??[])
  const result=await run<Pick<Analysis,'duration'|'rows'|'warnings'>>('preview',{
    mode:input.mode,duration,rows,warnings,observations:input.ocr&&JSON.stringify(old?.regions)===JSON.stringify(input.regions)?old?.observations:undefined
  })
  return {...result,columns}
}
async function processInput(input:Input):Promise<Session>{
  progress('正在本地加载分析引擎，解析字幕和表格…')
  const {old,media,tables,files,duration,rows,warnings}=await sources(input)
  const {mode,start,title,platform}=input
  let interrupted=false,processed=false
  if(media&&!rows.some(r=>r.text)){
    const prior=old?.rows.filter(r=>r.source==='本地转写')??[]
    if(prior.length&&(!input.retrySpeech||!input.offline)&&!input.video) rows.push(...prior.map(r=>({...r,text:r.originalText??r.text})))
    else if(input.offline){
      progress('正在读取本机音轨…')
      try{
        processed=true
        const job=beginSpeech(media,mode)
        job.submitted=true
        const result=await job.result
        if(prior.length&&input.retrySpeech&&result.some(r=>r.asr==='Whisper Tiny')){
          interrupted=true
          await clearProgress(media,mode,input.regions)
          throw Error('中文增强模型不可用，原转写已保留。请检查网络和设备内存后重试。')
        }
        rows.push(...result)
      }catch(e){
        if(input.retrySpeech||prior.length)throw e
        interrupted=true;warnings.push(e instanceof Error?e.message:'语音转写失败，请补传字幕。')
      }
    }
  }
  if(activeSpeech&&!activeSpeech.submitted)stopSpeech()
  if(rows.some(row=>row.asr==='Whisper Tiny'))warnings.push('部分语音已改用轻量模型 Whisper Tiny。请核对报价，可通过「补传与校准」重新转写。')
  let regions=input.regions
  if(media&&input.ocr&&!input.video&&!regions)regions=old?.regions
  if(media&&input.ocr&&!old&&!regions){
    progress('核对录像和上次识别进度…')
    regions=await savedRegions(media,mode).catch(()=>undefined)
  }
  let observations=input.windowRows?.length?input.windowRows:JSON.stringify(regions)===JSON.stringify(old?.regions)?old?.observations:undefined
  const auxiliaryOnly=input.windowRows?.length&&!input.windowRows.some(r=>r.comment||r.online!=null)
  if(media&&input.ocr&&(!observations||auxiliaryOnly)){
    progress('正在加载 PP-OCRv5 检测和识别模型…')
    try{
      const {scan}=await import('./ocr')
      processed=true
      const frames=await scan(media,duration!,progress,mode,regions)
      observations=[...(observations??[]),...await run<Row[]>('screen',{frames,mode})]
    }catch(e){
      interrupted=true
      warnings.push('画面识别未完成。'+(e instanceof Error?e.message.slice(0,90):'')+' 可在「补传与校准」重试。')
    }
  }
  if(input.ocr&&observations&&!observations.some(r=>r.comment)&&!rows.some(r=>r.comment)){
    warnings.push('未识别到可见弹幕，互动数据不可用。可补传带时间的评论表或框选弹幕区。')
  }
  await waitForMedia()
  progress('正在对齐时间轴，计算指标并整理话题库…')
  const id=old?.id??crypto.randomUUID()
  const markers=old?.markers??input.markers??[]
  const extra=(await book(id)).markers??[]
  const allMarkers=[...markers,...extra]
  const edits=old?.edits??[]
  const result=await run<Analysis>('finalize',{
    mode,duration,rows,warnings,edits,markers:allMarkers,observations:input.ocr?observations:[]
  })
  const s:Entry={...result,id,title,mode,platform,start,markers,media,tables,files,observations,edits,regions,step:30,insights:[],ai:'rules'}
  let compact=false
  const save=async()=>{
    const list=[meta(s),...(await history()).filter(h=>h.id!==id)]
    const persist=(value:Entry)=>write({['session-'+id]:value,history:list})
    if(!compact){
      try{await persist(s);playback.delete(id);return}
      catch(e){
        if(!media||!(e instanceof Error)||!(/存储空间/.test(e.message)||['QuotaExceededError','DataCloneError','UnknownError'].includes(e.name)))throw e
        compact=true
      }
    }
    const warning='本机空间不足，未保存录像。报告和话题库已保留，刷新后请重新关联原片。'
    await persist({...s,media:undefined,warnings:[...s.warnings,warning]})
    playback.set(id,media!)
  }
  if(media&&input.offline&&input.qwen!==false&&s.rows.some(r=>r.text)){
    // Keep the transcript and the library even if loading the model exhausts browser memory.
    s.warnings=[...result.warnings,'千问复盘尚未完成，可在「补传与校准」重试。']
    await save()
    s.warnings=result.warnings
    try{
      const jobs=await run<import('./qwen').Job[]>('prompts',{rows:s.rows,report:s.report,items:s.items,mode})
      if(jobs.length){
        const {review}=await import('./qwen')
        const answers=await review(jobs,progress)
        const enriched=await run<typeof result & Pick<Entry,'insights'>>('accept',{
          ...base(s),jobs,answers,markers:allMarkers,warnings:s.warnings
        })
        if(enriched.insights.length)Object.assign(s,enriched,{ai:'local'})
        else s.warnings.push('千问未返回可核对的分析，已保留原话和规则报告。')
      }
    }catch(e){
      console.warn('Qwen',e)
      s.warnings.push(e instanceof Error&&e.message.startsWith('千问模型')?e.message:
        '千问推理未完成。已保留本地复盘和话题库，请使用新版桌面浏览器，释放内存后在「补传与校准」重试。')
    }
  }
  progress('正在保存复盘报告和话题库…')
  await save()
  if(media&&processed&&!interrupted)await clearProgress(media,mode,regions).catch(()=>undefined)
  resetFiles()
  currentId=''
  return get(id)
}
export async function correct(id:string,row:Row,value:string){
  if(!row.text||id==='demo'||!value.trim())throw Error('请选择真实场次并填写校对文字。')
  const s=await entry(id)
  const target=s.rows.find(r=>r.t===row.t&&r.text===row.text&&r.source===row.source)
  if(!target)throw Error('这条原话已变动，请刷新后再试。')
  const before=row.originalText??row.text
  const after=s.mode==='peer'?await run<string>('mask',{text:value.trim()}):value.trim()
  const edits=(s.edits??[]).filter(e=>e.t!==row.t||e.source!==row.source||e.before!==before)
  if(after!==before)edits.push({t:row.t,source:row.source,before,after})
  target.text=after
  target.originalText=after===before?undefined:before
  delete target.stage
  const extra=(await book(id)).markers??[]
  const result=await run<Analysis>('rebuild',{...base(s),warnings:s.warnings,markers:[...(s.markers??[]),...extra]})
  await write({['session-'+id]:{...s,...result,edits,cloud:undefined,insights:[],ai:'rules'}})
  return get(id)
}
export async function removeSession(id:string){
  playback.delete(id)
  if(id==='demo')return
  await write({['session-'+id]:undefined,['book-'+id]:undefined,history:(await history()).filter(h=>h.id!==id)})
}
export function download(name:string,data:Blob){
  const url=URL.createObjectURL(data)
  const a=document.createElement('a')
  a.href=url;a.download=name;a.click()
  setTimeout(()=>URL.revokeObjectURL(url),60000)
}
export async function example(){
  const media=await fetch('/example.mp4').then(r=>r.blob())
  const table=await fetch('/example.csv').then(r=>r.blob())
  const video=remember(new File([media],'合成摄影课B.mp4',{type:'video/mp4'}))
  const path=remember(new File([table],'合成摄影课B.csv'))
  return {video,files:[{path,offset:0}]}
}
window.review={
  history,get,pick,process:processInput,
  compare:(id,step,publicOnly)=>get(id,step,true,publicOnly),
  onProgress:fn=>{progress=fn;return ()=>{progress=()=>{}}},
  async saveBook(id,next){
    const now=await book(id)
    const changes:Record<string,unknown>={['book-'+id]:next}
    if(JSON.stringify(now.markers)!==JSON.stringify(next.markers)){
      const s=await entry(id)
      const result=await run<Analysis>('rebuild',{...base(s),warnings:s.warnings,markers:[...(s.markers??[]),...(next.markers??[])]})
      if(id==='demo')Object.assign(s,result)
      else changes['session-'+id]={...s,...result,insights:[],ai:'rules'}
    }
    await write(changes)
  },
  async library(scope){
    const list=scope==='demo'?[meta(await demo)]:(await history()).filter(h=>h.mode===scope)
    const sessions=[]
    for(const h of list){
      const s=await entry(h.id)
      sessions.push({...h,items:s.items})
    }
    return {sessions,stars:await stars(scope)}
  },
  async star(scope,key,saved){
    const kept=(await stars(scope)).filter(k=>k!==key)
    await write({['stars-'+scope]:saved?[...kept,key]:kept})
  },
  async range(id,t,end,publicOnly){
    const s=await entry(id)
    return run<Bin>('range',{...base(s,publicOnly?'peer':s.mode),t,end})
  },
  async exportPDF(){window.print();return true},
  async saveCloud(id,note){
    const s=await entry(id)
    await write({['session-'+id]:{...s,cloud:note}})
  },
  async exportWorkbook(id,title){
    const s=await entry(id)
    const result=await run<string>('workbook',{...base(s),title,platform:s.platform,start:s.start,report:s.report})
    const bytes=Uint8Array.from(atob(result),v=>v.charCodeAt(0))
    download(title+' · 运营投流.xlsx',new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}))
    return true
  },
  async exportLedger(title,csv){download(title+' · 分钟明细.csv',new Blob(['\uFEFF',csv],{type:'text/csv;charset=utf-8'}));return true},
  async template(){
    const response=await fetch('/template.csv')
    download('直播数据示例.csv',new Blob(['\uFEFF',await response.text()],{type:'text/csv;charset=utf-8'}))
    return true
  },
  async exportClip(id,t,end){
    const s=await get(id)
    download(s.title+'-'+Math.floor(t)+'.webm',await clip(s.video,t,end))
    return true
  },
  async capture(){throw Error('请使用浏览器的共享窗口录制。')}
}
