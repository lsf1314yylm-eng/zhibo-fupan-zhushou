import { useEffect, useMemo, useRef, useState } from 'react'
import { init, use } from 'echarts/core'
import { LineChart } from 'echarts/charts'
import { GridComponent, TooltipComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import { ChartNoAxesCombined, GitCompareArrows, PlayCircle, Quote } from 'lucide-react'
import { number, time, trusted, type Bin, type HistoryItem, type Metric, type Session } from './types'
import './compare.css'

use([LineChart,GridComponent,TooltipComponent,CanvasRenderer])

type Go = (id:string,t:number)=>void
type Scene = ReturnType<typeof scene>
const names:Record<Metric,string> = {
  online:'在线人数',comments:'评论数',net:'在线净变化',enters:'进场人数',leaves:'离场人数',orders:'支付订单',spend:'消耗（元）'
}

export function choices(data:Session,history:HistoryItem[]) {
  if(data.id==='demo') return data.report.rounds.slice(1).map((round,i)=>({
    id:String(i+1),title:'第 '+(i+2)+' 轮 · '+time(round.t)+' – '+time(round.end),detail:data.title
  }))
  return history.filter(item=>item.id!==data.id && item.id!=='demo').map(item=>({
    id:item.id,title:item.title+(item.start?' · '+item.start.replace('T',' '):''),detail:meta(item)
  }))
}

export function scene(data:Session,index?:number) {
  const round=index==null?undefined:data.report.rounds[index]
  const t=round?.t??0, end=round?.end??data.duration
  const inside=(row:{t:number})=>row.t>=t && (row.t<end || (!round && row.t===end))
  const rows=trusted(data).filter(inside)
  const quotes=new Map(rows.filter(row=>row.text?.trim()).map(row=>[row.t,row.text]))
  const stages=data.report.stages.filter(inside).map(stage=>({...stage,quote:quotes.get(stage.t)}))
  const peak=round?rows.reduce<number|null>((best,row)=>row.online==null?best:Math.max(row.online,best??row.online),null):data.report.summary.peak
  const comments=round?round.comments:rows.filter(row=>row.comment?.trim()).length || null
  const orders=round?round.orders:data.report.summary.orders
  const bins=new Map(data.report.bins.filter(inside).map(bin=>[bin.t-t,bin]))
  return {id:data.id,mode:data.mode,step:data.step,t,end,stages,peak,comments,orders,bins}
}

export function metrics(a:Scene,b:Scene):Metric[] {
  const keys:Metric[]=['online','comments','net']
  return a.mode==='own' && b.mode==='own' ? [...keys,'enters','leaves','orders','spend'] : keys
}

export function difference(a:number|null,b:number|null) {
  if(a==null || b==null) return '—'
  return (a>b?'+':'')+number(a-b)
}

export function windows(part:Scene,t:number):([number,number]|null)[] {
  return [t-60>=part.t?[t-60,t]:null,t+60<=part.end?[t,t+60]:null]
}

export function aligned(a:Scene,b:Scene,key:Metric) {
  const length=Math.ceil(Math.max(a.end-a.t,b.end-b.t)/a.step)
  return Array.from({length},(_,i)=>{
    const t=i*a.step
    return [t,a.bins.get(t)?.[key]??null,b.bins.get(t)?.[key]??null] as const
  })
}

function meta(item:HistoryItem) {
  return [item.platform,item.mode==='peer'?'同行':'自家',item.start.replace('T',' '),time(item.duration)].filter(Boolean).join(' · ')
}

export function Compare({data,history,go}:{data:Session;history:HistoryItem[];go:Go}) {
  const demo=data.id==='demo'
  const options=choices(data,history)
  const [selected,setSelected]=useState('')
  const choice=options.find(item=>item.id===selected)??options[0]
  if(!choice) return <section className="box cmp-empty">
    <GitCompareArrows/><h2>{demo?'演示场次缺少第二轮':'还需要一个对比场次'}</h2>
    <p>从左侧再导入一场直播，带上字幕和数据表，就能对照开播趋势与首次报价前后的变化。</p>
  </section>
  const first=data.report.rounds[0]
  return <div className="stack cmp">
    <section className="box cmp-pair">
      <div><b className="cmp-a">A</b><div>
        <small>{demo?'演示 · 同场轮次':'当前场次'}</small>
        <strong title={data.title}>{demo?'第 1 轮 · '+time(first.t)+' – '+time(first.end):data.title}</strong>
        <small>{demo?data.title:meta(data)}</small>
      </div></div>
      <div><b className="cmp-b">B</b><div>
        <small>{demo?'演示 · 对比轮次':'本地对比场次'}</small>
        <select aria-label={demo?'选择对比轮次':'选择对比场次'} value={choice.id} onChange={event=>setSelected(event.target.value)}>
          {options.map(item=><option key={item.id} value={item.id}>{item.title}</option>)}
        </select>
        <small>{choice.detail}</small>
      </div></div>
    </section>
    <Workspace key={data.id+':'+choice.id+':'+data.step} data={data} id={choice.id} go={go}
      publicOnly={data.mode==='peer'||history.some(item=>item.id===choice.id && item.mode==='peer')}/>
  </div>
}

function Workspace({data,id,go,publicOnly}:{data:Session;id:string;go:Go;publicOnly:boolean}) {
  const demo=data.id==='demo'
  const [other,setOther]=useState<Session|null>(null)
  const [failed,setFailed]=useState(false)
  const [retry,setRetry]=useState(0)
  useEffect(()=>{
    if(demo) return
    let active=true
    setFailed(false)
    setOther(null)
    window.review.compare(id,data.step,publicOnly)
      .then(b=>{
        if(b.id!==id || data.step!==b.step) throw new Error()
        if(active) setOther(b)
      }).catch(()=>{if(active) setFailed(true)})
    return ()=>{active=false}
  },[data.step,id,demo,retry,publicOnly])
  const a=useMemo(()=>scene(data,demo?0:undefined),[data,demo])
  const b=useMemo(()=>demo?scene(data,+id):other && scene(other),[data,demo,id,other])
  if(failed) return <section className="box cmp-empty" role="alert">无法读取对比场次，请切换场次或
    <button className="link" onClick={()=>setRetry(retry+1)}>重新加载</button></section>
  if(!b) return <div className="box empty" role="status">正在读取本地场次…</div>
  const own=a.mode==='own' && b.mode==='own'
  const stats:[string,number|null,number|null][]=[
    ['时长（秒）',a.end-a.t,b.end-b.t],['在线峰值',a.peak,b.peak],['评论数',a.comments,b.comments]
  ]
  if(own) stats.push(['支付订单',a.orders,b.orders])
  return <>
    <section className="box cmp-summary">
      <div className="section-title"><h2><GitCompareArrows/>核心差异</h2>
        <small>{!own && '含同行，仅比较公开数据 · '}差值为 A − B · 缺失显示为 —</small>
      </div>
      <div className="cmp-stats">{stats.map(([title,x,y])=><div key={title}>
        <small>{title}</small>
        <div><strong className="cmp-a">{number(x)}</strong><span>/</span><strong className="cmp-b">{number(y)}</strong></div>
        <small>差值 {difference(x,y)}</small>
      </div>)}</div>
    </section>
    <Curves a={a} b={b} go={go}/>
    <Evidence a={a} b={b} go={go}/>
  </>
}

type PairProps = {a:Scene;b:Scene;go:Go}

function Curves({a,b,go}:PairProps) {
  const [selected,setSelected]=useState<Metric>()
  const [position,setPosition]=useState(0)
  const ref=useRef<HTMLDivElement>(null)
  const available=useMemo(()=>metrics(a,b).map(key=>{
    const [left,right]=[a,b].map(part=>Array.from(part.bins.values()).some(bin=>bin[key]!=null))
    return {key,left,right}
  }).filter(item=>item.left || item.right),[a,b])
  const current=available.find(item=>item.key===selected)??available.find(item=>item.left && item.right)??available[0]
  const key=current?.key
  const points=useMemo(()=>aligned(a,b,key),[a,b,key])
  useEffect(()=>{
    if(!ref.current || !key) return
    const chart=init(ref.current)
    const axisLabel={color:'#75869a',fontSize:11,hideOverlap:true}
    chart.setOption({
      animation:false,grid:{left:50,right:24,top:15,bottom:30},
      tooltip:{trigger:'axis',confine:true,renderMode:'richText'},
      xAxis:{type:'category',data:points.map(([t])=>time(t)),boundaryGap:false,axisLabel,axisTick:{show:false},
        axisLine:{lineStyle:{color:'#e1e8ee'}}},
      yAxis:{type:'value',splitNumber:4,axisLabel,splitLine:{lineStyle:{type:'dashed',color:'#e1e8ee'}}},
      series:['A','B'].map((name,i)=>({
        name:name+' · '+names[key],type:'line',data:points.map(point=>point[i+1]),
        color:i?'#536bd2':'#087e72',lineStyle:{width:2,type:i?'dashed':'solid'},
        symbol:'circle',symbolSize:points.length>60?3:5,showAllSymbol:true,connectNulls:false
      }))
    })
    chart.getZr().on('click',event=>{
      if(!chart.containPixel('grid',[event.offsetX,event.offsetY])) return
      const i=Number(chart.convertFromPixel({xAxisIndex:0},event.offsetX))
      if(points[i]) setPosition(points[i][0])
    })
    const observer=new ResizeObserver(()=>chart.resize())
    observer.observe(ref.current)
    return ()=>{observer.disconnect();chart.dispose()}
  },[points,key])
  return <section className="box">
    <div className="section-title"><h2><ChartNoAxesCombined/>趋势对照</h2>
      <small>按{a.id==='demo'?'轮次开始':'开播'}时间对齐 · 每 {a.step} 秒 · 点击图表选择回放位置</small>
    </div>
    {key?<><div className="cmp-options">{available.map(({key:metric})=>
      <button key={metric} aria-pressed={key===metric} onClick={()=>setSelected(metric)}>{names[metric]}</button>)}
    </div>
    <div className="cmp-chart" ref={ref} role="img" aria-label={names[key]+(current.left && current.right?'双曲线':'单侧曲线')}/>
    <div className="cmp-jumps">
      <small>已过 {time(position)}</small>
      {[a,b].map((part,i)=><button key={i} className={i?'cmp-b':'cmp-a'}
        disabled={position>=part.end-part.t} onClick={()=>go(part.id,part.t+position)}>
        <PlayCircle/>{i?'B':'A'}　{position>=part.end-part.t?'已结束':time(part.t+position)+' · '+number(part.bins.get(position)?.[key])}
      </button>)}
      {(!current.left || !current.right) && <small>{current.left?'B':'A'} 缺少该指标</small>}
      {key==='net' && <small>在线净变化为区间两端在线人数之差</small>}
    </div></>:<p className="empty">没有可绘制的指标，请补传在线人数或评论数据。</p>}
  </section>
}

function Evidence({a,b,go}:PairProps) {
  const common=[...new Set(a.stages.map(stage=>stage.name))].filter(name=>b.stages.some(stage=>stage.name===name))
  const [selected,setSelected]=useState('公布价格')
  const name=common.includes(selected)?selected:common[0]
  const first=a.stages.find(stage=>stage.name===name)
  const second=b.stages.find(stage=>stage.name===name)
  const delta=first && second ? first.t-a.t-(second.t-b.t) : 0
  return <section className="box">
    <div className="section-title"><h2><Quote/>同阶段对比</h2>
      {name && <select aria-label="选择对比阶段" value={name} onChange={event=>setSelected(event.target.value)}>
        {common.map(value=><option key={value} value={value}>{value}</option>)}
      </select>}
    </div>
    {first && second?<><div className="cmp-timing">
      从{a.id==='demo'?'本轮开始':'开播'}算起，首次「{name}」{delta===0?'出现时间相同':'A 比 B '+(delta<0?'早':'晚')+number(Math.abs(delta))+' 秒'}
    </div>
    <div className="cmp-pair">{[first,second].map((stage,i)=>{
      const part=i?b:a
      return <article key={i}>
        <button className={i?'cmp-b':'cmp-a'} onClick={()=>go(part.id,stage.t)}>
          <PlayCircle/>{i?'B':'A'} · 回放 {time(stage.t)}
        </button>
        <small>已过 {time(stage.t-part.t)}</small>
        <p>{stage.quote?'“'+stage.quote+'”':'该阶段起点没有可核对的口播'}</p>
      </article>
    })}</div>
    <StageMetrics key={name} a={a} b={b} left={first.t} right={second.t}/>
    </>:<p className="empty">没有识别出共同阶段。补传带时间戳的字幕或话术表，可对比首次报价等环节。</p>}
  </section>
}

function StageMetrics({a,b,left,right}:{a:Scene;b:Scene;left:number;right:number}) {
  const [values,setValues]=useState<(Bin|null)[]|null>(null)
  const [failed,setFailed]=useState(false)
  useEffect(()=>{
    let active=true
    const publicOnly=a.mode==='peer' || b.mode==='peer'
    const read=(part:Scene,t:number)=>windows(part,t).map(span=>span && window.review.range(part.id,...span,publicOnly))
    Promise.all([...read(a,left),...read(b,right)]).then(result=>{
      if(active) setValues(result)
    }).catch(()=>{if(active) setFailed(true)})
    return ()=>{active=false}
  },[a,b,left,right])
  if(failed) return <p role="alert">无法读取阶段区间，请重新选择阶段或场次。</p>
  if(!values) return <p role="status">正在读取阶段数据…</p>
  const keys=metrics(a,b).filter(key=>values.some(bin=>bin?.[key]!=null))
  if(!keys.length) return <p className="empty">阶段前后没有完整的 60 秒数据，可点击原话时间回看。</p>
  return <>
    <table className="cmp-table">
      <thead><tr><th>阶段起点</th><th className="cmp-a">A 前 60 秒</th><th className="cmp-a">A 后 60 秒</th>
        <th className="cmp-b">B 前 60 秒</th><th className="cmp-b">B 后 60 秒</th><th>后 60 秒差值（A − B）</th></tr></thead>
      <tbody>{keys.map(key=><tr key={key}>
        <th>{key==='online'?'在线首个采样':names[key]}</th>
        {values.map((bin,i)=><td key={i}>{number(bin?.[key])}</td>)}
        <td>{difference(values[1]?.[key]??null,values[3]?.[key]??null)}</td>
      </tr>)}</tbody>
    </table>
    <small>缺少采样或区间不足 60 秒时显示 —。阶段按话术或标签识别，请结合回放核对。</small>
  </>
}
