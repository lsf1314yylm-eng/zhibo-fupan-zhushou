// Isolated module tests. No app, model downloads, server, disk fixtures or persistent profile.
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {execFileSync}=require('node:child_process')
const {chromium}=require('playwright-core')
const {buildSync}=require('esbuild')

let browser,code
test.before(async()=>{
  const imports=['ocr.ts','transcribe.ts','resume.ts','Regions.tsx']
    .map(name=>"export * from './src/"+name+"'")
  imports.push("export {createElement,useState} from 'react'; export {createRoot} from 'react-dom/client'")
  code=buildSync({stdin:{contents:imports.join('\n'),resolveDir:process.cwd()},
    write:false,bundle:true,jsx:'automatic',globalName:'media',define:{'import.meta.url':'location.href'},loader:{'.css':'empty'}}).outputFiles[0].text
  browser=await chromium.launch({channel:'msedge',headless:true})
})
test.after(()=>browser?.close())

async function fixture(t,preview=false){
  const page=await browser.newPage()
  t.after(()=>page.close())
  await page.route('**/*',route=>route.fulfill({contentType:'text/html',body:'<!doctype html>'}))
  await page.addInitScript({content:code+';window.media=media'})
  await page.addInitScript(preview=>{
    window.file=(bytes='synthetic')=>new File([bytes],'样本.mp4',{lastModified:123})
    window.calls=[]
    window.terminated=0
    window.Worker=class {
      postMessage(input){
        const audio=input instanceof Float32Array
        calls.push(audio?'asr':[input.width,input.height])
        input.close?.()
        const data=(Array.isArray(window.fail)?window.fail.includes(calls.length):calls.length===window.fail)?{error:'故意中断'}:audio?
          {chunks:[{timestamp:[0,1],text:'本机转写'}]}:
          {lines:[{text:'怎么报名 13800000000',box:[1,2,9,10],score:.98}]}
        queueMicrotask(()=>this.onmessage({data}))
      }
      terminate(){window.terminated++}
    }
    // A canvas is a real drawImage source. Only video decoding and seeking are simulated.
    const create=document.createElement.bind(document)
    window.read=(mode='own',regions,bytes)=>media.scan(file(bytes),6,()=>{},mode,regions)
    if(preview)return
    document.createElement=(name,...args)=>{
      if(name!=='video')return create(name,...args)
      const frame=create('canvas')
      frame.videoWidth=frame.width=800
      frame.videoHeight=frame.height=400
      frame.load=()=>{}
      for(const [prop,event] of [['src','loadeddata'],['currentTime','seeked']]){
        Object.defineProperty(frame,prop,{set:()=>queueMicrotask(()=>frame.dispatchEvent(new Event(event)))})
      }
      return frame
    }
  },preview)
  await page.goto('https://localhost/')
  return page
}

test('OCR retries at the failed frame after reload and reuses the completed stage',async t=>{
  const page=await fixture(t)
  await assert.rejects(page.evaluate(()=>{window.fail=2;return read()}),/故意中断/)
  assert.equal(await page.evaluate(()=>terminated),1)
  await page.reload()
  const frames=await page.evaluate(()=>read())
  assert.deepEqual(frames.map(f=>f.t),[0,2,4])
  assert.equal(await page.evaluate(()=>calls.length),2)
  assert.deepEqual(await page.evaluate(()=>read()),frames)
  assert.equal(await page.evaluate(()=>calls.length),2)
  assert.equal(await page.evaluate(async()=>{
    const db=await new Promise(resolve=>{
      const req=indexedDB.open('zhuke-media-v1')
      req.onsuccess=()=>resolve(req.result)
    })
    const values=await new Promise(resolve=>{
      const req=db.transaction('chunks').objectStore('chunks').getAll()
      req.onsuccess=()=>resolve(req.result)
    })
    db.close()
    return values.length===3&&!/怎么报名|13800000000|样本|synthetic/.test(JSON.stringify(values))
      &&values.every(v=>v.data instanceof ArrayBuffer)
  }),true)
})

test('manual OCR crops use percentages, restore frame coordinates and isolate cache entries',async t=>{
  const page=await fixture(t)
  const regions={comment:{x:10,y:25,w:40,h:50},text:{x:0,y:80,w:100,h:20},
    online:{x:75,y:0,w:25,h:10},metrics:{x:0,y:0,w:50,h:20}}
  const [frame]=await page.evaluate(r=>read('own',r),regions)
  assert.deepEqual(frame.lines.map(l=>l.key),['comment','text','online','metrics'])
  assert.deepEqual(frame.lines[0].box,[81,102,89,110])
  assert.deepEqual(await page.evaluate(()=>calls.slice(0,4)),[[320,200],[800,80],[200,40],[400,80]])
  assert.deepEqual(await page.evaluate(()=>media.savedRegions(file(),'own')),regions)
  const counts=await page.evaluate(async r=>{
    const counts=[]
    for(const args of [['own',{...r,comment:{h:50,w:40,y:25,x:10}}],['peer',r],
      ['own',r,'synThetic'],['own',{comment:{...r.comment,x:11}}],['own']]){
      await read(...args)
      counts.push(calls.length)
    }
    await media.clearProgress(file(),'own',r)
    await read('peer',r)
    await read('own',r)
    return [...counts,calls.length]
  },regions)
  assert.deepEqual(counts,[12,24,36,39,42,54])
})

test('pause waits at a frame boundary and resume continues the same call',async t=>{
  const page=await fixture(t)
  await page.evaluate(()=>{
    window.result=media.scan(file(),6,()=>{if(!calls.length)media.pauseMedia()})
  })
  await page.waitForFunction(()=>calls.length===1,null,{timeout:2000})
  const frames=await page.evaluate(()=>{media.resumeMedia();return window.result})
  assert.deepEqual(frames.map(f=>f.t),[0,2,4])
  assert.equal(await page.evaluate(()=>terminated),1)
})

test('explicit full frame clears the last selection without erasing its separate checkpoint',async t=>{
  const page=await fixture(t)
  const result=await page.evaluate(async()=>{
    const r={comment:{x:10,y:25,w:40,h:50}}
    await read('own',r)
    await read('own',{})
    const previous=await media.savedRegions(file())
    await read('own',r)
    await media.clearProgress(file(),'own',r)
    return [previous,await media.savedRegions(file()),calls.length]
  })
  assert.deepEqual(result,[undefined,undefined,6])
})

test('ASR uses real PCM decoding and resumes without repeating audio or skipping silence',async t=>{
  const page=await fixture(t)
  const run=async fail=>page.evaluate(async fail=>{
    // 85 seconds, mono 16-bit PCM at 16 kHz. Second chunk silent.
    const length=85*16000, wav=new ArrayBuffer(44+length*2)
    const view=new DataView(wav)
    for(const [at,str] of [[0,'RIFF'],[8,'WAVEfmt '],[36,'data']])new Uint8Array(wav,at,str.length).set(new TextEncoder().encode(str))
    for(const [at,n] of [[4,wav.byteLength-8],[16,16],[24,16000],[28,32000],[40,length*2]])view.setUint32(at,n,true)
    for(const [at,n] of [[20,1],[22,1],[32,2],[34,16]])view.setUint16(at,n,true)
    new Int16Array(wav,44).fill(8000).fill(0,28*16000,56*16000)
    window.fail=fail
    return media.transcribe(new File([wav],'样本.wav',{lastModified:123}),85,()=>{})
  },fail)
  // Both the primary model and the same-chunk fallback must fail for an interruption.
  await assert.rejects(run([2,3]),/故意中断/)
  assert.deepEqual(await page.evaluate(()=>calls),['asr','asr','asr'])
  await page.reload()
  const rows=await run()
  assert.deepEqual(rows.map(r=>r.t),[0,56,84])
  assert.deepEqual(await page.evaluate(()=>calls),['asr','asr'])
  assert.deepEqual(await run(),rows)
  assert.equal(await page.evaluate(()=>terminated),1)
})

test('180 minutes of frame checkpoints stay ordered across batch boundaries and clear precisely',async t=>{
  const page=await fixture(t)
  const result=await page.evaluate(async()=>{
    const work=await media.checkpoint(file(),'own','ocr',()=>{})
    for(let i=0;i<5400;i++)await work.save([{t:i*2}],i===5399)
    const restored=await media.scan(file(),10800,()=>{})
    await media.clearProgress(file(),'own')
    return [restored.length,restored.every(({t},i)=>t===i*2),calls.length,(await read()).length,calls.length]
  })
  assert.deepEqual(result,[5400,true,0,3,3])
})

test('preview supports reverse drag, replacing a region and returning to automatic mode',async t=>{
  const page=await fixture(t,true)
  assert.equal(await page.evaluate(()=>typeof media.Regions),'function')
  await page.addStyleTag({content:readFileSync('src/regions.css','utf8')})
  const clip=execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=blue:s=640x360:r=5:d=2',
    '-c:v','libx264','-movflags','frag_keyframe+empty_moov','-f','mp4','pipe:1'],{windowsHide:true})
  await page.evaluate(bytes=>{
    const file=new File([new Uint8Array(bytes)],'样本.mp4',{type:'video/mp4'})
    function View(){
      const [value,set]=media.useState()
      return media.createElement(media.Regions,{file,value,onChange:r=>{window.drawn=r;set(r)}})
    }
    media.createRoot(document.body).render(media.createElement(View))
  },Array.from(clip))
  await page.getByText('识别区域',{exact:false}).first().click({timeout:3000})
  await page.waitForFunction(()=>document.querySelector('video')?.readyState>=2,null,{timeout:4000})
  const {x,y,width,height}=await page.locator('video').boundingBox()
  for(const start of [.7,.6]){
    await page.mouse.move(x+start*width,y+height*.8)
    await page.mouse.down()
    await page.mouse.move(x+width*.1,y+height*.2)
    await page.mouse.up()
    const {comment}=await page.evaluate(()=>window.drawn)
    assert.ok(Math.abs(comment.x-10)<1&&Math.abs(comment.y-20)<1&&Math.abs(comment.w-(100*start-10))<1&&Math.abs(comment.h-60)<1)
  }
  await page.getByRole('button',{name:'恢复全画面'}).click({timeout:2000})
  assert.equal(await page.evaluate(()=>window.drawn),undefined)
})
