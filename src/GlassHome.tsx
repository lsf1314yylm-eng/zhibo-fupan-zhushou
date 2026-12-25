import {useState} from 'react'
import {ArrowRight,ArrowUpRight,AudioLines,BookOpenText,ChevronRight,Layers3,Menu,Play,Radio,Upload,X} from 'lucide-react'
import {number,time,type Session} from './types'
import {StageLinks} from './StageLinks'
import './glass.css'

type Props={data:Session;locked:boolean;upload:()=>void;setup:()=>void;capture:()=>void;report:()=>void;topics:()=>void;cloud:()=>void;seek:(t:number,span?:{t:number;end:number})=>void}

function Preview({data,report,seek}:Pick<Props,'data'|'report'|'seek'>){
  const {bins,summary}=data.report
  const seen=bins.filter(b=>b.online!=null)
  const peak=seen.reduce<typeof seen[number]|undefined>((a,b)=>!a||b.online!>a.online!?b:a,undefined)
  const max=peak?.online||1, length=Math.max(1,data.duration)
  const keys=[['online','在线','#65f4dc'],['enters','进入','#83b8ff'],['leaves','离开','#ff947f']] as const
  const flows=bins.flatMap(b=>[b.enters??0,b.leaves??0])
  const flowMax=flows.reduce((max,value)=>Math.max(max,value),1)
  const curves=keys.flatMap(([key,label,color])=>{
    if(!bins.some(b=>b[key]!=null))return []
    const d=bins.map((b,i)=>{
      const v=b[key]
      if(v==null)return ''
      const y=key==='online'?119-v*103/max:119-v*103/flowMax
      return (i&&bins[i-1][key]!=null?'L':'M')+(b.t*420/length).toFixed(2)+' '+y.toFixed(2)
    }).join(' ')
    return [{key,label,color,d}]
  })
  const x=peak?peak.t*420/length:0
  return <button className="gl-preview" onClick={()=>peak?seek(Math.max(0,peak.t-30)):report()} aria-label={peak?'回看在线峰值前 30 秒':'查看当前场次报告'}>
    <span className="gl-row"><span className="gl-trend"><AudioLines/> {peak?'在线人数':'内容分析'}</span><span className="gl-tag">{data.id==='demo'?'合成示例':data.mode==='peer'?'同行直播':'自家直播'}</span></span>
    {peak?<><span className="gl-value">{number(peak.online)} <small>峰值在线 · {time(peak.t)}</small></span>
      <span className="gl-legend">{curves.map(c=><span key={c.key}><i style={{background:c.color}}/>{c.label}</span>)}
        {curves.length>1&&<small>在线与进出分轴</small>}</span>
      <span className="gl-axes"><span>左轴 在线 0–{number(max)} 人</span>{curves.length>1&&<span>右轴 进出 0–{number(flowMax)} 人次</span>}</span>
      <svg className="gl-plot" viewBox="-6 0 432 125" preserveAspectRatio="none" role="img" aria-label={curves.map(c=>c.label).join('、')+'趋势'}>
        {[22,67,112].map(y=><path key={y} d={'M0 '+y+'H420'} stroke="#ffffff24" strokeDasharray="5 5"/>)}
        {curves.map(c=><path key={c.key} data-metric={c.key} d={c.d} stroke={c.color} fill="none"
          strokeWidth={c.key==='online'?2.6:1.8} vectorEffect="non-scaling-stroke" strokeLinejoin="round"/>)}
        <path d={'M'+x+' 16 V119'} stroke="#cde4ff8c" strokeDasharray="4 4"/>
        <circle cx={x} cy={119-peak.online!*103/max} r="5" fill="#65f4dc" stroke="white" strokeWidth="2"/>
      </svg>
      <span className="gl-ticks">{[0,.5,1].map(f=><span key={f}>{time(data.duration*f)}</span>)}</span>
      <span className="gl-home-x">横轴 · 开播后时间（时:分:秒）</span></>:<span className="gl-empty">{data.title}<small>已识别 {data.report.stages.length} 段内容 · 暂无在线曲线</small></span>}
    <span className="gl-row gl-foot"><span>时长　{time(data.duration)}</span><span>{data.mode==='own'&&summary.orders!=null?'支付 '+number(summary.orders)+' 单':'查看内容'} <ArrowUpRight/></span></span>
  </button>
}

export function GlassHome(props:Props){
  const [menu,toggle]=useState(false)
  const {data,locked,upload,setup,capture,topics,report,cloud}=props
  return <div className="gl-home" inert={locked}>
    <div className="gl-frame">
      <div className="gl-top">
        <div className="gl-logo"><i/><b>逐刻</b><span>直播复盘</span></div>
        <button className="gl-menu" aria-label="首页菜单" aria-expanded={menu} onClick={()=>toggle(!menu)}>{menu?<X/>:<Menu/>}</button>
        <div className={'gl-links'+(menu?' expanded':'')}>
          <button aria-current="page" onClick={()=>{toggle(false);window.scrollTo(0,0)}}>首页</button>
          <button onClick={report}>场次报告</button>
          <button onClick={topics}>话术库</button>
          <button onClick={()=>{toggle(false);cloud()}}>模型设置</button>
        </div>
        <button className="gl-start" onClick={setup}>开始复盘 <ArrowRight/></button>
      </div>
      <div className="gl-content">
        <div className="gl-hero">
          <div className="gl-copy">
            <h1>看懂每场直播，<br/><span>找到成交线索。</span></h1>
            <p>把主播原话、弹幕、流量和订单对到同一秒。<br className="gl-wide"/>回看关键时刻，决定下一场怎么讲。</p>
          </div>
          <div className="gl-graph"><Preview {...props}/>
            <StageLinks stages={data.report.stages} video={!!data.video} jump={s=>props.seek(s.t,s)}/>
          </div>
          <div className="gl-actions"><button className="gl-start" onClick={upload}><Upload/> 上传录像</button>
            <button className="gl-demo" onClick={report}><Play/>{data.id==='demo'?'看示例报告':'上次复盘'}</button></div>
        </div>
        <div className="gl-cards">
          <button onClick={setup}><Layers3/><b>多源导入</b><span>对齐录像、字幕和后台表格</span><ChevronRight/></button>
          <button onClick={capture}><Radio/><b>直播采集</b><span>同步记录画面与评论</span><ChevronRight/></button>
          <button onClick={topics}><BookOpenText/><b>话术分析</b><span>收藏引发咨询的原话</span><ChevronRight/></button>
        </div>
      </div>
    </div>
  </div>
}
