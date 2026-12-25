import {useEffect,useMemo,useState} from 'react'
import {Activity, ChartNoAxesCombined, CirclePlay, ClipboardList, MessagesSquare, ScanSearch, UsersRound, UserRoundMinus, ShoppingBag, Radio} from 'lucide-react'
import {number,time,type Session,type Span,type Bin} from './types'
import {answer,context,diagnose,events,lengthLabel,names,value,type Event,type Measure} from './decisions'
import {Assign,type Tracking} from './Plans'
import './owner.css'

type Seek=(t:number,span?:Span)=>void
const icons={enters:UsersRound,leaves:UserRoundMinus,orders:ShoppingBag,rate:Activity,comments:MessagesSquare,net:ChartNoAxesCombined}
function Ask({data,seek}:{data:Session;seek:Seek}){
  const [open,toggle]=useState(false),[query,type]=useState(''),[asked,ask]=useState('')
  const reply=asked?answer(data,asked):undefined
  return <div className="owner-ask">
    <button aria-expanded={open} className="link" onClick={()=>toggle(!open)}><MessagesSquare/>{open?'收起提问':'问本场'}</button>
    {!open&&<button className="owner-prompt" onClick={()=>{type('哪些话术值得保留？');ask('哪些话术值得保留？');toggle(true)}}>哪些话术值得保留？</button>}
    {!open&&!!data.report.issues.length&&<button className="owner-prompt" onClick={()=>{type('观众最关心什么？');ask('观众最关心什么？');toggle(true)}}>观众最关心什么？</button>}
    {open&&<section>
      <div>{['为什么后段在线下降？','哪些话术值得保留？','观众最关心什么？','下一场怎么改？'].map(s=>
        <button key={s} onClick={()=>{type(s);ask(s)}}>{s}</button>)}</div>
      <form onSubmit={e=>{e.preventDefault();ask(query.trim())}}>
        <input aria-label="本场问题" placeholder="问本场的进场、流失、支付或话术" value={query} maxLength={120} onChange={e=>type(e.target.value)}/>
        <button className="primary" disabled={!query.trim()}>查看回答</button>
      </form>
      {reply&&<div className="owner-reply" role="status">{reply.text}
        {reply.span&&reply.span.end>reply.span.t&&<button className="link" onClick={()=>seek(reply.span!.t,reply.span)}>
          <CirclePlay/>{time(reply.span.t)} 核对现场</button>}</div>}
      <small>按问题关键词检索本场已有诊断和证据。</small>
    </section>}
  </div>
}

export function Owner({data,seek,save,showBook}:Tracking & {seek:Seek}){
  const item=diagnose(data),d=data.report.diagnosis?.t===item.t&&data.report.diagnosis.end===item.end?data.report.diagnosis:null
  const list=events(data),main=list.slice(0,3)
  const plans=data.mode==='own'?data.book.plans??[]:[]
  const pairs=data.mode==='own'&&d?.before&&d.after?[d.before,d.after]:null
  const metrics=(['enters','leaves','orders','spend'] as const).filter(k=>pairs&&pairs.every(p=>p[k]!=null))
  const field={enters:'进场人次',leaves:'离场人次',orders:'支付单数',spend:'投流消耗'}
  const risk=list.find(e=>e.kind==='rate')
  return <>
    <section className="box owner-summary">
      <div className="owner-lead">
        <div>
          <div className="owner-kicker"><ScanSearch/>{data.mode==='own'?'经营诊断':'公开内容观察'}<span>原因待核实</span></div>
          <h2>{item.head}</h2>
          <p>{item.fact}</p><p>{item.why}</p>
          <div className="owner-links">
            {d&&<button className="link" onClick={()=>document.querySelector('#decline')?.scrollIntoView({block:'start'})}><ChartNoAxesCombined/>查看完整对照</button>}
            {item.end>item.t&&<button className="link" onClick={()=>seek(item.t,{t:item.t,end:d?Math.min(item.t+180,item.end):item.end})}><CirclePlay/>{time(item.t)} {d?'回看变化起点':'回看现场'}</button>}
          </div>
        </div>
        {pairs&&d&&!!metrics.length&&<div className="owner-metrics">
          <div><b>各 {lengthLabel(d.width)}</b><span>变化前</span><span>变化后</span><span>差值</span></div>
          {metrics.map(k=>{
            const a=pairs[0][k]!,b=pairs[1][k]!,diff=b-a
            return <div key={k}><span>{field[k]}</span><span>{number(a)}</span><b>{number(b)}</b>
              <b className={diff>0?'positive':diff<0?'negative':''}>{diff>0?'+':''}{number(diff)}</b></div>
          })}
          <small>后段在线　{time(d.t)} 的 {number(d.startOnline)} 人降至 {number(d.endOnline)} 人</small>
        </div>}
      </div>
      <div className="owner-action">
        <ClipboardList/><div><b>{item.role}先跟进</b><span>{item.action}</span></div>
        <Assign data={data} item={item} save={save} showBook={showBook}/>
      </div>
      <div className="owner-foot">
        <Ask data={data} seek={seek}/>
        {!!plans.length&&<button className="link" onClick={showBook}>改进任务　{plans.filter(p=>!p.work).length} 待执行　{plans.filter(p=>p.work&&!p.verdict).length} 待验证　{plans.filter(p=>p.verdict).length} 已验证</button>}
      </div>
    </section>
    {!!main.length&&<section className="owner-events">
      <div className="section-title"><h2><Radio/>优先回看</h2>
        {risk&&!main.includes(risk)&&<button className="link" onClick={()=>seek(risk.t,risk)}>看相对流失 · {time(risk.t)}　{risk.value} / {lengthLabel(risk.end-risk.t)}</button>}</div>
      <div className="owner-cards">{main.map(e=>{
        const Icon=icons[e.kind]
        const c=context(data,e)
        const line=c.quotes[0]??c.prior.at(-1)
        return <button key={e.kind} className="box" data-event={e.kind} onClick={()=>seek(e.t,e)}>
          <span><Icon/>{e.head}<b>{e.value}</b></span>
          <span><time>{time(e.t)}</time> · {lengthLabel(e.end-e.t)}　{e.stage||'环节待核'}<CirclePlay/></span>
          <span>{line?(line.t<e.t?'片段前　':'')+'“'+line.text+'”':e.why}</span>
        </button>})}</div>
    </section>}
  </>
}

export function SwitchEvents({list,active,pick}:{list:Event[];active?:Event;pick:(e:Event)=>void}){
  if(!list.length)return null
  return <div className="switch-event"><b>现场回看</b>
    {list.map(e=><button key={e.kind} data-event={e.kind} aria-pressed={active?.kind===e.kind} onClick={()=>pick(e)}>
      {e.head} <time>{time(e.t)}</time></button>)}
  </div>
}

function Windows({data,item}:{data:Session;item:Event}){
  const [near,setNear]=useState<(Bin|null)[]>()
  const [err,setErr]=useState(false)
  const width=item.end-item.t
  useEffect(()=>{
    let live=true
    const read=async()=>{
      const result=[]
      for(const t of [item.t-width,item.end]){
        if(!live)return
        result.push(t<0||t+width>data.duration?null:await window.review.range(data.id,t,t+width))
      }
      if(live)setNear(result)
    }
    void read().catch(()=>{if(live)setErr(true)})
    return ()=>{live=false}
  },[item.t,width,data.id,data.duration])
  const keys:Measure[]=data.mode==='peer'?['net','comments']:['enters','leaves','rate','orders','comments']
  const bins=[near?.[0],item.metrics,near?.[1]]
  return <div>
    <b>等长对照 · 每段 {lengthLabel(width)}</b>
    <div className="window-values">
      <div><span>指标</span><span>前段</span><span>事件内</span><span>后段</span></div>
      {keys.map(k=><div key={k}><span>{names[k]}</span>{bins.map((m,i)=><span key={i}>{value(k,m?.[k])}</span>)}</div>)}
      {data.mode==='own'&&<div><span>消耗（元）</span>{bins.map((m,i)=><span key={i}>{number(m?.spend)}</span>)}</div>}
    </div>
    <small>{err?'相邻窗口读取失败。':near?'— 表示缺失或窗口不完整。':'正在读取相邻记录…'}{data.mode==='own'&&'流失强度按离开除以段首在线与进入之和计算。'}</small>
  </div>
}

export function EventContext({item,data,seek,save,showBook}:Tracking & {item:Event;seek:(t:number)=>void}){
  const {prior,quotes,marks,comments,recent}=useMemo(()=>context(data,item),[data,item])
  const proof=comments.filter(r=>/贵|价格|报名|链接|分期|学不会|多少钱|没时间|回放|退款/.test(r.comment!))
  const lines=Array.from(new Set([...proof,...comments])).slice(0,3).sort((a,b)=>a.t-b.t)
  return <section className="box event-context">
    <div className="section-title"><h2><ScanSearch/>{item.head} · {item.stage||'环节待核'} <time>{time(item.t)} – {time(item.end)}</time></h2>
      <div className="owner-links">{[30,60,180].map(n=><button key={n} className="link" disabled={item.t<=0} onClick={()=>seek(Math.max(0,item.t-n))}>提前 {n===30?'30 秒':n/60+' 分钟'}</button>)}
        <button className="link" onClick={()=>seek(item.t)}>回到事件</button></div></div>
    <div className="context-grid">
      <Windows key={item.kind+item.t} item={item} data={data}/>
      <div><b>此前 3 分钟与现场原话</b>
        {!!recent.length&&<small>{recent.map(s=>s.name).join(' / ')}</small>}
        {[...prior.slice(-1),...quotes.slice(0,2)].map((r,i)=>
          <button className="context-line" key={i} onClick={()=>seek(r.t)}><time>{time(r.t)}</time>{r.t<item.t?'此前　':''}{r.text}</button>)}
        {!quotes.length&&<small>事件内没有采到原话。</small>}
        <b>同期评论 · {comments.length||'未采到'}</b>
        {lines.map((r,i)=><button className="context-line" key={i} onClick={()=>seek(r.t)}><time>{time(r.t)}</time>{r.comment}</button>)}
      </div>
      <div><b>{data.mode==='own'?'流量来源与场记':'公开场记'}</b>
        {data.mode==='own'&&<p>{item.metrics.channel||'来源待补充'}</p>}
        {marks.slice(-4).map((m,i)=><button key={i} className="context-line" onClick={()=>seek(m.t)}><time>{time(m.t)}</time>{m.role} · {m.label}</button>)}
        {!marks.length&&<small>此前 3 分钟及事件内未记动作。</small>}
        <b>可能解释 · 待验证</b><p>{item.why}</p>
        {item.kind==='orders'&&<button className="link" onClick={()=>seek(Math.max(0,item.t-300))}>回看支付前 5 分钟</button>}
      </div>
    </div>
    <div className="owner-action"><ClipboardList/><div><b>{item.role}验证</b><span>{item.action}</span></div>
      <Assign data={data} save={save} item={item} showBook={showBook}/></div>
  </section>
}
