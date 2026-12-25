// Pass an authorized synthetic MP4 with two persistent comments and a visible online count.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict')
const url=process.argv[2]||'http://127.0.0.1:4285/'
;(async()=>{
  // A temporary regular profile exercises the persistent model cache. InPrivate storage can be capped.
  const browser=await chromium.launchPersistentContext('',{channel:'msedge',headless:true,locale:'zh-CN',viewport:{width:1440,height:960}})
  try{
    const page=await browser.newPage({viewport:{width:1440,height:960}})
    const errors=[],parts=new Set()
    if(process.argv[3]==='fallback'){
      await page.route('**/sense/model.json',route=>route.abort())
      let interrupted=false
      await page.route('**/encoder_model_quantized.onnx',route=>{
        if(interrupted)return route.continue()
        interrupted=true
        return route.abort()
      })
      await page.route('**/*.gguf',route=>route.abort())
    }
    page.on('requestfailed',r=>console.log('network',r.url().slice(0,115),r.failure().errorText))
    page.on('request',req=>{
      if(!/^https?:/.test(req.url()))return
      const remote=new URL(req.url()).origin!==new URL(url).origin
      if(!['GET','HEAD'].includes(req.method())||req.postData()||remote&&!/(^huggingface\.co$|\.hf\.co$|\.modelscope\.cn$)/.test(new URL(req.url()).hostname))errors.push(req.method()+' '+req.url().split('?')[0])
      if(req.url().endsWith('.gguf'))parts.add(req.headers().range)
    })
    page.on('pageerror',e=>{console.log('pageerror',e.message.slice(0,200));errors.push(e.message)})
    page.on('console',m=>{if(['error','warning'].includes(m.type()))console.log(m.type(),m.text().slice(0,220))})
    page.on('response',r=>{if(r.status()>=400)console.log('http',r.status(),r.url().slice(0,110))})
    await page.goto(url,{timeout:80000})
    await page.getByText('一键分析录像').waitFor({timeout:60000})
    const choose=page.waitForEvent('filechooser')
    await page.getByText('一键分析录像').click()
    await (await choose).setFiles('.test/class.mp4')
    let before=''
    for(let i=0;i<700;i++){
      await page.waitForTimeout(3000)
      const state=await page.evaluate(()=>document.querySelector('.busy')?.textContent)
      if(!state)break
      if(before!==state)console.log(state.split('请保持页面打开')[0])
      before=state
    }
    await page.locator('.busy').waitFor({state:'hidden',timeout:90000})
    console.log('alerts',await page.locator('[role=alert]').allTextContents())
    await page.screenshot({path:'.test/result.png'})
    const info=await page.evaluate(async()=>{
      const api=window.review,list=await api.history()
      if(!list.length)return {}
      const s=await api.get(list[0].id),lib=await api.library('own')
      return {ai:s.ai,speech:s.rows.filter(r=>r.source==='本地转写').length,
        comments:s.rows.filter(r=>r.comment).map(r=>[r.t,r.comment]),
        online:s.rows.find(r=>r.online)?.online,insights:s.insights.length,
        orders:s.report.summary.orders,enters:s.report.ranks.enters.length,leaves:s.report.ranks.leaves.length,
        warnings:s.warnings,topics:lib.sessions[0].items.length,
        intent:lib.sessions[0].items.some(item=>item.intent?.examples?.some(c=>c.text==='怎么报名')),
        cached:(await (await caches.open('zhuke-qwen-1.5b-q4km')).keys()).length}
    })
    console.log(info,'parts',parts.size)
    assert.ok(info.speech>0)
    assert.ok(info.topics>0)
    assert.ok(info.intent)
    assert.equal(info.online,1286)
    assert.deepEqual(info.comments,[[8,'怎么报名'],[12,'可以分期吗']])
    assert.equal(info.orders,null)
    assert.equal(info.enters+info.leaves,0)
    if(process.argv[3]==='fallback'){
      assert.equal(info.ai,'rules')
      assert.ok(info.warnings.some(s=>s.includes('千问')))
    }else{
      assert.equal(info.ai,'local')
      assert.ok(info.insights>0)
      assert.equal(info.cached,67)
      assert.doesNotMatch(await page.locator('.local-insights').innerText(),/开场破冰/)
      await page.locator('.local-insights button').first().click()
      await page.waitForFunction(()=>document.querySelector('video')?.readyState>=2)
    }
    await page.reload()
    await page.getByRole('button',{name:'话题库',exact:true}).click()
    await page.locator('[data-category=all]').waitFor()
    assert.deepEqual(errors,[])
    console.log('verified')
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
