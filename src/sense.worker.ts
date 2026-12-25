import {decode,features} from './acoustic'
import type * as ORT from 'onnxruntime-common'

type Manifest={url:string;partSize:number;parts:string[];size:number;tokens:string[];cmvn:number[][]}
async function loadModel(){
  const runtime='/ocr/ort.wasm.min.mjs'
  const ort:typeof ORT=await import(/* @vite-ignore */runtime)
  ort.env.wasm.numThreads=1
  ort.env.wasm.wasmPaths=new URL('/ocr/',location.href).href
  const meta:Manifest=await fetch('/sense/model.json').then(r=>r.json())
  const cache=await self.caches?.open('zhuke-sense-int8-v1').catch(()=>undefined)
  const bytes=new Uint8Array(meta.size)
  let next=0,done=0
  async function download(){
    while(next<meta.parts.length){
      const index=next++,hash=meta.parts[index],url='/sense/'+hash+'.bin'
      const from=index*meta.partSize,to=Math.min(from+meta.partSize,meta.size)
      for(let attempt=0;attempt<3;attempt++){
        try{
          const hit=await cache?.match(url).catch(()=>undefined)
          const r=hit??await fetch(meta.url,{headers:{Range:'bytes='+from+'-'+(to-1)},credentials:'omit',
            referrerPolicy:'no-referrer',cache:'no-store',signal:AbortSignal.timeout(90000)})
          if(!hit&&r.status!==206){
            await r.body?.cancel()
            throw Error('无法分段下载语音模型')
          }
          const buf=await r.arrayBuffer()
          if(buf.byteLength!==to-from)throw Error('语音模型下载不完整')
          const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',buf)),b=>b.toString(16).padStart(2,'0')).join('')
          if(digest!==hash)throw Error('语音模型校验失败')
          bytes.set(new Uint8Array(buf),from)
          if(!hit)await cache?.put(url,new Response(buf)).catch(()=>{})
          self.postMessage({progress:'正在校验中文语音模型 SenseVoiceSmall · '+(++done)+' / '+meta.parts.length})
          break
        }catch(e){
          await cache?.delete(url).catch(()=>{})
          if(attempt===2)throw e
          await new Promise(resolve=>setTimeout(resolve,(attempt+1)*800))
        }
      }
    }
  }
  await Promise.all([download(),download(),download()])
  const session=await ort.InferenceSession.create(bytes,{executionProviders:['wasm'],logSeverityLevel:3})
  const int=(n:number)=>new ort.Tensor('int32',new Int32Array([n]),[1])
  return async(x:Float32Array)=>{
    const v=features(x,meta.cmvn)
    const n=v.length/560
    const out=await session.run({x:new ort.Tensor('float32',v,[1,n,560]),x_length:int(n),language:int(3),text_norm:int(14)})
    if(out.logits.dims[2]!==meta.tokens.length)throw Error('语音词表不匹配')
    return decode(out.logits.data as Float32Array,meta.tokens,x.length/16000)
  }
}

let ready:ReturnType<typeof loadModel>|undefined
self.onmessage=async({data})=>{
  try{
    ready??=loadModel()
    const infer=await ready
    self.postMessage({chunks:await infer(data)})
  }catch(e){
    self.postMessage({error:'SenseVoiceSmall 未能运行。'+(e instanceof Error?e.message.slice(0,120):'')})
  }
}
