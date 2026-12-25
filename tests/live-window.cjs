// The browser receives two synthetic MediaStreams. OCR, capture and reporting run unmodified.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict'),fs=require('fs')
const url=process.argv[2]||'http://127.0.0.1:4285/'
;(async()=>{
 const b=await chromium.launch({channel:'msedge',headless:true})
 try{
  const p=await b.newPage({viewport:{width:1440,height:940}})
  const failures=[]
  p.on('pageerror',e=>failures.push(e.message))
  p.on('request',r=>{if(/^https?:/.test(r.url())&&(new URL(r.url()).origin!==new URL(url).origin||r.method()!=='GET'))failures.push('unexpected network request')})
  await p.goto(url,{timeout:90000})
  await p.waitForSelector('.gl-frame',{timeout:90000})
  const click=name=>p.getByRole('button',{name,exact:true}).first().click()
  await p.getByRole('button',{name:/直播采集/}).first().click()
  const add=p.getByRole('button',{name:'连接数据窗口',exact:true})
  assert.equal(await add.count(),1,'missing second window connection')
  await p.getByLabel('本地 AI 分析').uncheck()
  await p.evaluate(async data=>{
    const el=document.createElement('video')
    el.muted=true
    el.src=URL.createObjectURL(new Blob([Uint8Array.from(atob(data),v=>v.charCodeAt(0))],{type:'video/mp4'}))
    document.body.append(el)
    await new Promise(r=>{el.onloadedmetadata=r})
    await new Promise(r=>{el.onseeked=r;el.currentTime=16})
    const canvas=document.createElement('canvas'),blank=document.createElement('canvas')
    blank.width=canvas.width=960;blank.height=canvas.height=540
    const ctx=canvas.getContext('2d')
    setInterval(()=>{ctx.drawImage(el,0,0);blank.getContext('2d').fillRect(0,0,960,540)},100)
    window.shared=[]
    navigator.mediaDevices.getDisplayMedia=async options=>{
      const s=(options.audio?blank:canvas).captureStream(10)
      window.shared.push(s)
      return s
    }
  },fs.readFileSync('.test/class.mp4').toString('base64'))
  await add.click()
  await click('选择窗口并录制')
  await p.locator('.live-observations').getByText(/怎么报名/).first().waitFor({timeout:180000})
  assert.match(await p.locator('.live-observations').innerText(),/1,?286/)
  await p.waitForFunction(()=>!document.querySelector('.live-observations b').textContent.endsWith('00:00:00'))
  await p.screenshot({path:'.test/ports-live.png'})
  await p.evaluate(()=>{const track=shared[0].getVideoTracks()[0];track.stop();track.dispatchEvent(new Event('ended'))})
  await p.getByText(/数据窗口已断开/).first().waitFor()
  await click('结束录制并复盘')
  await p.waitForSelector('.dashboard, main > .alert[role=alert]',{timeout:150000})
  assert.deepEqual(await p.getByRole('alert').allTextContents(),[])
  const result=await p.evaluate(async()=>{
    const s=await window.review.get((await window.review.history())[0].id)
    if(!s.warnings.some(w=>w.includes('数据窗口采集中断')))throw Error('Missing interruption warning')
    return {stopped:shared.map(stream=>stream.getVideoTracks()[0].readyState),comments:s.rows.filter(r=>r.comment).map(r=>r.comment),peak:s.report.summary.peak,orders:s.report.summary.orders}
  })
  assert.deepEqual(result.stopped,['ended','ended'])
  assert.equal(result.peak,1286)
  assert.equal(result.orders,null)
  assert.deepEqual(result.comments,['怎么报名','可以分期吗'])
  assert.deepEqual(failures,[])
  console.log('PASS · two simulated windows, real local PP-OCR, recording, privacy, cleanup and saved report')
 }finally{await b.close()}
})().catch(e=>{console.error(e.message.slice(0,360));process.exitCode=1})
