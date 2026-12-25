import {RoleCurves} from './RoleCurves'
import {Executive,Pulse} from './Executive'
import { useState } from 'react'
import { Quality } from './Quality'
import { Highlights } from './Highlights'
import { Owner } from './Owner'
import { events,names,lengthLabel } from './decisions'
import type { Tracking } from './Plans'
import { ArrowUpRight, CirclePlay, ListChecks, MessagesSquare, TextQuote, Flag, Layers, ChevronRight, Radio, Users, Eye, ShoppingBag, Wallet, Megaphone, ChartNoAxesCombined, Scissors, BookmarkPlus } from 'lucide-react'
import { number, time, rankNames, rankValue, quoteAt, trusted, speechLabel, type Row, type Session, type Span, type Metric, type Note } from './types'
import { Trend } from './Trend'
import { DeclineCard, Discussion } from './Evidence'
import { allMarkers, discussion } from './reviewEvidence'

type Props={data:Session;seek:(t:number,selection?:Span)=>void}
type SaveNote=(note:Omit<Note,'id'>)=>Promise<void>
const indicators = {viewers:'累计观看',peak:'峰值在线',orders:'支付订单',revenue:'支付金额',spend:'投流消耗',roi:'支付 / 消耗'}
function stats(data:Session) {
  const values=data.report.summary
  if(data.mode==='peer') return [
    {key:'peak',label:'峰值在线',value:number(values.peak)},
    {key:'comments',label:'可见评论',value:number(trusted(data).filter(row=>row.comment).length||null)},
    {key:'stages',label:'销售环节',value:number(data.report.stages.length||null)}
  ]
  return Object.entries(indicators).map(([key,label])=>({
    key, label, value:(['revenue','spend'].includes(key)&&values[key]!=null?'¥':'')+number(values[key])
  }))
}
function sample(rows:Row[],t:number,end:number,duration:number){
  return [...new Set(rows.filter(row=>row.comment && row.t>=t && (row.t<end||row.t===end&&end===duration)).map(row=>row.comment))].slice(0,3).join('　/　')
}

function evidence(rows:Row[],peak:Span){
  const current=quoteAt(rows,peak.t,peak.end)
  const row=current??rows.findLast(item=>item.text && item.t>=peak.t-30 && item.t<peak.t)
  if(!row) return
  const prefix=current?'':'片段前 · '
  return {row,label:prefix+time(row.t)+'　“'+row.text+'”',brief:prefix+row.text}
}

function Peaks({data,seek,addNote}:Props & {addNote?:SaveNote}) {
  const [saving,setSaving]=useState(false)
  const [saveError,setSaveError]=useState('')
  const ranks=data.report.ranks
  const keys=Object.keys(rankNames).filter(key=>ranks[key]?.length)
  const [kind,setKind]=useState(keys[0])
  const [index,setIndex]=useState(0)
  const key=keys.includes(kind)?kind:keys[0]
  const peak=ranks[key]?.[index]??ranks[key]?.[0]
  const rows=trusted(data)
  if (!peak) return <section className="box"><h2><Flag/>关键片段</h2>
    <p className="muted">缺少可核对的完整窗口，无法生成排行。可补传带时间戳的评论或后台数据。</p></section>
  const quote=evidence(rows,peak)
  const comments=sample(rows,peak.t,peak.end,data.duration)
  const total=(selector:'enters'|'leaves'|'orders'|'spend')=>number(peak.metrics[selector])
  const payments=rows.filter(row=>row.orders && row.t>=peak.t &&
    (row.t<peak.end || !row.interval && row.t===peak.end && peak.end===data.duration))
  const saved=data.book?.notes.some(note=>note.t===peak.t && note.end===peak.end && note.tag===rankNames[key])
  async function keep(){
    if(!addNote) return
    setSaveError('')
    setSaving(true)
    try { await addNote({t:peak.t,end:peak.end,tag:rankNames[key],body:[peak.fact,quote?.label,comments && '弹幕　'+comments,peak.advice].filter(Boolean).join('\n')}) }
    catch {setSaveError('收藏失败，请检查本机存储后重试。')}
    finally {setSaving(false)}
  }
  return <section className="box peaks">
    <div className="section-title"><h2><Flag/>关键片段</h2><small>按分钟强度排序 · 取不重复的 1 / 3 分钟窗口</small></div>
    <div className="filters">{keys.map(item=><button key={item} aria-pressed={key===item} onClick={()=>{setKind(item);setIndex(0)}}>{rankNames[item]}</button>)}</div>
    <div className="comparison">
      <div className="ladder">{ranks[key].map((item,place)=><button key={item.t} aria-pressed={item===peak} onClick={()=>setIndex(place)}>
        <i>{String(place+1).padStart(2,'0')}</i>
        <span>{item.stage}<small>{time(item.t)} – {time(item.end)}</small></span>
        <b>{rankValue(key,item.value)}</b><ChevronRight/>
      </button>)}</div>
      <div className="evidence">
        <div className="section-title"><h3>{peak.stage} <time>{time(peak.t)}</time></h3>
          <button className="link" onClick={()=>seek(Math.max(0,peak.t-30),peak)}><CirclePlay/>提前 30 秒回放</button></div>
        <p>{peak.fact}</p>
        {data.mode==='own' && <small>进入 {total('enters')}　离开 {total('leaves')}　订单 {total('orders')}　消耗 {total('spend')} 元　{peak.metrics.channel}</small>}
        <blockquote>{quote?<button title={quote.row.source} onClick={()=>seek(quote.row.t,peak)}>{quote.label}</button>:'该时段没有可核对的主播话术'}</blockquote>
        <p className="muted">弹幕　{comments||'暂无同期弹幕'}</p>
        <p><b>可能原因　</b>{peak.reason}</p><p><b>验证建议　</b>{peak.advice}</p>
        {addNote && <div className="clip-buttons">
          <button className="outline" onClick={keep} disabled={saving||saved}><BookmarkPlus/>{saved?'已存入复盘本':'收藏到复盘本'}</button>
          <button className="outline" onClick={()=>seek(peak.t,peak)}><Scissors/>查看选段</button>
          {saveError && <span role="alert">{saveError}</span>}
        </div>}
        {key==='orders' && payments.map((row,order)=><details key={order} open={order===0}><summary>
          {time(row.t)} · {row.interval?'区间起点，非逐笔时间':'付款时刻'} · {row.orders} 单
        </summary>{[1,3,5].map(minutes=>{
          const from=Math.max(0,row.t-minutes*60)
          const cue=quoteAt(rows,from,row.t)
          return <button className="before" key={minutes} onClick={()=>seek(from)}>前 {minutes} 分钟　{cue?.text||'暂无话术'} <ArrowUpRight/></button>
        })}</details>)}
      </div>
    </div>
    {data.mode==='own' && <small>窗口流失强度 = 离开 ÷（段首在线 + 进入）。留人参考 = 1 − 流失强度。均不等同于用户级留存。</small>}
  </section>
}

function Sales({data,seek}:Props){
  const {rounds,stages,issues}=data.report
  const rows=trusted(data)
  const pricing=stages.filter(item=>/报价|公布价格/.test(item.name))
  const transition=stages.find(item=>item.name==='课程介绍')
  return <>
    <section className="box"><h2><Layers/>销售结构与轮次</h2>
      <div className="sales">
        <div>
          <b>开场 3 分钟</b><p>{quoteAt(rows,0,180)?.text||'未采集开场话术'}</p>
          <b>转入课程介绍</b><p>{transition?<button className="link" onClick={()=>seek(Math.max(0,transition.t-30))}>{time(transition.t)}　{quoteAt(rows,transition.t,transition.end)?.text}</button>:'未识别'}</p>
          <b>报价节奏</b><div className="stages">{pricing.length?pricing.map((item,index)=><button key={item.t} onClick={()=>seek(item.t)}>{time(item.t)}{index>0?' · 间隔 '+time(item.t-pricing[index-1].t):''}</button>):'未识别'}</div>
        </div>
        <div>{rounds.length?rounds.map((round,index)=><button key={round.t} onClick={()=>seek(round.t)} className="round">
          <b>第 {index+1} 轮</b><time>{time(round.t)} – {time(round.end)}</time>评论 {number(round.comments)}
          {data.mode==='own' && ' · 订单 '+number(round.orders)}<ChevronRight/></button>):<small>暂无可比较的轮次</small>}</div>
      </div>
    </section>
    <section className="box"><h2><MessagesSquare/>购买阻力</h2>
      {issues.length?<table><thead><tr><th>异议</th><th>提及</th><th>可能回应</th><th>建议</th></tr></thead>
        <tbody>{issues.map(issue=><tr key={issue.name}><td>{issue.name}</td><td>{issue.count}</td><td>{issue.answered}</td><td>{issue.advice}</td></tr>)}</tbody></table>:<p className="muted">未识别到可归类的购买异议。</p>}
      <small>只按评论后 120 秒内的相关话术估计，不能代表观众已接受回答。</small>
    </section>
  </>
}

const views:Record<string,{keys:string[];lines:Metric[]}> = {
  经营视角:{keys:['orders','leaves','enters'],lines:['online']},
  运营视角:{keys:['comments','rate','retention'],lines:['online','comments','leaves']},
  技术推流:{keys:['net','leaves'],lines:['online','net']},
  投流视角:{keys:['ads','enters','leaves'],lines:['online','spend','enters']}
}
const focusNames:Record<string,string>={orders:'成交最密集',enters:'进人最集中',leaves:'掉人最集中',comments:'互动最密集',retention:'留人参考最高',rate:'流失强度最高',ads:'投放消耗最高',net:'在线波动最大'}
const icons:Record<string,typeof Eye>={viewers:Users,peak:Eye,orders:ShoppingBag,revenue:Wallet,spend:Megaphone,roi:ChartNoAxesCombined,comments:MessagesSquare,stages:Layers}

function Brief({data,seek,view}:Props & {view:string}){
  const ranks=data.report.ranks
  const keys=Array.from(new Set([...views[view].keys,'comments','net','orders','enters','leaves','ads']))
    .filter(key=>ranks[key]?.length).slice(0,3)
  return <section className="box brief">
    <h2><Radio/>优先回看 <small>{keys.length?'取各榜首段':'按内容定位'}</small></h2>
    {keys.map(key=>{
      const peak=ranks[key][0]
      const quote=evidence(trusted(data),peak)
      const unit=({orders:'单',enters:'人',leaves:'人',comments:'条',net:'人'} as Record<string,string>)[key]
      return <button key={key} className={'brief-card mark-'+key} onClick={()=>seek(Math.max(0,peak.t-30),peak)}>
        <span><b>{focusNames[key]}</b><strong>{rankValue(key,peak.value)}{unit}</strong></span>
        <span><time>{time(peak.t)} · {(peak.end-peak.t)/60} 分钟</time>{peak.stage}<CirclePlay/></span>
        <span title={quote?.label}>{quote?.brief||peak.reason}</span>
      </button>
    })}
    {!keys.length && data.report.stages.slice(0,3).map(stage=><button key={stage.t} className="brief-card" onClick={()=>seek(stage.t,stage)}>
      <span><b>{stage.name}</b><time>{time(stage.t)}</time></span>
      <span>{quoteAt(trusted(data),stage.t,stage.end)?.text}</span>
    </button>)}
    {!keys.length && !data.report.stages.length && <p className="muted">还没有可定位的片段。补传字幕、评论或后台数据后重新分析。</p>}
  </section>
}

export function Overview({data,seek,changeStep,addNote,showBook,save}:Props & Tracking & {changeStep:(step:number)=>void;addNote?:SaveNote}){
  const rows=trusted(data)
  const [view,setView]=useState(data.mode==='own'?'经营视角':'运营视角')
  return <div className="stack dashboard">
    <Executive data={data} seek={seek}/>
    <Owner data={data} seek={seek} save={save} showBook={showBook}/>
    <div className="box stats kpis">
      {stats(data).map(item=>{
        const Icon=icons[item.key]
        return <div className={'kpi-'+item.key} key={item.key}><small><Icon/>{item.label}</small><strong>{item.value}</strong></div>
      })}
      {data.mode==='peer' && <div className="peer-note">只分析公开画面和互动。在线净变化不代表离开人数，不推算同行订单和消耗。</div>}
    </div>
    <Highlights data={data} seek={seek}/>
    <Pulse data={data} seek={seek}/>
    {data.ai==='local' && <section className="box local-insights">
      <div className="section-title"><h2><TextQuote/>本地 AI 话术复盘</h2>
        <small>{speechLabel(data)&&speechLabel(data)+' 转写 · '}千问识别重点 · 点击原话回听</small></div>
      <div>{data.insights.map((insight,index)=>
        <button key={index} onClick={()=>seek(insight.t)}>
          <time><CirclePlay/>{time(insight.t)}</time><b>{insight.reason}</b><span>{insight.advice}</span>
        </button>)}</div>
      <small>本机模型从重点片段中识别讲解主题，并匹配复盘建议。请核对原声，建议不代表实际交付或成交原因。</small>
    </section>}
    <div className="view-bar">
      {data.mode==='own' && <div className="toggle" aria-label="复盘视角">{Object.keys(views).map(name=>
        <button key={name} aria-pressed={view===name} onClick={()=>setView(name)}>{name}</button>)}</div>}
    </div>
    <RoleCurves data={data} view={view} seek={seek}/>
    <div className="analysis-grid">
      <Trend key={view} data={data} seek={seek} changeStep={changeStep} initialLines={views[view].lines} onSelect={span=>seek(span.t,span)}
        onEvent={(key,t)=>seek(t,events(data).find(e=>e.kind===key))}/>
      <Brief data={data} seek={seek} view={view}/>
    </div>
    <Peaks data={data} seek={seek} addNote={addNote}/>
    <DeclineCard data={data} seek={seek}/>
    <Discussion data={data} seek={seek}/>
    <Sales data={data} seek={seek}/>
    {data.ai!=='local' && !!data.insights.length && <section className="box"><h2><TextQuote/>历史云端话术建议 · 待核实</h2>{data.insights.map((insight,index)=>
      <button className="insight" key={index} onClick={()=>seek(insight.t)}><time>{time(insight.t)}</time>{insight.reason}　{insight.advice}</button>)}</section>}
    <section className="box"><div className="section-title"><h2><ListChecks/>下一场行动清单</h2>
      {showBook && <button className="link" onClick={showBook}>跟进进度<ChevronRight/></button>}</div>
      {data.report.findings.length?<table><thead><tr><th>负责人</th><th>事实与回放</th><th>调整与验证</th></tr></thead>
      <tbody>{data.report.findings.map((item,index)=><tr key={index}><td>{item.role}</td>
        <td><button onClick={()=>seek(Math.max(0,item.t-30))}><time>{time(item.t)}</time>　{item.fact}</button></td><td>{item.advice}</td></tr>)}</tbody></table>:<p className="muted">当前证据不足，不生成经营建议。</p>}
    </section>
    <Quality rows={data.rows} duration={data.duration} mode={data.mode} warnings={data.warnings}/>
  </div>
}

export function PrintReport({data}:{data:Session}) {
  const rows=trusted(data)
  const report=data.report
  const d=report.diagnosis
  const peaks=discussion(report.bins,data.step,data.duration)
  const marks=allMarkers(data).filter(m=>m.t<=data.duration)
  return <article className="print">
    <h1>{data.title}{data.id==='demo'?'（演示数据）':''}</h1>
    <p>逐刻　/　{data.platform}　/　{data.mode==='own'?'自家复盘':'同行拆解 · 仅公开数据'}　/　{time(data.duration)}　{data.start}</p>
    <Executive data={data}/>
    <Pulse data={data}/>
    <div className="print-stats">{stats(data).map(item=><span key={item.label}>{item.label}　<b>{item.value}</b></span>)}</div>
    <p>— 表示证据不足。{data.mode==='peer'?'在线净变化为两次公开在线读数之差，无法据此拆分真实进出人数。':'窗口流失强度 = 离开 ÷（段首在线 + 进入），不能追踪同一批人。支付时间不直接归因于话术。'}</p>
    {data.warnings.slice(0,5).map(message=><p key={message}>{message}</p>)}
    {events(data).slice(0,3).map(e=><p key={e.kind}>{time(e.t)}　{e.head} · {e.value} / {lengthLabel(e.end-e.t)}　{e.stage}　{e.why}</p>)}
    {data.mode==='own'&&data.book.plans?.map(p=><p key={p.head+p.t}>{time(p.t)} {p.head} · {names[p.metric]}　{p.verdict?'已验证 · '+p.verdict:p.work?'待验证':'待执行'}</p>)}
    {!!data.briefs?.length&&<><h2>重点销售片段</h2>{data.briefs.map(item=><div className="print-item" key={item.t}>
      <b>{time(item.t)}　{item.context}　{item.title}</b>
      <p>{item.quotes.map(q=>q.text).join(' ')}</p>
      <p>{item.fact}。{item.reason}</p>
      <p>{item.role}　{item.advice}</p>
    </div>)}</>}
    {data.ai==='local' && <><h2>本地 AI 话术复盘</h2>
      <p>千问识别重点并匹配复盘建议。转写可能有误，报价与承诺请回听原声。</p>
      {data.insights.map((item,index)=><div className="print-item" key={index}>
        <b>{time(item.t)}　{item.reason}</b><p>{item.advice}</p></div>)}</>}
    {d&&<><h2>后段在线变化</h2>
      <p>{time(d.t)} 后半场峰值 {number(d.startOnline)} 人　→　{time(d.end)} 最后读数 {number(d.endOnline)} 人。净变化 {number(d.endOnline-d.startOnline)} 人，不能据此拆分真实进出。</p>
      {d.before&&d.after&&<p>对比区间　{time(d.before.t)} – {time(d.t)}　与　{time(d.t)} – {time(d.end)}</p>}
      {d.signals.map((s,index)=><div key={index} className="print-item">
        <b>{s.fact}</b><p>{s.reason} {s.role}可核对　{s.advice}</p>
      </div>)}</>}
    <h2>重点与行动建议</h2>
    {report.findings.filter(f=>!d?.signals.some(s=>s.advice===f.advice&&f.t===d.t)).slice(0,6).map((fact,index)=><div className="print-item" key={index}>
      <b>{time(fact.t)}　{fact.role}　{fact.fact}</b><p>{fact.reason} {fact.advice}</p>
    </div>)}
    {!!marks.length&&<><h2>现场动作与补记</h2><p>{marks.map(m=>time(m.t)+' '+m.role+' · '+m.label+(m.manual?'（补记）':'')).join('　')}</p></>}
    {!!peaks.length&&<><h2>评论升温</h2><p>每格 {data.step} 秒，参考此前连续 5 格的已采集评论数中位数，每格需有记录。评论增多不等于购买意愿增强。</p>
      {peaks.map(p=><p key={p.t}>{time(p.t)}　基准 {p.base} 条 → 本段 {p.comments} 条　{evidence(rows,{t:p.t,end:p.t+data.step})?.label||'未采集附近话术'}</p>)}</>}
    <h2>购买阻力与销售节奏</h2>
    {report.issues.map(issue=><p key={issue.name}>{issue.name} · {issue.count} 条，可能回应 {issue.answered} 条　{issue.advice}</p>)}
    {report.rounds.map((round,index)=><p key={round.t}>第 {index+1} 轮　{time(round.t)} — {time(round.end)}　评论 {number(round.comments)} {data.mode==='own'?' · 订单 '+number(round.orders):''}</p>)}
    <p>{report.stages.map(item=>time(item.t)+' '+item.name).join('　')||'未识别到销售环节'}</p>
    <h2>关键片段与话术证据</h2>
    {Object.entries(rankNames).map(([kind,title])=>report.ranks[kind]?.map((peak,index)=><div key={kind+index} className="print-item">
      <b>{title} #{index+1}　{time(peak.t)} — {time(peak.end)}　{peak.stage}　{peak.fact}</b>
      <p>原话　{evidence(rows,peak)?.label||'未采集'}　/　评论　{sample(rows,peak.t,peak.end,data.duration)||'未采集'}</p>
      {index===0 && <p>{peak.reason} {peak.advice}</p>}
    </div>))}
    {!report.findings.length && <p>当前数据不足以生成窗口排名。</p>}
    {data.ai!=='local' && data.insights.map((item,index)=><p key={index}>历史云端建议 · {time(item.t)}　{item.reason} {item.advice}</p>)}
  </article>
}
