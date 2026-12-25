import {time,type Row} from './types'
import {Converter} from 'opencc-js/t2cn'
import {checkpoint,waitForMedia} from './resume'
import {cut,downsample} from './acoustic'

type Part={timestamp:[number,number|null];text:string}
type Stream={signal:AbortSignal;draft?:boolean;update:(items:Row[],seconds:number)=>void;fallback?:()=>void}
export async function transcribe(file:File,duration:number,message:(s:string)=>void,mode='own',stream?:Stream){
  // The fast preview never reads or writes the verified transcript's recovery points.
  const work=stream?.draft?undefined:await checkpoint<Row>(file,mode,'asr',message)
  const signal=stream?.signal
  signal?.throwIfAborted()
  const items=work?.items??[]
  if(items.length)stream?.update(items,work!.cursor/16000)
  if(work?.done)return items
  const rate=16000,capacity=rate*28
  let start=work?.cursor??0
  if(start)message('继续本机语音转写 · '+time(start/rate)+' / '+time(duration))
  const {Input,ALL_FORMATS,BlobSource,AudioBufferSink}=await import('mediabunny')
  const input=new Input({formats:ALL_FORMATS,source:new BlobSource(file)})
  let worker:Worker|undefined
  let engine:Row['asr']=stream?.draft?'Whisper Tiny':'SenseVoiceSmall'
  function infer(x:Float32Array){
    signal?.throwIfAborted()
    return new Promise<Part[]>((resolve,reject)=>{
      worker??=engine==='Whisper Tiny'?new Worker('/speech.js',{type:'module'}):
        new Worker(new URL('./sense.worker.ts',import.meta.url),{type:'module'})
      const cancel=()=>{clearTimeout(timer);reject(signal?.reason)}
      const timeout=()=>setTimeout(()=>{finish();reject(Error('语音转写超时，请重试。'))},300000)
      let timer=timeout()
      const finish=()=>{clearTimeout(timer);signal?.removeEventListener('abort',cancel)}
      signal?.addEventListener('abort',cancel,{once:true})
      worker.onmessage=({data})=>{
        if(data.progress){clearTimeout(timer);timer=timeout();message(data.progress);return}
        finish()
        if(data.error) reject(Error(data.error))
        else resolve(data.chunks)
      }
      worker.onerror=()=>{finish();reject(Error('转写进程无法加载，请刷新后重试。'))}
      // Retain PCM until inference succeeds so fallback can retry this exact segment.
      worker.postMessage(x)
    })
  }
  try{
    const simplified=Converter({from:'tw',to:'cn'})
    const track=await input.getPrimaryAudioTrack()
    if(!track) throw Error('没有找到音轨，请添加带声音的录像或导入字幕。')
    if(!await track.canDecode()) throw Error('浏览器无法解码音轨，请使用新版 Chrome 或 Edge，或导入 SRT 字幕。')
    const sink=new AudioBufferSink(track)
    const audio=new Float32Array(capacity)
    let used=0
    async function flush(last=false){
      await waitForMedia()
      // A short opening phrase gives the draft a head start without changing final segmentation.
      const opening=stream?.draft&&!start&&!last?cut(audio.subarray(0,10*rate),5):0
      const count=last?used:opening&&opening<10*rate?opening:cut(audio)
      const clip=audio.subarray(0,count)
      let peak=0
      for(const v of clip)peak=Math.max(peak,Math.abs(v))
      const rows:Row[]=[]
      const status='正在本机转写 · '+engine+' · '+time(start/rate)+' / '+time(duration)
      message(status)
      if(peak>.001&&count>=800){
        const gain=Math.min(12,.92/peak)
        const samples=clip.map(v=>v*gain)
        let parts:Part[]
        try{parts=await infer(samples)}
        catch(e){
          if(engine==='Whisper Tiny'||!(e instanceof Error)||!/SenseVoiceSmall|转写进程无法加载|语音转写超时/.test(e.message))throw e
          worker?.terminate()
          worker=undefined
          engine='Whisper Tiny'
          stream?.fallback?.()
          message('中文语音模型不可用，正在改用 Whisper Tiny 本机转写')
          parts=await infer(samples)
        }
        for(const {timestamp:[a,b],text} of parts){
          const t=+(start/rate+a).toFixed(3),end=Math.min(duration,+((start+count)/rate).toFixed(3),+(start/rate+(b??count/rate)).toFixed(3))
          if(text.trim()&&t<end)rows.push({t,end,text:simplified(text.trim()),source:'本地转写',asr:engine})
        }
      }
      start+=count
      signal?.throwIfAborted()
      if(work)await work.save(rows,last,start)
      else items.push(...rows)
      if(count)stream?.update(items,start/rate)
      audio.copyWithin(0,count)
      used-=count
      audio.fill(0,used)
    }
    for await(const {timestamp,buffer} of sink.buffers(start/rate)){
      signal?.throwIfAborted()
      await waitForMedia()
      const planes=Array.from({length:Math.min(buffer.numberOfChannels,2)},(_,i)=>buffer.getChannelData(i))
      const offset=Math.round(timestamp*rate)
      const pcm=downsample(planes,buffer.sampleRate,(offset/rate-timestamp)*buffer.sampleRate)
      let i=Math.max(0,start-offset)
      while(i<pcm.length){
        const dest=offset+i-start
        if(dest>=capacity){used=capacity;await flush();continue}
        const n=Math.min(capacity-dest,pcm.length-i)
        audio.set(pcm.subarray(i,i+n),dest)
        used=Math.max(used,dest+n)
        i+=n
      }
    }
    await flush(true)
    return items
  }finally{
    worker?.terminate()
    input.dispose()
  }
}
