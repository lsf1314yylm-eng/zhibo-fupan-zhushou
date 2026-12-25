import type {RegionsConfig} from './Regions'

let paused:Promise<void>|undefined, release:(()=>void)|undefined
export function pauseMedia(){
  paused??=new Promise<void>(resolve=>{release=resolve})
}
export function resumeMedia(){
  paused=undefined
  release?.()
  release=undefined
}
export async function waitForMedia(){
  while(paused) await paused
}

const encode=(value:unknown)=>new TextEncoder().encode(JSON.stringify(value))
const digest=(data:BufferSource)=>crypto.subtle.digest('SHA-256',data)
const files=new WeakMap<File,Promise<{id:string;key:CryptoKey}>>()

// Hash every byte in bounded slices. Only the public identifier goes into IndexedDB.
async function identify(file:File,progress?:(s:string)=>void){
  const size=8*1024*1024, parts=new Uint8Array((Math.ceil(file.size/size)+1)*32)
  parts.set(new Uint8Array(await digest(encode([file.name,file.size,file.lastModified,file.type]))))
  let percent=-1
  for(let at=0;at<file.size;at+=size){
    if(progress){
      await waitForMedia()
      const next=Math.floor(at/file.size*100)
      if(next!==percent&&file.size>size) progress('正在本机核对录像与上次进度 · '+next+'%')
      percent=next
    }
    const data=await file.slice(at,at+size).arrayBuffer()
    parts.set(new Uint8Array(await digest(data)),(1+at/size)*32)
  }
  const secret=await digest(parts)
  const id=btoa(String.fromCharCode(...new Uint8Array(await digest(secret))))
  const key=await crypto.subtle.importKey('raw',secret,'AES-GCM',false,['encrypt','decrypt'])
  return {id,key}
}
function identity(file:File,progress?:(s:string)=>void){
  const known=files.get(file)
  if(known)return known
  const pending=identify(file,progress).catch(e=>{files.delete(file);throw e})
  files.set(file,pending)
  return pending
}

let connection:Promise<IDBDatabase>|undefined
function database(){
  return connection??=new Promise<IDBDatabase>((resolve,reject)=>{
    const request=indexedDB.open('zhuke-media-v1',1)
    request.onupgradeneeded=()=>request.result.createObjectStore('chunks')
    request.onsuccess=()=>{
      const db=request.result
      db.onversionchange=db.onclose=()=>{db.close();connection=undefined}
      resolve(db)
    }
    request.onerror=()=>{connection=undefined;reject(Error('无法打开本地识别进度，请允许浏览器保存数据。'))}
  })
}
async function access<T>(mode:IDBTransactionMode,run:(store:IDBObjectStore)=>IDBRequest<T>){
  const db=await database()
  return new Promise<T>((resolve,reject)=>{
    const tx=db.transaction('chunks',mode)
    const request=run(tx.objectStore('chunks'))
    tx.oncomplete=()=>resolve(request.result)
    tx.onabort=()=>reject(Error('无法读写本地识别进度，请检查浏览器的存储空间。'))
  })
}

export const kinds=['comment','text','online','metrics'] as const
function ocrKey(regions?:RegionsConfig){
  return 'ocr'+JSON.stringify(kinds.map(k=>{
    const r=regions?.[k]
    return r&&[r.x,r.y,r.w,r.h]
  }))
}
export async function savedRegions(file:File,mode='own'):Promise<RegionsConfig|undefined>{
  const {id}=await identity(file)
  return access('readonly',store=>store.get([id,mode,'regions']))
}
export async function clearProgress(file:File,mode:string,regions?:RegionsConfig){
  const {id}=await identity(file)
  await access('readwrite',store=>{
    for(const stage of ['asr','asr-sense-v1',ocrKey(regions)]){
      store.delete(IDBKeyRange.bound([id,mode,stage,0],[id,mode,stage,Infinity]))
    }
    const key=[id,mode,'regions']
    const request=store.get(key)
    request.onsuccess=()=>{if(ocrKey(request.result)===ocrKey(regions))store.delete(key)}
    return request
  })
}

type Chunk={index:number;iv:Uint8Array<ArrayBuffer>;data:ArrayBuffer}
export async function checkpoint<T>(file:File,mode:string,stage:'asr'|'ocr',progress:(s:string)=>void,regions?:RegionsConfig){
  await waitForMedia()
  const {id,key}=await identity(file,progress)
  const prefix=[id,mode,stage==='ocr'?ocrKey(regions):'asr-sense-v1']
  if(stage==='ocr'&&regions){
    const address=[id,mode,'regions']
    if(kinds.some(k=>regions[k]))await access('readwrite',store=>store.put(regions,address))
    else await access('readwrite',store=>store.delete(address))
  }
  const items:T[]=[]
  let next=0,done=false,cursor=0
  const decoder=new TextDecoder()
  // Read a bounded batch at a time, stopping at the first gap.
  while(!done){
    const range=IDBKeyRange.bound([...prefix,next],[...prefix,next+127])
    const batch:Chunk[]=await access('readonly',store=>store.getAll(range))
    for(const {index,iv,data} of batch){
      if(index!==next)break
      const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:encode([...prefix,index])},key,data)
      const part=JSON.parse(decoder.decode(plain))
      items.push(...part.items)
      done=part.done
      cursor=part.cursor??0
      next++
    }
    if(batch.length<128)break
    await waitForMedia()
  }
  const save=async(rows:T[],last:boolean,cursor=0)=>{
    const address=[...prefix,next],iv=crypto.getRandomValues(new Uint8Array(12))
    const data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encode(address)},key,encode({items:rows,done:last,cursor}))
    await access('readwrite',store=>store.put({index:next,iv,data},address))
    items.push(...rows)
    next++
    await waitForMedia()
  }
  await waitForMedia()
  return {items,next,done,save,cursor}
}
