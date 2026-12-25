import {Wllama} from '@wllama/wllama'

export type Job={prompt:string;grammar:string}
const mirrors=[
  'https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/91cad51170dc346986eccefdc2dd33a9da36ead9/qwen2.5-1.5b-instruct-q4_k_m.gguf',
  'https://www.modelscope.cn/models/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/master/qwen2.5-1.5b-instruct-q4_k_m.gguf'
]
type Part={size:number;hash:string;start:number}
type Progress=(message:string)=>void

async function weights(progress:Progress){
  const parts:Part[]=await fetch('/qwen/manifest.json').then(r=>r.json())
  const cache=await window.caches?.open('zhuke-qwen-1.5b-q4km').catch(()=>undefined)
  const blobs:Blob[]=[]
  let next=0,done=0,cached=0,failed=false,limited=!cache
  let preferred=navigator.language.toLowerCase().startsWith('zh')?1:0
  async function load(){
    while(next<parts.length&&!failed){
      const i=next++,part=parts[i]
      const key='/qwen/'+part.hash+'.bin'
      let source=preferred
      for(let attempt=0;attempt<3;attempt++){
        try{
          const saved=await cache?.match(key).catch(()=>undefined)
          const res=saved??await fetch(mirrors[source],{
            headers:{Range:'bytes='+part.start+'-'+(part.start+part.size-1)},
            credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',signal:AbortSignal.timeout(120000)
          })
          if(!saved&&res.status!==206){
            await res.body?.cancel()
            throw Error('模型文件未按区间返回')
          }
          const data=await res.arrayBuffer()
          const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),b=>b.toString(16).padStart(2,'0')).join('')
          if(data.byteLength!==part.size||part.hash!==digest){
            await cache?.delete(key)
            throw Error('权重校验失败')
          }
          const blob=new Blob([data])
          if(saved)cached++
          else {
            preferred=source
            await cache?.put(key,new Response(blob)).catch(()=>{limited=true})
          }
          blobs[i]=blob
          if(!failed)progress('千问 2.5 · 加载并校验模型　'+(++done)+' / '+parts.length+'　已复用 '+cached+' 块'+(limited?' · 缓存不足，后续可能需要重新下载':''))
          break
        }catch{
          if(attempt===2||failed){
            failed=true
            throw Error('千问模型下载或校验失败，请检查网络后用「补传与校准」重新分析。')
          }
          source=1-source
          await new Promise(resolve=>setTimeout(resolve,1000*(attempt+1)))
        }
      }
    }
  }
  await Promise.all([load(),load(),load()])
  return new Blob(blobs)
}

export async function review(jobs:Job[],progress:Progress){
  progress('正在加载本地千问 2.5 · 首次约 1.12 GB，已校验的分块可复用')
  const blob=await weights(progress)
  const model=new Wllama({'single-thread/wllama.wasm':location.origin+'/qwen/wllama.wasm'},{suppressNativeLog:true})
  const answers:string[]=[]
  try{
    progress('正在电脑上初始化千问 2.5 · 1.5B')
    await model.loadModel([blob],{n_ctx:1024,n_threads:1,n_batch:128})
    for(const job of jobs){
      const label='千问 2.5 · 核对原话与观众反馈　'+(answers.length+1)+' / '+jobs.length
      progress(label)
      const start=Date.now()
      const timer=setInterval(()=>progress(label+'　已用 '+Math.floor((Date.now()-start)/1000)+' 秒'),5000)
      try{
        answers.push(await model.createCompletion(job.prompt,{
          nPredict:1,sampling:{temp:0,grammar:job.grammar},useCache:answers.length>0
        }))
      }finally{clearInterval(timer)}
    }
    return answers
  }finally{
    await model.exit().catch(()=>undefined)
  }
}
