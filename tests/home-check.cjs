const {chromium,_electron}=require('playwright-core'),assert=require('node:assert/strict'),fs=require('fs'),path=require('path')
;(async()=>{
 const url=process.argv[2],web=url.startsWith('http')
 const env={...process.env,LIVE_REVIEW_TEST_ROOT:fs.mkdtempSync(path.resolve('.test-output-home-'))}
 delete env.ELECTRON_RUN_AS_NODE
 const app=web?await chromium.launch({channel:'msedge',headless:true}):await _electron.launch({executablePath:path.resolve(url),env})
 try{
 const p=web?await app.newPage({viewport:{width:1440,height:930}}):await app.firstWindow()
 if(web)await p.goto(url,{timeout:120000})
 const click=name=>p.getByRole('button',{name,exact:true}).first().click({timeout:9000})
 await p.locator('.gl-frame').waitFor({timeout:60000})
 await p.waitForSelector('.busy',{state:'hidden'})
 const snap=async(file)=>{await p.screenshot({path:path.join(env.LIVE_REVIEW_TEST_ROOT,file+'.png')})
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),file+' overflow')}
 console.log(env.LIVE_REVIEW_TEST_ROOT)
 const strokes=await p.locator('.gl-plot path[data-metric]').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('stroke')))
 assert.equal(new Set(strokes).size,3)
 assert.equal(await p.locator('.gl-legend i').count(),3)
 await snap('desktop')
 if(web){
  await p.setViewportSize({width:390,height:844})
  await snap('phone')
  await click('首页菜单')
  await click('模型设置')
  await click('关闭配置')
  await p.setViewportSize({width:1280,height:820})
 }
 await click('看示例报告')
 await p.locator('.gl-home').waitFor({state:'hidden'})
 await snap('report')
 await click('返回首页')
 await click('回看在线峰值前 30 秒')
 await p.waitForSelector('.clock input',{timeout:18000})
 await click('返回首页')
 await click('开始复盘')
 await p.getByRole('heading',{name:'导入直播资料'}).waitFor({timeout:9000})
 console.log('Glass home, report, replay and import PASS')
 }finally{await app.close()}
})().catch(e=>{console.error(e.message.slice(0,350));process.exitCode=1})
