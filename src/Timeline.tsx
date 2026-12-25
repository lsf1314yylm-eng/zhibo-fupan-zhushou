import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { BookmarkPlus, Download, Flag, ListVideo, MessagesSquare, Pause, Play, RotateCcw, RotateCw, Scissors, Search, Star } from 'lucide-react'
import { number, time, trusted, type Bin, type Note, type Row, type Session, type Span } from './types'
import { important, readSpan, stamp, transcript } from './replay'
import { Trend } from './Trend'
import { AddMarker } from './Evidence'
import type { SaveMarker } from './reviewEvidence'
import './replay.css'
import { SwitchEvents,EventContext } from './Owner'
import { events } from './decisions'
import type { Tracking } from './Plans'

type Props = {
  data:Session
  start:number
  changeStep:(value:number)=>void
  addNote:(note:Omit<Note,'id'>)=>Promise<void>
  addMarker?:SaveMarker
  selection?:Span
  onCorrect?:(row:Row,text:string)=>Promise<void>
}

function Counters({bin,own,label}:{bin:Bin;own:boolean;label:string}) {
  return <div className="counters">
    <strong>{label}</strong>
    <span>在线 <b>{number(bin.online)}</b></span><span>净变化 <b>{number(bin.net)}</b></span>
    {own && <><span>进入 <b>{number(bin.enters)}</b></span><span>离开 <b>{number(bin.leaves)}</b></span>
      <span>订单 <b>{number(bin.orders)}</b></span><span>消耗 (元) <b>{number(bin.spend)}</b></span></>}
    <span>评论 <b>{number(bin.comments)}</b></span>
  </div>
}

function RangeMetrics({data,span}:{data:Session;span:Span}) {
  const [bin,setBin]=useState<Bin>()
  const [failed,setFailed]=useState(false)
  useEffect(()=>{
    if(failed) return
    let active=true
    const timer=window.setTimeout(async()=>{
      try {
        const result=await window.review.range(data.id,span.t,span.end)
        if(active) setBin(result)
      } catch {
        if(active) setFailed(true)
      }
    },180)
    return ()=>{active=false;window.clearTimeout(timer)}
  },[data.id,span.t,span.end,failed])
  if(failed) return <small role="alert">选段数据读取失败。 <button onClick={()=>setFailed(false)}>重试</button></small>
  return bin?<Counters label="选段数据" bin={bin} own={data.mode==='own'}/>:<small>正在计算选段数据…</small>
}

type LinesProps = Pick<Props,'onCorrect'> & {rows:Row[];current?:Row;seek:(t:number)=>void}

const Transcript=memo(function Transcript({rows,current,seek,onCorrect}:LinesProps) {
  const [query,setQuery]=useState('')
  const [edit,setEdit]=useState<Row>()
  const [draft,setDraft]=useState('')
  const [issue,setIssue]=useState('')
  const filtered=useMemo(()=>transcript(rows,query),[rows,query])
  const list=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    if(!list.current) return
    if(query.trim()) return
    const active=list.current.querySelector<HTMLElement>('.now')
    if(active) list.current.scrollTop=active.offsetTop-42
  },[current,query])
  return <section className="box">
    <div className="section-title">
      <h2><ListVideo/>逐句话术与评论检索 <small>{query.trim()?'匹配':'话术'} {number(filtered.length)} 条</small></h2>
      <label className="search"><Search/><input aria-label="全场检索" placeholder="全场搜索话术和评论" value={query}
        onChange={event=>{setQuery(event.target.value);if(list.current) list.current.scrollTop=0}}/></label>
    </div>
    {edit&&onCorrect&&<div className="proofread">
      <div><b>{stamp(edit.t)}　校对原话</b><small>原始记录　{edit.originalText??edit.text}</small></div>
      <textarea aria-label="修改原话" rows={3} maxLength={4000} value={draft} onChange={e=>setDraft(e.target.value)}/>
      <div><button className="primary" disabled={!draft.trim()||edit.text===draft.trim()} onClick={async()=>{
        try{await onCorrect(edit,draft);setEdit(undefined)}catch(e){setIssue(String(e))}
      }}>保存并更新复盘</button>
        {edit.originalText&&<button className="link" onClick={()=>setDraft(edit.originalText!)}>恢复原文</button>}
        <button className="link" onClick={()=>setEdit(undefined)}>取消</button>
      </div>
      <small>原录像保留。校对后会重算销售片段，并移除引用旧原话的千问建议。</small>
      {issue&&<p role="alert">{issue}</p>}
    </div>}
    <div className="transcript" ref={list}>
      {!filtered.length && <p className="empty">{query.trim()?'没有匹配的内容':'暂无话术，可输入关键词检索评论'}</p>}
      {filtered.map(({row,speaker,content},index)=><div className="quote-row" key={index}><button title={row.source} onClick={()=>seek(row.t)}
        className={row===current && speaker==='主播'?'now':''}>
        <time>{stamp(row.t)}</time><span>{speaker}</span><span>{content}{row.originalText&&speaker==='主播'&&<small> · 已校对</small>}</span>
      </button>
      {onCorrect&&speaker==='主播'&&<button className="link proof" onClick={()=>{seek(row.t);setEdit(row);setDraft(content);setIssue('')}}>校对</button>}</div>)}
    </div>
  </section>
})

function Chat({rows,position,seek}:{rows:Row[];position:number;seek:(t:number)=>void}) {
  const [query,setQuery]=useState('')
  const [only,setOnly]=useState(false)
  const keyword=query.trim().toLowerCase()
  const shown=rows.filter(row=>row.t<=position && row.t>=position-60 && row.comment?.toLowerCase().includes(keyword)
    && (!only || important.test(row.comment)))
  const list=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    if(list.current) list.current.scrollTop=list.current.scrollHeight
  },[shown.at(-1),query,only])
  return <section className="chat">
    <h2><MessagesSquare/>同步弹幕 <small>最近 60 秒 · {shown.length} 条</small></h2>
    <div className="rp-filter">
      <label className="search"><Search/><input aria-label="筛选弹幕" placeholder="筛选关键词" value={query} onChange={e=>setQuery(e.target.value)}/></label>
      <button aria-pressed={only} onClick={()=>setOnly(!only)} title="筛选价格、报名、售后等课程相关评论和提问"><Star/>只看重要</button>
    </div>
    <div ref={list} className="rp-feed">
      {!shown.length && <p className="empty">{keyword||only?'没有符合筛选的弹幕':'此时段暂无评论'}</p>}
      {shown.map((row,index)=><button key={index} onClick={()=>seek(row.t)}>
        <time>{time(row.t)}</time><span>{row.comment}</span>{important.test(row.comment!) && <Star aria-label="重要"/>}
      </button>)}
    </div>
  </section>
}

function ClipActions({data,span,addNote,previewing,preview}:Pick<Props,'data'|'addNote'> & {
  span?:Span;previewing:boolean;preview:()=>void
}) {
  const [tag,setTag]=useState('话术')
  const [body,setBody]=useState('')
  const [pending,setPending]=useState('')
  const [message,setMessage]=useState('')
  const validTag=!!tag.trim()
  async function submit(kind:'导出'|'保存') {
    if(!span || pending) return
    setPending(kind)
    setMessage('')
    const label=stamp(span.t)+' – '+stamp(span.end)
    try {
      if(kind==='导出'){
        const exported=await window.review.exportClip(data.id,span.t,span.end)
        setMessage(exported?'已导出 WebM · '+label:'已取消导出')
      }else{
        await addNote({...span,body:body.trim(),tag:tag.trim()})
        setBody('')
        setMessage('已保存笔记 · '+label)
      }
    } catch(error) {
      setMessage(kind+'失败 · '+String(error).split('Error: ').at(-1))
    } finally {
      setPending('')
    }
  }
  return <>
    <div className="rp-actions">
      <button className="outline" disabled={!span} onClick={preview}>{previewing?<><Pause/>停止预览</>:<><Play/>预览选段</>}</button>
      <button className="primary" disabled={!span || !data.video || !!pending} onClick={()=>submit('导出')}>
        <Download/>{pending==='导出'?'按原速导出中…':'导出 WebM'}</button>
    </div>
    <div className="rp-metrics">
      {span?<RangeMetrics key={span.t+'-'+span.end} data={data} span={span}/>:
        <small role="alert">请输入秒数或时:分:秒，终点需晚于起点且不超过 {stamp(data.duration)}。</small>}
    </div>
    <div className="rp-note">
      <label>标签<input aria-label="笔记标签" aria-invalid={!validTag} disabled={!!pending} value={tag} onChange={e=>setTag(e.target.value)}/></label>
      <input aria-label="笔记内容" value={body} disabled={!!pending} placeholder="记录这段话术、学员异议或下次改进点" onChange={e=>setBody(e.target.value)}/>
      <button className="outline" disabled={!span || !body.trim() || !validTag || !!pending} onClick={()=>submit('保存')}>
        <BookmarkPlus/>{pending==='保存'?'正在保存…':'保存笔记'}</button>
    </div>
    {!validTag && <small className="rp-result" role="alert">请填写笔记标签。</small>}
    {message && <small className="rp-result" role="status">{message}</small>}
  </>
}

export function Timeline({data,start,changeStep,addNote,addMarker,selection,onCorrect,save,showBook}:Props & Tracking) {
  const {duration,report}=data
  const video=useRef<HTMLVideoElement>(null)
  const theater=useRef<HTMLDivElement>(null)
  const [position,setPosition]=useState(Math.min(duration,Math.max(0,start)))
  const [playing,setPlaying]=useState(false)
  const [error,setError]=useState(false)
  const [previewEnd,setPreviewEnd]=useState<number>()
  const [from,setFrom]=useState(stamp(selection?.t??(position<duration?position:Math.max(0,duration-30))))
  const [to,setTo]=useState(stamp(selection?.end??Math.min(position+30,duration)))
  const span=useMemo(()=>readSpan(from,to,duration),[from,to,duration])
  const list=useMemo(()=>events(data),[data])
  const [kind,setKind]=useState(selection&&'kind' in selection?selection.kind:undefined)
  const active=list.find(e=>e.t===span?.t&&e.end===span.end&&(!kind||e.kind===kind))
  const rows=useMemo(()=>trusted(data).sort((a,b)=>a.t-b.t),[data.rows])
  const talk=useMemo(()=>rows.filter(row=>row.text),[rows])
  const comments=useMemo(()=>rows.filter(row=>row.comment),[rows])
  const current=talk.findLast(row=>row.t<=position)
  const bin=report.bins[Math.min(report.bins.length-1,Math.floor(position/data.step))]
  const hasVideo=!!data.video && !error
  const seek=useCallback((value:number)=>{
    const next=Math.max(0,Math.min(value,duration))
    setPreviewEnd(undefined)
    if(video.current) video.current.currentTime=next
    setPosition(next)
    theater.current?.scrollIntoView({block:'nearest'})
  },[duration])
  function pause(){
    video.current?.pause()
    setPlaying(false)
    setPreviewEnd(undefined)
  }
  function play(){
    if(!video.current) setPlaying(true)
    else video.current.play().catch(reason=>{
      if(reason.name!=='AbortError') {pause();setError(true)}
    })
  }
  function preview(){
    if(!span) return
    if(previewEnd!=null) return pause()
    seek(span.t)
    setPreviewEnd(span.end)
    play()
  }
  function select(next:Span){
    if(previewEnd!=null) pause()
    setKind('kind' in next?next.kind:undefined)
    setFrom(stamp(next.t))
    setTo(stamp(next.end))
  }
  useEffect(()=>{
    if(!playing || hasVideo) return
    const stop=previewEnd??duration
    const timer=window.setInterval(()=>setPosition(previous=>Math.min(stop,Math.round(previous*1000+100)/1000)),100)
    return ()=>window.clearInterval(timer)
  },[playing,hasVideo,duration,previewEnd])
  useEffect(()=>{
    if(!hasVideo && playing && position>=(previewEnd??duration)) pause()
  },[hasVideo,playing,position,previewEnd,duration])
  useEffect(()=>{
    if(previewEnd==null || !video.current || !playing) return
    const player=video.current
    const end=previewEnd
    let frame:number
    function check(){
      if(player.currentTime>=end){
        pause()
        player.currentTime=end
        setPosition(end)
      }else frame=requestAnimationFrame(check)
    }
    frame=requestAnimationFrame(check)
    return ()=>cancelAnimationFrame(frame)
  },[previewEnd,playing])

  return <div className="stack timeline rp-work">
    <SwitchEvents list={list} active={active} pick={e=>{pause();select(e);seek(e.t)}}/>
    <div className="box theater" ref={theater}>
      <div className="player">
        {hasVideo?<video controls playsInline ref={video} src={data.video} onError={()=>{pause();setError(true)}}
          onLoadedMetadata={event=>{event.currentTarget.currentTime=position}}
          onPlay={()=>setPlaying(true)} onPause={()=>{setPlaying(false);setPreviewEnd(undefined)}}
          onTimeUpdate={event=>setPosition(event.currentTarget.currentTime)}/>:
          <div className="clock">
            <span>{error?'录像无法播放，可继续查看数据':data.id==='demo'?'演示时间轴 · 无真实录像':'数据时间轴 · 无录像'}</span>
            <strong>{time(position)}</strong>
            <div><input aria-label="播放进度" type="range" min="0" max={duration} step="any" value={position} onChange={event=>seek(+event.target.value)}/></div>
          </div>}
        <div className="rp-controls">
          <button aria-label="后退 10 秒" onClick={()=>seek(position-10)}><RotateCcw/>10s</button>
          <button aria-label={playing?'暂停':'播放'} onClick={()=>{if(playing) pause();else {if(position>=duration) seek(0);play()}}}>
            {playing?<Pause/>:<Play/>}</button>
          <button aria-label="前进 10 秒" onClick={()=>seek(position+10)}><RotateCw/>10s</button>
          <time>{time(position)} <span>/ {time(duration)}</span></time>
          <label><Flag/><select aria-label="销售环节" value="" disabled={!report.stages.length} onChange={event=>seek(+event.target.value)}>
            <option value="" disabled>{report.stages.length?'跳转销售环节':'暂无销售环节'}</option>
            {report.stages.map(stage=><option key={stage.t} value={stage.t}>{time(stage.t)}　{stage.name}</option>)}
          </select></label>
        </div>
        <div className="spoken"><b>主播</b>{current && (current.end??current.t+15)>=position?current.text:'此刻暂无话术'}</div>
      </div>
      <Chat rows={comments} position={position} seek={seek}/>
      {bin && <Counters label={'当前 · '+data.step+' 秒'} bin={bin} own={data.mode==='own'}/>}
      {addMarker&&<AddMarker data={data} getTime={()=>video.current?.currentTime??position} save={addMarker}/>}
    </div>
    {active&&<EventContext key={active.kind} item={active} data={data} seek={seek} save={save} showBook={showBook}/>}
    <section className="box rp-clip">
      <div className="rp-title">
        <h2><Scissors/>选段复盘 {span && <small>时长 {stamp(span.end-span.t)}</small>}</h2>
        <small>支持秒数或时:分:秒，精确到毫秒 · — 表示数据不足{!data.video && ' · 无录像，无法导出 MP4'}</small>
      </div>
      <div className="rp-edit">
        {([['开始',from,setFrom,'起点'],['结束',to,setTo,'终点']] as const).map(([name,value,update,point])=>
          <div key={name}><label>{name}
            <input aria-label={'选段'+name} aria-invalid={!span} value={value}
              onChange={event=>{if(previewEnd!=null) pause();update(event.target.value)}}/>
            </label>
            <button onClick={()=>{if(previewEnd!=null) pause();update(stamp(video.current?.currentTime??position))}}>设为{point}</button>
          </div>)}
      </div>
      <ClipActions data={data} span={span} addNote={addNote} previewing={previewEnd!=null} preview={preview}/>
    </section>
    <Trend data={data} position={position} seek={seek} changeStep={changeStep} selection={span} onSelect={select}
      onEvent={(key,t)=>{const e=list.find(x=>x.kind===key);pause();if(e)select(e);seek(t)}}/>
    <Transcript rows={rows} current={current} seek={seek} onCorrect={onCorrect}/>
  </div>
}
