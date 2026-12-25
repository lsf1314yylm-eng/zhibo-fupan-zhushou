import {useEffect,useRef,useState} from 'react'
import {MonitorPlay,Radio,Square} from 'lucide-react'
import {actions} from './reviewEvidence'
import {liveScreen,remember} from './browser'
import {record} from './record'
import {time,type Marker,type Mode,type Row} from './types'
type Props={mode:Mode;ocr:boolean;platform:string;onBusy:(v:boolean)=>void;onFinish:(result:{video:string;rows:never[];windowRows:Row[];markers:Marker[];warnings:string[];start:string})=>void}
export default function Capture({mode,platform,ocr,onBusy,onFinish}:Props){
  const preview=useRef<HTMLVideoElement>(null)
  const stop=useRef<()=>void>(()=>{})
  const [duration,tick]=useState(0)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [sharing,setSharing]=useState(false)
  const [sound,setSound]=useState(false)
  const markers=useRef<Marker[]>([])
  const supported=!!navigator.mediaDevices?.getDisplayMedia&&!!window.MediaRecorder
  const auxiliary=useRef<HTMLVideoElement>(null)
  const [connected,connect]=useState(false)
  const [reading,setReading]=useState<{t:number;online?:number;comments:string[]}>()
  const [choosing,setChoosing]=useState(false)
  const disconnected=useRef(false)
  function detach(video:HTMLVideoElement|null){
    const stream=video?.srcObject as MediaStream|null
    stream?.getTracks().forEach(t=>t.stop())
    if(video)video.srcObject=null
    connect(false)
  }
  useEffect(()=>{
    const el=auxiliary.current
    return ()=>detach(el)
  },[ocr])
  async function attach(){
    setChoosing(true);setError('')
    try{
      const stream=await navigator.mediaDevices.getDisplayMedia({video:true,audio:false})
      const video=auxiliary.current
      if(!video){stream.getTracks().forEach(t=>t.stop());return}
      video.srcObject=stream
      stream.getVideoTracks()[0].onended=()=>{
        disconnected.current=true
        detach(video)
        setError('数据窗口共享已结束，已识别的记录会保留。')
      }
      await video.play()
      connect(true)
    }catch{detach(auxiliary.current);setError('未能共享数据窗口，请重选，或只录制主窗口。')}
    finally{setChoosing(false)}
  }
  async function begin(){
    let stopReading:(()=>void)|undefined
    const windowRows:Row[]=[]
    disconnected.current=false
    setReading(undefined)
    let stream:MediaStream|undefined
    let timer=0
    onBusy(true);setBusy(true);setError('')
    try{
      stream=await navigator.mediaDevices.getDisplayMedia({video:true,audio:true})
      const video=preview.current!
      video.srcObject=stream
      await video.play()
      const observeWindow=connected?(await import('./ocr')).observeWindow:undefined
      const now=new Date()
      const start=new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,19)
      const rec=record(stream)
      if(ocr&&observeWindow&&auxiliary.current?.srcObject){
        let state:object={}
        stopReading=observeWindow(auxiliary.current,performance.now(),async frame=>{
          const result=await liveScreen(frame,mode,state)
          if(!stopReading)return
          state=result.state
          windowRows.push(...result.rows.filter(r=>!r.text))
          const comments=result.rows.flatMap(r=>r.comment?[r.comment]:[])
          const online=result.rows.find(r=>r.online!=null)?.online
          setReading(previous=>({t:frame.t,online:online??previous?.online,comments:[...(previous?.comments??[]),...comments].slice(-4)}))
        },()=>{
          disconnected.current=true
          detach(auxiliary.current)
          setError('数据窗口识别中断，主窗口继续录制。')
        })
      }
      stop.current=rec.stop
      markers.current=[]
      stream.getVideoTracks()[0].onended=rec.stop
      setSharing(true)
      const audio=!!stream.getAudioTracks().length
      setSound(audio)
      tick(0)
      timer=window.setInterval(()=>tick(Math.floor((Date.now()-now.getTime())/1000)),500)
      const blob=await rec.file
      const name='直播采集-'+Date.now()+'.webm'
      const warnings=audio?[]:['录制时未共享声音，可补传字幕。']
      if(disconnected.current)warnings.push('数据窗口采集中断，后续时段可能缺少记录。')
      if(stopReading&&!windowRows.length)warnings.push('数据窗口未识别到有效记录，改为扫描主窗口录像。')
      if(windowRows.length)warnings.push('已采用数据窗口的画面观测，未扫描主录像。经营指标请用后台表格核对。')
      onFinish({video:remember(new File([blob],name,{type:blob.type})),rows:[],windowRows,start,markers:markers.current,warnings})
    }catch(e){
      setError(e instanceof DOMException&&e.name==='NotAllowedError'?'未授权共享窗口。':String(e))
    }finally{
      clearInterval(timer)
      stopReading?.()
      stopReading=undefined
      detach(auxiliary.current)
      stream?.getTracks().forEach(t=>t.stop())
      setBusy(false);setSharing(false);onBusy(false)
    }
  }
  return <section className="box capture-web">
    <h2><MonitorPlay/>{platform} · 录制直播窗口</h2>
    <p>{supported?'选择有权录制的标签页或窗口，并勾选共享音频。请保持此页面打开，录制占用本机内存，建议长场次直接导入已有录像。':'此浏览器不支持窗口共享。请使用电脑版 Chrome 或 Edge，或从「导入录像」开始。'}</p>
    {error&&<p role="alert">{error}</p>}
    {ocr&&<video ref={auxiliary} muted playsInline hidden/>}
    {ocr&&!sharing&&<div className="aux-share">
      <button className="outline" disabled={busy||choosing||!supported} onClick={()=>connected?detach(auxiliary.current):attach()}>{connected?'断开数据窗口':'连接数据窗口'}</button>
      <small>{connected?'已共享数据窗口，请再选择主播窗口开始录制。':'可选 · 先共享'+(mode==='own'?'评论区或数据看板':'公开评论区')+'，录制时同步识别。仅保存识别记录，不录制第二个窗口。'}</small>
      <small>有数据窗口读数时优先使用该窗口，跳过主录像画面识别。请只共享已授权且不含个人资料的画面。</small>
    </div>}
    <div className={sharing&&(connected||reading)?'port-monitor':undefined}>
    <video ref={preview} playsInline muted hidden={!sharing}/>
    {sharing&&(connected||reading)&&<div className="live-observations">
      <b>{connected?'数据窗口 · 画面识别':'数据窗口已断开'}　{reading?time(reading.t):'正在准备识别…'}</b>
      <p>在线人数 {reading?.online??'—'}　最近评论</p>
      {reading?.comments.map((c,i)=><p key={i}>{c}</p>)}
    </div>}
    </div>
    {sharing?<><p>正在录制 · {time(duration)} · {sound?'包含共享声音':'未共享声音'} · 已记 {markers.current.length} 个动作</p>
      {Object.entries(actions).filter(([role])=>mode==='own'||role==='主播').map(([role,labels])=>
        <div key={role} className="filters">{role}{labels.map(label=><button key={label} onClick={()=>markers.current.push({role,label,t:duration,detail:''})}>{label}</button>)}</div>)}
      <button className="primary" onClick={()=>stop.current()}><Square/>结束录制并复盘</button></>:
      <button disabled={busy||choosing||!supported} className="primary" onClick={begin}><Radio/>选择窗口并录制</button>}
  </section>
}
