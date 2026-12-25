const request=fetch.bind(self)
async function get(input,opts){
  for(let attempt=0;;attempt++){
    try{
      const response=await request(input,opts)
      if(!response.ok&&response.status>=500)throw Error('语音组件暂时不可用')
      return response
    }catch(e){
      if(attempt>=2||opts?.signal?.aborted)throw e
      await new Promise(resolve=>setTimeout(resolve,800*(attempt+1)))
    }
  }
}
self.fetch=async (input,opts)=>{
  const url=typeof input==='string'?input:input.url
  if(url?.endsWith('decoder_model_merged_quantized.onnx')){
    const pieces=await Promise.all([0,1].map(async i=>{
      const response=await get(url+'.'+i,opts)
      if(!response.ok) throw Error('语音模型加载失败')
      return response.arrayBuffer()
    }))
    const data=new Blob(pieces)
    return new Response(data,{headers:{'Content-Length':String(data.size)}})
  }
  return get(input,opts)
}
let transcribe
onmessage=async ({data})=>{
  try{
    if(!transcribe){
      const {env,pipeline}=await import('/asr/transformers.min.js')
      env.allowRemoteModels=false
      env.allowLocalModels=true
      env.localModelPath='/asr/'
      env.backends.onnx.wasm.wasmPaths=new URL('/asr/',location.href).href
      env.backends.onnx.wasm.numThreads=1
      transcribe=await pipeline('automatic-speech-recognition','Xenova/whisper-tiny',{dtype:'q8',device:'wasm'})
    }
    const output=await transcribe(data,{language:'zh',task:'transcribe',return_timestamps:true})
    postMessage({chunks:output.chunks??[]})
  }catch(e){
    console.error(e)
    postMessage({error:'中文语音模型未能运行，请检查网络、浏览器兼容性或导入字幕。'})
  }
}
