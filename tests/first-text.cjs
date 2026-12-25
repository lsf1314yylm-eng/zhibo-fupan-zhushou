// Real browser, empty profile, synthetic Mandarin sales recording. No captions or reference provided.
const {chromium}=require('playwright-core'),fs=require('fs'),assert=require('node:assert/strict')
const [label='local',url='http://127.0.0.1:4285/',kind='speech']=process.argv.slice(2)
const dir='.test/mandarin/'
;(async()=>{
 const browser=await chromium.launchPersistentContext('',{channel:'msedge',headless:true,locale:'zh-CN',viewport:{width:1440,height:950},acceptDownloads:true})
 try{
  const p=await browser.newPage()
  const errors=[],times={},requests={}
  let start=0
  const mark=key=>{if(!times[key]){times[key]=(Date.now()-start)/1000; console.log(key,times[key])}}
  const click=name=>p.getByRole('button',{name,exact:true}).first().click()
  const pick=async name=>{
    const wait=p.waitForEvent('filechooser')
    await p.getByRole('button',{name:/选择录像/}).first().click()
    const picker=await wait
    start=Date.now()
    await picker.setFiles(dir+name+'.mp4')
  }
  p.on('pageerror',e=>errors.push(e.message.slice(0,100)))
  p.on('request',r=>{
    if(!/^https?:/.test(r.url()))return
    if(!['GET','HEAD'].includes(r.method()))errors.push('unexpected network write')
    const path=new URL(r.url()).pathname
    const model=path.endsWith('.gguf')?'qwen':path.endsWith('/model.int8.onnx')?'sense':path.endsWith('/speech.js')?'tiny':path.endsWith('/ocr.js')?'ocr':null
    if(model){mark(model);requests[model]=(requests[model]||0)+1}
  })
  await p.goto(url,{timeout:120000})
  await p.waitForSelector('.dashboard',{timeout:90000})
  if(kind==='quick'){
    const wait=p.waitForEvent('filechooser')
    await click('一键分析录像')
    const picker=await wait
    start=Date.now()
    await picker.setFiles(dir+'course.mp4')
  }else{
    await click('导入录像')
    await pick('course')
  }
  const panel=p.locator('.speech-feed:visible').first()
  await panel.waitFor({timeout:6000})
  mark('start')
  const lines=panel.locator('.speech-line')
  await lines.first().waitFor({timeout:480000})
  mark('first')
  const first=await lines.first().innerText()
  assert.match(first,/直播|晚上|欢迎|摄影|各位/)
  console.log('first text',first)
  assert.ok(!requests.qwen&&!requests.ocr)
  await p.screenshot({path:dir+label+'-first.png'})
  if(kind!=='quick'){
    const downloaded=p.waitForEvent('download')
    await panel.getByRole('button',{name:/保存文字/}).click()
    const partial=fs.readFileSync(await (await downloaded).path(),'utf8')
    assert.match(partial,/各位|欢迎|直播间/)
    assert.match(partial,/初稿/)
    await p.getByLabel('识别画面中的弹幕').uncheck()
    await p.getByLabel('自动进行千问复盘').uncheck()
    await click('生成复盘')
  }
  await p.waitForFunction(()=>document.querySelector('.busy .speech-feed[data-ready="true"]')||(!document.querySelector('.busy')&&document.querySelector('.dashboard')),null,{timeout:900000})
  mark('transcript')
  if(kind==='quick'){
    await p.screenshot({path:dir+label+'-ready.png'})
    const download=p.waitForEvent('download')
    await panel.getByRole('button',{name:/保存文字/}).click()
    const text=fs.readFileSync(await (await download).path(),'utf8')
    assert.match(text,/2980元.*980元/s)
  }
  await p.waitForFunction(()=>!document.querySelector('.busy')&&document.querySelector('.dashboard'),null,{timeout:2400000})
  mark('report')
  const result=await p.evaluate(async()=>{
    const api=window.review,h=await api.history(),s=await api.get(h[0].id)
    return {count:h.length,rows:s.rows.filter(r=>r.source==='本地转写').map(({t,end,text,asr})=>({t,end,text,asr})),ai:s.ai,warnings:s.warnings}
  })
  fs.writeFileSync(dir+label+'-timing.json',JSON.stringify({times,first,requests,...result},null,2))
  assert.equal(result.count,1)
  assert.match(result.rows.map(r=>r.text).join(''),/原价是2980元.*价格是980元/)
  if(fs.existsSync(dir+'live.json')){
    const expected=JSON.parse(fs.readFileSync(dir+'live.json','utf8'))
    assert.deepEqual(result.rows.map(({asr,...row})=>row),expected.rows)
    console.log('Final rows identical to V6')
  }
  assert.ok(result.rows.every(r=>r.asr==='SenseVoiceSmall'))
  assert.equal(result.ai,kind==='quick'?'local':'rules')
  if(kind!=='quick')assert.ok(!requests.qwen)
  assert.ok(requests.sense>=20&&requests.sense<40)
  assert.equal(requests.tiny,1)
  assert.deepEqual(errors,[])
  console.log('PASS',requests,result.rows.length,'final rows',result.ai)
  const before={...requests}
  await click('导入录像')
  await pick('noise')
  await lines.first().waitFor({timeout:90000})
  mark('warm')
  assert.equal(requests.tiny,before.tiny)
  assert.equal(requests.sense,before.sense)
  await p.getByLabel('本地 AI 分析').uncheck()
  await panel.waitFor({state:'hidden'})
  console.log('PASS warm model reuse and cancellation')
  fs.writeFileSync(dir+label+'-timing.json',JSON.stringify({times,first,requests,...result},null,2))
 }finally{await browser.close()}
})().catch(e=>{console.error(e.message.slice(0,420));process.exitCode=1})
