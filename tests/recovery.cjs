// End-to-end checkpoint recovery with real PP-OCRv5 and only the synthetic classroom recording.
const {chromium}=require('playwright-core')
const assert=require('node:assert/strict')
const url=process.argv[2]||'http://127.0.0.1:4285/'
;(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true})
 const context=await browser.newContext({viewport:{width:1400,height:950}})
 let page
 const click=name=>page.getByRole('button',{name,exact:true}).first().click()
 const count=()=>page.evaluate(async()=>new Promise((ok,reject)=>{
   const open=indexedDB.open('zhuke-media-v1')
   open.onsuccess=()=>{
     const db=open.result
     const request=db.transaction('chunks').objectStore('chunks').getAllKeys()
     request.onsuccess=()=>{ok(request.result.filter(k=>k.length===4).length);db.close()}
     request.onerror=()=>reject(request.error)
   }
 }))
 const select=async()=>{
   page=await context.newPage()
   page.setDefaultTimeout(60000)
   await page.goto(url,{timeout:90000})
   await click('导入录像')
   const file=page.waitForEvent('filechooser')
   await page.getByRole('button',{name:/选择录像/}).click()
   await (await file).setFiles('.test/class.mp4')
   await page.getByLabel('本地 AI 分析').uncheck()
   await page.locator('.ocr-regions summary').click()
   await page.waitForFunction(()=>document.querySelector('.ocr-regions video')?.videoWidth>0)
 }
 try{
   await select()
   const preview=page.locator('.ocr-picture')
   await preview.scrollIntoViewIfNeeded()
   const rect=await preview.boundingBox()
   await page.mouse.move(rect.x+rect.width*.01,rect.y+rect.height*.43)
   await page.mouse.down()
   await page.mouse.move(rect.x+rect.width*.75,rect.y+rect.height*.88,{steps:5})
   await page.mouse.up()
   await page.getByText(/已框选 1 处/).waitFor()
   await click('生成复盘')
   await page.waitForFunction(()=>document.querySelector('.busy')?.textContent.includes('00:00:04 /'))
   await click('暂停识别')
   await page.waitForTimeout(1700)
   const saved=await count()
   assert.ok(saved>=2&&saved<10,'expected a partial recovery point, found '+saved)
   await page.waitForTimeout(800)
   assert.equal(await count(),saved)
   await page.close()
   await select()
   await click('恢复上次选区')
   await page.getByText(/已恢复上次选区/).waitFor()
   await page.evaluate(()=>{
     window.framesSent=0
     const original=Worker.prototype.postMessage
     Worker.prototype.postMessage=function(payload,...other){
       if(payload instanceof ImageBitmap)window.framesSent++
       return original.call(this,payload,...other)
     }
   })
   await click('生成复盘')
   await page.waitForSelector('.dashboard',{timeout:180000})
   const result=await page.evaluate(async()=>{
     const a=window.review
     const s=await a.get((await a.history())[0].id)
     return {count:window.framesSent,comments:s.rows.filter(r=>r.comment).map(r=>r.comment),online:s.report.summary.peak}
   })
   assert.deepEqual(result.comments,['怎么报名','可以分期吗'])
   assert.equal(result.online,null)
   assert.equal(result.count,10-saved)
   assert.equal(await count(),0)
   console.log('PASS · pause, restored OCR crop and '+saved+' saved frames, recomputed '+result.count+' remaining, cleaned successful checkpoints')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
