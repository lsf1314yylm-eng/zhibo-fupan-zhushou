import * as ort from '/ocr/ort.wasm.min.mjs'
ort.env.wasm.numThreads=1
ort.env.logLevel='error'
ort.env.wasm.wasmPaths=new URL('/ocr/',location.href).href
async function resource(name){
  for(let attempt=0;;attempt++){
    try{
      const r=await fetch('/ocr/'+name)
      if(!r.ok||r.headers.get('content-type')?.includes('text/html'))throw Error('OCR 资源不可用')
      return await r.arrayBuffer()
    }catch(error){
      if(attempt>=2)throw error
      await new Promise(done=>setTimeout(done,750*(attempt+1)))
    }
  }
}
const open=async name=>ort.InferenceSession.create(new Uint8Array(await resource(name+'.onnx')),{executionProviders:['wasm'],logSeverityLevel:3})
let ready
const canvas=new OffscreenCanvas(1,1)
const ctx=canvas.getContext('2d',{willReadFrequently:true})
let previous=new Map()
const mean=[.485,.456,.406],std=[.229,.224,.225]

function input(image,box,w,h,detect){
  canvas.width=w
  canvas.height=h
  const [x,y,right,bottom]=box
  ctx.drawImage(image,x,y,right-x,bottom-y,0,0,w,h)
  const pixels=ctx.getImageData(0,0,w,h).data
  const width=detect?w:Math.max(320,w)
  const data=new Float32Array(width*h*3)
  for(let c=0;c<3;c++){
    const mult=detect?1/std[c]:2,offset=detect?mean[c]/std[c]:1
    for(let j=0;j<h;j++){
      let at=(c*h+j)*width
      for(let i=(j*w)*4+2-c,end=i+w*4;i<end;i+=4)data[at++]=pixels[i]*mult/255-offset
    }
  }
  return new ort.Tensor('float32',data,[1,3,h,width])
}

// DB probability map, connected text regions and rectangular expansion for screen text.
function boxes(prob,w,h,sx,sy){
  const found=[],queue=new Int32Array(w*h)
  for(let i=0;i<prob.length;i++){
    if(prob[i]<.3)continue
    let count=1,left=w,right=0,top=h,bottom=0,sum=prob[i]
    queue[0]=i
    prob[i]=0
    for(let j=0;j<count;j++){
      const index=queue[j],x=index%w,y=(index/w)|0
      left=Math.min(left,x);right=Math.max(right,x)
      top=Math.min(top,y);bottom=Math.max(bottom,y)
      for(let v=Math.max(0,y-1);v<=Math.min(h-1,y+1);v++){
        for(let k=v*w+Math.max(0,x-1);k<=v*w+Math.min(w-1,x+1);k++){
          if(prob[k]>=.3){
            sum+=prob[k]
            prob[k]=0
            queue[count++]=k
          }
        }
      }
    }
    if(count<10||sum/count<.6||bottom-top<2)continue
    found.push([left,top,right+1,bottom+1])
  }
  // A nickname and message or a label and number can be detected separately.
  const lines=[]
  for(const box of found.sort((a,b)=>a[0]-b[0])){
    const [l,t,r,b]=box
    const prev=lines.find(a=>l>=a[2]&&l-a[2]<(b-t)*1.4&&Math.abs(a[1]+a[3]-t-b)<(b-t)*.7)
    if(prev){
      prev[1]=Math.min(prev[1],t);prev[2]=r;prev[3]=Math.max(prev[3],b)
    }else lines.push(box)
  }
  return lines.sort((a,b)=>a[1]-b[1]).map(([l,t,r,b])=>{
    const pad=.75*(r-l)*(b-t)/(r-l+b-t)
    return [Math.max(0,l-pad)*sx,Math.max(0,t-pad)*sy,Math.min(w,r+pad)*sx,Math.min(h,b+pad)*sy].map(Math.round)
  })
}

function decode(tensor,chars){
  const data=tensor.data, n=chars.length
  if(tensor.dims.at(-1)!==n)throw Error('字典与模型不符')
  let text='',prev=0,sum=0,count=0
  for(let i=0;i<data.length;i+=n){
    let best=0
    for(let k=1;k<n;k++)if(data[i+k]>data[i+best])best=k
    if(best&&best!==prev){text+=chars[best];sum+=data[i+best];count++}
    prev=best
  }
  return {text:text.trim(),score:count?sum/count:0}
}

async function run(session,tensor){
  const output=await session.run({[session.inputNames[0]]:tensor})
  return output[session.outputNames[0]]
}

onmessage=async({data:image})=>{
  try{
    ready??=Promise.all([open('det'),open('rec'),resource('characters.json').then(b=>JSON.parse(new TextDecoder().decode(b)))])
    const [det,rec,chars]=await ready
    const {width,height}=image,scale=960/Math.max(width,height)
    const dim=s=>Math.max(32,Math.round(s*scale/32)*32)
    const w=dim(width),h=dim(height)
    const map=await run(det,input(image,[0,0,width,height],w,h,true))
    const lines=[],current=new Map()
    for(const box of boxes(map.data,w,h,width/w,height/h)){
      const [l,t,r,b]=box
      if(b<=t||r<=l)continue
      const size=Math.max(1,Math.min(1600,Math.ceil(48*(r-l)/(b-t))))
      const crop=input(image,box,size,48,false)
      const key=box.join(','),last=previous.get(key)
      const same=last&&last.crop.data.length===crop.data.length&&crop.data.every((v,i)=>v===last.crop.data[i])
      const item=same?last.item:decode(await run(rec,crop),chars)
      current.set(key,{item,crop})
      if(item.text&&item.score>=.85)lines.push({...item,box})
    }
    previous=current
    postMessage({lines})
  }catch(e){
    postMessage({error:e.message||'OCR 识别失败'})
  }finally{image.close()}
}
