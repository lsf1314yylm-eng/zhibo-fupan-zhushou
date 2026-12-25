const {chromium}=require('playwright-core'), assert=require('node:assert/strict')
const url=process.argv[2]||'http://127.0.0.1:4285'
;(async()=>{
 const b=await chromium.launch({channel:'msedge',headless:true})
 try{
  for(const test of ['engine','quota']){
   const p=await b.newPage({serviceWorkers:'block'})
   if(test==='quota')await p.addInitScript(()=>{
     const put=IDBObjectStore.prototype.put
     IDBObjectStore.prototype.put=function(s,...args){
       if(s?.media)throw new DOMException('no room for video','QuotaExceededError')
       return put.call(this,s,...args)
     }
   })
   await p.goto(url)
   await p.waitForSelector('.dashboard')
   if(test==='engine')await p.route('**/py/review.zip',r=>r.abort())
   const click=name=>p.getByRole('button',{name,exact:true}).first().click()
   await click('导入录像');await click('填入示例资料')
   if(test==='engine'){
     await p.getByText(/引擎加载失败|引擎未能加载|分析模块无法加载/).first().waitFor({timeout:15000})
     await p.unroute('**/py/review.zip')
   }else await p.waitForSelector('.preview-quality')
   await click('生成复盘')
   await p.waitForSelector('.dashboard,[role=alert]',{timeout:45000})
   const error=await p.locator('[role=alert]').allTextContents()
   assert.equal(await p.locator('.dashboard').count(),1,error.join())
   const s=await p.evaluate(async()=>window.review.get((await window.review.history())[0].id))
   assert.equal(s.report.summary.revenue,4900)
   if(test==='quota'){
     assert.ok(s.video)
     assert.ok(s.warnings.some(w=>w.includes('未保存录像')))
     await p.reload()
     await p.waitForSelector('.dashboard')
     const saved=await p.evaluate(async()=>window.review.get((await window.review.history())[0].id))
     assert.equal(saved.report.summary.orders,5)
     assert.equal(saved.video,'')
   }
   console.log(test,'PASS');await p.close()
  }
 }finally{await b.close()}
})().catch(e=>{console.error(e.message.slice(0,450));process.exitCode=1})
