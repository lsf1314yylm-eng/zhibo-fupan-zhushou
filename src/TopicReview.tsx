import {useState} from 'react'
import {ClipboardCheck, Play, Repeat2} from 'lucide-react'
import {stamp} from './replay'
import {number as fmt, type Span} from './types'
import {canFollow, clipId, highValue, verdicts, type Hit, type Review, type Reviews, type Room, type Verdict} from './topics'

export type Jump=(id:string,t:number)=>void
export const when=({t,end}:Span)=>stamp(t)+(end>t?' – '+stamp(end):'')
export const sourceName=(room:Room)=>[room.title,room.start?.replace('T',' '),room.platform,
  room.id!=='demo'&&'#'+room.id.slice(0,6)].filter(Boolean).join(' · ')

function Source({hit,replay,action}:{hit:Hit;replay:Jump;action:string}){
  const {room,row}=hit
  const facts=[
    row.pay&&'截至 '+stamp(row.pay.stop)+' 支付 '+fmt(row.pay.count)+' 单',
    row.intent&&'意向 '+fmt(row.intent.count)+' 条',
    row.ask&&'咨询 '+fmt(row.ask.count)+' 条',
    row.talk&&when(row.talk)+' 评论 '+fmt(row.talk.count)+' 条',
    row.surge&&when(row.surge)+' 进入 '+fmt(row.surge.count)+' 人次',
    row.steady&&when(row.steady)+' 离开强度 '+fmt(row.steady.count*100)+'%',
    row.risk&&when(row.risk)+' 离开强度 '+fmt(row.risk.count*100)+'%（此前 '+fmt(row.risk.base*100)+'%）',
    row.objection
  ].filter(Boolean)
  return <div className="topic-source">
    <small>{sourceName(room)} · <time>{when(row)}</time></small>
    <p>{row.text}</p>
    <small>{facts.join(' · ')||'本段暂无匹配信号'}</small>
    <button className="link" onClick={()=>replay(room.id,row.t)}><Play/>{action}</button>
  </div>
}

export function Examples({hit,history,clips,reviews,replay}:{hit:Hit;history:Hit[];clips:Map<string,Hit>;reviews:Reviews;replay:Jump}){
  const others=Array.from(clips.values()).filter(h=>h.row.stage===hit.row.stage)
  const pool=[...history,...others]
  const positive=pool.find(h=>reviews[clipId(h)]?.decision==='approved')??
    pool.find(h=>highValue(h.row)&&!h.row.risk&&!reviews[clipId(h)]?.decision)
  const negative=pool.find(h=>reviews[clipId(h)]?.decision==='rejected')??
    pool.find(h=>h.row.risk&&!reviews[clipId(h)]?.decision)
  return <details className="topic-compare">
    <summary>正例与反例对照 · {Number(!!positive)+Number(!!negative)} 段</summary>
    <small>优先展示人工审核的片段，其他候选仅供核对。</small>
    {[positive,negative].map((example,i)=>{
      const label=i?'反例':'正例'
      return <div key={label} className="topic-example">
        <b>{label}</b>　{example?<><small>{history.includes(example)?'同组':'同环节'} · {
          reviews[clipId(example)]?.decision?(i?'人工拒绝':'人工通过'):(i?'流失风险':'高价值候选')}</small>
          <Source hit={example} replay={replay} action={'回看'+label}/></>:<small>暂缺对应片段</small>}
      </div>
    })}
  </details>
}

export function Reuse({hit,rooms,clips,review,save,replay}:{
  hit:Hit;rooms:Room[];clips:Map<string,Hit>;review:Review;save:(next:Review)=>void;replay:Jump
}){
  const later=rooms.filter(room=>canFollow(hit.room,room))
  const [target,setTarget]=useState(review.plan==='next'?'':review.plan??'next')
  const [actual,setActual]=useState('')
  const [verdict,setVerdict]=useState<Verdict|''>('')
  const chosen=later.find(room=>room.id===target)
  const evidence=clips.get(actual)
  const results=review.results??[]
  const planned=!!review.plan
  const label=planned?'实际复用场次':'计划复用场次'
  return <div className="topic-reuse">
    <h3><Repeat2/>跨场复用验证{planned&&<em>待验证</em>}</h3>
    <small>{planned?'请核对实际说过的片段，再给出人工结论。':'选择后续场次，或先加入计划，待导入下一场后再关联。'}</small>
    <label>{label}
      <select aria-label={label} value={target} onChange={e=>{setTarget(e.target.value);setActual('');setVerdict('')}}>
        {planned?<option value="">请选择已导入的后续场次</option>:<option value="next">下一场直播（待导入）</option>}
        {later.map(room=><option key={room.id} value={room.id}>{sourceName(room)}</option>)}
      </select>
    </label>
    {chosen&&(!hit.room.start||!chosen.start)&&<small>缺少开播时间，请确认所选直播晚于原场次。</small>}
    {!planned?<button className="outline" onClick={()=>save({...review,plan:target})}>加入复用计划</button>:<>
      {!later.length&&<p>请先在同一资料库导入后续场次。</p>}
      {chosen&&<>
        <label>实际复用片段
          <select aria-label="实际复用片段" value={actual} onChange={e=>{setActual(e.target.value);setVerdict('')}}>
            <option value="">{chosen.items.length?'请选择实际说过的话术':'本场暂无话术，请补传字幕'}</option>
            {chosen.items.map((row,index)=>{
              const id=clipId({row,index,room:chosen})
              return <option key={id} value={id}>{when(row)} · {row.text}</option>
            })}
          </select>
        </label>
        {evidence&&<Source hit={evidence} replay={replay} action="回看复用片段"/>}
        <label>人工结论
          <select aria-label="人工结论" value={verdict} disabled={!evidence} onChange={e=>setVerdict(e.target.value as Verdict)}>
            <option value="">请选择判断</option>
            {verdicts.map(v=><option key={v}>{v}</option>)}
          </select>
        </label>
      </>}
      <div className="tools">
        <button className="primary" disabled={!evidence||!verdict} onClick={()=>{
          if(evidence&&verdict&&evidence.room===chosen)save({...review,plan:undefined,
            results:[{actual,verdict},...results.filter(r=>r.actual!==actual)]})
        }}>保存验证</button>
        <button className="link" onClick={()=>save({...review,plan:undefined})}>取消计划</button>
      </div>
    </>}
    {results.length>0&&<>
      <h3><ClipboardCheck/>验证记录 · {results.length}</h3>
      {results.map(({actual,verdict})=>{
        const linked=clips.get(actual)
        return linked&&<div className="topic-result" key={actual}>
          <b>人工结论 · {verdict}</b>
          <Source hit={linked} replay={replay} action="回看复用片段"/>
        </div>
      })}
    </>}
  </div>
}
