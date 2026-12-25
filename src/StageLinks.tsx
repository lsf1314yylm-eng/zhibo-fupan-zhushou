import {useRef} from 'react'
import {ChevronLeft,ChevronRight} from 'lucide-react'
import {time,type Stage} from './types'

const hues:Record<string,string>={
  开场破冰:'#2264bb',痛点挖掘:'#883bb4',建立信任:'#175a74',干货输出:'#007e67',
  学员案例:'#416720',课程介绍:'#6846ca',价值塑造:'#a24d14',公布价格:'#bb3a29',
  异议处理:'#9f3574',促单成交:'#a76800',答疑互动:'#007589'
}
export function StageLinks({stages,position,jump,video}:{stages:Stage[];position?:number;jump:(stage:Stage)=>void;video:boolean}){
  const strip=useRef<HTMLDivElement>(null)
  if(!stages.length)return null
  const move=(direction:number)=>strip.current?.scrollBy({left:direction*strip.current.clientWidth*.85,behavior:'smooth'})
  return <div className="phase-links">
    <div className="phase-head"><b>直播环节</b><small>{video?'点击回看原片':'点击查看时间轴 · 未附原片'}</small>
      <button aria-label="向前浏览环节" onClick={()=>move(-1)}><ChevronLeft/></button>
      <button aria-label="向后浏览环节" onClick={()=>move(1)}><ChevronRight/></button>
    </div>
    <div className="phase-strip" ref={strip}>{stages.map(s=><button key={s.t} onClick={()=>jump(s)}
      aria-current={position!=null&&position>=s.t&&position<s.end?'time':undefined}
      style={{backgroundColor:hues[s.name]||'#455b77'}}>
      <b>{s.name}</b><time>{time(s.t)} – {time(s.end)}</time>
    </button>)}</div>
  </div>
}
