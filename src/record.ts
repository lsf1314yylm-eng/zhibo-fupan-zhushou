export function record(stream:MediaStream){
  const data:Blob[]=[]
  const mimeType=['video/webm;codecs=vp8,opus','video/webm'].find(t=>MediaRecorder.isTypeSupported(t))
  if(!mimeType) throw Error('当前浏览器不支持 WebM 录制，请用电脑版 Chrome 或 Edge。')
  const recorder=new MediaRecorder(stream,{mimeType})
  const file=new Promise<Blob>((resolve,reject)=>{
    recorder.ondataavailable=e=>{if(e.data.size)data.push(e.data)}
    recorder.onstop=()=>data.length?resolve(new Blob(data,{type:'video/webm'})):reject(Error('没有录到画面'))
    recorder.onerror=()=>reject(Error('录制意外中断'))
  })
  recorder.start(2000)
  return {file,stop:()=>{if(recorder.state!=='inactive')recorder.stop()}}
}

export async function clip(src:string,start:number,end:number){
  const el=document.createElement('video') as HTMLVideoElement & {captureStream:()=>MediaStream}
  if(!el.captureStream) throw Error('此浏览器不支持导出，请用电脑版 Chrome 或 Edge')
  el.src=src
  el.playsInline=true
  try{
    await new Promise<void>((resolve,reject)=>{
      el.onloadedmetadata=()=>{el.currentTime=start}
      el.onseeked=()=>resolve()
      el.onerror=()=>reject(Error('录像解码失败'))
    })
    const stream=el.captureStream()
    await el.play()
    const capture=record(stream)
    const timer=setInterval(()=>{if(el.currentTime>=end||el.ended||el.error) capture.stop()},40)
    try{return await capture.file}
    finally{clearInterval(timer);stream.getTracks().forEach(track=>track.stop())}
  }finally{el.pause();el.removeAttribute('src');el.load()}
}
