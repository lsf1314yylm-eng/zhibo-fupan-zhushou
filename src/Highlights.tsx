import {useState} from 'react'
import {ArrowUpRight, CirclePlay, Layers3} from 'lucide-react'
import {time,trusted,type Session,type Span} from './types'
import './highlights.css'

type Props={data:Session;seek:(t:number,selection?:Span)=>void}

export function Highlights({data,seek}:Props){
  const [active,setActive]=useState(0)
  const [minutes,setMinutes]=useState(3)
  const list=data.briefs??[]
  const index=Math.min(active,list.length-1), card=list[index]
  if(!card)return null
  const paidAt=card.paidAt
  const earlier=paidAt==null?[]:trusted(data).filter(r=>r.text&&r.t>=paidAt-minutes*60&&r.t<paidAt)
  const play=(clip:Span)=>seek(clip.t,clip.end>clip.t?clip:undefined)
  return <section className="box highlights" aria-label="重点销售片段">
    <div className="section-title"><h2><Layers3/>本场重点 <small>· {list.length} 段</small></h2>
      <small>同一条购买信号只关联最近讲完的一段</small></div>
    <div className="clip-grid">
      <div className="clip-choices">{list.map((c,i)=>
        <button key={i} aria-pressed={i===index} onClick={()=>{setActive(i);setMinutes(3)}}>
          <time>{time(c.t)}</time><strong>{c.title}</strong>
          <small>{c.context}</small>
        </button>)}</div>
      <article key={card.t}>
        <div className="clip-top"><b>{card.context}</b>
          <button className="link" onClick={()=>play(card)}><CirclePlay/>{data.video?'回放整段':'定位整段'}</button></div>
        <p className="clip-facts">{card.fact}</p>
        <div className="clip-quotes">
          {card.quotes.map((q,i)=><button key={i} onClick={()=>play(q)}><time>{time(q.t)}</time>{q.text}</button>)}
        </div>
        {!!card.evidence.length&&<details className="clip-log" open={card.evidence.length<=4}>
          <summary>核对评论和数据 · {card.evidence.length} 条证据</summary>
          {card.evidence.map((e,i)=><button key={i} onClick={()=>seek(e.t)}><time>{time(e.t)}</time>{e.text}<ArrowUpRight/></button>)}
        </details>}
        {paidAt!=null&&<details className="clip-log">
          <summary>支付记录前的内容 · {time(paidAt)}</summary>
          <div className="clip-times">{[1,3,5].map(m=><button key={m} aria-pressed={m===minutes} onClick={()=>setMinutes(m)}>前 {m} 分钟</button>)}</div>
          <small>以第一条支付记录或首个有支付的区间起点为准。仅列出已采到的话术。</small>
          <div className="clip-quotes">{earlier.map((r,i)=><button key={i} onClick={()=>seek(r.t)}><time>{time(r.t)}</time>{r.text}</button>)}
            {!earlier.length&&<small>这段时间没有可核对的话术。</small>}</div>
        </details>}
        <div className="clip-action"><p><b>还需核对</b>{card.reason}</p><p><b>下场验证 · {card.role}</b>{card.advice}</p></div>
      </article>
    </div>
    <small>每段最多 6 句，相邻停顿不超过 12 秒。只展示观察到的时间关联，不能确定成交原因。</small>
  </section>
}
