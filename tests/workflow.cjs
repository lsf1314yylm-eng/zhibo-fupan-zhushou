const {chromium}=require('playwright-core')
const assert=require('node:assert/strict')
const url=process.argv[2]||'http://127.0.0.1:4285/'
const csv=(name,lines)=>({name:name+'.csv',mimeType:'text/csv',buffer:Buffer.from(lines.join('\n'))})
function batch(second){
  const traffic=['时间(秒),周期(秒),在线人数,进入人数,离开人数,消耗(元),流量渠道']
  let online=100
  for(let t=0;t<180;t+=30){
    const enter=t===120?60:10,leave=second&&t===120?78:10
    traffic.push([t,30,online,enter,leave,0,'推荐'].join(','))
    online+=enter-leave
  }
  const talk=csv('原话',[
    '时间(秒),口播,结束时间(秒),评论',
    '90,先看一个学员案例,95,',
    '100,我们会逐份点评作业,105,',
    '110,这套课今天的价格是980元,115,',
    second?'125,,,太贵了能退款吗':'125,,,怎么报名',
  ])
  const files=[csv('流量',traffic),talk]
  if(!second)files.push(csv('付款',[
    '平台订单号,支付成功时间,付款状态,买家实付金额（元）',
    '001,159,已支付,980','001,159,已支付,980','002,167,待支付,980'
  ]))
  return files
}
;(async()=>{
  const b=await chromium.launch({channel:'msedge',headless:true})
  const page=await b.newPage({viewport:{width:1440,height:930}})
  page.setDefaultTimeout(60000)
  const issues=[]
  page.on('pageerror',e=>issues.push(e.message))
  page.on('request',r=>{
    if(/^https?:/.test(r.url())&&(!['GET','HEAD'].includes(r.method())||new URL(r.url()).origin!==new URL(url).origin))issues.push(r.method()+' external request')
  })
  const click=name=>page.getByRole('button',{name,exact:true}).first().click()
  const pick=async(name,files)=>{
    const choice=page.waitForEvent('filechooser')
    await page.getByRole('button',{name}).first().click()
    await (await choice).setFiles(files)
  }
  const group=kind=>page.locator('[data-category='+kind+']').click()
  async function upload(second){
    await click('导入录像')
    await page.getByPlaceholder('默认使用文件名').fill(second?'对照场':'案例场')
    await page.locator('input[type=datetime-local]').fill(second?'2026-11-02T12:00':'2026-11-01T12:00')
    await pick(/选择录像/,'public/example.mp4')
    await pick(/添加数据文件/,batch(second))
    await page.getByLabel('本地 AI 分析').uncheck()
    await page.getByLabel('识别画面中的弹幕').uncheck()
    await page.locator('.preview-quality .quality').waitFor()
    await click('生成复盘')
    await page.waitForSelector('.dashboard .highlights')
    return page.evaluate(async()=>window.review.get((await window.review.history())[0].id))
  }
  try{
    await page.goto(url,{timeout:90000})
    await page.waitForSelector('.dashboard')
    const first=await upload(false)
    assert.equal(first.report.summary.orders,1)
    assert.equal(first.report.summary.revenue,980)
    assert.equal(first.briefs[0].quotes.length,3)
    assert.match(first.briefs[0].fact,/1 单支付/)
    assert.match(first.briefs[0].fact,/消耗为零/)
    await page.getByText(/支付记录前的内容/).click()
    await click('前 5 分钟')
    await click('回放整段')
    await page.waitForFunction(()=>Math.abs((document.querySelector('video')?.currentTime??0)-90)<.5)
    await page.locator('.quote-row .proof').first().click()
    await page.getByLabel('修改原话').fill('先看一个学员案例，作业前后对比')
    await click('保存并更新复盘')
    await page.getByText('已校对',{exact:false}).first().waitFor()
    await click('补传与校准')
    await page.getByLabel('本地 AI 分析').uncheck()
    await page.getByLabel('识别画面中的弹幕').uncheck()
    await click('生成复盘')
    await page.waitForSelector('.dashboard .highlights')
    assert.match(await page.locator('.clip-quotes').first().innerText(),/前后对比/)
    await click('话题库')
    await group('organic')
    await click('回看原话')
    await page.waitForFunction(()=>Math.abs((document.querySelector('video')?.currentTime??0)-90)<.5)
    await click('补记场记')
    await page.getByLabel('场记岗位').selectOption('投流')
    await page.getByLabel('场记动作').selectOption('加投')
    await click('保存场记')
    await page.getByText(/已补记/).first().waitFor()
    await click('返回话题库')
    await page.waitForFunction(()=>document.querySelector('[data-category=organic] small')?.textContent==='0')
    await group('check')
    await page.locator('[data-kind=check]').waitFor()
    await group('intent')
    const detail=page.locator('.topic-detail')
    assert.match(await detail.innerText(),/怎么报名/)
    assert.equal(await detail.locator('[data-kind=pay]').count(),1)
    await click('通过')
    await click('加入复用计划')
    await group('planned')
    await page.getByLabel('实际复用场次').waitFor()
    const second=await upload(true)
    assert.equal(second.report.summary.orders,null)
    assert.match(second.briefs[0].fact,/离开强度/)
    await page.reload()
    await click('话题库')
    await group('risk')
    assert.match(await detail.innerText(),/离开强度/)
    await click('拒绝')
    await group('planned')
    await page.getByLabel('实际复用场次').selectOption(second.id)
    await page.getByLabel('实际复用片段').selectOption({index:1})
    await page.getByLabel('人工结论').selectOption({label:'需调整'})
    await click('保存验证')
    await group('verified')
    await page.locator('.topic-result').waitFor()
    await page.reload()
    await click('话题库')
    await group('verified')
    assert.match(await page.locator('.topic-result').innerText(),/需调整/)
    await page.locator('.topic-compare summary').click()
    assert.match(await page.locator('.topic-compare').innerText(),/反例/)
    await page.locator('.topic-result button').first().click()
    await page.getByRole('heading',{name:'对照场'}).waitFor()
    await page.waitForFunction(()=>Math.abs((document.querySelector('video')?.currentTime??0)-90)<.5)
    await click('复盘总览')
    await page.setViewportSize({width:390,height:844})
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
    assert.deepEqual(issues,[])
    console.log('PASS · 2 sessions, 3 lines → 1 clip, 1 intent, 1 payment, correction, reanalysis, risk, approval, counterexample, reuse verdict, reload and replay')
  }catch(e){
    await page.screenshot({path:'.test/workflow-error.png'}).catch(()=>{})
    console.log('Issues',issues,await page.locator('[role=alert]').allTextContents())
    throw e
  }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
