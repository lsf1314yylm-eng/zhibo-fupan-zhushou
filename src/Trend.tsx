import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { init, use, graphic } from 'echarts/core'
import { LineChart } from 'echarts/charts'
import { GridComponent, TooltipComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import { ChartNoAxesCombined, ChevronLeft, ChevronRight, ZoomIn } from 'lucide-react'
import { time, rankNames, rankValue, type Metric, type Session, type Span } from './types'
import './trend.css'
import {StageLinks} from './StageLinks'
import { allMarkers } from './reviewEvidence'

use([LineChart,GridComponent,TooltipComponent,CanvasRenderer])

const lines:Record<Metric,[string,string]> = {
  online:['在线人数','#008675'],enters:['进入','#225ddd'],leaves:['离开','#de4b30'],
  comments:['弹幕','#9037cd'],orders:['支付订单','#c88709'],spend:['投流消耗','#bb3079'],net:['在线净变化','#40536e']
}

const units:Record<Metric,string>={online:'人',enters:'人次',leaves:'人次',net:'人',comments:'条',orders:'单',spend:'元'}
const phaseColors:Record<string,string> = {
  开场破冰:'blue',痛点挖掘:'plum',建立信任:'blue',干货输出:'jade',学员案例:'jade',课程介绍:'blue',
  价值塑造:'plum',公布价格:'amber',异议处理:'coral',促单成交:'amber',答疑互动:'plum'
}

type TrendProps = {
  data:Session;position?:number;seek:(value:number)=>void;changeStep:(value:number)=>void
  selection?:Span;onSelect?:(span:Span)=>void;initialLines?:Metric[]
  onEvent?:(key:string,t:number)=>void
}

export function Trend({data,position,seek,changeStep,selection,onSelect,initialLines,onEvent}:TrendProps) {
  const container = useRef<HTMLDivElement>(null)
  const origin = useRef<number|undefined>(undefined)
  const [drag,setDrag]=useState<Span>()
  const [zoom,setZoom]=useState<Span>()
  const start=zoom?.t??0
  const end=zoom?.end??data.duration
  const width=Math.max(end-start,0.001)
  const percent=(value:number)=>100*Math.min(1,Math.max(0,(value-start)/width))
  const bounds=(span:Span)=>({left:percent(span.t)+'%',width:percent(span.end)-percent(span.t)+'%'})
  const intersects=(span:Span)=>span.t<end && span.end>start
  const stages=data.report.stages.filter(intersects)
  const groups:{x:number;events:ReturnType<typeof allMarkers>}[]=[]
  for(const item of allMarkers(data)){
    if(item.t<start || item.t>end) continue
    const x=Math.min(94,Math.max(6,percent(item.t)))
    const last=groups.at(-1)
    if(last && x-last.x<13) last.events.push(item)
    else groups.push({x,events:[item]})
  }
  const markers=['enters','leaves','orders','comments','net'].flatMap(key=>{
    const peak=data.report.ranks[key]?.[0]
    return peak && peak.t>=start && peak.t<end ? [{...peak,key}] : []
  })
  const lanes:number[]=[]
  const flags=markers.sort((first,second)=>first.t-second.t).map(marker=>{
    const location=Math.min(96,Math.max(4,percent(marker.t)))
    const availableRow=lanes.findIndex(left=>location-left>=9)
    const row=availableRow===-1?lanes.length:availableRow
    lanes[row]=location
    return {...marker,row,location}
  })
  const bins = data.report.bins
  const available = (Object.keys(lines) as Metric[]).filter(key=>bins.some(bin=>bin[key]!=null))
  const [selected,setSelected] = useState<Metric[]>(initialLines??available.slice(0,3))
  const show = selected.filter(key=>available.includes(key))
  const visible = show.length?show:available.slice(0,1)
  const right=visible.includes('online') && visible.length>1
  const side=right?52:30
  const unitLabel=(keys:Metric[])=>keys.map(k=>lines[k][0]+'（'+units[k]+'）').join('、')
  function jumpStage(stage:{t:number;end:number}){
    if(position!=null||!onSelect)seek(stage.t)
    onSelect?.(stage)
  }
  const chosen=drag??selection
  function point(event:PointerEvent<HTMLDivElement>){
    const rect=event.currentTarget.getBoundingClientRect()
    const fraction=Math.max(0,Math.min(1,(event.clientX-rect.left-52)/(rect.width-side-52)))
    return start+fraction*width
  }
  function select(event:PointerEvent<HTMLDivElement>,finish:boolean){
    if(origin.current==null) return
    const from=origin.current
    const to=point(event)
    const split=Math.abs(from-to)*(event.currentTarget.clientWidth-side-52)/width>=2.5
    const span={t:Math.floor(Math.min(from,to)/data.step)*data.step,
      end:Math.min(data.duration,Math.ceil(Math.max(from,to)/data.step)*data.step)}
    if(!finish) return setDrag(split?span:undefined)
    origin.current=undefined
    setDrag(undefined)
    if(split && onSelect) onSelect(span)
    else seek(Math.floor(to/data.step)*data.step)
  }
  function focus(center:number,size:number){
    const range=Math.min(size,data.duration)
    const left=Math.max(0,Math.min(data.duration-range,Math.round((center-range/2)/data.step)*data.step))
    setZoom({t:left,end:left+range})
  }
  useEffect(()=>{
    if (!container.current || !visible.length) return
    const chart = init(container.current)
    const margin = {left:52,right:side,top:12,bottom:32}
    const axis = {type:'value',splitNumber:4,axisLabel:{color:'#8895a5',fontSize:11},
      splitLine:{lineStyle:{type:'dashed',color:'#e5ebef'}}}
    chart.setOption({
      animation:false, grid:margin, tooltip:{trigger:'axis',confine:true,axisPointer:{label:{formatter:({value}:{value:number})=>time(value)}}},
      xAxis:{type:'value',min:start,max:end,interval:width/6,splitLine:{show:false},
        axisTick:{show:false}, axisLine:{lineStyle:{color:'#e5ebef'}},
        axisLabel:{formatter:time,color:'#74869b',fontSize:11,hideOverlap:true,showMaxLabel:true,margin:14}},
      yAxis:right?[axis,{...axis,splitLine:{show:false}}]:[axis],
      series:visible.map(key=>({
        name:unitLabel([key]),type:'line',yAxisIndex:right && key!=='online'?1:0,
        data:bins.map(bin=>[bin.t,bin[key]]),color:lines[key][1],showSymbol:width/data.step<35 || !bins.some((bin,index)=>index && bin[key]!=null && bins[index-1][key]!=null),
        symbol:'circle',symbolSize:4,connectNulls:false,lineStyle:{width:key==='online'?2.7:2.1,color:lines[key][1]},itemStyle:{color:lines[key][1]},emphasis:{focus:'series'},
        areaStyle:key==='online'?{color:new graphic.LinearGradient(0,0,0,1,[{offset:0,color:'#10a39542'},{offset:1,color:'#10a39504'}])}:undefined
      }))
    })
    const observer=new ResizeObserver(()=>chart.resize())
    observer.observe(container.current)
    return ()=>{observer.disconnect();chart.dispose()}
  },[bins,visible.join(','),start,end])
  return <section className="box trend">
    <div className="section-title"><h2><ChartNoAxesCombined/>全场趋势</h2>
      <div className="scope-tools">
        {zoom?<><button title="上一时段" disabled={!start} onClick={()=>focus(start,width)}><ChevronLeft/></button>
          <button onClick={()=>setZoom(undefined)}>查看全场</button>
          <button title="下一时段" disabled={end>=data.duration} onClick={()=>focus(end,width)}><ChevronRight/></button></>:
          data.duration>120 && <button onClick={()=>focus(position??selection?.t??data.duration/2,Math.min(900,data.duration/2))}><ZoomIn/>放大时段</button>}
      </div>
      <div className="toggle">{[30,60].map(step=><button key={step} aria-pressed={data.step===step} onClick={()=>changeStep(step)}>{step===30?'30 秒':'1 分钟'}</button>)}</div>
    </div>
    <div className="legend">{available.map(key=><button key={key} aria-pressed={visible.includes(key)}
      disabled={visible.length===1 && visible.includes(key)}
      onClick={()=>setSelected(visible.includes(key)?visible.filter(value=>value!==key):[...visible,key])}>
      <i style={{background:lines[key][1]}}/>{lines[key][0]}{key==='spend'?' (元)':''}</button>)}
    </div>
    {!!available.length&&<div className="axis-units"><span>{right?'左轴 · 在线人数（人）':'纵轴 · '+unitLabel(visible)}</span>
      {right&&<span>右轴 · {unitLabel(visible.filter(k=>k!=='online'))}</span>}</div>}
    {available.length ? <div className="chart-wrap"><div className="chart" ref={container}
      onPointerDown={event=>{if(event.button===0){origin.current=point(event);event.currentTarget.setPointerCapture(event.pointerId)}}}
      onPointerMove={event=>select(event,false)} onPointerUp={event=>select(event,true)}
      onPointerCancel={()=>{origin.current=undefined;setDrag(undefined)}}/>
      <div className="cursor-layer" style={{right:side}}>
        {chosen && intersects(chosen) && <div className="selected-range" style={bounds(chosen)}/>}
        {position!=null && position>=start && position<=end && <i style={{left:percent(position)+'%'}}/>}
      </div>
    </div>:<p className="empty">当前粒度没有可绘制的指标。可尝试切换到 1 分钟或补传后台数据。</p>}
    {!!available.length&&<div className="axis-x">横轴 · 开播后时间（时:分:秒）　{time(start)} – {time(end)}</div>}
    <div className="rail-set" style={{marginRight:side}}>
      {!!stages.length && <div className="stage-rail"><small>环节</small>
        {stages.map(stage=><button key={stage.t} style={bounds(stage)} className={phaseColors[stage.name]||'blue'}
          aria-label={stage.name+' '+time(stage.t)} title={time(stage.t)+' · '+stage.name} onClick={()=>jumpStage(stage)}>
          <span>{stage.name}</span><span>{stage.name.slice(0,2)}</span><span>{stage.name==='公布价格'?'价':stage.name[0]}</span>
        </button>)}
      </div>}
      {!!groups.length && <div className="mark-track"><small>场记</small>{groups.map(({x,events})=>
        <button key={x} style={{left:x+'%'}} title={events.map(m=>time(m.t)+' · '+m.role+' · '+m.label).join('\n')}
          onClick={()=>seek(events[0].t)}>{events[0].label}{events.length>1?' +'+(events.length-1):''}</button>)}</div>}
      {!!flags.length && <div className="signal-rail" style={{height:lanes.length*20}}><small>峰值</small>{flags.map(marker=>
        <button key={marker.key} style={{left:marker.location+'%',background:lines[marker.key as Metric][1],
          top:marker.row*20}}
          title={rankNames[marker.key]+' · '+time(marker.t)+' · '+rankValue(marker.key,marker.value)}
          onClick={()=>onEvent?onEvent(marker.key,marker.t):seek(marker.t)}>{marker.key==='net'?'净变':rankNames[marker.key].slice(0,2)}</button>)}</div>}
    </div>
    <StageLinks stages={stages} position={position} video={!!data.video} jump={jumpStage}/>
    <div className="trend-foot"><small>每 {data.step} 秒统计　{chosen && time(chosen.t)+' – '+time(chosen.end)}</small>
      <small>点击定位{onSelect?' · 拖选区间':''}</small></div>
  </section>
}
