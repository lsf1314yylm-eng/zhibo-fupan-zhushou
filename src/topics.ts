import type {Mode, Span} from './types'

export type Scope=Mode|'demo'
type Activity=Span & {base:number;count:number}
type Examples={examples:{t:number;text:string}[];count:number}
export type TopicRow=Span & {
  key:string;text:string;stage:string
  quotes?:(Span & {text:string})[]
  risk?:Activity & {online?:number;enters?:number;leaves?:number};objection?:string;context?:string
  surge?:Activity & {since:number;status:'zero'|'unknown'|'paid'|'conflict';spend:number|null}
  steady?:Activity & {online:number;enters:number;leaves:number}
  pay?:Span & {count:number;kind:'point'|'bucket';stop:number;events?:number}
  intent?:Examples;ask?:Examples;talk?:Activity & Examples
}
export type Room={id:string;title:string;start:string;platform:string;mode?:Mode;items:TopicRow[]}
export type Library={sessions:Room[];stars:string[]}
export type Hit={row:TopicRow;room:Room;index:number}
export type Signal='organic'|'pay'|'intent'|'ask'|'talk'|'steady'|'check'|'paid'
export type Decision='approved'|'rejected'
export const verdicts=['可复用','需调整','证据不足'] as const
export type Verdict=typeof verdicts[number]
export type Review={decision?:Decision;plan?:string;results?:{actual:string;verdict:Verdict}[]}
export type Reviews=Record<string,Review>
export type Category='all'|'star'|'value'|'risk'|'objection'|'planned'|'verified'|Decision|Signal

// Source identity is independent of grouping and sort order. Never store transcript copies.
export function clipId({room,row}:Hit){
  let hash=2166136261
  for(let i=0;i<row.text.length;i++) hash=Math.imul(hash^row.text.charCodeAt(i),16777619)
  return 'clip:'+room.id+':'+row.t+':'+row.end+':'+(hash>>>0).toString(36)
}

export function clipIndex(rooms:Room[]){
  const index=new Map<string,Hit>()
  for(const room of rooms) room.items.forEach((row,i)=>{
    const hit={row,index:i,room}
    index.set(clipId(hit),hit)
  })
  return index
}

export function canFollow(source:Room,target:Room){
  return source.id!==target.id && (!source.start||!target.start||Date.parse(target.start)>Date.parse(source.start))
}

export const reviewKey=(scope:Scope)=>'zhuke-review:topics:v2:'+scope
export function saveReviews(storage:Storage,scope:Scope,reviews:Reviews){
  storage.setItem(reviewKey(scope),JSON.stringify(reviews))
}

export function saveReview(storage:Storage,scope:Scope,id:string,review:Review){
  // Another tab may have updated other clips since this catalogue was opened.
  const latest=JSON.parse(storage.getItem(reviewKey(scope))??'{}')
  saveReviews(storage,scope,{...latest,[id]:review})
}

export function loadReviews(storage:Storage,scope:Scope,rooms:Room[]):Reviews{
  const raw=storage.getItem(reviewKey(scope))
  if(!raw)return {}
  const saved:Reviews=JSON.parse(raw),reviews:Reviews={}
  const clips=clipIndex(rooms)
  for(const [id,entry] of Object.entries(saved)){
    const source=clips.get(id)?.room
    if(!source||!entry) continue
    const review:Review={}
    if(entry.decision==='approved'||entry.decision==='rejected')review.decision=entry.decision
    if(entry.plan==='next'||rooms.some(r=>r.id===entry.plan&&canFollow(source,r)))review.plan=entry.plan
    if(Array.isArray(entry.results)){
      const kept=entry.results.filter(result=>{
        const target=clips.get(result?.actual)?.room
        return target&&canFollow(source,target)&&verdicts.includes(result.verdict)
      })
      if(kept.length)review.results=kept
    }
    if(Object.keys(review).length)reviews[id]=review
  }
  return reviews
}

export function scopedLibrary(scope:Scope,library:Library):Library{
  const sessions=library.sessions.filter(r=>scope==='demo'?r.id==='demo':r.id!=='demo'&&(!r.mode||r.mode===scope))
  if(scope!=='peer') return {...library,sessions}
  return {...library,sessions:sessions.map(room=>({...room,
    items:room.items.map(({surge,steady,risk,pay,...visible})=>visible)
  }))}
}

// Only fold known equivalents. Keep questions, negation, numeric separators and conditions.
function groupKey(row:TopicRow){
  return row.text.normalize('NFKC').trim().replace(/[\s。!,]+$/gu,'')
    .replace(/\s+/gu,' ').replace(/(?<!\d) | (?!\d)/gu,'')
    .replace(/^(?:各位同学|同学们)[,、]?/u,'')
    .replace(/(?:点击|点一下|点开)(?=(?:下方|下面)?的?(?:链接|小黄车|报名入口))/gu,'点')
    .replace(/(?:下面|下方)的?(?=链接|小黄车)/gu,'下方')
    .replace(/(?:可以|支持)(?=分期)/gu,'支持')
    .replace(/(?:课程售价|课程价格)/gu,'课程价格')
    .replace(/(?:看回放|回看课程)/gu,'看回放') || row.key
}

export const highValue=(row:TopicRow)=>!!(row.pay||row.intent||(row.steady&&row.talk))

export function tags(row:TopicRow):Signal[]{
  const status=row.surge?.status
  const result:Signal[]=[]
  if(status==='zero') result.push('organic')
  for(const key of ['pay','intent','ask','talk','steady'] as const) if(row[key]) result.push(key)
  if(status && status!=='zero') result.push(status==='paid'?'paid':'check')
  return result
}

function strength(row:TopicRow,category:Category){
  if(category==='risk')return row.risk!.count-row.risk!.base
  const signals=tags(row)
  const kind=signals.find(k=>k===category)??signals[0]
  if(!kind) return 0
  if(kind==='organic'||kind==='check'||kind==='paid'){
    const s=row.surge!
    return s.count/(s.end-s.t)
  }
  if(kind==='steady') return row.steady!.base-row.steady!.count
  return row[kind]!.count
}

export function groups(rooms:Room[],stars:string[],search:string,category:Category,stage:string,sessionId:string,reviews:Reviews={}){
  const saved=new Set(stars)
  const query=search.trim().toLowerCase()
  const counts:Record<Category,number>={all:0,star:0,value:0,risk:0,objection:0,organic:0,pay:0,intent:0,ask:0,talk:0,steady:0,check:0,paid:0,
    approved:0,rejected:0,planned:0,verified:0}
  const byCategory=new Map<Category,Set<string>>(),byStage=new Map<string,Set<string>>()
  const grouped=new Map<string,Hit[]>()
  const history=new Map<string,Hit[]>()
  for(const room of rooms){
    room.items.forEach((row,index)=>{
      const key=groupKey(row),hit={row,index,room}
      if(!history.has(key)) history.set(key,[])
      history.get(key)!.push(hit)
      if(sessionId && room.id!==sessionId) return
      if(query && ![room.title,row.stage,row.text,row.context,row.objection,...[row.intent,row.ask,row.talk].flatMap(e=>e?.examples.map(c=>c.text)??[])]
        .some(v=>v?.toLowerCase().includes(query))) return
      const labels:Category[]=['all',...tags(row)]
      if(highValue(row)) labels.push('value')
      if(row.risk) labels.push('risk')
      if(row.objection||row.stage==='异议处理') labels.push('objection')
      const id=clipId(hit),review=reviews[id]
      if(saved.has(id)||saved.has(row.key)) labels.push('star')
      if(review?.decision)labels.push(review.decision)
      if(review?.plan)labels.push('planned')
      if(review?.results?.length)labels.push('verified')
      for(const label of labels){
        if(!byCategory.has(label)) byCategory.set(label,new Set())
        byCategory.get(label)!.add(key)
      }
      if(!labels.includes(category)) return
      const branch=category==='objection'&&row.objection||row.stage
      if(!byStage.has(branch)) byStage.set(branch,new Set())
      byStage.get(branch)!.add(key)
      if(stage && branch!==stage) return
      if(!grouped.has(key)) grouped.set(key,[])
      grouped.get(key)!.push(hit)
    })
  }
  for(const [key,set] of byCategory) counts[key]=set.size
  const stages=Array.from(byStage,([name,set]):[string,number]=>[name,set.size])
  const priority:Signal[]=['paid','check','steady','talk','ask','intent','pay','organic']
  const rank=(hit:Hit)=>category==='all'||category==='star'||category==='value'?priority.indexOf(tags(hit.row)[0]):0
  const compare=(a:Hit,b:Hit)=>rank(b)-rank(a)||strength(b.row,category)-strength(a.row,category)
  const items=Array.from(grouped,([key,hits])=>{
    hits.sort(compare)
    return {key,hits,signals:[...new Set(hits.flatMap(h=>tags(h.row)))],
      history:history.get(key)!,total:history.get(key)!.length,sessionCount:new Set(hits.map(hit=>hit.room.id)).size}
  }).sort((a,b)=>compare(a.hits[0],b.hits[0]))
  return {items,counts,stages}
}
