import {time,number,trusted,type Session} from './types'
import './executive.css'

function decision(data:Session){
  const r=data.report,d=r.diagnosis,p=r.ranks.orders?.[0],f=r.findings[0]
  const count=trusted(data).filter(x=>x.text).length
  if(d?.signals.length&&d.startOnline>d.endOnline){
    const s=d.signals[0]
    return {t:d.t,head:'后段在线下降 '+number(d.startOnline-d.endOnline)+' 人',detail:s.fact,why:s.reason,next:s.role+'跟进，'+s.advice}
  }
  if(data.mode==='own'&&p&&p.value>0)
    return {t:p.t,head:p.stage+'附近出现集中支付',detail:p.fact,why:p.reason,next:'运营跟进，'+p.advice}
  if(f)return {t:f.t,head:d?'核对后段流量变化':'本场优先核对',detail:f.fact,why:f.reason,next:f.role+'跟进，'+f.advice}
  const insight=data.insights[0]
  return {t:insight?.t??r.stages[0]?.t??0,head:count?'先复盘内容，再核对经营结果':'当前证据不足，需要补充资料',
    detail:count?'取得 '+number(count)+' 条话术，识别 '+r.stages.length+' 段销售环节。':'没有可用于判断变化的连续记录。',
    why:insight?.reason??'未提供的经营数据不能从录像或在线人数反推。',
    next:insight?.advice??(data.mode==='peer'?'补充有权分析的公开评论或带时间字幕。':'运营核对原片音轨并补入带时间的口播、流量和支付表。')}
}

export function Executive({data,seek}:{data:Session;seek?:(t:number)=>void}){
  const r=data.report,s=r.summary,own=data.mode==='own'
  const a=decision(data)
  const values=own?[
    s.orders!=null?'支付 '+number(s.orders)+' 单':'',
    s.revenue!=null?'实付 ¥'+number(s.revenue):'',
    s.spend!=null?'投流 ¥'+number(s.spend):'',
    s.roi!=null?'支付 / 消耗 '+number(s.roi):''
  ].filter(Boolean):[]
  const highlights=values.length?values.join('　'):s.peak!=null?'峰值在线 '+number(s.peak)+' 人':'内容复盘'
  return <section className="executive">
    <div className="exec-line"><b>{own?'经营摘要':'公开内容摘要'}</b><span>{highlights}</span></div>
    <div className="exec-body"><div>
      <strong>{a.head}</strong><p>{a.detail}</p><p className="exec-reason">{a.why}</p>
      <div className="exec-next"><b>下一场</b>{a.next}</div>
    </div>
    {seek?<button onClick={()=>seek(Math.max(0,a.t-30))}>{time(a.t)}　核对原片 ↗</button>:<span>核对时点 {time(a.t)}</span>}</div>
    {data.cloud&&<div className="exec-cloud"><b>{data.cloud.model}　待验证判断　{time(data.cloud.t)}</b>
      <p>{data.cloud.hypothesis}</p><p>下场调整　{data.cloud.next}　核对指标　{data.cloud.measure}</p></div>}
  </section>
}

const tracks=[
  ['online','在线人数','#008675'],['enters','进入人次','#225ddd'],['leaves','离开人次','#de4b30'],
  ['orders','支付订单','#c88709'],['spend','投流消耗','#bb3079'],['comments','观众评论','#9037cd']
] as const

export function Pulse({data,seek}:{data:Session;seek?:(t:number)=>void}){
  const rows=data.report.bins
  const items=tracks.flatMap(([key,label,color])=>{
    if(data.mode==='peer'&&key!=='online'&&key!=='comments')return []
    const points=rows.map(b=>b[key]),valid=points.filter((v):v is number=>v!=null)
    if(!valid.length)return []
    const max=Math.max(...valid),idx=points.indexOf(max),k=Math.max(1,Math.ceil(points.length/132))
    const bars=[]
    for(let i=0;i<points.length;i+=k){
      const group=points.slice(i,i+k).filter((v):v is number=>v!=null)
      if(!group.length)continue
      const h=max?Math.max(.9,Math.max(...group)*38/max):.9
      bars.push(<rect key={i} x={i*360/points.length} y={40-h} width={Math.max(.8,Math.min(k,points.length-i)*360/points.length*.85)} height={h} rx=".8" opacity={idx>=i&&idx<i+k?1:.64}/>)
    }
    return [{label,key,color,bars,t:rows[idx].t,max}]
  })
  const text=trusted(data).filter(r=>r.text)
  if(!items.length&&!text.length)return null
  if(!items.length){
    const counts=new Map<string,number>()
    for(const stage of data.report.stages)counts.set(stage.name,(counts.get(stage.name)??0)+stage.end-stage.t)
    const durations=Array.from(counts).sort((a,b)=>b[1]-a[1]).slice(0,5)
    if(!durations.length)return <div className="exec-pulse">已取得 {text.length} 条口播。未识别出可比较的环节，无经营曲线。</div>
    return <section className="exec-pulse"><strong>讲解时长分布</strong>
      <small>　已识别环节，按累计时长排序</small>
      {durations.map(([stage,n])=><div key={stage} className="stage-length"><span>{stage}</span>
      <div><div style={{width:n/durations[0][1]*100+'%'}}/></div><b>{time(n)}</b></div>)}</section>
  }
  return <section className="exec-pulse">
    <div className="exec-line"><strong>全场走势</strong><small>横轴为开播后时间，纵轴为对应指标。每 {data.step} 秒一段，长场次按组展示峰值，空白表示缺数据。</small></div>
    <div className="exec-charts">
      {items.map(({key,label,bars,t,max,color})=>{
        const body=<><div className="exec-line"><b>{label}（{{online:'人',enters:'人次',leaves:'人次',orders:'单',spend:'元',comments:'条'}[key]}）</b><span style={{color}}>峰值 {key==='spend'?'¥':''}{number(max)}　{time(t)}</span></div>
          <svg viewBox="0 0 360 42" width="100%" height="44" preserveAspectRatio="none" fill={color} role="img" aria-label={label+'趋势'}>
            <path stroke="#dbe4ea" d="M0 40H360 M0 20H360" strokeDasharray="3 3"/>{bars}</svg>
          <div className="exec-line"><small>00:00:00</small><small>{time(data.duration)}</small></div></>
        return seek?<button key={key} title="跳至峰值前 30 秒" onClick={()=>seek(Math.max(0,t-30))}>{body}</button>:<div key={key}>{body}</div>
      })}
    </div></section>
}
