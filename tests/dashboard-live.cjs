// Replace only the user-selected MediaStreams. Use actual OCR, recorder, report, storage and playback.
const {chromium,_electron}=require('playwright-core')
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
const roles=['dashboard','ads','stream','main']
async function screens(roles){
  const audio=new AudioContext()
  await audio.resume()
  const out=audio.createMediaStreamDestination()
  const oscillator=audio.createOscillator()
  oscillator.connect(out);oscillator.start()
  window.feeds={}
  window.phase=0
  navigator.mediaDevices.getDisplayMedia=async()=>{
    const role=roles.shift()
    const c=document.createElement('canvas'),ctx=c.getContext('2d')
    c.width=960;c.height=540
    function paint(){
      const b=window.phase
      const lines={
        dashboard:['在线人数：'+(b?120:100),'累计进入人数：'+(b?180:150),'累计离开人数：'+(b?60:50),'累计支付订单数：'+(b?9:6),'累计支付金额：'+(b?900:600)],
        ads:['累计消耗：'+(b?150:100)+'元'],
        stream:['推流码率：4200 kbps','帧率：30 fps','丢帧率：2%','断流次数：1'],
        main:['合成直播 '+Math.floor(performance.now()/1000)]
      }[role]
      ctx.fillStyle='#ffffff';ctx.fillRect(0,0,960,540)
      ctx.fillStyle='#14223a';ctx.font='42px Microsoft YaHei'
      lines.forEach((line,i)=>ctx.fillText(line,64,69+92*i))
    }
    paint()
    const id=setInterval(paint,100)
    const s=window.feeds[role]=c.captureStream(10)
    if(role==='main')s.addTrack(out.stream.getAudioTracks()[0])
    s.oninactive=()=>clearInterval(id)
    return s
  }
}
;(async()=>{
 const target=process.argv[2],web=target.startsWith('http')
 const env={...process.env,LIVE_REVIEW_TEST_ROOT:fs.mkdtempSync(path.resolve('.test-output-live-'))}
 delete env.ELECTRON_RUN_AS_NODE
 const b=web?await chromium.launch({channel:'msedge',headless:true}):await _electron.launch({executablePath:path.resolve(target),env,timeout:120000})
 try{
  const p=web?await b.newPage({viewport:{width:1440,height:940}}):await b.firstWindow()
  p.setDefaultTimeout(90000)
  p.on('pageerror',e=>console.log('pageerror',e.message.slice(0,140)))
  if(web&&process.argv.includes('--retry-ocr')){
    let workers=0
    await p.route('**/ocr.js',route=>++workers<=3?route.abort():route.continue())
    await p.route('**/ocr/rec.onnx',route=>route.abort(),{times:1})
  }
  if(web&&process.argv.includes('--slow-ocr')){
    // Simulate a first visit where the OCR worker loads after recording stops.
    await p.route('**/ocr.js',async route=>{
      await new Promise(resolve=>setTimeout(resolve,45000))
      await route.continue()
    })
  }
  if(web)await p.goto(target)
  else await b.evaluate(({desktopCapturer},keys)=>{desktopCapturer.getSources=async()=>keys.map(key=>({id:'window:'+key,name:key}))},roles)
  const click=name=>p.getByRole('button',{name,exact:true}).first().click()
  await p.locator('.gl-frame').waitFor()
  await p.getByRole('button',{name:/直播采集/}).first().click()
  await p.getByLabel('本地 AI 分析').uncheck()
  await p.evaluate(screens,roles)
  if(web){
    for(const name of ['连接数据窗口','连接投流后台','连接推流软件','选择窗口并录制'])await click(name)
  }else{
    for(const key of roles){
      await p.locator('#cap-'+key).selectOption('window:'+key)
      await p.locator('.cap-source').filter({has:p.locator('#cap-'+key)}).getByRole('button').click()
    }
    await click('开始录制')
  }
  await p.waitForSelector(web?'.live-observations':'.cap-markers')
  await p.waitForTimeout(14000)
  const status=()=>p.locator(web?'.live-observations':'.cap-trends').innerText({timeout:5000})
  console.log('First',await status())
  await p.evaluate(()=>window.phase=1)
  await p.waitForTimeout(22000)
  console.log('Second',await status(), await p.locator('[role=alert],[role=status]').allTextContents())
  await p.evaluate(()=>{const t=window.feeds.stream.getVideoTracks()[0];t.stop();t.dispatchEvent(new Event('ended'))})
  await p.waitForTimeout(1500)
  assert.equal(await p.evaluate(()=>window.feeds.main.active),true)
  await click(web?'结束录制并复盘':'结束录制')
  await p.waitForSelector('.dashboard,main > [role=alert]',{timeout:180000})
  const entry=await p.evaluate(async()=>{
    const s=await window.review.get((await window.review.history())[0].id,30)
    return {rows:s.rows.filter(r=>r.t<=6),bin:s.report.bins[0],warnings:s.warnings,duration:s.duration}
  })
  console.log(JSON.stringify(entry))
  for(const [k,v] of Object.entries({online:100,enters:30,leaves:10,orders:3,revenue:300,spend:50}))assert.equal(entry.bin[k],v,k)
  for(const [k,v] of Object.entries({bitrate:4200,fps:30,dropPct:2,outages:1}))assert.ok(entry.rows.some(r=>r[k]===v),k)
  for(const role of ['运营视角','投流视角','技术推流']){await click(role);console.log(role,await p.locator('.metric-card').count())}
  await p.locator('.metric-card').first().locator('button').click({position:{x:60,y:20}})
  await p.waitForFunction(()=>{const v=document.querySelector('video');return v?.readyState>=2})
  console.log('Multi-window local OCR, synchronized capture, disconnect and replay PASS')
 }finally{await b.close()}
})().catch(e=>{console.error(e.message.slice(0,460));process.exitCode=1})
