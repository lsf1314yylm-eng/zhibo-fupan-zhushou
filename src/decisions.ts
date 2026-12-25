import {number,time,trusted,type Bin,type HistoryItem,type Session,type Span} from './types'
import {allMarkers} from './reviewEvidence'

export type Measure='enters'|'leaves'|'orders'|'comments'|'rate'|'net'
const units={enters:'人次',leaves:'人次',orders:'单',comments:'条',rate:'%',net:'人'}
export const names={enters:'进入',leaves:'离开',orders:'支付',comments:'评论',rate:'流失强度',net:'在线净变化'}
const labels={enters:'进人最集中',leaves:'掉人最集中',orders:'成交最密集',comments:'互动最密集',rate:'流失强度最高',net:'在线波动最大'}
export type Decision=Span & {head:string;fact:string;why:string;role:string;action:string;metric:Measure;stage:string}
export type Event=Decision & {kind:Measure;value:string;metrics:Bin}
export type Plan=Pick<Decision,'t'|'end'|'stage'|'metric'|'head'|'action'> & {
  owner:string;work?:string;target?:string;at?:number;verdict?:string;checked?:[number,number]
}
export const samePlan=(a:Span & {head:string},b:Span & {head:string})=>a.head===b.head&&a.t===b.t&&a.end===b.end
export function value(key:Measure,n?:number|null){
  return n==null?'—':number(key==='rate'?Math.round(n*1000)/10:n)+units[key]
}
export const lengthLabel=(width:number)=>width%60===0?width/60+' 分钟':number(width)+' 秒'
export function events(data:Session):Event[]{
  const keys:Measure[]=data.mode==='own'?['enters','leaves','orders','rate','comments','net']:['comments','net']
  return keys.flatMap(kind=>{
    const p=data.report.ranks[kind]?.[0]
    if(!p)return []
    const loss=kind==='leaves'||kind==='rate'
    const metric=loss&&p.metrics.rate!=null?'rate':kind
    const stage=p.stage==='未识别'?'':p.stage
    const ads=p.metrics.spend
    const action=kind==='enters'?'拆开推荐与付费来源，复测同一环节的进场和流失强度。':
      kind==='orders'?'回查支付前 3 分钟的讲解，保留一个卖点，下一场对照同一环节的支付单数。':
      loss&&stage==='公布价格'?'报价前展示交付清单和适用人群，对照流失强度与同期支付。':p.advice
    const why=kind==='enters'?(ads==null?'缺少同段消耗，不能确认是否投放。':ads>0?'同期消耗 ¥'+number(ads)+'，需分开核对渠道与讲解的影响。':'本段消耗为零，仍需排查早先投放和推荐延迟。'):
      kind==='orders'?'支付可能滞后。对照前一轮讲解和优惠生效时间，不能把订单归给单句话术。':p.reason
    return [{t:p.t,end:p.end,kind,head:labels[kind],metric,metrics:p.metrics,stage,action,why,
      value:value(kind,p.value),fact:p.fact,role:kind==='enters'?'投流':loss?'主播':'运营'}]
  })
}

export function context(data:Session,span:Span){
  const rows=trusted(data)
  const inside=(t:number)=>t>=span.t&&(t<span.end||t===span.end&&t===data.duration)
  const from=Math.max(0,span.t-180)
  const prior=rows.filter(r=>r.text&&r.t>=from&&r.t<span.t).slice(-2)
  const quotes=rows.filter(r=>r.text&&inside(r.t)).slice(0,3)
  const comments=rows.filter(r=>r.comment&&inside(r.t))
  const marks=allMarkers(data).filter(m=>m.t>=from&&m.t<span.end)
  const recent=data.report.stages.filter(s=>s.t<span.t&&s.end>from).slice(-3)
  return {prior,quotes,comments,marks,recent}
}

export function diagnose(data:Session,forceDecline=false):Decision{
  const {diagnosis:d}=data.report
  const own=data.mode==='own'
  // Small changes stay in the detailed report. They shouldn't displace a larger event.
  if(d&&(forceDecline||d.startOnline-d.endOnline>=Math.max(5,d.startOnline*.1)||!events(data).length)){
    const a=own?d.before:null,b=own?d.after:null
    const drop=d.startOnline-d.endOnline
    const evidence='后段在线净少 '+number(drop)+' 人。'
    const pay=a?.orders!=null&&b?.orders!=null?'支付从 '+number(a.orders)+' 单变为 '+number(b.orders)+' 单。':''
    const common={t:d.t,end:d.end,stage:'',fact:evidence+pay}
    if(a?.enters==null||b?.enters==null||a.leaves==null||b.leaves==null)
      return {...common,head:'在线下降，进出原因待核对',metric:'net',role:'运营',
        why:'缺少可对照的完整进出记录，在线差值只能说明规模变化。',
        action:own?'补充同期进出明细和渠道记录，再判断应调整引流还是讲解。':'对照在线波动前后的公开话术与评论。'}
    const incoming=b.enters-a.enters,outgoing=b.leaves-a.leaves
    const lower=incoming < -a.enters*.1,more=outgoing>a.leaves*.1
    const turn=incoming>a.enters*.1&&more
    const traffic=lower&&!more
    const head=traffic?'进场减少，先查流量来源':turn?'观众更替加快，先查流量承接':
      more?(lower?'进场减少、离场增加，分开排查':'离场增加，先查讲解与人群匹配'):'在线回落，先核对进出和成交节奏'
    const ad=a.spend==null||b.spend==null?'消耗记录有缺口，投放变化待查。':
      traffic&&b.spend<a.spend?'投流消耗同步下降，需核对付费渠道占比。':
      '消耗从 ¥'+number(a.spend)+' 变为 ¥'+number(b.spend)+'。'
    const why=ad+(b.orders!=null&&a.orders!=null&&b.orders>a.orders?'支付增加也可能来自前一轮讲解后的延迟下单。':
      '渠道、人群和讲解都可能影响表现，不能据此判定个人责任。')
    return {...common,head,why,role:traffic?'投流':'运营',metric:traffic?'enters':more?'rate':'net',
      action:traffic?'按渠道拆开付费和推荐进场，核查调价与预算记录，再决定是否调整投放。':
      more?'对照流失高峰的来源和评论，保持投放相近，只调整一处讲解再比较。':'对照进出明细和环节顺序，核对两段受众是否相近。'}
  }
  const list=events(data)
  const main=list.find(e=>e.kind==='rate'&&e.end-e.t<data.duration&&e.metrics.online!=null&&e.metrics.enters!=null&&
     e.metrics.online+e.metrics.enters>=30&&e.metrics.rate!=null&&e.metrics.rate>=.15)
     ??list.find(e=>e.kind==='orders')??list[0]
  if(main)return {...main,head:(main.stage?main.stage+' · ':'')+main.head, fact:time(main.t)+' 起，'+lengthLabel(main.end-main.t)+'内，'+names[main.kind]+' '+main.value+'。'}
  const clip=data.briefs?.[0]
  if(clip?.title==='核对讲解内容')return {t:clip.t,end:clip.end,stage:'',metric:'comments',role:clip.role,
    head:clip.context==='其他话术'?'先核对主播讲解':'回看'+clip.context,
    fact:'“'+clip.quotes.map(q=>q.text).join(' ').slice(0,125)+'”',
    why:'只采到讲解，无法判断观众是否买单。',
    action:own?'对齐弹幕与付款记录，再看这段话之后观众问了什么、是否成交。':'补充公开弹幕，核对这段之后的问题。'}
  if(clip)return {t:clip.t,end:clip.end,stage:'',head:clip.title,fact:clip.fact,why:clip.reason,role:clip.role,action:clip.advice,metric:'comments'}
  return {head:'可比证据不足',fact:'暂时没有足够的连续记录来判断关键变化。',why:'缺失的数据不会当成零。',role:'运营',
    action:own?'补充带时间的原话、评论与后台记录，再核对开播时间。':'补充带时间的原话和公开评论。',metric:'comments',stage:'',t:0,end:0}
}

export function answer(s:Session,question:string):{text:string;span?:Span}{
  const q=question.trim(),d=diagnose(s,/后半|后段|越来越少|在线.*[降少]/.test(q)),list=events(s),issue=s.report.issues[0]
  if(/上月|个月|未来|预测|利润|工资|奖金|去年|上周|明年|昨天|上场/.test(q))return {text:'暂不支持跨场预测或财务推算，请询问本场记录。'}
  if(/下场|下一场|怎么改|谁来|谁负责/.test(q))return {text:d.role+'先跟进。'+d.action,span:d}
  if(/关心|顾虑|异议|担心|观众.*问/.test(q))
    return {text:issue?'提及最多的是「'+issue.name+'」，共 '+issue.count+' 条评论。其中 '+issue.answered+' 条在随后两分钟内有相关讲解，是否解决需回听。'+issue.advice:'缺少可分类的观众评论。',
      span:issue?.t!=null?{t:issue.t,end:Math.min(issue.t+120,s.duration)}:undefined}
  if(/购买意愿|购买意向|报名意愿|意向用户/.test(q)){
    const c=s.briefs?.find(x=>x.fact.includes('报名或购买意向'))
    return c?{text:'本场一个意向片段。'+c.fact+'。只能统计发言，无法确认独立人数。',span:c}:{text:'缺少可核对的购买意向评论。'}
  }
  if(/保留|复用|好话术|哪些话术|值得学/.test(q)){
    const c=s.briefs?.find(x=>x.paidAt!=null||/意向|低流失|复用互动/.test(x.title))
    if(!c)return {text:'缺少能支持复用的话术证据。'}
    return {text:'候选原话「'+c.quotes.map(r=>r.text).join(' ').slice(0,130)+'」。'+c.fact+'。下场再验证。',span:c}
  }
  if(/后半|后段|越来越少|在线.*[降少]|核心|最大问题/.test(q))
    return !s.report.diagnosis&&!/核心|最大问题/.test(q)?{text:'未检测到有可比采样的后段在线下降。'}:{text:d.fact+d.why+d.action,span:d}
  if(/投流|消耗|投放/.test(q)&&!/进场|进人/.test(q)){
    if(s.mode==='peer')return {text:'公开数据无法核对投流消耗。'}
    const amount=s.report.summary.spend,ads=s.report.ranks.ads?.[0]
    return {text:amount==null?'缺少完整消耗记录。':'本场记录消耗 ¥'+number(amount)+'。'+(ads?'消耗最高的片段在 '+time(ads.t)+'。请核对投流场记与渠道。':''),span:ads}
  }
  const kind=/成交|订单|支付/.test(q)?'orders':/流失|掉人|离开/.test(q)?'leaves':/进人|进场|流量/.test(q)?'enters':null
  if(kind){
    if(s.mode==='peer')return {text:'公开数据无法核对内部经营明细。'}
    const e=list.find(item=>item.kind===kind)
    const total=kind==='orders'&&s.report.summary.orders!=null?'本场记录支付 '+number(s.report.summary.orders)+' 单。':''
    return e?{text:total+time(e.t)+' '+e.head+'。'+e.fact+e.why,span:e}:{text:total||'缺少可定位的'+names[kind]+'记录。'}
  }
  return {text:'暂不支持这个问题。可以问本场的在线变化、进场、流失、成交、观众顾虑或下场调整。'}
}

export function candidates(source:HistoryItem,history:HistoryItem[]){
  if(source.id==='demo'||source.mode!=='own')return []
  return history.filter(h=>h.id!=='demo'&&h.id!==source.id&&h.mode==='own'&&h.platform===source.platform&&
    (!h.start||!source.start||Date.parse(h.start)>Date.parse(source.start)))
    .sort((a,b)=>(Date.parse(a.start)||Infinity)-(Date.parse(b.start)||Infinity))
}
export function matchTimes(item:Plan,source:Session,target:Session){
  const width=item.end-item.t
  if(!item.stage){
    const t=item.end===source.duration?target.duration-width:item.t
    return t>=0&&t+width<=target.duration?[t]:[]
  }
  const scene=source.report.stages.find(s=>s.name===item.stage&&s.t<item.end&&s.end>item.t)
  if(!scene)return []
  const offset=item.t-scene.t
  return target.report.stages.filter(s=>s.name===item.stage&&s.t+offset<s.end)
    .map(s=>Math.round((s.t+offset)*1000)/1000).filter(t=>t>=0&&t+width<=target.duration)
}
export function compareValue(key:Measure,a?:number|null,b?:number|null){
  if(a==null||b==null)return '证据不足，暂不比较'
  const change=b-a
  if(!change)return '持平'
  return key==='rate'?(change>0?'上升 ':'下降 ')+number(Math.abs(change)*100)+' 个百分点':
    (change>0?'增加 ':'减少 ')+number(Math.abs(change))+' '+units[key]
}
