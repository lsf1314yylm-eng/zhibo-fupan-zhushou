import { useState } from 'react'
import { CirclePlay, ListChecks, NotebookPen, Pencil, Search, Trash2 } from 'lucide-react'
import { time, type Finding, type Note, type ReviewBook, type Session, type Span } from './types'
import { stamp } from './replay'
import './book.css'
import { Plans } from './Plans'
import type { HistoryItem } from './types'

type Props={data:Session;save:(book:ReviewBook)=>Promise<void>;seek:(t:number,span?:Span)=>void}
const keyFor=({role,t,advice,fact}:Finding)=>JSON.stringify([role,t,advice,fact])

export function Book({data,save,seek,history,go}:Props & {history:HistoryItem[];go:(id:string,t:number)=>void}){
  const {notes,done}=data.book
  const items=data.report.findings
  const [role,setRole]=useState('')
  const [todo,setTodo]=useState(false)
  const [query,setQuery]=useState('')
  const [edit,setEdit]=useState<Note>()
  const [remove,setRemove]=useState('')
  const [pending,setPending]=useState(false)
  const [error,setError]=useState('')
  const recorded=(item:Finding)=>done.includes(keyFor(item))
  const count=items.filter(recorded).length
  const tasks=items.filter(item=>(!role || item.role===role) && (!todo || !recorded(item)))
  const filtered=notes.filter(note=>(note.tag+' '+note.body).toLowerCase().includes(query.trim().toLowerCase()))
  async function update(changes:Partial<ReviewBook>){
    if(pending) return
    setPending(true)
    setError('')
    try{
      await save({...data.book,...changes})
      if(changes.notes){setEdit(undefined);setRemove('')}
    }catch{
      setError('保存失败，请检查本地存储后重试。')
    }finally{setPending(false)}
  }
  function toggle(item:Finding){
    const id=keyFor(item)
    void update({done:recorded(item)?done.filter(value=>value!==id):[...done,id]})
  }
  return <div className="stack book-page">
    {error && <div className="alert" role="alert">{error}</div>}
    <Plans data={data} history={history} go={go} seek={seek} save={save}/>
    <section className="box">
      <div className="section-title"><h2><ListChecks/>复盘自查清单 <small>{count} / {items.length} 已完成</small>
        {!!items.length && <progress value={count} max={items.length}/>}</h2>
        <div className="book-filters">
          <label><input type="checkbox" checked={todo} onChange={event=>setTodo(event.target.checked)}/>只看待办</label>
          <select aria-label="筛选负责人" value={role} onChange={event=>setRole(event.target.value)}>
            <option value="">全部负责人</option>
            {[...new Set(items.map(item=>item.role))].map(name=><option key={name}>{name}</option>)}
          </select>
        </div>
      </div>
      <div className="action-list">
        {tasks.map(item=><div key={keyFor(item)} className={recorded(item)?'complete':''}>
          <label><input type="checkbox" checked={recorded(item)} disabled={pending} onChange={()=>toggle(item)}/>{item.role}</label>
          <div><b>{item.advice}</b><p>{item.fact}</p></div>
          <button className="link" title="从前 30 秒回看" onClick={()=>seek(Math.max(0,item.t-30))}><CirclePlay/>{time(item.t)}</button>
        </div>)}
        {!tasks.length && <p className="empty">{!items.length?'本场暂无可验证的行动建议。':'当前筛选下没有待办事项'}</p>}
      </div>
    </section>
    <section className="box">
      <div className="section-title"><h2><NotebookPen/>片段笔记 <small>{notes.length} 条 · 仅保存在本机，不随 PDF 导出</small></h2>
        <label className="search"><Search/><input aria-label="搜索笔记" value={query} placeholder="搜索标签或内容" onChange={event=>setQuery(event.target.value)}/></label>
      </div>
      {!notes.length?<div className="empty">从关键片段收藏，或在同步回放选择时段后记录想法。
        <button className="link" onClick={()=>seek(0)}>去回放记笔记</button></div>:
        !filtered.length?<p className="empty">没有匹配的笔记</p>:
        <div className="note-grid">{filtered.map(note=><article key={note.id} className="note-card">
          {edit?.id===note.id?<form onSubmit={event=>{
            event.preventDefault()
            void update({notes:notes.map(n=>n.id===edit.id?{...edit,body:edit.body.trim(),tag:edit.tag.trim()}:n)})
          }}>
            <input aria-label="编辑标签" value={edit.tag} onChange={event=>setEdit({...edit,tag:event.target.value})}/>
            <textarea aria-label="编辑内容" rows={4} value={edit.body} onChange={event=>setEdit({...edit,body:event.target.value})}/>
            <div><button className="link" disabled={!edit.body.trim()||!edit.tag.trim()||pending}>保存修改</button>
              <button type="button" disabled={pending} onClick={()=>setEdit(undefined)}>取消</button></div>
          </form>:<>
            <div><strong>{note.tag}</strong>
              {remove===note.id?<><button className="remove" disabled={pending} onClick={()=>update({notes:notes.filter(n=>n.id!==note.id)})}>确认删除</button>
                <button onClick={()=>setRemove('')}>取消</button></>:<>
                <button aria-label="编辑笔记" title="编辑笔记" disabled={!!edit||pending} onClick={()=>{setEdit(note);setRemove('')}}><Pencil/></button>
                <button aria-label="删除笔记" title="删除笔记" disabled={!!edit||pending} onClick={()=>setRemove(note.id)}><Trash2/></button>
              </>}
            </div>
            <p>{note.body}</p>
            <button className="link" disabled={note.end>data.duration} onClick={()=>seek(note.t,note)}>
              <CirclePlay/>{stamp(note.t)} – {stamp(note.end)}{note.end>data.duration && ' · 超出当前时长'}
            </button>
          </>}
        </article>)}</div>}
    </section>
  </div>
}
