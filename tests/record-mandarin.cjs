const {chromium}=require('playwright-core')
const fs=require('fs')
const folder='.test/mandarin/'
const script=JSON.parse(fs.readFileSync(folder+'script.json','utf8').replace(/^\uFEFF/,''))
const markup=`<!doctype html><meta charset="utf-8"><title>ZhukeSpeechFixture</title>
<style>body{padding:38px;background:#0d3046;color:#f6ffff;font:26px "Microsoft YaHei UI"}b{color:#53e1bd}p{color:#bee1f8}h1{font-size:58px;margin:80px 0 55px}progress{width:100%;accent-color:#13d7a0}</style>
<b>逐刻 · 合成直播测试</b>　　手机摄影课 <p>普通话语音识别专用样本 · 无口播字幕</p>
<h1>开场准备</h1><div></div><progress max="100"></progress><button>开始</button>`
;(async()=>{
  const b=await chromium.launch({channel:'msedge',headless:true,args:['--auto-accept-this-tab-capture','--auto-select-tab-capture-source-by-title=ZhukeSpeechFixture']})
  try{
    const page=await b.newPage({viewport:{width:960,height:540}})
    await page.route('**/*',r=>r.fulfill({body:markup,contentType:'text/html; charset=utf-8'}))
    await page.goto('https://record.test/')
    await page.exposeFunction('appendData',bytes=>fs.appendFileSync(folder+'screen.webm',Buffer.from(bytes,'base64')))
    fs.writeFileSync(folder+'screen.webm','')
    await page.evaluate(async clips=>{
      const audio=new AudioContext({sampleRate:48000})
      const parts=await Promise.all(clips.map(c=>audio.decodeAudioData(Uint8Array.from(atob(c),v=>v.charCodeAt(0)).buffer)))
      window.finished=new Promise((resolve,reject)=>{
        document.querySelector('button').onclick=async()=>{
          try{
            await audio.resume()
            const tab=await navigator.mediaDevices.getDisplayMedia({preferCurrentTab:true,video:{displaySurface:'browser',frameRate:10},audio:false})
            const track=tab.getVideoTracks()[0]
            if(track.getSettings().displaySurface!=='browser')throw Error('Only a dedicated browser tab is allowed')
            document.querySelector('button').remove()
            const out=audio.createMediaStreamDestination()
            const recorder=new MediaRecorder(new MediaStream([track,...out.stream.getAudioTracks()]),{mimeType:'video/webm;codecs=vp8,opus'})
            let write=Promise.resolve()
            const rows=[]
            recorder.ondataavailable=e=>{
              write=write.then(async()=>{
                const buf=new Uint8Array(await e.data.arrayBuffer())
                let text=''
                for(let i=0;i<buf.length;i+=16384)text+=String.fromCharCode(...buf.subarray(i,i+16384))
                await window.appendData(btoa(text))
              })
            }
            recorder.onstop=async()=>{await write;track.stop();resolve(rows)}
            recorder.start(2000)
            const zero=audio.currentTime
            let at=.85
            for(const [index,clip] of parts.entries()){
              const node=audio.createBufferSource()
              node.buffer=clip;node.connect(out);node.start(zero+at)
              rows.push({t:at,end:at+clip.duration})
              at+=clip.duration+(index%3===0?.65:.2)
            }
            const labels=['开场与欢迎','拍摄准备','对焦与曝光','学员案例','直播问答','教学安排','课程报价','服务范围','课程时间','付款与售后','报名说明','收尾答疑']
            const clock=setInterval(()=>{
              const t=audio.currentTime-zero
              const i=rows.findLastIndex(r=>r.t<=t)
              if(i>=0)document.querySelector('h1').textContent=labels[i]
              document.querySelector('div').textContent='直播中　'+t.toFixed(1)+' 秒　·　第 '+(i+1)+' 段'
              document.querySelector('progress').value=t/at*100
              if(t>at+.6){clearInterval(clock);recorder.stop()}
            },100)
          }catch(e){reject(e)}
        }
      })
    },script.map((_,i)=>fs.readFileSync(folder+i+'.wav').toString('base64')))
    await page.click('button')
    const times=await page.evaluate(()=>Promise.race([window.finished,new Promise((_,reject)=>setTimeout(()=>reject(Error('Timed out')),140000))]))
    fs.writeFileSync(folder+'reference.json',JSON.stringify(times.map((r,i)=>({...r,text:script[i]})),null,2))
    console.log('Browser tab recorded',times.length,'lines',times.at(-1).end)
  }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
