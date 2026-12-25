import {useState} from 'react'
import {time,number,trusted,type Session} from './types'

type Point={t:number;v:number|null|undefined}
type Curve={name:string;unit:string;color:string;points:Point[]}
function MiniCurve({curve,duration,seek}:{curve:Curve;duration:number;seek:(t:number)=>void}){
  const {points,name,unit,color}=curve
  const [cursor,setCursor]=useState<number>()
  const good=points.filter((p):p is {t:number;v:number}=>p.v!=null&&Number.isFinite(p.v))
  if(!good.length)return null
  const peak=good.reduce((a,b)=>b.v>a.v?b:a)
  const low=good.reduce((a,b)=>Math.min(a,b.v),0)
  const hi=Math.max(peak.v,0)
  const x=(t:number)=>t/Math.max(1,duration)*400
  const y=(v:number)=>80-74*(v-low)/(hi-low||1)
  const closest=(t:number)=>good.reduce((a,b)=>Math.abs(b.t-t)<Math.abs(a.t-t)?b:a)
  const focus=cursor==null?peak:closest(cursor)
  const d=points.map(({t,v},i)=>v==null?'':((i&&points[i-1].v!=null?'L':'M')+x(t).toFixed(2)+' '+y(v).toFixed(2))).join(' ')
  return <div className="metric-card" data-curve={name}>
    <div><b style={{color}}>{name}（{unit}）</b><span>{cursor==null?'峰值 ':''}{number(focus.v)} · {time(focus.t)}</span></div>
    <button type="button" aria-label={name+'，回看 '+time(focus.t)}
      onPointerMove={e=>{const box=e.currentTarget.getBoundingClientRect();setCursor((e.clientX-box.left)/box.width*duration)}}
      onPointerLeave={()=>setCursor(undefined)}
      onClick={e=>{
        const box=e.currentTarget.getBoundingClientRect()
        seek(e.detail?closest((e.clientX-box.left)/box.width*duration).t:focus.t)
      }}>
      <svg viewBox="0 0 400 86" preserveAspectRatio="none" role="img" aria-label={name+'变化'}>
        <path d={'M0 6H400M0 '+y(0)+'H400'} stroke="#d8dfe9" strokeDasharray="4 4"/>
        <path d={d} fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round"/>
        {points.map((p,i)=>p.v!=null&&points[i-1]?.v==null&&points[i+1]?.v==null&&<circle key={i} cx={x(p.t)} cy={y(p.v)} r="3" fill={color}/>)}
        <path d={'M'+x(focus.t)+' 3V83'} stroke={color} strokeDasharray="2 2"/>
        <circle cx={x(focus.t)} cy={y(focus.v)} r="4" fill={color}/>
      </svg>
      <span className="metric-max">{number(hi)}</span><span className="metric-min">{number(low)}</span>
    </button>
    <div><time>00:00:00</time><small>开播后时间</small><time>{time(duration)}</time></div>
  </div>
}
export function RoleCurves({data,view,seek}:{data:Session;view:string;seek:(t:number)=>void}){
  if(view==='经营视角')return null
  const technical=view==='技术推流',ads=view==='投流视角'
  const curves:Curve[]=[]
  const bins=data.report.bins
  const add=(name:string,unit:string,color:string,value:(bin:typeof bins[number])=>Point['v'])=>{
    curves.push({name,unit,color,points:bins.map(b=>({t:b.t,v:value(b)}))})
  }
  if(technical){
    const rows=trusted(data).filter(r=>r.bitrate!=null||r.fps!=null||r.dropPct!=null||r.outages!=null)
    for(const [k,name,unit,color] of [['bitrate','推流码率','kbps','#225ddd'],['fps','帧率','fps','#008675'],
      ['dropPct','丢帧率','%','#de4b30'],['outages','断流次数','次','#9037cd']] as const){
      curves.push({name,unit,color,points:rows.map(r=>({t:r.t,v:r[k]}))})
    }
  }else if(ads){
    add('投流消耗','元','#bb3079',b=>b.spend)
    add('进入','人次','#225ddd',b=>b.enters)
    add('每次进场消耗','元/人次','#207284',b=>b.spend!=null&&b.enters?b.spend/b.enters:null)
    add('支付订单','单','#c88709',b=>b.orders)
    add('每单消耗','元/单','#7b43ae',b=>b.spend!=null&&b.orders?b.spend/b.orders:null)
    add('支付金额','元','#008675',b=>b.revenue)
    add('支付 / 消耗','倍','#36548e',b=>b.revenue!=null&&b.spend?b.revenue/b.spend:null)
  }else{
    add('在线人数','人','#008675',b=>b.online)
    add('弹幕互动','条','#9037cd',b=>b.comments)
    add('在线净变化','人','#40536e',b=>b.net)
    if(data.mode==='own'){
      add('进入','人次','#225ddd',b=>b.enters)
      add('离开','人次','#de4b30',b=>b.leaves)
      add('离开强度','%','#ad3566',b=>b.rate==null?null:b.rate*100)
      add('支付订单','单','#c88709',b=>b.orders)
    }
  }
  const available=curves.filter(c=>c.points.some(p=>p.v!=null))
  return <section className="box role-curves">
    <h2>{technical?'推流质量':ads?'投放与成交':'直播运营'}<small>{technical?'监控采样时点':'每 '+data.step+' 秒'} · 点击曲线回看对应时刻</small></h2>
    <p>{technical?'实时采集时连接推流软件的统计窗口。码率、帧率、丢帧率和断流次数取屏幕显示值，累计次数不跨时点相加。':
      ads?'成本按同一时段的消耗除以进场人次或支付单数计算。分母为零或缺数据时留空。同期支付与消耗比不代表广告归因收益。':
      '离开强度按时段内离开人次除以期初在线人数和进入人次之和计算。缺少进出明细时只看在线净变化。'}</p>
    {trusted(data).some(r=>r.source?.includes(' · OCR '))&&<p>含后台画面识别读数。累计值按相邻采样差计算，缺失区间不补零。请对照原后台核实金额。</p>}
    {available.length?<div className="metric-grid">{available.map(c=><MiniCurve key={c.name} curve={c} duration={data.duration} seek={seek}/>)}</div>:
      <p>{technical?'没有可用的推流读数。请在实时采集时共享统计窗口，保持指标可见。':'暂无可绘制的记录，请补充同场次数据。'}</p>}
  </section>
}
