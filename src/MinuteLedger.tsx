import { Fragment, useMemo, useState } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, Download, Flag, Search, TableProperties } from 'lucide-react'
import { basename, number, trusted, type Bin, type Metric, type Session, type Span } from './types'
import { stamp } from './replay'
import { allMarkers } from './reviewEvidence'
import './ledger.css'

type Props={data:Session;seek:(t:number,span?:Span)=>void;changeStep:(step:number)=>void}
type Evidence={kind:'环节'|'话术'|'评论'|'场记';t:number;end?:number;text:string;source?:string}
type LedgerRow=Span & {bin:Bin;events:Evidence[]}
const names:Record<Metric,string>={online:'在线',net:'净变化',enters:'进入',leaves:'离开',orders:'订单',spend:'消耗（元）',comments:'评论数'}
const orders:[Metric,string][]=[
  ['enters','进人最多'],['leaves','离场最多'],['orders','订单最多'],['spend','消耗最高'],
  ['comments','评论最多'],['online','在线最高'],['net','净变化降序']
]

function anonymous(value:string) {
  return value.replace(/[\w.+-]{1,64}@[\w.-]+\.\w+|[@＠][\p{L}\d_.-]+/gu,'[已隐藏]')
    .replace(/\+?\d(?:[ ()-]*\d){6,}[Xx]?/g,'[已隐藏]')
    .replace(/(?:用户(?:名|编号|id)|昵称|账号|微信号?|订单号|抖音号|\b(?:uid|user_?id|id|qq|vx))[ \t]*(?:[:：=][ \t]*[\p{L}\d_.-]+|[\w.-]+)/giu,'[已隐藏]')
}

export function buildLedger(data:Session) {
  const {report,step,duration}=data
  const metrics:Metric[]=['online','net']
  if(data.mode==='own') metrics.push('enters','leaves','orders','spend')
  const rows:LedgerRow[]=report.bins.map(bin=>({bin,t:bin.t,end:Math.min(bin.t+step,duration),events:[]}))
  rows.sort((a,b)=>a.t-b.t)
  const byTime=new Map(rows.map(row=>[row.t,row]))
  function add(event:Evidence) {
    if(event.t<0 || event.t>duration) return
    // 点事件只记一次。区间按 [起点, 终点) 重叠，整场终点归入末格。
    const first=Math.min(Math.floor(event.t/step),Math.ceil(duration/step)-1)
    const stop=Math.ceil(Math.min(event.end??event.t,duration)/step)
    for(let i=first;i<Math.max(first+1,stop);i++) byTime.get(i*step)?.events.push(event)
  }
  for(const {t,end,name} of report.stages) add({kind:'环节',t,end,text:name})
  for(const {t,end,text,comment,source} of trusted(data)) {
    if(!text?.trim() && !comment?.trim()) continue
    const from=anonymous(basename(source||''))
    if(text?.trim()) add({kind:'话术',t,end,text:anonymous(text),source:from})
    if(comment?.trim()) {
      const chat=anonymous(comment)
      const isTime=/^(?:今天|明天|今晚|明晚|早上|上午|中午|下午|晚上)?\s*(?:[01]?\d|2[0-3])[:：][0-5]\d(?!\d)/.test(chat)
      const body=isTime?chat:chat.replace(/^[^:：\n]{1,24}[:：]\s*/,'')
      add({kind:'评论',t,text:body,source:from})
    }
  }
  for(const {t,role,label} of allMarkers(data)) add({kind:'场记',t,text:role+' · '+label})
  for(const row of rows) row.events.sort((a,b)=>a.t-b.t)
  const coverage=new Map<Metric,number>()
  for(const key of [...metrics,'comments' as const]) coverage.set(key,rows.filter(r=>r.bin[key]!=null).length)
  const speechCount=rows.filter(r=>r.events.some(e=>e.kind==='话术')).length
  return {rows,step,metrics,coverage,speechCount}
}

type Ledger=ReturnType<typeof buildLedger>
const when=({t,end}:Evidence)=>stamp(t)+(end!=null?' – '+stamp(end):'')

function csvCell(value:string|number|null) {
  if(value==null || value==='') return ''
  if(typeof value==='number') return String(value)
  const prefix=/^[\s\u0000-\u001f]*[=+\-@＝＋－＠]|^[\t\r\n]/.test(value)?"'":''
  return '"'+prefix+value.replace(/"/g,'""')+'"'
}

export function ledgerCsv({rows,step,metrics}:Ledger) {
  const header=['开始时间','结束时间','开始秒','结束秒','粒度（秒）','环节','场记','话术时间','话术','话术来源',
    '评论时间','评论','评论来源',names.comments,...metrics.map(key=>names[key])]
  const lines=[header.map(csvCell).join(',')]
  for(const {t,end,bin,events} of rows) {
    const ofKind=(kind:Evidence['kind'])=>events.filter(e=>e.kind===kind)
    const timed=(kind:Evidence['kind'])=>ofKind(kind).map(e=>when(e)+' '+e.text).join('\n')
    function columns(kind:Evidence['kind']) {
      const items=ofKind(kind)
      return [items.map(when).join('\n'),items.map(e=>e.text).join('\n'),items.map(e=>e.source).join('\n')]
    }
    lines.push([stamp(t),stamp(end),t,end,step,timed('环节'),timed('场记'),...columns('话术'),...columns('评论'),
      bin.comments,...metrics.map(key=>bin[key])].map(csvCell).join(','))
  }
  return lines.join('\r\n')
}

const pageSize=50
const matches=(event:Evidence,word:string)=>event.text.toLowerCase().includes(word)

function LedgerTable({ledger,visible,order,word,seek}:{
  ledger:Ledger;visible:LedgerRow[];order:Metric|'';word:string;seek:Props['seek']
}) {
  const [page,setPage]=useState(0)
  const [open,setOpen]=useState<number>()
  const {rows,metrics,coverage}=ledger
  const pages=Math.ceil(visible.length/pageSize)
  const covered=(key:Metric)=><small title={names[key]+'覆盖 '+coverage.get(key)+'/'+rows.length+' 格'}>{coverage.get(key)}/{rows.length}</small>
  return <>
    <div className="ledger-scroll" key={page}>
      <table aria-label="逐分钟记录">
        <colgroup><col className="ledger-period"/><col/><col/>{metrics.map(key=>
          <col key={key} className={'ledger-col '+key}/>)}</colgroup>
        <thead><tr>
          <th>时段<small>覆盖格数</small></th>
          <th>环节 · 话术 · 场记<small>话术 {ledger.speechCount}/{rows.length}</small></th>
          <th aria-sort={order==='comments'?'descending':undefined}>同期评论{covered('comments')}</th>
          {metrics.map(key=><th key={key} className="ledger-value" aria-sort={order===key?'descending':undefined}>
            {key==='spend'?'消耗 (元)':names[key]}{covered(key)}</th>)}
        </tr></thead>
        <tbody>{visible.slice(page*pageSize,(page+1)*pageSize).map(({t,end,bin,events})=>{
          const span={t,end}
          const expanded=open===t
          const stages=events.filter(e=>e.kind==='环节')
          const markers=events.filter(e=>e.kind==='场记')
          function excerpt(kind:'话术'|'评论') {
            const items=events.filter(e=>e.kind===kind)
            const hit=word && items.find(e=>matches(e,word))
            if(hit) return hit.text
            return [...new Set(items.map(e=>e.text))].slice(0,2).join(' · ')
          }
          return <Fragment key={t}>
            <tr className="ledger-row" data-t={t} data-open={expanded}>
              <td>
                <button className="ledger-jump" aria-label={'回放 '+stamp(t)+' 至 '+stamp(end)} onClick={()=>seek(t,span)}>
                  <time>{stamp(t)}</time><time>{stamp(end)}</time>
                </button>
                {!!events.length && <button className="ledger-expand" aria-expanded={expanded}
                  aria-label={(expanded?'收起':'展开')+' '+stamp(t)} onClick={()=>setOpen(expanded?undefined:t)}>
                  {expanded?'收起':'展开'}<ChevronDown/></button>}
              </td>
              <td>
                {!!stages.length && <span className="ledger-stage">{stages.map(e=>e.text).join(' · ')}</span>}
                <span className="ledger-excerpt">{excerpt('话术')||'—'}</span>
                {markers.map((e,i)=><button key={i} className="ledger-marker" title={stamp(e.t)} onClick={()=>seek(e.t,span)}>
                  <Flag/>{e.text}</button>)}
              </td>
              <td>{bin.comments!=null && <b className="ledger-comments">{number(bin.comments)} 条</b>}
                <span className="ledger-excerpt">{excerpt('评论')||'—'}</span></td>
              {metrics.map(key=>{
                const value=bin[key]
                return <td key={key} data-metric={key} className="ledger-value" data-sorted={order===key}>
                  {value==null?<span className="muted">—</span>:<span className={key==='net' && value<0?'ledger-down':''}>
                    {key==='net' && value>0?'+':''}{number(value)}</span>}</td>
              })}
            </tr>
            {expanded && <tr className="ledger-detail"><td colSpan={metrics.length+3}>
              {events.map((e,i)=><button key={i} data-kind={e.kind} onClick={()=>seek(e.t,span)}>
                <time>{when(e)}</time><b>{e.kind}</b><span>{e.text}</span><small>{e.source}</small>
              </button>)}
            </td></tr>}
          </Fragment>
        })}</tbody>
      </table>
      {!visible.length && <div className="empty">{rows.length?'没有匹配的时段，请更换关键词或切回时间顺序。':'本场还没有分时记录。'}</div>}
    </div>
    {pages>1 && <div className="ledger-pages">
      <button disabled={!page} onClick={()=>setPage(page-1)}><ChevronLeft/>上一页</button>
      <span>{page+1} / {pages}</span>
      <button disabled={page+1===pages} onClick={()=>setPage(page+1)}>下一页<ChevronRight/></button>
    </div>}
  </>
}

export function MinuteLedger({data,seek,changeStep}:Props) {
  const ledger=useMemo(()=>buildLedger(data),[data])
  const {rows,coverage}=ledger
  const [selected,setSelected]=useState<Metric|''>('')
  const [query,setQuery]=useState('')
  const [status,setStatus]=useState('')
  const [saving,setSaving]=useState(false)
  const searchable=rows.some(row=>row.events.length)
  const word=searchable?query.trim().toLowerCase():''
  const order=selected && coverage.get(selected)?selected:''
  const visible=rows.filter(r=>(!order || r.bin[order]!=null) && (!word || r.events.some(e=>matches(e,word))))
  if(order) visible.sort((a,b)=>b.bin[order]!-a.bin[order]! || a.t-b.t)

  async function save() {
    setSaving(true)
    setStatus('')
    try {
      const saved=await window.review.exportLedger(data.title,ledgerCsv(ledger))
      setStatus(saved?'已导出全场 '+rows.length+' 格，每格 '+ledger.step+' 秒':'已取消导出')
    } catch(error) {
      setStatus(String(error).includes('同名文件已存在')?'同名文件已存在，请用新文件名保存。':'导出失败，请检查保存位置后重试。')
    } finally {
      setSaving(false)
    }
  }

  return <section className="box ledger" aria-label="逐分钟记录表">
    <div className="ledger-toolbar">
      <h2><TableProperties/>逐分钟记录</h2>
      <div className="toggle">{[30,60].map(step=><button key={step} aria-pressed={data.step===step}
        onClick={()=>changeStep(step)}>{step===30?'30 秒':'1 分钟'}</button>)}</div>
      <label className="search"><Search/><input type="search" aria-label="搜索逐分钟记录" disabled={!searchable}
        placeholder="搜索话术、评论、环节或场记" value={searchable?query:''} onChange={e=>setQuery(e.target.value)}/></label>
      <button className="outline" onClick={save} disabled={saving || !rows.length}
        title="按当前粒度和时间顺序导出全场，不受筛选影响"><Download/>导出全部 CSV</button>
    </div>
    <div className="filters">
      <button aria-pressed={!order} onClick={()=>setSelected('')}>时间顺序</button>
      {orders.map(([key,label])=>coverage.get(key)?<button key={key} aria-pressed={order===key}
        onClick={()=>setSelected(key)}>{label}</button>:null)}
    </div>
    <div className="ledger-note">
      <strong>显示 {visible.length}/{rows.length} 格</strong>
      {data.mode==='peer' && '仅公开记录。'}在线取段内首个读数，净变化为终点减起点。仅凭在线无法推算进出。— 表示缺少记录。
    </div>
    {status && <div role="status">{status}</div>}
    <LedgerTable key={JSON.stringify([data.id,data.mode,data.step,order,word])} ledger={ledger} visible={visible}
      order={order} word={word} seek={seek}/>
  </section>
}
