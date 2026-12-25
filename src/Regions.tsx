import {useEffect,useRef,useState,type PointerEvent} from 'react'
import {kinds,savedRegions} from './resume'
import {time} from './types'
import './regions.css'

type Kind=typeof kinds[number]
type Rect={x:number;y:number;w:number;h:number}
export type RegionsConfig=Partial<Record<Kind,Rect>>
type Props={file:File;mode?:string;value:RegionsConfig|undefined;onChange:(value:RegionsConfig|undefined)=>void}
const labels={comment:'弹幕',text:'字幕',online:'在线人数',metrics:'其他指标'}
const tips={comment:'框住聊天内容，没有昵称也能识别。',text:'框住字幕行，避开贴纸和商品卡。',
  online:'只框在线人数，纯数字也可以。',metrics:'请把指标名称、统计时段和数值一起框入。'}

function point(e:PointerEvent<HTMLDivElement>){
  const {left,top,width,height}=e.currentTarget.getBoundingClientRect()
  const percent=(n:number)=>Math.min(100,Math.max(0,Math.round(n*1000)/10))
  return {x:percent((e.clientX-left)/width),y:percent((e.clientY-top)/height)}
}

export function Regions({file,mode='own',value,onChange}:Props){
  const [open,setOpen]=useState(false)
  const [kind,setKind]=useState<Kind>('comment')
  const [draft,setDraft]=useState<Rect>()
  const [duration,setDuration]=useState(0)
  const [position,setPosition]=useState(0)
  const [ratio,setRatio]=useState(0)
  const [hint,setHint]=useState('')
  const [restoring,setRestoring]=useState(false)
  const video=useRef<HTMLVideoElement>(null)
  const origin=useRef<{x:number;y:number;id:number}|undefined>(undefined)
  const count=kinds.filter(k=>value?.[k]).length

  useEffect(()=>{
    const el=video.current
    if(!el)return
    const url=URL.createObjectURL(file)
    el.src=url
    setDuration(0);setPosition(0);setRatio(0);setHint('')
    return ()=>{
      el.removeAttribute('src')
      el.load()
      URL.revokeObjectURL(url)
    }
  },[file,mode,open])

  function draw(e:PointerEvent<HTMLDivElement>,finish=false){
    const start=origin.current
    if(!start||start.id!==e.pointerId)return
    const {x,y}=point(e)
    const rect={x:Math.min(x,start.x),y:Math.min(y,start.y),
      w:Math.round(Math.abs(x-start.x)*10)/10,h:Math.round(Math.abs(y-start.y)*10)/10}
    if(!finish){setDraft(rect);return}
    origin.current=undefined
    setDraft(undefined)
    if(rect.w<1||rect.h<1){setHint('选区太小，请拖动画出更大的框。');return}
    onChange({...value,[kind]:rect})
  }
  async function restore(){
    const el=video.current
    setRestoring(true)
    try{
      const previous=await savedRegions(file,mode)
      if(el!==video.current)return
      if(previous){onChange(previous);setHint('已恢复上次选区，重新分析时将继续识别。')}
      else setHint('这份录像在当前模式下没有未完成的手动选区。')
    }catch{setHint('无法读取上次选区，请重新框选。')}
    finally{setRestoring(false)}
  }
  return <details className="ocr-regions" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>识别区域 <span>{count?'已框选 '+count+' 处 · 仅识别框内':'自动识别全画面'}</span></summary>
    {open&&<>
      <div className="ocr-choices" role="group" aria-label="选择框选内容">
        {kinds.map(k=><button key={k} type="button" aria-pressed={kind===k}
          onClick={()=>{setKind(k);setHint('')}}>{labels[k]}{value?.[k]?' ✓':''}</button>)}
      </div>
      <p>在画面上拖动框选，再画一次可替换。{tips[kind]}<br/>手动框选后只识别框内内容，各区域请勿重叠。</p>
      <div className="ocr-picture" style={{maxWidth:ratio?ratio*46+'vh':undefined}}
        onPointerDown={e=>{
          if(!ratio||e.button!==0||!e.isPrimary||restoring)return
          e.currentTarget.setPointerCapture(e.pointerId)
          origin.current={...point(e),id:e.pointerId}
          setHint('')
        }}
        onPointerMove={e=>draw(e)} onPointerUp={e=>draw(e,true)}
        onLostPointerCapture={()=>{origin.current=undefined;setDraft(undefined)}}>
        <video key={mode} ref={video} muted playsInline preload="auto"
          onLoadedMetadata={({currentTarget:v})=>{
            setRatio(v.videoWidth/v.videoHeight)
            if(!Number.isFinite(v.duration))v.currentTime=1e9
          }}
          onDurationChange={({currentTarget:v})=>{
            if(Number.isFinite(v.duration)){
              setDuration(v.duration)
              if(v.currentTime>=v.duration)v.currentTime=0
            }
          }}
          onError={()=>setHint('预览无法加载，请检查录像格式。')}/>
        {kinds.map(k=>{
          const r=k===kind&&draft?draft:value?.[k]
          return r&&<div key={k} className="ocr-rect" data-active={kind===k}
            style={{left:r.x+'%',top:r.y+'%',width:r.w+'%',height:r.h+'%'}}><b>{labels[k]}</b></div>
        })}
      </div>
      <div className="ocr-seek">
        <time>{time(position)}</time>
        <input aria-label="选择预览时间" type="range" min={0} max={duration} step={.1} value={position}
          disabled={!duration} onChange={e=>{setPosition(+e.target.value);video.current!.currentTime=+e.target.value}}/>
        <time>{time(duration)}</time>
      </div>
      <div className="ocr-choices">
        <button type="button" disabled={!value?.[kind]||restoring} onClick={()=>{
          const next={...value}
          delete next[kind]
          onChange(Object.keys(next).length?next:undefined)
          setHint('')
        }}>清除{labels[kind]}框</button>
        <button type="button" disabled={!count||restoring} onClick={()=>{onChange(undefined);setHint('')}}>恢复全画面</button>
        <button type="button" disabled={restoring} onClick={restore}>{restoring?'正在核对录像…':'恢复上次选区'}</button>
      </div>
      <small role="status">{hint}</small>
    </>}
  </details>
}
