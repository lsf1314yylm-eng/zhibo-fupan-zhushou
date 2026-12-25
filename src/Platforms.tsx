import {useState} from 'react'
import {ArrowLeft,ArrowRight,FileSpreadsheet,MonitorPlay,Plug,FlaskConical} from 'lucide-react'
import {download,simulatePlatform} from './browser'
import type {DataFile,Mode} from './types'
import './platforms.css'

const sources=[
  ['抖音','抖','直播伴侣或直播大屏','按场次筛选流量、千川消耗和抖店支付明细。也可导入小鹅通公域抖店订单 JSON。'],
  ['快手','快','快手直播伴侣或直播大屏','流量和投放数据请保留统计周期。快手小店订单按付款时间对齐。'],
  ['哔哩哔哩','哔','哔哩哔哩直播页或直播姬','优先读弹幕和在线人数。人气值、看过人数不计为在线人数，礼物和大航海不计课程成交。'],
  ['小红书','红','直播间或千帆直播看板','笔记浏览量和直播进场人数分开。仅有下单时间、缺少支付时间时，请补充实际支付明细。'],
  ['视频号','微','视频号助手或直播窗口','微信小店订单先按本场筛选。预约、点赞和累计观看都不能替代在线人数。'],
  ['小鹅通','鹅','小鹅通直播间或直播数据页','支持直播趋势 JSON。确认统计周期后可读取进离场，忽略补点。请另外提供课程支付明细。']
]
export const platforms=[...sources.map(([name])=>name),'其他直播平台']

function sample(platform:string){
  const timeline:Record<string,unknown>[]=Array.from({length:6},(_,i)=>({
    t:i*30,interval:30,online:[80,90,140,150,145,141][i],
    enters:[15,55,20,10,8,10][i],leaves:[5,5,10,15,12,10][i],spend:0
  }))
  timeline.push({t:30,end:42,text:'这是零基础学员第一次交的作业，老师逐张点评。'},
    {t:45,comment:'学员甲：小白可以报名吗？'},{t:80,end:90,text:'这套课报名价是980元，点下方链接报名。'},
    {t:88,comment:'学员乙：怎么报名？'})
  const paid={order_id:'demo-001',paid_at:95,payment_status:'已支付',amount:980}
  return {format:'zhuke.live.v1',platform,session_id:'demo-01',timeline,payments:[paid,paid,{...paid,order_id:'demo-002',payment_status:'待支付'}]}
}

export function Platforms({back,start}:{back:()=>void;start:(page:'capture'|'import',name:string,mode:Mode)=>void}){
  const [index,choose]=useState(0)
  const [mode,setMode]=useState<Mode>('own')
  const [name,,windowName,note]=sources[index]
  const [result,setResult]=useState<Awaited<ReturnType<typeof simulatePlatform>>>()
  const [error,setError]=useState('')
  const [testing,setTesting]=useState(false)
  const own=mode==='own'
  async function test(){
    setError('');setTesting(true);setResult(undefined)
    try{setResult(await simulatePlatform(name,sample(name),mode))}
    catch(e){setError(e instanceof Error?e.message:'请重新加载本机分析引擎')}
    finally{setTesting(false)}
  }
  const info=result?.report.summary
  const comments=result?.rows.filter(r=>r.comment)??[]
  const flow=result?.report.bins[1]
  const passed=info&&info.peak===150&&comments.length===2&&
    (own?info.orders===1&&info.revenue===980&&flow?.enters===55:
      info.orders==null&&info.revenue==null&&flow?.enters==null&&!result?.rows.some(r=>r.spend!=null||r.leaves!=null))
  return <div className="stack ports">
    <button className="link" onClick={back}><ArrowLeft/>返回复盘</button>
    <div className="port-title"><div><h1>平台接入</h1><p>选择一场直播，用共享窗口或本地文件对齐话术、评论和经营数据。</p></div>
      <select aria-label="接入模式" value={mode} disabled={testing} onChange={e=>{setMode(e.target.value as Mode);setResult(undefined);setError('')}}>
        <option value="own">自家直播复盘</option><option value="peer">同行直播拆解</option>
      </select></div>
    <div className="port-grid">{sources.map(([title,short],i)=>
      <button key={title} aria-label={title} aria-pressed={index===i} disabled={testing} onClick={()=>{choose(i);setResult(undefined);setError('')}}>
        <i aria-hidden="true">{short}</i>{title}</button>)}</div>
    <section className="box port-connect">
      <div className="port-title"><h2><Plug/>{name} · 免密钥接入</h2><small>未连接官方账号</small></div>
      <div className="port-options">
        <div><h3><MonitorPlay/>直播进行中</h3><p>共享已获授权的{windowName}，勾选共享音频。可另选{own?'直播后台、投流后台和推流软件统计窗口':'公开评论区'}同步识别。</p>
          <button className="primary" onClick={()=>start('capture',name,mode)}>接入直播窗口<ArrowRight/></button></div>
        <div><h3><FileSpreadsheet/>直播已结束</h3><p>{own?note:'仅分析公开话术、评论和可见在线人数。请先移除订单、投流和个人信息。'}</p>
          <button className="outline" onClick={()=>start('import',name,mode)}>导入本场数据<ArrowRight/></button></div>
      </div>
      <p>录像和文件由本机处理。仅凭画面无法核实成交或进出明细。此处不会自动登录或拉取后台数据。</p>
      <details><summary>文件格式与接入样例</summary>
        <p>CSV / XLSX 首行写列名，可在导入页匹配不同名称。按开播后的秒数记录，表格为日期时间时请填写开播时间。不同类型的记录分文件导入。</p>
        <div className="port-templates">{Object.entries(own?{
          '流量与消耗':'时间(秒),统计周期(秒),在线人数,进入人数,离开人数,投流消耗(元),流量来源',
          '支付明细':'订单号,支付时间,支付状态,实付金额(元)',
          '评论':'时间(秒),弹幕内容'
        }:{'评论':'时间(秒),弹幕内容','在线观测':'时间(秒),在线人数'}).map(([label,head])=>
          <button className="link" key={label} onClick={()=>download(name+'-'+label+'.csv',new Blob(['\ufeff'+head+'\r\n'],{type:'text/csv;charset=utf-8'}))}>下载{label}模板</button>)}</div>
        <p>逐刻 JSON 用于已有系统交换单场数据。platform 和 session_id 标识平台及场次。t、end、paid_at 是相对秒数，interval 是统计周期秒数，金额单位为元。未知值留空或省略。下方为合成示例，不能用作业务数据。</p>
        <p>示例含 simulation 标记，正式对接请只发送真实业务字段。不要放入授权信息。</p>
        <pre>{JSON.stringify({simulation:true,...(own?sample(name):{format:'zhuke.live.v1',platform:name,session_id:'demo-01',timeline:[{t:30,online:80,comment:'可以试听吗？'}]})},null,2)}</pre>
      </details>
    </section>
    <section className="box port-demo">
      <div className="port-title"><h2><FlaskConical/>模拟联调</h2><button className="outline" disabled={testing} onClick={test}>{testing?'正在本机核验…':'运行模拟联调'}</button></div>
      <p>用 3 分钟合成数据检验{own?'进出、弹幕和重复订单去重':'公开数据保留和经营数据隔离'}。不访问平台，不保存到本地场次或话题库。</p>
      {error&&<p role="alert">{error}</p>}
      {result&&info&&<div className="port-result" role="status">
        <strong>{name} · {passed?'模拟联调通过':'校验未通过'}</strong>
        <p>峰值在线 {info.peak??'—'} 人　评论 {comments.length} 条　{own?'00:30–01:00 进场 '+flow?.enters+' 人　支付 '+info.orders+' 单 · ¥'+info.revenue:'已过滤进出、投流与成交'}</p>
        <p>00:00:30　{result.rows.find(r=>r.text)?.text}</p><p>00:00:45　观众提问「{comments[0]?.comment}」</p>
        {own&&<small>模拟输入有一笔重复支付和一笔待付款，只计一笔成功支付。测试结果仅验证逐刻的数据处理。</small>}
      </div>}
    </section>
  </div>
}

const labels:Record<string,string>={bitrate:'码率(kbps)',fps:'帧率(fps)',dropPct:'丢帧率(%)',outages:'断流次数',t:'时间',end:'结束时间',text:'话术',comment:'评论',online:'在线人数',viewers:'累计观看',
  interval:'统计周期（秒）',interval_end:'区间结束',enters:'进入',leaves:'离开',channel:'流量来源',spend:'投流消耗（元）',
  orders:'支付订单数',revenue:'支付金额（元）',cum_enters:'累计进入',cum_leaves:'累计离开',cum_spend:'累计消耗（元）',
  order_id:'订单号',paid_at:'支付时间',payment_status:'支付状态',amount:'实付（元）',nickname:'昵称 · 脱敏',user_id:'用户 ID · 脱敏'}
export function FieldBinding({file,columns,edit,platform,mode}:{file:DataFile;columns?:Record<string,string|null>;edit:(change:Partial<DataFile>)=>void;platform:string;mode:Mode}){
  if(/\.json$/i.test(file.path)&&mode==='own'){
    if(platform==='小鹅通')return <label className="port-check">小鹅通直播趋势
      <select value={file.period??0} onChange={e=>edit({period:Number(e.target.value)})}>
        <option value={0}>仅取在线人数</option><option value={30}>确认时间为 30 秒区间起点</option><option value={60}>确认时间为 1 分钟区间起点</option>
      </select></label>
    if(platform==='抖音')return <label className="check"><input type="checkbox" checked={!!file.scoped} onChange={e=>edit({scoped:e.target.checked})}/>小鹅通公域抖店订单已筛选为本场，按支付时间对齐</label>
  }
  if(!columns||!Object.keys(columns).length)return null
  return <details className="field-bind"><summary>匹配表格列 · {Object.keys(columns).length} 列</summary>
    <p>只调整含义明确的列，金额单位为元。同名列会应用至该文件所有工作表。</p>
    <div>{Object.entries(columns).map(([name,value])=><label key={name}>{name}
      <select aria-label={'匹配列 '+name} value={file.mapping?.[name]??'_auto'} onChange={e=>{
        const next={...file.mapping}
        if(e.target.value==='_auto')delete next[name]
        else next[name]=e.target.value
        edit({mapping:next})
      }}>
        <option value="_auto">自动{file.mapping?.[name]!=null?'':value?' · '+(labels[value]||value):' · 未匹配'}</option>
        <option value="">忽略</option>
        {Object.entries(labels).filter(([key])=>mode==='own'||['t','end','comment','online','text','nickname','user_id'].includes(key)).map(([k,v])=><option key={k} value={k}>{v}</option>)}
      </select></label>)}</div>
  </details>
}
