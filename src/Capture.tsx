import {useEffect,useRef,useState} from 'react'
import {MonitorPlay,Radio,Square} from 'lucide-react'
import {actions} from './reviewEvidence'
import {liveScreen,remember} from './browser'
import {record} from './record'
import {time,type Marker,type Mode,type Row} from './types'
import {observeWindows,prepareMonitor,type Monitor} from './ocr'

type Props={mode:Mode;ocr:boolean;platform:string;onBusy:(v:boolean)=>void;onFinish:(result:{video:string;rows:never[];windowRows:Row[];markers:Marker[];warnings:string[];start:string})=>void}
const names={dashboard:'数据窗口',ads:'投流后台',stream:'推流软件'}
const fields={online:'在线人数',enters:'进场',leaves:'离开',orders:'支付订单',revenue:'支付金额（元）',spend:'消耗（元）',bitrate:'码率（kbps）',fps:'帧率（fps）',dropPct:'丢帧率（%）',outages:'断流次数'}
const hints={dashboard:'直播后台 · 在线、进出、支付和评论',ads:'广告后台 · 累计或近 30 秒消耗',stream:'统计面板 · 码率、帧率、丢帧率、断流次数'}
const roles=Object.keys(names) as Monitor[]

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
  const videos=useRef<Partial<Record<Monitor,HTMLVideoElement>>>({})
  const [attached,connect]=useState<Monitor[]>([])
  const [reading,setReading]=useState<{t:number;rows:Row[]}>()
  const [choosing,setChoosing]=useState(false)
  const warnings=useRef(new Set<string>())
  const active=useRef(false)
  const monitor=useRef<ReturnType<typeof prepareMonitor>|null>(null)
  const [status,setStatus]=useState('')
  const [saving,setSaving]=useState(false)
  const startedAt=useRef<number|undefined>(undefined)
  function detach(role:Monitor){
    const video=videos.current[role]
    if(!video)return
    const stream=video.srcObject as MediaStream|null
    stream?.getTracks().forEach(t=>t.stop())
    video.srcObject=null
    delete videos.current[role]
    connect(old=>old.filter(k=>k!==role))
  }
  useEffect(()=>{
    active.current=true
    return ()=>{active.current=false;stop.current();roles.forEach(detach)}
  },[ocr])
  useEffect(()=>{
    if(!ocr||!supported)return
    const current=monitor.current=prepareMonitor()
    const engine=liveScreen({t:0,width:1,height:1,lines:[]},mode,{}).then(()=>true,()=>false)
    setStatus('正在准备本机识别，可先录制。首次加载期间优先保留每 30 秒的采样。')
    void Promise.all([current.ready,engine]).then(([model,analysis])=>{
      if(monitor.current===current)setStatus(model&&analysis?'本机 OCR 已就绪':'识别资源加载不完整，采样时会重试。慢网建议使用离线版。')
    })
    return ()=>{current.model.close();monitor.current=null}
  },[mode,ocr,supported])
  function warn(text:string){
    warnings.current.add(text)
    setError(text)
  }
  async function attach(role:Monitor){
    setChoosing(true);setError('')
    try{
      const stream=await navigator.mediaDevices.getDisplayMedia({video:true,audio:false})
      if(!active.current||!ocr){stream.getTracks().forEach(t=>t.stop());return}
      const video=videos.current[role]=document.createElement('video')
      video.muted=true
      video.srcObject=stream
      stream.getVideoTracks()[0].onended=()=>{
        detach(role)
        const stamp=startedAt.current==null?'':time((performance.now()-startedAt.current)/1000)+' · '
        warn(stamp+names[role]+'采集中断，已识别的记录会保留。')
      }
      await video.play()
      if(videos.current[role]===video)connect(old=>[...old,role])
    }catch{detach(role);setError('未能共享'+names[role]+'，请重选或仅录制主窗口。')}
    finally{setChoosing(false)}
  }
  async function begin(){
    let stopReading:(()=>Promise<void>)|undefined
    const windowRows:Row[]=[]
    warnings.current.clear()
    setReading(undefined)
    let stream:MediaStream|undefined
    let timer=0
    onBusy(true);setBusy(true);setError('')
    try{
      stream=await navigator.mediaDevices.getDisplayMedia({video:true,audio:true})
      const video=preview.current!
      video.srcObject=stream
      await video.play()
      const observe=ocr&&attached.length?monitor.current:null
      const now=new Date()
      const start=new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,19)
      const started=performance.now()
      startedAt.current=started
      const rec=record(stream)
      stop.current=rec.stop
      stream.getVideoTracks()[0].onended=rec.stop
      if(observe){
        const states:Record<Monitor,object>={dashboard:{},ads:{},stream:{}}
        stopReading=observeWindows(observe,videos.current,started,async(role,frame)=>{
          const result=await liveScreen(frame,mode,states[role])
          states[role]=result.state
          const batch=result.rows.filter(r=>!r.text)
          windowRows.push(...batch)
          if(mode==='own'&&frame.sample!=null&&frame.sample>=30&&!batch.some(r=>!r.comment)){
            warn(names[role]+' · 本次未识别到可用指标，请核对画面中的标签和统计周期。')
          }
          setReading(previous=>({t:frame.t,rows:[...(previous?.rows??[]),...batch].slice(-500)}))
        },role=>{warn(names[role]+'采集中断，主窗口继续录制。');detach(role)},
        ()=>warn('部分采样因窗口暂停或识别繁忙而跳过，缺失时段不补零。'))
      }
      markers.current=[]
      setSharing(true)
      const audio=!!stream.getAudioTracks().length
      setSound(audio)
      tick(0)
      timer=window.setInterval(()=>tick(Math.floor((performance.now()-started)/1000)),500)
      const blob=await rec.file
      clearInterval(timer)
      setSaving(true)
      const drain=stopReading?.()
      stream.getTracks().forEach(track=>track.stop())
      roles.forEach(detach)
      await drain
      stopReading=undefined
      const name='直播采集-'+Date.now()+'.webm'
      const notes=[...warnings.current]
      if(!audio)notes.push('录制时未共享声音，可补传字幕。')
      if(observe&&!windowRows.length)notes.push('数据窗口未识别到有效记录，改为扫描主窗口录像。')
      if(windowRows.length)notes.push('已按录像时间保存后台画面观测，金额和支付请与后台核对。')
      if(active.current)onFinish({video:remember(new File([blob],name,{type:blob.type})),rows:[],windowRows,start,markers:markers.current,warnings:notes})
    }catch(e){
      setError(e instanceof DOMException&&e.name==='NotAllowedError'?'未授权共享窗口。':String(e))
    }finally{
      clearInterval(timer)
      startedAt.current=undefined
      await stopReading?.()
      roles.forEach(detach)
      stream?.getTracks().forEach(t=>t.stop())
      setSaving(false);setBusy(false);setSharing(false);onBusy(false)
    }
  }
  return <section className="box capture-web">
    <h2><MonitorPlay/>{platform} · 录制直播窗口</h2>
    <p>{supported?'先连接有权使用的后台，再选择直播窗口并勾选共享音频。长场次会占用本机内存，录制期间请保持网页和来源窗口打开。':'此浏览器不支持窗口共享。请使用电脑版 Chrome 或 Edge，或从「导入录像」开始。'}</p>
    {ocr&&status&&<p role="status">{saving?"录制已结束，正在写入识别记录。请保持页面打开。":status}</p>}
    {error&&<p role="alert">{error}</p>}
    {ocr&&!sharing&&<div className="monitor-setup">
      {roles.filter(k=>mode==='own'||k==='dashboard').map(role=><div key={role} className="aux-share">
        <button className="outline" disabled={busy||choosing||!supported} onClick={()=>attached.includes(role)?detach(role):attach(role)}>{(attached.includes(role)?'断开':'连接')+names[role]}</button>
        <small>{attached.includes(role)&&<strong>已连接 · </strong>}{mode==='own'?hints[role]:'公开在线人数和评论'}</small>
      </div>)}
      <small>辅助窗口只保存识别记录。请勿共享含私人信息的画面。{mode==='own'&&'每 30 秒读运营与消耗，每 6 秒读推流。请显示“累计”或“近 30 秒 / 近 1 分钟”标签，累计值从第二次读数开始计算。'}</small>
    </div>}
    <div className={sharing&&(attached.length||reading)?'port-monitor':undefined}>
    <video ref={preview} playsInline muted hidden={!sharing}/>
    {sharing&&(attached.length>0||reading)&&<div className="live-observations">
      <b>{attached.length?attached.map(k=>names[k]).join(' · '):'数据窗口已断开'}　{reading?time(reading.t):'正在准备识别…'}</b>
      {(Object.keys(fields) as (keyof typeof fields)[]).map(k=>{
        const row=reading?.rows.findLast(r=>r[k]!=null)
        return row&&<p key={k}>{fields[k]} {row[k]}　<small>{time(row.t)}{row.interval?' – '+time(row.t+row.interval):''}</small></p>
      })}
      {reading?.rows.filter(r=>r.comment).slice(-4).map((r,i)=><p key={i}>{r.comment}</p>)}
    </div>}
    </div>
    {saving?null:sharing?<><p>正在录制 · {time(duration)} · {sound?'包含共享声音':'未共享声音'} · 已记 {markers.current.length} 个动作</p>
      {Object.entries(actions).filter(([role])=>mode==='own'||role==='主播').map(([role,labels])=>
        <div key={role} className="filters">{role}{labels.map(label=><button key={label} onClick={()=>markers.current.push({role,label,t:duration,detail:''})}>{label}</button>)}</div>)}
      <button className="primary" onClick={()=>stop.current()}><Square/>结束录制并复盘</button></>:
      <button disabled={busy||choosing||!supported} className="primary" onClick={begin}><Radio/>选择窗口并录制</button>}
  </section>
}
