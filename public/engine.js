import {loadPyodide} from './py/pyodide.mjs'
const ready=(async()=>{
  const [py,bundle]=await Promise.all([loadPyodide({indexURL:new URL('./py/',location.href).href}),
    fetch('/py/review.zip').then(r=>r.arrayBuffer())])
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
      postMessage({id,error:'本机分析引擎加载失败，请检查网络并刷新网页。'})
    }finally{
      for(const file of paths)py.FS.unlink(file)
      py?.globals.delete('request')
    }
  })
}
