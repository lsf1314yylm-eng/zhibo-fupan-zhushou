import type { Library, Scope } from './topics'
export type Mode = 'own' | 'peer'
export type DataFile = {path:string;offset:number;mapping?:Record<string,string>;period?:number;scoped?:boolean}
export type Span = {t:number; end:number}
export type Note = Span & {id:string; body:string; tag:string}
export type Marker = {t:number; role:string; label:string; detail:string}
export type ReviewBook = {notes:Note[]; done:string[]; markers?:Marker[]; plans?:import('./decisions').Plan[]}
export type HistoryItem = {id:string; title:string; platform:string; mode:Mode; start:string; duration:number}
export type Row = {
  bitrate?:number;fps?:number;dropPct?:number;outages?:number
  asr?:'SenseVoiceSmall'|'Whisper Tiny'
  originalText?:string;stage?:string
  t:number; end?:number; text?:string; comment?:string; source:string; quality?:string; interval?:number
  orders?:number; online?:number; revenue?:number; enters?:number; leaves?:number; spend?:number; channel?:string
}
export type Metric = 'online'|'enters'|'leaves'|'comments'|'orders'|'spend'|'net'
export type Bin = Record<Metric,number|null> & {t:number; revenue?:number|null; rate:number|null; channel?:string}
export type Stage = {t:number; end:number; name:string}
export type Finding = {fact:string; reason:string; advice:string; t:number; role:string}
export type Briefing = Finding & Span & {title:string;context:string;quotes:(Span & {text:string})[];evidence:{t:number;text:string}[];paidAt?:number}
export type Correction={t:number;source:string;before:string;after:string}
export type Diagnosis = Span & {
  startOnline:number;endOnline:number;before:Bin|null;after:Bin|null
  width:number;signals:Omit<Finding,'t'>[]
}
export type Rank = Omit<Finding,'role'> & {end:number; value:number; stage:string; metrics:Bin}
export type Report = {
  bins:Bin[]
  summary:Record<string,number|null>
  ranks:Record<string,Rank[]>
  stages:Stage[]
  rounds:{t:number;end:number;orders:number|null;comments:number|null}[]
  issues:{name:string;t?:number;count:number;answered:number;advice:string}[]
  findings:Finding[]
  diagnosis?:Diagnosis|null
}
export type Session = HistoryItem & {
  cloud?:import('./CloudReview').CloudNote
  briefs?:Briefing[]
  regions?:import('./Regions').RegionsConfig
  ai?:'local'|'cloud'|'rules'
  step:number; files:DataFile[]; video:string; book:ReviewBook; markers?:Marker[]
  rows:Row[]; warnings:string[]; insights:Pick<Finding,'t'|'reason'|'advice'>[]; report:Report
}
export type Input = {
  qwen?:boolean
  retrySpeech?:boolean
  windowRows?:Row[]
  regions?:import('./Regions').RegionsConfig
  markers?:Marker[]
  mode:Mode; platform:string; title:string; start:string; offline:boolean; ocr:boolean; video:string
  files:DataFile[]; id?:string; rows?:Record<string,unknown>[]; warnings?:string[]
}
declare global {
  interface Window {
    review:{
      pick:(kind:'video'|'table')=>Promise<string[]>
      history:()=>Promise<HistoryItem[]>
      library:(scope:Scope)=>Promise<Library>
      star:(scope:Scope,key:string,saved:boolean)=>Promise<void>
      get:(id:string,step?:number)=>Promise<Session>
      compare:(id:string,step:number,publicOnly:boolean)=>Promise<Session>
      saveBook:(id:string,book:ReviewBook)=>Promise<void>
      range:(id:string,t:number,end:number,publicOnly?:boolean)=>Promise<Bin>
      exportClip:(id:string,t:number,end:number)=>Promise<boolean>
      process:(options:Input)=>Promise<Session>
      capture:(action:string,payload?:unknown)=>Promise<unknown>
      exportPDF:(name:string)=>Promise<boolean>
      saveCloud:(id:string,note:import('./CloudReview').CloudNote)=>Promise<void>
      exportWorkbook:(id:string,title:string)=>Promise<boolean>
      exportLedger:(title:string,csv:string)=>Promise<boolean>
      template:()=>Promise<boolean>
      onProgress:(callback:(message:string)=>void)=>()=>void
    }
  }
}
export const time = (value:number) => [Math.floor(value/3600),Math.floor(value/60)%60,Math.floor(value)%60]
  .map(part=>String(part).padStart(2,'0')).join(':')
export const number = (value:number|null|undefined) => value == null ? '—' : value.toLocaleString('zh-CN',{maximumFractionDigits:2})
export const basename = (value:string) => value.split(/[\\/]/).pop() || ''
export const rankNames:Record<string,string> = {
  enters:'进人最多',leaves:'掉人最多',rate:'流失强度',comments:'互动最多',orders:'成交集中',
  retention:'留人最好',ads:'投流承接',net:'在线净变化'
}
export const rankValue = (key:string,value:number) => ['rate','retention'].includes(key)
  ? number(value*100)+'%' : (key==='ads'?'¥':'')+number(value)
export const trusted = (data:Session) => data.rows.filter(row=>row.quality!=='low')
export const speechLabel=(data:Session)=>[...new Set(data.rows.filter(r=>r.source==='本地转写')
  .map(r=>r.asr??'Whisper Tiny'))].join(' / ')
export const quoteAt = (rows:Row[],start:number,end:number) => rows.find(row=>
  row.text && row.t < end && (row.end ?? row.t+1)>start)
