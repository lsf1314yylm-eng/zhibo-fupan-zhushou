import {useEffect,useState} from 'react'
import {HardDrive} from 'lucide-react'

export function OfflineReady(){
  const [state,set]=useState('准备离线使用')
  useEffect(()=>{
    if('serviceWorker' in navigator)void navigator.serviceWorker.getRegistration().then(reg=>{
      if(reg?.active?.scriptURL===location.origin+'/offline-worker.js')set('离线基础包已就绪')
    }).catch(()=>{})
  },[])
  async function install(){
    set('正在准备离线基础包…')
    const progress=(e:MessageEvent)=>{
      if(e.data?.type==='offline-progress')set('正在准备 '+e.data.done+' / '+e.data.total)
    }
    try{
      navigator.serviceWorker.addEventListener('message',progress)
      const reg=await navigator.serviceWorker.register('/offline-worker.js',{updateViaCache:'none'})
      const current=reg.installing??reg.waiting??reg.active
      if(!current)throw Error()
      if(current.state!=='activated')await new Promise<void>((resolve,reject)=>{
        const check=()=>{
          if(current.state==='activated')resolve()
          else if(current.state==='redundant')reject(Error())
        }
        current.onstatechange=check
        check()
      })
      set('离线基础包已就绪')
    }catch{set('准备中断，点击续传')}
    finally{navigator.serviceWorker?.removeEventListener('message',progress)}
  }
  return <button className="local" type="button" style={{textAlign:'left',height:'auto'}} onClick={install} disabled={state.includes('正在')}
    title="首次联网下载约 119 MB，中断后重试将复用已完成的文件。包含轻量转写、画面识别、分析引擎和表格导出。千问和中文增强需先联网完成一次模型加载。">
    <HardDrive/><div>{state}<small>轻量转写、OCR 和规则复盘</small></div>
  </button>
}
