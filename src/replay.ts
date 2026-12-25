import { time, type Row, type Span } from './types'

export function stamp(value:number) {
  const ms=Math.floor(value*1000+1e-7)
  const fraction=String(ms%1000).padStart(3,'0').replace(/0+$/,'')
  return time(ms/1000)+(fraction?'.'+fraction:'')
}

function seconds(input:string) {
  const value=input.trim()
  if(!/^(?:\d+(?::[0-5]?\d){0,2})(?:\.\d{1,3})?$/.test(value)) return NaN
  const parts=value.split(':').map(Number)
  return parts.reduce((total,part)=>total*60+part,0)
}

export function readSpan(from:string,to:string,duration:number):Span|undefined {
  const t=seconds(from),end=seconds(to)
  if(t>=0 && t<end && end<=duration) return {t,end}
}

export function transcript(rows:Row[],query:string) {
  const keyword=query.trim().toLowerCase()
  return rows.flatMap(row=>{
    const lines=[]
    if(row.text?.toLowerCase().includes(keyword)) lines.push({row,speaker:'主播',content:row.text})
    if(keyword && row.comment?.toLowerCase().includes(keyword)) lines.push({row,speaker:'评论',content:row.comment})
    return lines
  })
}

export const important=/贵|价格|多少钱|学费|优惠|分期|报名|下单|购买|怎么买|链接|退款|退费|售后|试听|回放|上课|时间|零基础|学不会|适合|效果|靠谱吗|课程|[?？]/
