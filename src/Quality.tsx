import { ChevronRight, ClipboardCheck } from 'lucide-react'
import { number, time, type Mode, type Row } from './types'
import './quality.css'

type Props = {rows:Row[]; mode:Mode; duration:number; warnings:string[]}
const openFields = ['text','comment','online'] as const
const business = ['enters','leaves','orders','revenue','spend'] as const
const names = {
  text:'话术',comment:'评论',online:'在线人数',viewers:'累计观看',
  enters:'进场人数',leaves:'离场人数',orders:'支付订单',revenue:'成交额',spend:'投流消耗'
}
type Field = keyof typeof names
type RecordRow = Row & {viewers?:number}

function coverage(rows:RecordRow[],key:Field,duration:number){
  const points = rows.filter(r=>r[key]!=null && r[key]!=='' && r.quality!=='low'
    && (r.source!=='画面识别'||openFields.some(k=>k===key)))
  const count=points.length
  if(!count) return {key,count,detail:'缺少记录',partial:false}
  const screen=points.filter(r=>r.source==='画面识别').length
  const sampled=screen?' · 画面识别 '+number(screen):''
  if(key==='text'||key==='comment'||key==='online'||key==='viewers'){
    const unit=key==='text'?' 段':key==='comment'?' 条':' 个采样点'
    return {key,count,detail:number(count)+unit+sampled,partial:false}
  }
  const spans=points.filter(r=>r.interval)
  if(!spans.length) return {key,count,detail:number(count)+' 笔明细',partial:false}
  let seconds=0,end=0
  for(const r of spans){
    const stop=r.t+r.interval!
    if(stop>duration) continue
    seconds+=Math.max(0,stop-Math.max(end,r.t))
    end=Math.max(end,stop)
  }
  const partial=seconds<duration||spans.length!==count
  const percent=duration>0?' · 覆盖 '+Math.floor(100*seconds/duration)+'%':''
  const events=count-spans.length
  const detail=number(spans.length)+' 个区间'+percent+(events?' · '+number(events)+' 笔明细':'')
  return {key,count,detail,partial,whole:!partial&&duration>0,positive:points.some(r=>Number(r[key])>0)}
}

export function Quality({rows,mode,duration,warnings}:Props){
  const own=mode==='own'
  const keys:Field[]=own?[...openFields,'viewers',...business]:[...openFields]
  const fields=keys.map(key=>coverage(rows,key,duration))
  const missing=fields.filter(f=>!f.count)
  const need=(key:Field)=>fields.some(f=>f.key===key&&(!f.count||f.partial))
  const field=(key:Field)=>fields.find(f=>f.key===key)
  const has=(key:Field)=>!!field(key)?.count
  const checks=[...new Set(warnings)].filter(w=>own||!/订单|支付|付款|消耗|成交|投[放流]|进场|离场|观看人数|渠道/.test(w))
  const conflicts=checks.filter(w=>w.includes('冲突'))
  const headline=conflicts[0]||checks[0]
  const refs=own?rows.filter(r=>(r.quality==='low'||r.source==='画面识别')&&business.some(key=>r[key]!=null)):[]
  const flow=field('enters')?.whole&&field('leaves')?.whole
    &&rows.some(r=>r.t===0&&r.online!=null&&r.quality!=='low'&&(r.online>0||field('enters')?.positive))
  const ratio=field('revenue')?.whole&&field('spend')?.whole&&field('spend')?.positive
  const traffic=has('enters')&&has('leaves')?'进出记录':[has('enters')&&'进场记录',has('leaves')&&'离场记录'].find(Boolean)
  const payments=has('orders')&&rows.some(r=>r.orders&&!r.interval&&r.quality!=='low'&&r.source!=='画面识别')
  const available=[
    has('text')&&'话术回看',has('comment')&&'评论梳理',
    has('online')&&(field('online')!.count>1?'在线变化':'在线读数'),
    flow?'流失强度':traffic,
    has('orders')&&(payments?'付款时点':'区间订单'),
    ratio?'全场支付与消耗比':has('revenue')&&'成交金额',!ratio&&has('spend')&&'投流消耗',has('viewers')&&'累计观看'
  ].filter(Boolean)

  return <section className="box quality" aria-label="数据核对">
    <details>
      <summary>
        <span className="quality-title"><ClipboardCheck aria-hidden/>数据核对</span>
        <span>已采集 {fields.length-missing.length} / {fields.length} 项</span>
        {!!conflicts.length&&<strong>{conflicts.length} 条冲突提示</strong>}
        {!!refs.length&&<strong>{refs.length} 条读数仅供参考</strong>}
        <span className="quality-more">覆盖与建议<ChevronRight aria-hidden/></span>
      </summary>
      <dl>{fields.map(f=><div key={f.key} className={!f.count||f.partial?'quality-gap':''}>
        <dt>{names[f.key]}</dt><dd>{f.detail}</dd>
      </div>)}</dl>
      <ul>
        {need('text')&&<li>补传 SRT / VTT 字幕或启用本机转写，定位话术环节。</li>}
        {need('comment')&&<li>导入含评论时间和内容的弹幕表，核对观众提问。</li>}
        {(field('online')?.count??0)<2&&<li>补充带时间的在线人数，至少两个采样点才能比较变化。</li>}
        {(need('enters')||need('leaves'))&&<li>补传同一周期的进场、离场人数及区间起点。在线净变化无法拆分进出人数。</li>}
        {(need('orders')||need('revenue'))&&<li>订单明细请保留订单号、支付时间、支付状态和实付金额，便于去重和核对成交。</li>}
        {need('spend')&&<li>导入带区间起点和周期的投流消耗，和同期成交额对照。</li>}
        {need('viewers')&&<li>补充后台的累计去重观看人数，观看人次不能替代人数。</li>}
      </ul>
      <p>{own?'区间按整段统计，缺口留空。采样点、字幕和逐笔记录按实际条数展示。':'同行拆解只核对公开的在线采样、评论与话术。'}</p>
    </details>
    <p className="quality-scope">{available.length?'可核对 · '+available.join('、'):'暂时没有可用于统计的记录'}
      {!!missing.length&&<span>缺少{missing.map(f=>names[f.key]).join('、')}</span>}</p>
    {checks.length===1&&<p className="quality-notice">{headline}</p>}
    {checks.length>1&&<details className="quality-notice">
      <summary>{headline}（共 {checks.length} 条）<ChevronRight aria-hidden/></summary>
      <ul>{checks.filter(w=>w!==headline).map(w=><li key={w}>{w}</li>)}</ul>
    </details>}
    {!!refs.length&&<details className="quality-refs">
      <summary>查看参考读数 · 不计入统计<ChevronRight aria-hidden/></summary>
      <ul>{refs.slice(0,30).map((r,i)=><li key={i}>
        <time>{time(r.t)}{r.interval?'–'+time(r.t+r.interval):''}</time>
        {r.source==='画面识别'?'画面识别（OCR）':'低置信度记录'} · {business.filter(k=>r[k]!=null).map(k=>
          names[k]+' '+number(r[k])+(['spend','revenue'].includes(k)?' 元':k==='orders'?' 单':' 人')).join('、')}
      </li>)}</ul>
      {refs.length>30&&<p>仅列出前 30 条，共 {number(refs.length)} 条。</p>}
    </details>}
  </section>
}
