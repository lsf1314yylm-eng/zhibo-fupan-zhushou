import {loadPyodide} from './py/pyodide.mjs'
const ready=(async()=>{
  const [py,bundle]=await Promise.all([loadPyodide({indexURL:new URL('./py/',location.href).href}),
    fetch('/py/review.zip').then(r=>{if(!r.ok)throw Error('分析模块不可用');return r.arrayBuffer()})])
  py.unpackArchive(bundle,'zip')
  py.runPython('import web')
  return py
})()
let pending=Promise.resolve()
onmessage=({data:{id,payload,files}})=>{
  pending=pending.then(async()=>{
    const paths=[]
    let py
    try{
      py=await ready
      for(const [i,file] of files.entries()){
        const ext=payload.files[i].path.split('.').pop().toLowerCase()
        if(!['csv','xlsx','srt','vtt','json'].includes(ext)) throw Error('仅支持 CSV、XLSX、SRT、VTT、JSON')
        const path='data'+i+'.'+ext
        py.FS.writeFile(path,new Uint8Array(await file.arrayBuffer()))
        paths.push(path)
      }
      py.globals.set('request',JSON.stringify(payload))
      postMessage({id,...JSON.parse(py.runPython('web.dispatch(request)'))})
    }catch(e){
      console.error(e)
      postMessage({id,reset:!py,error:py?'分析文件读取失败，请确认文件未移动，或重新选择文件。':'本机分析引擎加载失败，请检查连接后点击生成复盘重试。'})
    }finally{
      for(const file of paths)py.FS.unlink(file)
      py?.globals.delete('request')
    }
  })
}
