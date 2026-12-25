import {useEffect, useMemo, useRef, useState} from 'react'
import {ArrowLeft, BadgeCheck, BookOpen, ChevronRight, CircleCheck, CircleHelp, CircleX, ClipboardCheck, Copy, Gem, HeartHandshake, HelpCircle, LibraryBig, ListFilter, MessageCircleMore, MessagesSquare, Play, Repeat2, Search, ShoppingBag, Star, TrendingDown, TrendingUp, UsersRound, Wallet} from 'lucide-react'
import {number as fmt} from './types'
import {stamp} from './replay'
import {clipId, clipIndex, groups, loadReviews, reviewKey, saveReview, scopedLibrary, tags, type Scope, type Hit, type Category, type Library, type Review, type Reviews, type Signal, type TopicRow} from './topics'
import {Examples, Reuse, when, sourceName, type Jump} from './TopicReview'

const scopes={own:'自家直播',peer:'同行公开',demo:'演示数据'}
const categories={
  all:['全部话术',LibraryBig],value:['高价值候选',Gem],risk:['流失风险',TrendingDown],objection:['异议与顾虑',MessagesSquare],
  organic:['零消耗进人',TrendingUp],pay:['付款前话术',ShoppingBag],intent:['购买意向',HeartHandshake],
  ask:['售前咨询',HelpCircle],talk:['互动升温',MessageCircleMore],steady:['低流失',UsersRound],
  check:['投流待核',CircleHelp],paid:['有投流进人',Wallet],
  star:['我的收藏',Star],approved:['已通过',CircleCheck],rejected:['已拒绝',CircleX],
  planned:['待验证',Repeat2],verified:['已验证',ClipboardCheck]
} as const
const privateKinds:Category[]=['organic','pay','risk','steady','check','paid']
const tips={
  value:'有支付、意向或互动伴低流失',risk:'离开强度达到此前 2 倍',
  objection:'定位价格、时间等顾虑',planned:'关联后续场次，核对原话',
  intent:'出现购买或报名意向',talk:'评论量达到近期 2 倍'
} as const
const highlights=['value','risk','objection','planned'] as const
const publicKinds=['intent','talk','objection','planned'] as const
const percent=(n:number)=>fmt(n*100)+'%'
const scopeKeys=Object.keys(scopes) as Scope[]
const categoryKeys=Object.keys(categories) as Category[]

function Evidence({row,kind,go}:{row:TopicRow;kind:Signal|'risk';go:(t:number)=>void}){
  const [title,Icon]=categories[kind]
  const {surge:s,pay:p}=row
  const r=kind==='risk'?row.risk:kind==='steady'?row.steady:undefined
  const comments=kind==='talk'||kind==='intent'||kind==='ask'?row[kind]:undefined
  const span=kind==='pay'?p:r??(kind==='talk'?row.talk:comments?undefined:s)
  return <div className="topic-signal" data-kind={kind}>
    <div className="topic-line"><b><Icon/>{title}</b>
      {span && <button onClick={()=>go(span.t)} title="定位到这段记录"><time>{when(span)}</time><ChevronRight/></button>}</div>
    {s && span===s && <>
      <p>{s.end-s.t} 秒进入 <strong>{fmt(s.count)} 人次</strong>　此前同期中位数 {fmt(s.base)}{s.base>0?' · '+fmt(s.count/s.base)+' 倍':''}</p>
      <small>{stamp(s.since)} 至 {stamp(s.end)}　
        {kind==='organic'?'投流消耗 ¥0 · 已覆盖前 60 秒':kind==='paid'?'有投流消耗'+(s.spend!=null?' ¥'+fmt(s.spend):''):
          s.status==='conflict'?'有付费来源或投流场记，需核对':'缺少连续可信的消耗明细，请补传后台表'}</small>
    </>}
    {p && kind==='pay' && <>
      <p>截至 {stamp(p.stop)}，记录到 <strong>{fmt(p.count)} 单</strong>{p.events!=null&&' · '+fmt(p.events)+' 条支付记录'}</p>
      <small>{p.kind==='point'?'上方为首次支付时间，距原话'+fmt(p.t-row.end)+' 秒。':'每个完整统计区间算一条记录。上方为首个有支付的区间，无法确定逐笔时间。'}</small>
    </>}
    {r && <>
      <p>离开强度 <strong>{percent(r.count)}</strong>　此前同期中位数 {percent(r.base)}</p>
      {r.leaves!=null&&r.online!=null&&r.enters!=null&&<small>离开 {fmt(r.leaves)} ÷（期初在线 {fmt(r.online)} + 进入 {fmt(r.enters)}）</small>}
    </>}
    {comments && <>
      {kind==='talk'?<p>30 秒内 <strong>{fmt(comments.count)} 条</strong>评论　此前中位数 {fmt(row.talk!.base)} 条</p>:
        <p>随后 60 秒内 <strong>{fmt(comments.count)} 条</strong>{kind==='ask'?'咨询':'意向评论'}{comments.count>3?' · 展示前 3 条':''}</p>}
      {comments.examples.map((comment,i)=><button className="topic-comment" key={i} onClick={()=>go(comment.t)}>
        <time>{stamp(comment.t)}</time>{comment.text}</button>)}
    </>}
  </div>
}

function Detail({hit,category,replay,star,toggle,review,save}:{hit:Hit;category:Category;replay:Jump;star:boolean;toggle:()=>void;review:Review;save:(value:Review)=>void}){
  const {room,row,index}=hit
  const [copy,setCopy]=useState('复制原话')
  const signals:(Signal|'risk')[]=tags(row)
  if(row.risk)signals.push('risk')
  signals.sort((a,b)=>Number(b===category)-Number(a===category))
  const go=(t:number)=>replay(room.id,t)
  return <>
    <div className="topic-line topic-at"><span>{row.context||row.stage}</span><time>{when(row)}</time>
      <button onClick={toggle} aria-pressed={star} className="topic-pin"><Star fill={star?'currentColor':'none'}/>{star?'已收藏':'收藏'}</button></div>
    <blockquote>{row.text}</blockquote>
    {!!row.quotes?.length&&<details className="topic-quotes">
      <summary>逐句回看 · {row.quotes.length} 句</summary>
      {row.quotes.map((q,i)=><button key={i} onClick={()=>go(q.t)}><time>{when(q)}</time>{q.text}</button>)}
    </details>}
    <div className="tools">
      <button className="primary" onClick={()=>go(row.t)}><Play/>回看原话</button>
      <button className="outline" onClick={async()=>{
        try{await navigator.clipboard.writeText(row.text);setCopy('已复制')}catch{setCopy('请手动复制')}
      }}><Copy/>{copy}</button>
    </div>
    <div className="topic-review">
      <small>本段审核</small>
      {(['approved','rejected'] as const).map(k=><button key={k} aria-pressed={review.decision===k}
        onClick={()=>save({...review,decision:review.decision===k?undefined:k})}>
        {k==='approved'?<><CircleCheck/>通过</>:<><CircleX/>拒绝</>}
      </button>)}
      <small>{review.decision?categories[review.decision][0]:'待审核'}</small>
    </div>
    {row.end===row.t && <small>仅有原话起点，后续记录从该时间起匹配，需回听确认先后。</small>}
    <h3><BadgeCheck/>本次证据</h3>
    {row.objection&&<div className="topic-signal" data-kind="objection">
      <div className="topic-line"><b><MessagesSquare/>异议线索 · {row.objection}</b>
        <button onClick={()=>go(row.end)}>回看段后评论<ChevronRight/></button></div>
      <small>根据片段结束后 60 秒内的评论归类，请核对原意。</small>
    </div>}
    {signals.map(kind=><Evidence key={kind} row={row} kind={kind} go={go}/>)}
    {!signals.length&&!row.objection && <p className="muted">本段暂无匹配信号，可回看原话核对上下文。</p>}
    <small>时间相邻仅供复盘，不能证明因果关系。</small>
    {room.items.length>1&&<details className="topic-context"><summary>回看前后片段</summary>{[index-1,index+1].map(i=>room.items[i] &&
      <button key={i} onClick={()=>go(room.items[i].t)}><small>{i<index?'上一段':'下一段'}　{stamp(room.items[i].t)}</small>{room.items[i].text}</button>)}</details>}
  </>
}

export function Rules({peer}:{peer:boolean}){
  return <div className="topic-rules box">
    <p><b>切段与归组</b>　每段最多 6 句相邻原话，间隔不超过 12 秒，合并后跨度不超过 45 秒。出现购买意向{!peer&&'或逐笔支付'}时从下一句另起一段。箭头表示销售环节的变化。</p>
    <p>仅合并文字相同或少量同义替换的表达，保留金额、条件与否定。分类按组计数，同组可有多次出现。审核、收藏和验证针对选中的原始片段。</p>
    <p><b>高价值候选</b>　{peer?'出现购买意向。':'出现支付、购买意向，或同时出现互动升温和低流失。'}正反例优先选用人工通过与拒绝的片段，其次参考同组或同环节的信号。</p>
    {!peer && <>
      <p><b>零消耗进人</b>　30 秒进入至少 20 人次或 60 秒至少 40 人次，并达到此前 3 至 5 个同长度完整时段中位数的 2 倍。高峰及之前 60 秒的消耗须有完整非 OCR 记录且为零，存在付费来源或投放动作时单独标记。仍可能有早期投流的延迟影响。</p>
      <p><b>离开强度</b>　离开人数除以期初在线与进入之和，分母至少为 30。流失风险要求强度至少 15%，且达到此前中位数的 2 倍或以上。低流失要求不超过此前中位数的一半。</p>
    </>}
    <p><b>信号归属</b>　片段结束后 60 秒内的每条意向或提问{!peer&&'，以及 180 秒内的每笔支付或完整支付区间'}，只关联到最近已结束的片段一次。互动升温要求 30 秒内至少 5 条评论且达到此前中位数的 2 倍。每类评论最多展示前 3 条。</p>
    <p>评论分类可能误判，缺失数据不补零。时间关联不能证明因果关系，复用结论由你核对后记录，仅保存在本浏览器。</p>
  </div>
}

export function Topics({initialScope,back,replay,revision=0}:{initialScope:Scope;back:()=>void;replay:Jump;revision?:number}){
  const [scope,setScope]=useState(initialScope)
  const [rules,setRules]=useState(false)
  return <div className="topics">
    <header>
      <div><div className="eyebrow"><span>本地话术 Agent</span><i/>复盘后自动归档{scope==='demo'&&<em>合成演示</em>}</div><h1>话题库</h1></div>
      <div className="tools">
        <div className="toggle">{scopeKeys.map(k=><button key={k} aria-pressed={scope===k} onClick={()=>setScope(k)}>{scopes[k]}</button>)}</div>
        <button className="link" aria-expanded={rules} onClick={()=>setRules(!rules)}><CircleHelp/>收录规则</button>
        <button className="outline" onClick={back}><ArrowLeft/>返回复盘</button>
      </div>
    </header>
    {rules && <Rules peer={scope==='peer'}/>}
    <Catalog key={scope} scope={scope} replay={replay} revision={revision}/>
  </div>
}

function Catalog({scope,replay,revision}:{scope:Scope;replay:Jump;revision:number}){
  const [library,setLibrary]=useState<Library>()
  const [error,setError]=useState('')
  const [reviews,setReviews]=useState<Reviews>({})
  useEffect(()=>{
    let active=true
    let local:Library
    function sync(event?:StorageEvent){
      if(event&&event.key!==null&&event.key!==reviewKey(scope))return
      try{
        setReviews(loadReviews(window.localStorage,scope,local.sessions))
        setError('')
      }catch{setError('本机审核记录无法读取，请检查浏览器存储。仍可浏览原话。')}
    }
    window.review.library(scope).then(data=>{
      if(!active)return
      local=scopedLibrary(scope,data)
      sync()
      setLibrary(local)
      window.addEventListener('storage',sync)
    }).catch(e=>{if(active)setError(String(e))})
    return ()=>{
      active=false
      window.removeEventListener('storage',sync)
    }
  },[scope,revision])
  if(!library)return <p role="status">{error||'正在整理本机话术…'}</p>
  return <TopicBrowser {...{scope,replay,library,reviews,setReviews}} storageError={error}
    setStars={stars=>setLibrary(prev=>prev&&{...prev,stars})}/>
}

export function TopicBrowser({scope,replay:jump,library,reviews,setReviews,setStars,storageError=''}:{
  scope:Scope;replay:Jump;library:Library;reviews:Reviews;storageError?:string
  setReviews:(reviews:Reviews)=>void;setStars:(stars:string[])=>void
}){
  const {sessions,stars}=library
  const [error,setError]=useState('')
  const [query,setQuery]=useState('')
  const [room,setRoom]=useState('')
  const [category,setCategory]=useState<Category>('all')
  const [stage,setStage]=useState('')
  const [key,setKey]=useState('')
  const [which,setWhich]=useState('')
  const [limit,setLimit]=useState(30)
  const list=useRef<HTMLDivElement>(null)
  const detail=useRef<HTMLDivElement>(null)
  const peer=scope==='peer'
  const clips=useMemo(()=>clipIndex(sessions),[sessions])
  const {items,counts,stages}=useMemo(()=>groups(sessions,stars,query,category,stage,room,reviews),
    [sessions,stars,query,category,stage,room,reviews])
  const current=items.find(i=>i.key===key)??items[0]
  const record=current?.history.find(h=>clipId(h)===which)??current?.hits[0]
  const id=record?clipId(record):''
  const review=reviews[id]??{}
  const matched=new Set(current?.hits)
  const others=current?.history.filter(h=>!matched.has(h))??[]
  const favorite=(h:Hit)=>stars.includes(clipId(h))||stars.includes(h.row.key)
  function replay(sessionId:string,t:number){
    // Keep the implicit first selection even if the new signals change the ranking.
    setKey(current.key)
    setWhich(id)
    jump(sessionId,t)
  }
  function select(value='',n=''){
    setKey(value);setWhich(n)
    detail.current?.scrollTo(0,0)
  }
  function filter(next:Category,sub=''){
    setCategory(next);setStage(sub);setLimit(30);select()
    list.current?.scrollTo(0,0)
  }
  async function toggle(){
    const phrase=stars.includes(record.row.key)?record.row.key:id,saved=!stars.includes(phrase)
    try{
      await window.review.star(scope,phrase,saved)
      setStars(saved?[...stars,phrase]:stars.filter(s=>s!==phrase))
      if(category==='star') select()
      setError('')
    }catch(e){setError(String(e))}
  }
  function save(next:Review){
    if(storageError)return
    try{
      saveReview(window.localStorage,scope,id,next)
      setReviews(loadReviews(window.localStorage,scope,sessions))
      setError('')
      if(category==='planned'&&review.plan&&!next.plan){
        setCategory(next.results!==review.results?'verified':'all')
        setStage('')
        setKey(current.key)
        setWhich(id)
      }
    }catch{setError('保存失败，请检查浏览器本地存储空间或权限。')}
  }
  function option(hit:Hit){
    const value=clipId(hit),entry=reviews[value]
    const labels=[entry?.decision&&categories[entry.decision][0],entry?.plan&&'待验证',entry?.results?.length&&'已验证']
    return <option key={value} value={value}>{[when(hit.row),sourceName(hit.room),...labels].filter(Boolean).join(' · ')}</option>
  }
  return <>
    {(storageError||error) && <div className="alert" role="alert">{storageError||error}</div>}
    <div className="topic-stats">{(peer?publicKinds:highlights).map(k=>{
      const [label,Icon]=categories[k]
      return <button className="box" data-kind={k} aria-pressed={category===k} key={k} onClick={()=>filter(k)}>
        <span><Icon/>{label}</span><strong>{fmt(counts[k])}<small> 组</small></strong><small>{tips[k]}</small></button>
    })}</div>
    <div className="topic-line topic-filter">
      <label><Search/><input type="search" aria-label="搜索话术" placeholder="搜索原话、环节、场次或示例评论" value={query}
        onChange={e=>{setQuery(e.target.value);filter(category)}}/></label>
      <select aria-label="筛选场次" value={room} onChange={e=>{setRoom(e.target.value);filter(category)}}>
        <option value="">全部场次（{sessions.length}）</option>
        {sessions.map(s=><option value={s.id} key={s.id}>{sourceName(s)}</option>)}</select>
      <small>共 <b>{fmt(counts.all)}</b> 组 · 相近表达归组</small>
    </div>
    <div className="topic-grid box">
      <div className="topic-tree">
        <h2><ListFilter/>信号分类</h2>
        {categoryKeys.filter(k=>!peer||!privateKinds.includes(k)).map(k=>{
          const [name,Icon]=categories[k]
          return <div key={k}>
            <button data-category={k} aria-current={category===k} onClick={()=>filter(k)}><Icon/>{name}<small>{fmt(counts[k])}</small></button>
          </div>
        })}
      </div>
      <div className="topic-results" ref={list}>
        <h2>{category==='objection'?'异议主题':'销售环节'}<ChevronRight/>{stage||categories[category][0]}<small>{items.length} 组</small></h2>
        {stages.length>0&&<div className="topic-branches">
          {stages.map(([s,n])=><button key={s} aria-current={stage===s} onClick={()=>filter(category,s===stage?'':s)}>{s}<small>{fmt(n)}</small></button>)}
        </div>}
        {items.slice(0,limit).map(({key,hits,signals})=>{
          const lead=hits[0].row
          const labels:Category[]=[]
          const entry=reviews[clipId(hits[0])]
          if(entry?.decision)labels.push(entry.decision)
          if(entry?.plan)labels.push('planned')
          if(entry?.results?.length)labels.push('verified')
          if(hits.some(h=>h.row.risk))labels.push('risk')
          if(hits.some(h=>h.row.objection))labels.push('objection')
          labels.push(...signals)
          return <button key={key} aria-current={key===current.key} onClick={()=>{
            select(key)
            if(window.innerWidth<=760)detail.current?.scrollIntoView({block:'start'})
          }}>
            <div className="topic-line"><small>{lead.objection||lead.stage}</small>{hits.some(favorite)&&<Star fill="currentColor"/>}<small>{hits.length} 次</small></div>
            <p>{lead.text}</p>
            {labels.slice(0,3).map(tag=><span data-kind={tag} key={tag}>{categories[tag][0]}</span>)}
            {labels.length>3&&<small> +{labels.length-3}</small>}
          </button>
        })}
        {limit<items.length && <button className="link" onClick={()=>setLimit(limit+30)}>加载更多 · 还有 {items.length-limit} 组</button>}
      </div>
      <div className="topic-detail" ref={detail}>
        {record?<>
          <div className="topic-line"><h2><BookOpen/>完整话术</h2><small>
            出现 {current.total} 次 · {current.sessionCount} 场匹配 {current.hits.length} 次</small></div>
          <select value={id} aria-label="出现记录" onChange={e=>select(current.key,e.target.value)}>
            {current.hits.map(option)}
            {!!others.length&&<optgroup label="同组其他来源（筛选范围外）">{others.map(option)}</optgroup>}
          </select>
          {!matched.has(record)&&<em>正在查看筛选范围外的同组来源</em>}
          <small className="topic-origin">{sourceName(record.room)}</small>
          <Detail key={id} hit={record} star={favorite(record)} {...{category,replay,toggle,review,save}}/>
          <Examples key={'examples'+id} hit={record} history={current.history} {...{clips,reviews,replay}}/>
          <Reuse key={id+review.plan} hit={record} rooms={sessions} {...{clips,review,save,replay}}/>
        </>:<div className="topic-empty"><LibraryBig/><h2>暂无匹配话术</h2>
          <p>{!sessions.length?'导入带原声的录像或字幕，生成复盘后自动入库。':query?'试试其他关键词，或清空搜索再查看。':
            category==='star'?'在原话右上方点击收藏，就能在这里找到它。':category==='organic'?'需要独立进入人数和连续的零消耗记录。可先查看「投流待核」，或在复盘页补传后台表。':
            category==='planned'?'在原话下方选择后续场次，点击「加入复用计划」。':category==='verified'?'从「待验证」关联实际复用片段，保存人工结论后即可查看。':
            category==='pay'?'需要带时间的支付记录。可在复盘页补传订单表。':category==='all'?'请确认已导入话术、字幕或开启本地语音转写。':'当前场次没有符合规则的记录，可查看全部话术或补传数据。'}</p>
          {(category!=='all'||query||room)&&<button className="link" onClick={()=>{filter('all');setQuery('');setRoom('')}}>清除筛选</button>}
        </div>}
      </div>
    </div>
  </>
}
