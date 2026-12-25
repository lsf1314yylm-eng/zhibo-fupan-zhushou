import {useEffect,useState} from 'react'
import {CirclePlay, ClipboardCheck, ListPlus} from 'lucide-react'
import {time,number,type Bin,type HistoryItem,type ReviewBook,type Session,type Span} from './types'
import {candidates,compareValue,lengthLabel,matchTimes,names,samePlan,value,type Decision,type Plan} from './decisions'

export type Tracking={data:Session;save:(book:ReviewBook)=>Promise<void>;showBook:()=>void}

export function Assign({data,save,showBook,item}:Tracking & {item:Decision}){
  const [open,setOpen]=useState(false),[error,setError]=useState('')
  const plans=data.book.plans??[]
  if(!item.end||item.end<=item.t||data.mode==='peer')return null
  const saved=plans.find(p=>samePlan(item,p))
  if(saved)return <button className="link" onClick={showBook}><ClipboardCheck/>{saved.owner} · {saved.verdict?'已验证':saved.work?'待验证':'待执行'}</button>
  if(!open)return <button className="primary" onClick={()=>setOpen(true)}><ListPlus/>设为改进任务</button>
  return <form className="assign-form" onSubmit={async e=>{
    e.preventDefault()
    const form=new FormData(e.currentTarget)
    const owner=String(form.get('owner')).trim(),action=String(form.get('action')).trim()
    if(!owner||!action)return setError('请填写负责人和调整内容')
    const {head,stage,t,end,metric}=item
    try{
      await save({...data.book,plans:[...plans,{head,stage,t,end,metric,owner,action}]})
      setOpen(false)
    }catch{setError('保存失败，请检查浏览器存储。')}
  }}>
    <label>负责人<input name="owner" aria-label="任务负责人" maxLength={40} required defaultValue={item.role}/></label>
    <textarea name="action" aria-label="调整内容" maxLength={400} required rows={2} defaultValue={item.action}/>
    <small>核对相同长度的{names[item.metric]} · 本机记录，不会发送通知</small>
    <div><button className="primary">确认任务</button><button className="link" type="button" onClick={()=>setOpen(false)}>取消</button></div>
    {error&&<span role="alert">{error}</span>}
  </form>
}

type PlanProps={data:Session;history:HistoryItem[];go:(id:string,t:number)=>void;seek:(t:number,span?:Span)=>void}
function Verify({data,history,go,item,update}:Pick<PlanProps,'data'|'history'|'go'> & {item:Plan;update:(item:Plan)=>void}){
  const rooms=candidates(data,history)
  const auto=rooms.find(h=>data.start&&h.start)
  const [target,choose]=useState(item.target??auto?.id??'')
  const selected=rooms.find(h=>h.id===target)
  const [choice,setChoice]=useState(item.at)
  const [options,setOptions]=useState<number[]>([])
  const [pair,setPair]=useState<[Bin,Bin]>()
  const [note,setNote]=useState('')
  const [verdict,setVerdict]=useState(item.verdict??'继续观察')
  const width=item.end-item.t
  const id=selected?.id
  useEffect(()=>{
    let current=true
    setPair(undefined);setOptions([]);setNote('')
    if(!id)return
    async function compare(room:string){
      const s=await window.review.compare(room,30,false)
      if(!current)return
      const valid=matchTimes(item,data,s)
      setOptions(valid)
      if(!valid.length||item.end>data.duration)return setNote('没有同环节、等长的完整窗口，暂不比较。')
      const start=choice??valid[0]
      if(!valid.includes(start))return setNote('原片段已变化，请重新选择对照片段。')
      const a=await window.review.range(data.id,item.t,item.end)
      const b=await window.review.range(room,start,start+width)
      if(current)setPair([a,b])
    }
    void compare(id).catch(()=>{if(current)setNote('对照记录读取失败，请核查该场次。')})
    return ()=>{current=false}
  },[id,choice,data.id,item.t,item.end,item.stage,width,data.duration])
  const start=choice??options[0]
  const key=item.metric
  const a=pair?.[0][key],b=pair?.[1][key]
  const changed=item.verdict&&(target!==item.target||start!==item.at||a!==item.checked?.[0]||b!==item.checked?.[1])
  return <div className="plan-compare">
    <b>下场验证 · {item.stage||'对应时段'} · 各 {lengthLabel(width)}</b>
    {!!rooms.length&&<div className="plan-fields">
      <select aria-label="验证场次" value={id??''} onChange={e=>{setPair(undefined);setChoice(undefined);choose(e.target.value)}}>
        <option value="">选择后续同平台场次</option>
        {rooms.map(h=><option key={h.id} value={h.id}>{h.title} · {h.start||'时间待核'}</option>)}
      </select>
      {options.length>1&&<select aria-label="验证片段" value={start} onChange={e=>{setPair(undefined);setChoice(+e.target.value)}}>
        {options.map(t=><option key={t} value={t}>{time(t)} · {item.stage}</option>)}
      </select>}
    </div>}
    {!selected&&<p>{item.target?'原验证场次不可用，请重新核对。':rooms.length?'开播时间不完整，请手动选择后续场次。':'导入下一场同平台自家直播后，回到这里查看对照。'}</p>}
    {note&&<p>{note}</p>}
    {selected&&!pair&&!note&&<small>正在核对两个窗口…</small>}
    {selected&&pair&&<>
      <p>{names[key]}　{value(key,a)} 与 {value(key,b)}　<b>{compareValue(key,a,b)}</b></p>
      <small>原场与对照场的消耗（元）　{number(pair[0].spend)} / {number(pair[1].spend)}　渠道　{pair[0].channel||'未知'} / {pair[1].channel||'未知'}</small>
      <small>请核对课程、人群、投放和执行时间。默认匹配{item.stage?'首次同名环节':item.end===data.duration?'收尾时段':'相同时间点'}，窗口变化不能单独证明措施有效。</small>
      <div className="plan-fields">
        <button className="link" onClick={()=>go(selected.id,start)}><CirclePlay/>{time(start)} 对照现场</button>
        {a!=null&&b!=null&&<>
          <select aria-label="验证判断" value={verdict} onChange={e=>setVerdict(e.target.value)}>
            {['继续观察','保留做法','调整方案'].map(v=><option key={v}>{v}</option>)}
          </select>
          <button className="outline" onClick={()=>update({...item,target:selected.id,at:start,verdict,checked:[a,b]})}>记录验证结果</button>
        </>}
      </div>
      {changed&&<small>这是新的对照，保存后才会替换原记录。</small>}
    </>}
  </div>
}

export function Plans({data,history,go,seek,save}:PlanProps & Pick<Tracking,'save'>){
  const [error,setError]=useState('')
  const plans=data.book.plans??[]
  if(!plans.length||data.mode==='peer')return null
  async function update(index:number,item?:Plan){
    try{
      setError('')
      const next=plans.slice()
      if(item)next[index]=item
      else next.splice(index,1)
      await save({...data.book,plans:next})
    }catch{setError('任务更新失败，请核对本地存储。')}
  }
  return <section className="box plans">
    <h2><ClipboardCheck/>经营改进任务 <small>本机登记 · {plans.filter(p=>p.verdict).length} / {plans.length} 已验证</small></h2>
    {error&&<span role="alert">{error}</span>}
    {plans.map((item,i)=><article key={item.head+item.t+'-'+item.end}>
      <div className="section-title"><b>{item.owner} · {item.head}</b>
        <button className="link" onClick={()=>seek(item.t,item)}><CirclePlay/>{time(item.t)} 原场证据</button></div>
      <p>{item.action}</p>
      <small>核对指标　{names[item.metric]}　{item.verdict?'已验证 · '+item.verdict:item.work?'已执行，待验证':'待执行'}</small>
      {item.verdict&&item.checked&&<small>验证时　{value(item.metric,item.checked[0])} 与 {value(item.metric,item.checked[1])}　{compareValue(item.metric,...item.checked)}</small>}
      <form className="plan-fields" onSubmit={e=>{
        e.preventDefault()
        const work=String(new FormData(e.currentTarget).get('work')).trim()
        if(work&&item.work!==work)void update(i,{...item,work,verdict:undefined,checked:undefined})
      }}>
        <input name="work" aria-label="实际改动" placeholder="记录实际执行的改动或核查结论" required maxLength={400} defaultValue={item.work}/>
        <button className="outline">{item.work?'更新执行':'记录执行'}</button>
        <button type="button" className="link" onClick={()=>{if(confirm('移除此任务及执行记录？'))void update(i)}}>移除</button>
      </form>
      {item.work&&<Verify data={data} history={history} go={go} item={item} update={next=>void update(i,next)}/>}
    </article>)}
  </section>
}
