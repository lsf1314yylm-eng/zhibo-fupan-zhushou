const {chromium,_electron}=require('playwright-core'),assert=require('node:assert/strict'),fs=require('fs'),path=require('path')
;(async()=>{
 const target=process.argv[2],web=target.startsWith('http')
 const env={...process.env,LIVE_REVIEW_TEST_ROOT:fs.mkdtempSync(path.resolve('.test-output-cloud-'))}
 delete env.ELECTRON_RUN_AS_NODE
 const b=web?await chromium.launch({channel:'msedge',headless:true}):await _electron.launch({executablePath:path.resolve(target),env})
 try{
  const page=web?await b.newPage():await b.firstWindow()
  const calls=[]
  const handle=(url,init)=>{calls.push({url,data:JSON.parse(init.body),authorized:init.headers.Authorization==='Bearer synthetic-test'})
   return {choices:[{message:{content:JSON.stringify({index:0,hypothesis:'可能存在价格顾虑',next:'报价前核对交付安排',measure:'付款前的同类咨询'})}}]}
  }
  if(web){
   await page.route(/^https:\/\/(api\.deepseek\.com|open\.bigmodel\.cn)\//,r=>r.fulfill({json:handle(r.request().url(),{headers:{Authorization:r.request().headers().authorization},body:r.request().postData()})}))
   await page.goto(target)
  }else await b.evaluate(({net})=>{
   globalThis.calls=[]
   net.fetch=async(url,init)=>{
    globalThis.calls.push({url,data:JSON.parse(init.body),authorized:init.headers.Authorization==='Bearer synthetic-test'})
    return Response.json({choices:[{message:{content:JSON.stringify({index:0,hypothesis:'可能存在价格顾虑',next:'报价前核对交付安排',measure:'付款前的同类咨询'})}}]})
   }
  })
  await page.waitForSelector('.dashboard')
  const click=name=>page.getByRole('button',{name,exact:true}).first().click({timeout:6500})
  for(const vendor of ['DeepSeek','智谱']){
   await click('配置 API')
   await click(vendor)
   assert.ok(await page.locator('dialog a').first().count())
   await page.getByLabel('API Key',{exact:true}).fill('synthetic-test')
   await click('测试连接')
   await page.getByText('连接正常',{exact:false}).first().waitFor({timeout:7000})
   await click('关闭配置')
   await click('云端复盘')
   const packet=await page.locator('dialog pre').innerText()
   assert.ok(!packet.includes('synthetic-test')&&!packet.includes('摄影实战课 · 正价课专场'))
   await click('同意发送并分析')
   await page.locator('.executive').getByText('可能存在价格顾虑',{exact:false}).waitFor({timeout:7000})
   await page.locator('dialog').waitFor({state:'hidden'})
   assert.ok(!JSON.stringify(await page.evaluate(()=>({...localStorage}))).includes('synthetic-test'))
  }
  const trace=web?calls:await b.evaluate(()=>globalThis.calls)
  assert.equal(trace.length,4)
  assert.ok(trace.every(c=>c.authorized))
  assert.match(trace[0].url,/^https:\/\/api.deepseek.com\//)
  assert.match(trace[2].url,/^https:\/\/open.bigmodel.cn\//)
  assert.ok(trace[0].data.messages.length===1&&!JSON.stringify(trace[0].data).includes('进人'))
  console.log('Both cloud routes, explicit consent, key isolation & rendered response PASS (synthetic transport)')
 }finally{await b.close()}
})().catch(e=>{console.error(e.message.slice(0,320));process.exitCode=1})
