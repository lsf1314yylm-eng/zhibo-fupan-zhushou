// 16 kHz input for ASR. Decoding timestamps, not the number of audio packets, set the time base.
const rate=16000
const kernels=new Map<number,Float32Array[]>()
export function downsample(planes:Float32Array[],hz:number,phase:number){
  const a=planes[0],b=planes[1]
  let left=0,right=0,mix=0
  if(b)for(let i=0;i<a.length;i++){
    left+=a[i]*a[i];right+=b[i]*b[i];mix+=(a[i]+b[i])**2
  }
  // Some capture cards carry the same mic with opposite polarity in the other channel.
  const single=!b||mix<(left+right)*.12||Math.min(left,right)*30<Math.max(left,right)
  const source=single?(right>left?b:a):a.map((v,i)=>(v+b[i])/2)
  if(hz===rate&&Math.abs(phase)<.01)return source
  const step=hz/rate, out=new Float32Array(Math.max(0,Math.round((a.length-phase)/step)))
  let filters=kernels.get(hz)
  if(!filters){
    const cutoff=Math.min(1,rate/hz)*.93
    filters=Array.from({length:129},(_,k)=>{
      let sum=0
      const w=Float32Array.from({length:32},(_,j)=>{
        const p=Math.PI*(j-15-k/128)
        const v=(p?Math.sin(cutoff*p)/p:cutoff)*(.5+.5*Math.cos(p/16))
        sum+=v
        return v
      })
      return w.map(v=>v/sum)
    })
    kernels.set(hz,filters)
  }
  for(let j=0;j<out.length;j++){
    const pos=phase+j*step,i=Math.floor(pos),w=filters[Math.round((pos-i)*128)]
    let value=0
    for(let k=0;k<32;k++)value+=w[k]*source[Math.max(0,Math.min(source.length-1,i+k-15))]
    out[j]=value
  }
  return out
}

// Prefer a quiet 180 ms valley near the end of each buffer.
export function cut(x:Float32Array,minSeconds=19){
  const frame=320
  let best=Infinity,point=x.length,power=0,total=0
  for(let i=0;i<x.length;i+=frame){
    for(let j=i;j<i+frame;j++){
      const sample=x[j]*x[j]
      total+=sample
      power+=sample-(j>=9*frame?x[j-9*frame]**2:0)
    }
    if(i>minSeconds*rate&&power<=best){best=power;point=i-4*frame}
  }
  if(total===0||best>total/x.length*9*frame*.022||point>x.length-6*frame)return x.length
  return point
}

// SenseVoiceSmall training frontend: 80 log-mel bins, Hamming window, pre-emphasis and 7/6 LFR.
const fft=512, frameLength=400
const windowFn=Float64Array.from({length:frameLength},(_,i)=>.54-.46*Math.cos(2*Math.PI*i/(frameLength-1)))
const reverse=Uint16Array.from({length:fft},(_,n)=>parseInt(n.toString(2).padStart(9,'0').split('').reverse().join(''),2))
const cos=Float64Array.from({length:256},(_,i)=>Math.cos(i*Math.PI/256))
const sin=Float64Array.from({length:256},(_,i)=>-Math.sin(i*Math.PI/256))
const mel=(hz:number)=>Math.log1p(hz/700)
const bands=Array.from({length:80},(_,i)=>{
  const weights:{k:number;weight:number}[]=[]
  for(let k=0;k<fft/2;k++){
    const m=81*(mel(k*rate/fft)-mel(20))/(mel(8000)-mel(20))
    const weight=1-Math.abs(m-i-1)
    if(weight>0)weights.push({k,weight})
  }
  return weights
})
export function features(x:Float32Array,cmvn:number[][]){
  const n=Math.max(1,1+Math.floor((x.length-frameLength)/160))
  const raw=new Float32Array(n*80),re=new Float64Array(fft),im=new Float64Array(fft)
  for(let t=0;t<n;t++){
    const p=t*160
    re.fill(0);im.fill(0)
    let mean=0
    for(let i=0;i<frameLength;i++)mean+=x[p+i]??0
    mean/=frameLength
    let prev=(x[p]??0)-mean
    for(let i=0;i<frameLength;i++){
      const v=(x[p+i]??0)-mean
      re[reverse[i]]=(v-.97*prev)*windowFn[i]*32768
      prev=v
    }
    for(let h=1;h<fft;h*=2){
      for(let start=0;start<fft;start+=2*h){
        for(let j=0;j<h;j++){
          const a=start+j,b=a+h,k=j*256/h
          const u=re[b]*cos[k]-im[b]*sin[k],v=re[b]*sin[k]+im[b]*cos[k]
          re[b]=re[a]-u;im[b]=im[a]-v;re[a]+=u;im[a]+=v
        }
      }
    }
    for(let i=0;i<fft/2;i++)re[i]=re[i]**2+im[i]**2
    for(let i=0;i<80;i++){
      let energy=0
      for(const w of bands[i])energy+=re[w.k]*w.weight
      raw[t*80+i]=Math.log(Math.max(1.1920929e-7,energy))
    }
  }
  const count=Math.ceil(n/6),out=new Float32Array(count*560)
  for(let i=0;i<count;i++)for(let k=0;k<7;k++){
    const frame=Math.max(0,Math.min(n-1,6*i+k-3))
    for(let j=0;j<80;j++){
      const col=k*80+j
      out[i*560+col]=(raw[frame*80+j]+cmvn[0][col])*cmvn[1][col]
    }
  }
  return out
}

export function decode(logits:Float32Array,vocab:string[],duration:number){
  const size=vocab.length
  const chunks:{timestamp:[number,number];text:string}[]=[]
  let previous=-1,text='',first=0,last=0
  function emit(until:number){
    const from=Math.max(0,first-.12,chunks.at(-1)?.timestamp[1]??0)
    const end=Math.min(until,duration,last+.3)
    if(text.trim()&&end>from)chunks.push({timestamp:[+from.toFixed(3),+end.toFixed(3)],text:text.trim()})
    text=''
  }
  // The first four frames classify language, emotion, audio events and normalization.
  for(let t=4;t*size<logits.length;t++){
    const p=t*size
    let best=0
    for(let j=1;j<size;j++)if(logits[p+j]>logits[p+best])best=j
    const repeat=previous===best
    previous=best
    if(repeat||best===0||/^<(?:\||\/?s>)/.test(vocab[best]))continue
    const at=(t-4)*.06
    const piece=vocab[best].replaceAll('▁',' ')
    if(/^[。，、！？；：!?]+$/.test(piece)){
      if(text&&!/[。！？!?]$/.test(text))text=text.replace(/[，、；：]+$/,'')+piece
      continue
    }
    if(text&&(at-last>.48||at-first>13||/[。！？!?]$/.test(text)))emit(at-.06)
    if(!text)first=at
    last=at
    text+=piece
  }
  emit(duration)
  return chunks
}
