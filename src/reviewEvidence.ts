import type { Bin, Marker, Session, Span } from './types'

export const actions:Record<string,string[]>={
  主播:['讲案例','报价格','促报名','答疑'],运营:['发福利','切课件'],投流:['加投','减投','暂停投放']
}

export function allMarkers(data:Session){
  const events=[
    ...(data.markers??[]).map((item,index)=>({...item,index,manual:false})),
    ...(data.book?.markers??[]).map((item,index)=>({...item,index,manual:true}))
  ]
  return events.filter(m=>data.mode==='own'||m.role==='主播'&&actions.主播.includes(m.label))
    .sort((a,b)=>a.t-b.t)
}

export function markWindows(t:number,width:number,duration:number,step:number):(Span|null)[]{
  const before=Math.floor(t/step)*step
  const after=Math.ceil(t/step)*step
  return [
    before>=width?{t:before-width,end:before}:null,
    after+width<=duration?{t:after,end:after+width}:null
  ]
}

export function discussion(bins:Bin[],step:number,duration:number){
  const peaks:{t:number;comments:number;base:number}[]=[]
  let last=-Infinity
  for(let i=5;i<bins.length;i++){
    const {comments,t}=bins[i]
    if(t+step>duration||comments==null||comments<5) continue
    const baseline=bins.slice(i-5,i)
    if(baseline.some((b,j)=>b.t!==t-(5-j)*step || b.comments==null)) continue
    const base=baseline.map(b=>b.comments!).sort((a,b)=>a-b)[2]
    if(!base||comments<base*2) continue
    const peak={t,comments,base}
    if(last+step!==t) peaks.push(peak)
    else if(comments>peaks.at(-1)!.comments) peaks[peaks.length-1]=peak
    last=t
  }
  return peaks.sort((a,b)=>b.comments/b.base-a.comments/a.base||b.comments-a.comments).slice(0,3)
}

export type SaveMarker=(m:Marker)=>Promise<void>
