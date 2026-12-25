import { useEffect, useState } from 'react'
import { ChevronsRight, CirclePlay, Flag, MessagesSquare, TrendingDown, X } from 'lucide-react'
import { number, quoteAt, time, trusted, type Bin, type Marker, type Metric, type Session, type Span } from './types'
import { stamp } from './replay'
import { actions, allMarkers, discussion, markWindows, type SaveMarker } from './reviewEvidence'
import './evidence.css'

type ReviewProps={data:Session;seek:(t:number,selection?:Span)=>void}
const labels:Record<Metric,string>={online:'在线首个采样',enters:'进入人数',leaves:'离开人数',net:'在线净变化',comments:'评论数',orders:'支付订单',spend:'投流消耗（元）'}

function DeltaTable({data,first,last,width,seek}:ReviewProps & {first:Bin|null;last:Bin|null;width:number}){
  const fields:Metric[]=data.mode==='peer'?['online','net','comments']:['online','enters','leaves','net','comments','orders','spend']
  function range(bin:Bin|null,label:string){
    return <th>{label}{bin?<button className="link" onClick={()=>seek(bin.t,{t:bin.t,end:bin.t+width})}>
      <CirclePlay/>{time(bin.t)} – {time(bin.t+width)}</button>:<small>无完整时段</small>}</th>
  }
  return <div className="delta-table">
    <table>
      <thead><tr><th>指标</th>{range(first,'前段')}{range(last,'后段')}<th>后段 − 前段</th></tr></thead>
      <tbody>{fields.map(key=>{
        const a=first?.[key],b=last?.[key]
        const diff=a!=null&&b!=null?Math.round((b-a)*100)/100:null
        return <tr key={key}><td>{labels[key]}</td><td>{number(a)}</td><td>{number(b)}</td>
          <td><b>{diff!=null&&diff>0?'+':''}{number(diff)}</b></td></tr>
      })}</tbody>
    </table>
    <small>— 表示缺少可核对的数据。净变化仅由两端在线人数相减得到。</small>
  </div>
}

export function DeclineCard({data,seek}:ReviewProps){
  const d=data.report.diagnosis
  if(!d) return null
  const marks=allMarkers(data).filter(m=>m.t>=d.t&&m.t<=d.end)
  return <section className="box decline-card" id="decline">
    <div className="section-title">
      <h2><TrendingDown/>后段在线为什么下降</h2>
      <button className="link" onClick={()=>seek(Math.max(0,d.t-30),{t:d.t,end:d.end})}><CirclePlay/>回看下降起点</button>
    </div>
    <div className="decline-lead">
      <div><small>后半场峰值　{time(d.t)}</small><strong>{number(d.startOnline)} 人</strong></div>
      <ChevronsRight/>
      <div><small>最后有效采样　{time(d.end)}</small><strong>{number(d.endOnline)} 人</strong></div>
      <div><small>在线净变化</small><strong>{number(d.endOnline-d.startOnline)} 人</strong></div>
      <p>这里只比较两个采样点。<br/>期间可能有回升，净减少人数不等于离开人数。</p>
    </div>
    <div className={d.width?'decline-compare':''}>
      {!!d.width && <DeltaTable data={data} first={d.before} last={d.after} width={d.width} seek={seek}/>}
      <div className="signals">{d.signals.map((signal,i)=><article key={i}>
        <b>{signal.fact}</b><p><span>可能原因</span>{signal.reason}</p>
        <p><span>{signal.role}核对</span>{signal.advice}</p>
      </article>)}
      {!!marks.length && <div className="related-marks">同期场记 {marks.slice(0,4).map((m,i)=>
        <button key={i} onClick={()=>seek(m.t)}>{time(m.t)}　{m.label}</button>)}</div>}
      </div>
    </div>
  </section>
}

export function Discussion({data,seek}:ReviewProps){
  const peaks=discussion(data.report.bins,data.step,data.duration)
  if(!peaks.length) return null
  const rows=trusted(data)
  return <section className="box lifts">
    <div className="section-title"><h2><MessagesSquare/>评论突然增多的时段</h2><small>前 5 格都有记录，评论数至少 5 条且达到前 5 格中位数的 2 倍。连续升温只取最高一格。</small></div>
    <div>{peaks.map(({t,comments,base})=>{
      const end=t+data.step
      const line=quoteAt(rows,t,end)??rows.findLast(r=>r.text&&r.t>=t-30&&r.t<t)
      const questions=new Set(rows.filter(row=>row.comment&&row.t>=t&&(row.t<end||row.t===end&&end===data.duration)).map(row=>row.comment))
      return <button key={t} onClick={()=>seek(Math.max(0,t-30),{t,end})}>
        <strong><CirclePlay/>{time(t)} <b>{number(comments/base)} 倍</b></strong>
        <small>每 {data.step} 秒　基准 {base} 条 → 本段 {comments} 条</small>
        <p>{line?(line.t<t?'片段前 ':'')+time(line.t)+'　“'+line.text+'”':'暂无可核对的前后话术'}</p>
        <p>评论　{Array.from(questions).slice(0,2).join(' / ')||'未采集'}</p>
      </button>
    })}</div>
  </section>
}

export function AddMarker({data,getTime,save}: {data:Session;getTime:()=>number;save:SaveMarker}){
  const [draft,setDraft]=useState<Marker>()
  const [message,setMessage]=useState('')
  const roles=data.mode==='peer'?['主播']:Object.keys(actions)
  async function submit(){
    if(!draft) return
    try{
      await save({...draft,detail:draft.detail.trim()})
      setMessage('已补记 '+stamp(draft.t)+' · '+draft.label)
      setDraft(undefined)
    }catch{setMessage('保存失败，请重试')}
  }
  return <div className="marker-edit">
    {draft?<><time>{stamp(draft.t)}</time>
      <select aria-label="场记岗位" value={draft.role} onChange={event=>{
        const role=event.target.value
        setDraft({...draft,role,label:actions[role][0]})
      }}>{roles.map(role=><option key={role}>{role}</option>)}</select>
      <select aria-label="场记动作" value={draft.label} onChange={e=>setDraft({...draft,label:e.target.value})}>
        {actions[draft.role].map(action=><option key={action}>{action}</option>)}</select>
      <input aria-label="场记备注" placeholder="选填备注，仅本机可见" value={draft.detail} maxLength={100}
        onChange={e=>setDraft({...draft,detail:e.target.value})}/>
      <button className="primary" onClick={submit}>保存场记</button>
      <button aria-label="取消补记" onClick={()=>{setDraft(undefined);setMessage('')}}><X/></button>
    </>:<><button className="link" onClick={()=>{
        setMessage('')
        setDraft({t:Math.floor(Math.min(getTime(),data.duration)*1000)/1000,role:'主播',label:'讲案例',detail:''})
      }}><Flag/>补记场记</button>
      <small>按当前播放时间标记动作，可在「直播场记」查看前后数据。</small></>}
    {message&&<small role="status">{message}</small>}
  </div>
}

type Event=ReturnType<typeof allMarkers>[number]
type MarkProps=ReviewProps & {remove:(index:number)=>Promise<void>;changeStep:(s:number)=>void}

function MarkerAnalysis({data,mark,seek,remove,width}:MarkProps & {mark:Event;width:number}){
  const [pair,setPair]=useState<(Bin|null)[]>()
  const [confirm,setConfirm]=useState(false)
  const [error,setError]=useState('')
  const {t}=mark
  const [before,after]=markWindows(t,width,data.duration,data.step)
  useEffect(()=>{
    let active=true
    const spans=markWindows(t,width,data.duration,data.step)
    Promise.all(spans.map(s=>s&&window.review.range(data.id,s.t,s.end))).then(value=>{
      if(active) setPair(value)
    }).catch(()=>{if(active)setError('无法读取区间，请重新选择时段。')})
    return ()=>{active=false}
  },[data.id,t,width,data.step,data.duration])
  const rows=trusted(data)
  const quote=quoteAt(rows,t,t+30)??rows.findLast(row=>row.text && row.t>=t-30 && row.t<t)
  const comments=rows.filter(row=>row.comment && row.t>=t&&row.t<t+60)
  return <section className="box mark-detail">
    <div className="section-title">
      <h2><Flag/>{mark.role} · {mark.label}<time>{stamp(t)}</time></h2>
      <button className="link" onClick={()=>seek(Math.max(t-30,0),{t:Math.max(0,t-30),end:Math.min(data.duration,t+60)})}>
        <CirclePlay/>提前 30 秒回看</button>
    </div>
    {mark.detail && <p className="mark-memo">{mark.detail}</p>}
    <small>{mark.manual?'回放补记':data.id==='demo'?'合成场记':'直播时记录'} · 岗位由记录人选择，场记与数据同时出现不能证明因果。</small>
    {error&&<p role="alert">{error}</p>}
    {pair?<DeltaTable data={data} first={pair[0]} last={pair[1]} width={width} seek={seek}/>:!error&&<p>正在计算前后时段…</p>}
    <div className="mark-caption">
      {t%data.step!==0&&<p>场记落在统计格内，已排除这一格，前后各取完整时段。</p>}
      {(!before||!after)&&<p>一侧时长不足 {width/60} 分钟，无法作等长比较。</p>}
      <b>附近话术</b>
      {quote?<button onClick={()=>seek(quote.t)}><time>{stamp(quote.t)}</time>“{quote.text}”</button>:<small>前后 30 秒缺少话术</small>}
      <b>随后 60 秒内的评论</b>
      {!comments.length?<small>没有可核对的评论</small>:comments.slice(0,3).map((item,i)=>
        <button key={i} onClick={()=>seek(item.t)}><time>{stamp(item.t)}</time>{item.comment}</button>)}
    </div>
    {mark.manual&&<div className="mark-remove">
      {confirm?<><button onClick={()=>remove(mark.index).catch(()=>setError('移除失败，请重试。'))}>确认移除</button>
      <button onClick={()=>setConfirm(false)}>取消</button></>:<button onClick={()=>setConfirm(true)}>移除补记</button>}
    </div>}
  </section>
}

export function MarkerPage(props:MarkProps){
  const {data,changeStep,seek}=props
  const [role,setRole]=useState('')
  const [chosen,setChosen]=useState('')
  const [width,setWidth]=useState(60)
  const events=allMarkers(data)
  const available=events.filter(m=>m.t<=data.duration)
  const list=available.filter(m=>role===''||m.role===role)
  const id=(m:Event)=>[m.t,m.role,m.label,m.manual,m.index].join('-')
  const current=list.find(m=>id(m)===chosen)??list[0]
  return <div className="stack mark-page">
    <section className="box mark-top">
      <div><h2><Flag/>直播场记<small>{available.length} 条</small></h2><small>核对现场动作与同期数据，场记不执行实际操作。</small></div>
      <div>前后各<div className="toggle">{[60,180,300].map(s=>
        <button key={s} aria-pressed={s===width} onClick={()=>setWidth(s)}>{s/60} 分钟</button>)}</div></div>
      <div>统计粒度<select aria-label="场记统计粒度" value={data.step} onChange={event=>changeStep(+event.target.value)}>
        <option value={30}>30 秒</option><option value={60}>1 分钟</option></select></div>
    </section>
    {events.length>available.length&&<small>有 {events.length-available.length} 条场记超出当前时长，已从分析中排除。</small>}
    {!available.length?<section className="box empty">本场还没有场记。可在实时采集时记录，也可从回放补记。
      <button className="link" onClick={()=>seek(0)}>去同步回放</button></section>:
    <div className="mark-grid">
      <section className="box mark-index">
        <div className="filters">{['',...new Set(available.map(m=>m.role))].map(name=>
          <button key={name} aria-pressed={name===role} onClick={()=>setRole(name)}>{name||'全部'}</button>)}</div>
        <div>{list.map(m=><button key={id(m)} aria-pressed={m===current} onClick={()=>setChosen(id(m))}>
          <span><time>{stamp(m.t)}</time><small>{m.manual?'补记':data.id==='demo'?'演示':'现场'}</small></span>
          <strong><i className={'role-'+m.role}/>{m.role} · {m.label}</strong>
          {m.detail&&<span>{m.detail}</span>}
        </button>)}
        {!list.length&&<p className="empty">该岗位暂无场记</p>}</div>
      </section>
      {current&&<MarkerAnalysis key={id(current)+':'+width+':'+data.step} {...props} mark={current} width={width}/>}
    </div>}
  </div>
}
