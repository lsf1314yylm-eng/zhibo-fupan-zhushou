import { example, removeSession, resetFiles, correct, preview, existingVideo, selectedFile, previousWork, beginSpeech, stopSpeech, onSpeech, type SpeechView } from './browser'
import { SpeechFeed } from './SpeechFeed'
import { pauseMedia,resumeMedia } from './resume'
import { Regions } from './Regions'
import { Quality } from './Quality'
import { Fragment, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Activity, ArrowLeft, BookOpen, ChartColumn, ChevronRight, CircleHelp, Clock3, Download, FilePlus2, FileSpreadsheet, Film, Flag, FolderOpen, GitCompareArrows, HardDrive, History, Loader, MonitorPlay, NotebookPen, Plus, Radio, Search, ShieldCheck, TableProperties, Video, X } from 'lucide-react'
import { basename, time, speechLabel, type HistoryItem, type Input, type Note, type Marker, type ReviewBook, type Session, type Span } from './types'
import { OfflineReady } from './OfflineReady'
import { CloudDialog } from './CloudReview'
import { Cloud } from 'lucide-react'
import { Overview, PrintReport } from './Report'
import { Timeline } from './Timeline'
import { Compare } from './Compare'
import { Book } from './Book'
import { MinuteLedger } from './MinuteLedger'
import { LibraryBig, Plug } from 'lucide-react'
import { FieldBinding, Platforms, platforms } from './Platforms'
import { Topics } from './TopicLibrary'
import { MarkerPage } from './Evidence'
import Capture from './Capture'
import './style.css'
import './dashboard.css'
import './topics.css'
import './web.css'

import {GlassHome} from './GlassHome'

const api=window.review
const blank:Input={mode:'own',platform:'抖音',title:'',start:'',files:[],video:'',ocr:true,offline:true}
type Page='report'|'replay'|'capture'|'import'|'compare'|'book'|'ledger'|'markers'|'topics'|'platforms'

function App(){
  const [home,setHome]=useState(true)
  const [data,setData]=useState<Session>()
  const [page,setPage]=useState<Page>('report')
  const [topicReturn,setTopicReturn]=useState(false)
  const [revision,setRevision]=useState(0)
  const [history,setHistory]=useState<HistoryItem[]>([])
  const [previous,setPrevious]=useState<Awaited<ReturnType<typeof previousWork>>>()
  const [query,setQuery]=useState('')
  const sessions=history.filter(item=>[item.title,item.platform,item.start,item.mode==='own'?'自家':'同行'].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  const [input,setInput]=useState<Input>(blank)
  const [busy,setBusy]=useState('')
  const [speech,setSpeech]=useState<SpeechView>()
  const [generating,setGenerating]=useState(false)
  const [recording,setRecording]=useState(false)
  const [position,setPosition]=useState(0)
  const [selection,setSelection]=useState<Span>()
  const [message,setMessage]=useState('')
  const [error,setError]=useState('')
  const [printing,setPrinting]=useState(false)
  const [cloud,setCloud]=useState<'settings'|'review'>()
  const [paused,setPaused]=useState(false)
  const [previousMedia,setPreviousMedia]=useState<File>()
  const [check,setCheck]=useState<Awaited<ReturnType<typeof preview>>>()
  const [checking,setChecking]=useState('')
  const [columns,setColumns]=useState<Record<string,Record<string,string|null>>>({})
  const file=selectedFile(input.video)??previousMedia
  const locked=!!busy||recording
  const entering=page==='import'||page==='capture'
  const capture=page==='capture'
  const update=(changes:Partial<Input>)=>setInput(previous=>({...previous,...changes}))

  useEffect(()=>onSpeech(setSpeech),[])
  const autoFile=page==='import'&&!input.id&&input.offline&&!input.rows&&
    !input.files.some(f=>/\.(srt|vtt)$/i.test(f.path))&&!check?.rows.some(r=>r.text)?selectedFile(input.video):undefined
  useEffect(()=>{
    if(!autoFile)return
    beginSpeech(autoFile,input.mode)
    return stopSpeech
  },[autoFile,input.mode])

  useEffect(()=>{
    let live=true
    setPreviousMedia(undefined)
    if(input.id)void existingVideo(input.id).then(media=>{if(live)setPreviousMedia(media)}).catch(()=>{})
    return ()=>{live=false}
  },[input.id])
  useEffect(()=>{
    setCheck(undefined)
    setChecking('')
    if(page!=='import'||!input.files.length)return
    let live=true
    const timer=setTimeout(()=>{
      setChecking('正在核对表格口径和时间范围…')
      void preview(input).then(result=>{
        if(live){
          setCheck(result);setChecking('')
          setColumns(Object.fromEntries(input.files.map((f,i)=>[f.path,result.columns[i]])))
        }
      }).catch(e=>{if(live)setChecking(e.message)})
    },350)
    return ()=>{live=false;clearTimeout(timer)}
  },[page,input.files,input.mode,input.platform,input.start,input.video,input.id,input.ocr,input.regions])
  function navigate(next:Page){
    setHome(false)
    if(next!=='replay') setTopicReturn(false)
    setPage(next)
    setMessage('')
    setError('')
    window.scrollTo(0,0)
  }
  useEffect(()=>{
    let active=true
    setPrevious(undefined)
    if(data&&page==='report')void previousWork(data,history).then(result=>{if(active)setPrevious(result)}).catch(()=>{})
    return ()=>{active=false}
  },[data?.id,page,history])
  async function task(label:string,operation:()=>Promise<void>){
    setBusy(label)
    setError('')
    setMessage('')
    try{await operation()}
    catch(exception){setError(String(exception).split('Error: ').at(-1)||'处理失败')}
    finally{resumeMedia();setPaused(false);setBusy('')}
  }
  async function open(id:string,step?:number){
    await task('正在载入复盘…',async()=>{
      const result=await api.get(id,step)
      if(!step){
        setPosition(0)
        setSelection(undefined)
        navigate('report')
        setHistory(await api.history())
      }
      setData(result)
    })
  }
  useEffect(()=>{
    const unsubscribe=api.onProgress(message=>setBusy(current=>current?message:''))
    void task('正在连接本地资料库…',async()=>{
      const list=await api.history()
      setHistory(list)
      setData(await api.get(list[0]?.id||'demo'))
    })
    return unsubscribe
  },[])
  useEffect(()=>{
    const prevent=(event:BeforeUnloadEvent)=>{if(recording||busy||speech&&!speech.ready)event.returnValue=false}
    window.addEventListener('beforeunload',prevent)
    return ()=>window.removeEventListener('beforeunload',prevent)
  },[recording,busy,speech])
  function start(next:'capture'|'import',edit=false) {
    resetFiles()
    setColumns({})
    setInput(edit && data?{...blank,id:data.id,title:data.title,platform:data.platform,mode:data.mode,start:data.start,files:data.files,regions:data.regions}:blank)
    navigate(next)
  }
  function submit(values:Input){
    setGenerating(true)
    void task('正在整理本地数据…',async()=>{
      const title=values.title.trim()||basename(values.video||values.files[0]?.path||'').replace(/\.[^.]+$/,'')||'直播复盘'
      const result=await api.process({...values,title})
      setHistory(await api.history())
      setData(result)
      setPosition(0)
      setSelection(undefined)
      setQuery('')
      setInput(blank)
      navigate('report')
    }).finally(()=>{stopSpeech();setGenerating(false)})
  }
  function seek(t:number,span?:Span){
    setSelection(span)
    setPosition(t)
    navigate('replay')
  }
  function replayScene(id:string,t:number){
    if(id===data?.id) return seek(t)
    void task('正在载入对比场次…',async()=>{
      setData(await api.get(id))
      seek(t)
    })
  }
  async function saveBook(book:ReviewBook) {
    if(!data || locked) throw new Error('请等待本地操作完成')
    setBusy('正在保存复盘本…')
    try{
      await api.saveBook(data.id,book)
      if(book.markers!==data.book.markers){
        setData(await api.get(data.id,data.step))
        setRevision(v=>v+1)
      }
      else setData(current=>current?.id===data.id?{...current,book}:current)
    }finally{setBusy('')}
  }
  async function addNote(note:Omit<Note,'id'>) {
    if(!data) throw new Error('尚未载入场次')
    await saveBook({...data.book,notes:[{...note,id:crypto.randomUUID()},...data.book.notes]})
  }
  async function addMarker(item:Marker){
    if(!data) throw new Error('尚未载入场次')
    await saveBook({...data.book,markers:[...(data.book.markers??[]),item]})
  }
  async function download(){
    if(!data) return
    setPrinting(true)
    await task('准备 PDF…',async()=>{
      await new Promise(resolve=>window.setTimeout(resolve,120))
      if(await api.exportPDF(data.title)) setMessage('打印窗口中选择“另存为 PDF”即可保存完整报告。')
    })
    setPrinting(false)
  }
  const changeStep=(step:number)=>{if(data && step!==data.step)void open(data.id,step)}
  const pauseButton=(paused||/本机转写|语音转写|语音模型|PP-OCR|核对录像|继续画面/.test(busy))&&<button className="outline" onClick={()=>{
    if(paused)resumeMedia()
    else pauseMedia()
    setPaused(!paused)
  }}>{paused?'继续处理':'暂停识别'}</button>
  const currentStep=paused?'已请求暂停 · 当前分段处理完后暂停':busy
  return <>
    {home&&data&&<GlassHome data={data} locked={locked} setup={()=>start('import')} capture={()=>start('capture')}
      topics={()=>navigate('topics')} cloud={()=>setCloud('settings')} report={()=>navigate('report')} seek={seek}
      upload={async()=>{
        resetFiles()
        try{
          const [video]=await api.pick('video')
          if(video){
            navigate('report')
            submit({...blank,video,platform:'其他直播平台',ocr:true})
          }
        }catch(e){navigate('report');setError(String(e))}
      }}/>}
    <div className="shell">
      <aside inert={!!busy}>
        <button className="brand" title="返回首页" aria-label="返回首页" disabled={locked} onClick={()=>{navigate('report');setHome(true)}}><span><Activity size={26}/></span><strong>逐刻</strong><small>经营诊断</small></button>
        <select aria-label="切换场次" className="mobile-switch" disabled={locked} value={data?.id} onChange={e=>open(e.target.value)}>
          <option value="demo">演示场次</option>{history.map(h=><option key={h.id} value={h.id}>{h.title}</option>)}
        </select>
        <button className="primary" disabled={locked} onClick={()=>start('import')}><Plus/>导入录像</button>
        <button className="outline" disabled={locked} onClick={()=>start('capture')}><Radio/>实时采集</button>
        <button className="sample topic-entry port-entry" disabled={locked} aria-current={page==='platforms'} onClick={()=>navigate('platforms')}><Plug/>平台接入</button>
        <button className="sample topic-entry" disabled={locked} aria-current={page==='topics'} onClick={()=>navigate('topics')}><LibraryBig/>话题库</button>
        <button className="sample" disabled={locked} onClick={()=>setCloud('settings')}><Cloud/>配置 API</button>
        <div className="history-title"><History/>本地场次　{history.length}</div>
        {!!history.length && <label className="history-filter"><Search size={15}/><input aria-label="查找场次" placeholder="名称、平台或日期" value={query} onChange={e=>setQuery(e.target.value)}/></label>}
        <nav>{sessions.map(item=><button key={item.id} disabled={locked} title={[item.title,item.start,time(item.duration)].join(' · ')}
          aria-current={!entering && page!=='topics' && page!=='platforms' && data?.id===item.id} onClick={()=>open(item.id)}><Film/><span>{item.title}
          <small>{item.platform} · {item.mode==='own'?'自家':'同行'} · {item.start?.slice(5,10)||time(item.duration)}</small></span></button>)}
          {!!history.length && !sessions.length && <small>没有匹配的场次</small>}
          {!history.length && <small>导入后，场次会保存在这里</small>}
        </nav>
        <button disabled={locked} className="sample" aria-current={!entering && page!=='topics' && data?.id==='demo'} onClick={()=>open('demo')}><BookOpen/>查看演示场次</button>
        <OfflineReady/>
      </aside>
      <main inert={!!busy}>
        {error && <div className="alert" role="alert">{error}<button onClick={()=>setError('')}><X/></button></div>}
        {message && <div className="alert ok">{message}<button onClick={()=>setMessage('')}><X/></button></div>}
        {(page==='topics'||topicReturn) && <div hidden={page!=='topics'}>
          <Topics revision={revision} initialScope={data?.id==='demo'?'demo':data?.mode??'own'} back={()=>navigate('report')}
            replay={(id,t)=>void task('正在定位话术…',async()=>{
              setData(await api.get(id,id===data?.id?data.step:30))
              setTopicReturn(true)
              seek(t)
            })}/>
        </div>}
        {topicReturn && <button className="link topic-return" onClick={()=>navigate('topics')}><ArrowLeft/>返回话题库</button>}
        {page==='platforms'?<Platforms back={()=>navigate('report')} start={(next,platform,mode)=>{
          start(next)
          update({mode,platform})
        }}/>:page==='topics'?null:entering?<div className="stack setup">
          <button className="link" disabled={locked} onClick={()=>navigate('report')}><ArrowLeft/>返回复盘</button>
          <h1>{capture?'实时采集':input.id?'补传数据与校准':'导入直播资料'}</h1>
          <section className="box form">
            <div className="fields"><label>场次名称<input disabled={locked} placeholder="默认使用文件名" value={input.title} onChange={event=>update({title:event.target.value})}/></label>
              <label>复盘模式<select disabled={locked||!!input.id} value={input.mode} onChange={event=>update({mode:event.target.value==='peer'?'peer':'own'})}>
                <option value="own">自家直播复盘</option><option value="peer">同行直播拆解</option>
              </select></label>
              <label>直播平台<select disabled={locked||!!input.id} value={input.platform} onChange={event=>update({platform:event.target.value})}>
                {platforms.map(platform=><option key={platform}>{platform}</option>)}</select></label>
            </div>
            {input.mode==='peer' && <p className="muted">只保留公开在线、评论与话术。请仅处理已获授权的素材。</p>}
          </section>
          {!capture && <section className="box form">
            {!input.id && <div className="sample-call"><div><b>没有现成的直播资料？</b><small>用 3 分钟合成摄影课试试同步回放、订单和评论。</small></div>
              <button className="outline" disabled={locked} onClick={()=>task('正在载入合成样本…',async()=>{
                const sample=await example()
              update({...sample,title:'合成摄影课 · 先讲交付',mode:'own',platform:'抖音',start:'',ocr:false,offline:false})
              })}>填入示例资料</button></div>}
            <div className="section-title"><h2><FolderOpen/>本地文件</h2>
              <button className="link" onClick={()=>task('准备示例…',async()=>{if(await api.template()) setMessage('示例表已保存')})}><Download/>下载 CSV 示例</button></div>
            <div className="file-actions">
              {input.id && data?.video?<div><Video/>保留原场次录像</div>:input.rows?<div><Video/>已录制 · {basename(input.video)}</div>:
              <button onClick={()=>task('选择录像…',async()=>{
                const [video]=await api.pick('video')
                if(video) update({video,regions:undefined})
              })}><MonitorPlay/><b>选择录像</b><small>{basename(input.video)||(input.offline?'选择后自动转写 · MP4 / WebM 等':'浏览器可播放的 MP4 / WebM 等')}</small></button>}
              <button onClick={()=>task('选择数据…',async()=>{
                const files=await api.pick('table')
                update({files:[...new Set([...input.files.map(item=>item.path),...files])].map(path=>input.files.find(item=>item.path===path)||{path,offset:0})})
              })}><FileSpreadsheet/><b>添加数据文件</b><small>后台、订单、弹幕 CSV / XLSX，平台 JSON，字幕 SRT / VTT</small></button>
            </div>
            {speech&&!generating&&<SpeechFeed value={speech}/>}
            {input.files.map((file,index)=><Fragment key={file.path}><div className="file"><span title={file.path}>{basename(file.path)}</span>
              校准（秒）<input aria-label="偏移秒数" type="number" value={file.offset} onChange={event=>update({files:input.files.map((item,place)=>place===index?{...item,offset:+event.target.value}:item)})}/>
              <button title="移除" onClick={()=>update({files:input.files.filter(item=>item!==file)})}><X/></button></div>
              <FieldBinding file={file} columns={columns[file.path]} platform={input.platform} mode={input.mode}
                edit={value=>update({files:input.files.map(f=>f===file?{...f,...value}:f)})}/>
            </Fragment>)}
            <label className="start">开播时间（表中为真实日期时间时填写）<input type="datetime-local" step="1" value={input.start} onChange={event=>update({start:event.target.value})}/></label>
            <small>正数将记录向后移动。区间指标请用区间开始时间；30 秒和 60 秒数据不相互推算。请勿重复添加同一批订单。</small>
            {input.id && <small>重新分析会读取列表中的原始表格和字幕文件，并替换此场次的复盘结果。</small>}
          </section>}
          {checking&&<p role="status" className="muted">{checking}</p>}
          {check&&<div className="preview-quality"><small>导入预检 · 当前仅核对已有数据，识别完成后会重新检查</small><Quality {...check} mode={input.mode}/></div>}
          <section className="box form inference"><h2><ShieldCheck/>本机处理 <small>无需密钥 · 资料不上传</small></h2>
            <label className="check"><input aria-label="本地 AI 分析" type="checkbox" disabled={locked} checked={input.offline} onChange={event=>update({offline:event.target.checked})}/>
              <b>{capture?'录制结束后':'自动'}转写中文语音</b></label>
            <small>{input.offline?'优先使用导入的字幕或话术。首次可先看轻量初稿，SenseVoiceSmall（约 239 MB）就绪后自动校准。':'使用已有话术和本机规则生成报告。'}</small>
            {input.offline&&<label className="check"><input type="checkbox" aria-label="自动进行千问复盘" checked={input.qwen!==false} onChange={event=>update({qwen:event.target.checked})}/>
              <b>自动进行千问复盘</b><small>首次约 1.12 GB，关闭后仍可转写并生成规则报告</small></label>}
            {input.offline&&<small>首次从 Hugging Face 或魔搭下载模型并在本机缓存，录像和声音留在本机。SenseVoiceSmall 由阿里巴巴 FunAudioLLM / FunASR 提供。<a href="/sense/license.txt" target="_blank" rel="noreferrer">模型来源与许可</a></small>}
            {input.id&&input.offline&&data?.video&&speechLabel(data)&&<>
              <label className="check"><input type="checkbox" aria-label="重新转写原录像" checked={!!input.retrySpeech}
                onChange={e=>update({retrySpeech:e.target.checked})}/><b>重新转写原录像</b></label>
              <small>{input.retrySpeech?'新转写会替换旧稿。仅原文、时间都相同的校对可以沿用，重要改动请先备份。导入的字幕仍优先。':'保留现有转写和校对。旧场次如需换用新版中文识别，请勾选后生成复盘。'}</small>
            </>}
            <label className="check"><input type="checkbox" disabled={locked} checked={input.ocr} onChange={event=>update({ocr:event.target.checked})}/>
              <b>识别画面中的弹幕、字幕和数字</b></label>
            <small>{capture?'在下方分别共享窗口，逐刻用本机 OCR 读取可见指标。无需导表，未识别的数字留空。':'PP-OCRv5 每 2 秒取样，普通录像的经营读数仅供参考。中断后重新选择原文件可继续识别。'}</small>
            {file&&input.ocr&&!capture&&<Regions key={input.video||input.id} file={file} mode={input.mode} value={input.regions} onChange={regions=>update({regions:regions??{}})}/>}
            <small>可以补传评论、投流和订单表。资料保存在当前浏览器，清除网站数据会丢失本地记录。</small>
            <small>请仅处理有权录制和分析的内容。自动转写可能有误，请回听报价和重要承诺。</small>
          </section>
          {capture?<Capture key={input.mode+input.platform} ocr={input.ocr} mode={input.mode} platform={input.platform} onBusy={setRecording} onFinish={result=>{
            setRecording(false)
            const values={...input,...result,title:input.title||input.platform+'直播 · '+result.start.replace('T',' ')}
            setInput(values)
            navigate('import')
            submit(values)
          }}/>:<button className="primary submit" disabled={locked||!input.video&&!input.files.length&&!(input.id&&data?.video)} onClick={()=>submit(input)}>生成复盘<ChevronRight/></button>}
        </div>:data && <>
          <header><div><div className="eyebrow">
            <span>{data.mode==='own'?'自家直播':'同行拆解'}</span>{data.platform}<i/><Clock3/>{time(data.duration)}
            {data.id==='demo'?<em>演示数据</em>:data.start && <span>{data.start.replace('T',' ')}</span>}
          </div><h1>{data.title}</h1></div>
          <div className="tools">
            {data.id==='demo'?<button className="outline" onClick={()=>void task('正在准备 3 分钟合成样本…',async()=>{
              start('import')
              update({...await example(),title:'合成摄影课 · 先讲交付',ocr:false,offline:false})
            })}><Film/>体验录像复盘</button>:<>
              <button className="link remove-local" onClick={()=>{
                if(confirm('删除本浏览器中的这场复盘、录像副本与笔记？原始文件不受影响。'))void task('清理本机场次…',async()=>{
                  await removeSession(data.id)
                  const list=await api.history()
                  setHistory(list);setData(await api.get(list[0]?.id??'demo'))
                  setSelection(undefined);setPosition(0);navigate('report')
                })
              }}>删除本场</button>
              <button className="outline" onClick={()=>start('import',true)}><FilePlus2/>补传与校准</button></>}
            <button className="outline" disabled={locked} onClick={()=>setCloud('review')}><Cloud/>云端复盘</button>
            <button className="outline" disabled={locked} onClick={()=>task('正在生成 Excel 工作簿…',async()=>{
              if(await api.exportWorkbook(data.id,data.title))setMessage('Excel 已导出')
            })}><FileSpreadsheet/>导出 Excel</button>
            <button className="outline" title="仅导出当前场次报告，不包含私人笔记与对比场次" onClick={download}><Download/>导出 PDF</button>
            {page==='report' && data.id==='demo' && <button className="primary" disabled={locked} onClick={async()=>{
              resetFiles()
              const [video]=await api.pick('video')
              if(video)submit({...blank,video,platform:'其他直播平台'})
            }}><MonitorPlay/>一键分析录像</button>}
          </div></header>
          {page==='report'&&data.id==='demo'&&<div className="demo-guide">选好录像即开始转写，文字可先保存。首次按需下载模型，完整分析约 1.5 GB。<a href="/sense/license.txt" target="_blank" rel="noreferrer">SenseVoiceSmall</a> 在本机运行，录像不上传。核实进出、投放和成交请补充后台记录。</div>}
          <div className="tabs">
            <button aria-current={page==='report'} onClick={()=>navigate('report')}><ChartColumn/>复盘总览</button>
            <button aria-current={page==='replay'} onClick={()=>navigate('replay')}><MonitorPlay/>同步回放</button>
            <button aria-current={page==='book'} onClick={()=>navigate('book')}><NotebookPen/>复盘本</button>
            <button aria-current={page==='ledger'} onClick={()=>navigate('ledger')}><TableProperties/>分钟明细</button>
            <button aria-current={page==='markers'} onClick={()=>navigate('markers')}><Flag/>直播场记</button>
            <button aria-current={page==='compare'} onClick={()=>navigate('compare')}><GitCompareArrows/>场次对比</button>
            <small><ShieldCheck/> {[speechLabel(data),data.rows.some(r=>r.source==='画面识别')&&'PP-OCRv5',data.ai==='local'?'千问 2.5':'规则分析'].filter(Boolean).join(' · ')}</small>
          </div>
          {!!data.warnings.length && <details className="warnings"><summary><CircleHelp/> {data.warnings[0]}{data.warnings.length>1?'　查看全部 '+data.warnings.length+' 条提示':''}</summary>
            {data.warnings.slice(1).map(text=><p key={text}>{text}</p>)}</details>}
          {page==='report'&&previous&&data.mode==='own'&&data.id!=='demo'&&<div className="carry-over">
            上场「{previous.title}」还有 {previous.items.length} 项待跟进
            <button onClick={()=>void task('核对上场执行记录…',async()=>{
              setData(await api.get(previous.id))
              setPosition(0);setSelection(undefined);navigate('book')
            })}>{previous.items[0].owner} · {previous.items[0].head}　查看任务</button>
          </div>}
          {page==='report'?<Overview key={data.id} data={data} seek={seek} changeStep={changeStep} addNote={addNote} save={saveBook} showBook={()=>navigate('book')}/>:
            page==='ledger'?<MinuteLedger key={data.id} data={data} seek={seek} changeStep={changeStep}/>:
            page==='markers'?<MarkerPage key={data.id} data={data} seek={seek} changeStep={changeStep}
              remove={index=>saveBook({...data.book,markers:data.book.markers?.filter((_,i)=>i!==index)})}/>:
            page==='compare'?<Compare key={data.id} data={data} history={history} go={replayScene}/>:
            page==='book'?<Book key={data.id} data={data} save={saveBook} seek={seek} history={history} go={replayScene}/>:
            <Timeline key={data.id} data={data} start={position} selection={selection} addNote={addNote} addMarker={addMarker} changeStep={changeStep} save={saveBook} showBook={()=>navigate('book')}
              onCorrect={data.id==='demo'?undefined:async(row,text)=>{
                setBusy('正在按校对结果重新整理报告和话题库…')
                try{
                  setData(await correct(data.id,row,text))
                  setTopicReturn(false)
                  setMessage('原话已校对，已更新本场统计和话题库。可通过补传与校准重新运行千问。')
                }finally{setBusy('')}
              }}/>}
        </>}
      </main>
      {busy && (generating&&speech?<div className="busy with-speech">
        <div className="processing" role="dialog" aria-label="本机转写与复盘" aria-modal="true">
          <SpeechFeed value={speech}/>
          <div className="process-step"><Loader/><div>{currentStep===speech.status?'正在处理本机音轨':currentStep}
            <small>请保持页面打开，识别进度会在本机保存。</small></div>{pauseButton}</div>
        </div>
      </div>:<div className="busy" role="status"><span><Loader/><div>{currentStep}
        {/千问|转写|语音模型|PP-OCR|识别进度|画面识别/.test(busy)&&<small>请保持页面打开。中断后重新选择相同录像和资料可复用已保存进度。</small>}
        {pauseButton}
      </div></span></div>)}
    </div>
    {cloud&&<CloudDialog data={data} analyze={cloud==='review'} close={()=>setCloud(undefined)} apply={async note=>{
      if(!data)return
      if(data.id!=='demo')await api.saveCloud(data.id,note)
      setData({...data,cloud:note})
      navigate('report')
    }}/>}
    {printing && data && <PrintReport data={data}/>}
  </>
}

createRoot(document.getElementById('root')!).render(<App/>)
