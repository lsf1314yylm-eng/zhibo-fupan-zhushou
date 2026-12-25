import {memo,useEffect,useRef} from 'react'
import {download,type SpeechView} from './browser'
import {time,type Row} from './types'
import './speech.css'

function text(row:Row){
  return (row.text??'').replace(/[\w.+-]+@[\w.-]+\.\w+|[@＠][\p{L}\d_.-]+|\+?\d(?:[ ()-]*\d){6,}[Xx]?|(?:用户名?|用户编号|用户id|昵称|账号|微信号?|订单号|抖音号|uid|user_?id|id|qq|vx)\s*[:：=]?\s*[\w.-]+/giu,'[已隐藏]')
}
const Lines=memo(function Lines({rows}:{rows:Row[]}){
  const box=useRef<HTMLDivElement>(null),follow=useRef(true)
  useEffect(()=>{
    const el=box.current
    if(el&&follow.current)el.scrollTop=el.scrollHeight
  },[rows])
  return <div className="speech-lines" tabIndex={0} ref={box} onScroll={e=>{
    const el=e.currentTarget
    follow.current=el.scrollHeight-el.scrollTop-el.clientHeight<24
  }}>
    {rows.map((r,i)=><div className="speech-line" key={i}><time>{time(r.t)}</time><div>{text(r)}</div></div>)}
  </div>
})

export function SpeechFeed({value:v}:{value:SpeechView}){
  const light=v.rows.some(r=>r.asr==='Whisper Tiny')
  const save=()=>download((v.ready?'直播转写':'转写初稿')+'.txt',new Blob(['\ufeff',
    v.ready?'':'转写中 · 初稿仅供参考，请核对报价与承诺。\r\n',
    v.rows.map(r=>time(r.t)+'  '+text(r)).join('\r\n')],{type:'text/plain;charset=utf-8'}))
  return <section className="speech-feed" data-ready={v.ready} data-draft={v.draft}>
    <div className="speech-head"><h2>{v.ready?'转写完成':v.draft?'快速初稿':'正在转写'}
      <small>{v.rows.length?v.rows.length+' 条':'本机处理'}</small></h2>
      {!!v.rows.length&&<button className="outline" onClick={save}>保存文字</button>}
    </div>
    <div className="speech-status" role="status">{v.draft?'中文增强 · ':''}{v.status}</div>
    {v.duration>0&&<div className="speech-meter"><progress max={v.duration} value={v.seconds}/><time>{time(v.seconds)} / {time(v.duration)}</time></div>}
    {!!v.rows.length&&<Lines rows={v.rows}/>}
    <small>{v.draft?'Whisper Tiny 初稿，中文增强完成后会自动更新。请以最终转写为准。':
      light?'已使用轻量模型 Whisper Tiny，请回听核对价格和重要承诺。':
      v.ready?'SenseVoiceSmall · 文字已可保存，无需等候画面识别或千问复盘。':
      '选好录像即开始。首次使用需下载语音模型，出字后可随时保存。'}</small>
  </section>
}
