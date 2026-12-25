const {chromium,_electron}=require('playwright-core'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path')
;(async()=>{
 const target=process.argv[2],web=target.startsWith('http')
 const folder=fs.mkdtempSync(path.resolve('.test-output-curves-'))
 console.log(folder)
 const env={...process.env,LIVE_REVIEW_TEST_ROOT:folder}
 delete env.ELECTRON_RUN_AS_NODE
 const app=web?await chromium.launch({channel:'msedge',args:['--no-proxy-server'],headless:true}):await _electron.launch({executablePath:path.resolve(target),env})
 try{
 const p=web?await app.newPage({viewport:{width:1440,height:990}}):await app.firstWindow()
 p.setDefaultTimeout(18000)
 if(web)await p.goto(target,{timeout:90000})
 const click=name=>p.getByRole('button',{name,exact:true}).first().click()
 await p.locator('.gl-graph .phase-strip button').first().waitFor({timeout:75000})
 await click('开始复盘')
 const sample=web?'public/example':'samples/合成摄影课B · 先讲交付'
 const monitor=path.join(folder,'monitor.csv')
 fs.writeFileSync(monitor,'时间,码率(kbps),帧率(fps),丢帧率(%),断流次数\n0,4200,30,0,0\n60,3600,28.8,1.3%,0\n120,1500,17,10%,1\n150,4300,30,0,0\n')
 const files={video:path.resolve(sample+'.mp4'),tables:[path.resolve(sample+'.csv'),monitor]}
 if(!web)await app.evaluate(({dialog},files)=>{
  dialog.showOpenDialog=async(_,opts)=>({filePaths:opts.filters[0].extensions.includes('mp4')?[files.video]:files.tables})
 },files)
 const attach=async(name,files)=>{
  const choice=web?p.waitForEvent('filechooser'):null
  await p.getByRole('button',{name}).first().click()
  if(choice)await (await choice).setFiles(files)
 }
 await attach(/选择录像/,files.video)
 await attach(/添加数据文件/,files.tables)
 if(web){
  await p.getByLabel('本地 AI 分析').uncheck()
  await p.getByLabel('识别画面中的弹幕').uncheck()
 }else{
  const offline=p.getByLabel(/本地 AI|本机语音/).first()
  if(await offline.count())await offline.uncheck()
 }
 await click('生成复盘')
 await p.waitForSelector('.dashboard,[role=alert]',{timeout:550000})
 assert.deepEqual(await p.locator('[role=alert]').allTextContents(),[])
 for(const [role,keys] of [['运营视角',['在线人数','弹幕互动','离开强度']],['投流视角',['投流消耗','每单消耗','每次进场消耗','支付 / 消耗']],['技术推流',['帧率','丢帧率','推流码率','断流次数']]]){
   await click(role)
   const cards=await p.locator('.metric-card').evaluateAll(cs=>cs.map(c=>c.dataset.curve))
   console.log(role,cards.join(' '))
   for(const k of keys)assert.ok(cards.includes(k),k)
   if(web)await p.locator('.role-curves').screenshot({path:path.join(folder,role+'.png')})
 }
 assert.match(await p.locator('.trend .axis-x').innerText(),/00:03:00/)
 assert.ok(await p.locator('.trend .axis-units').isVisible())
 const stage=p.locator('.trend .phase-strip button').filter({hasText:'00:02:00 –'}).first()
 console.log('stage',await stage.innerText())
 await stage.click()
 await p.waitForFunction(()=>{const v=document.querySelector('video');return v?.readyState>=2&&Math.abs(v.currentTime-120)<1})
 const other=p.locator('.timeline .phase-strip button').first()
 await other.click()
 await p.waitForFunction(()=>document.querySelector('video')?.currentTime<1)
 await click('返回首页')
 await p.locator('.gl-graph .phase-strip button').filter({hasText:'00:02:00 –'}).first().click()
 await p.waitForFunction(()=>{const v=document.querySelector('video');return v?.readyState>=2&&Math.abs(v.currentTime-120)<1})
 console.log('3 roles, labels, axes, home and timeline, original 02:00 playback PASS')
 }finally{await app.close()}
})().catch(e=>{console.error(e.message.slice(0,600));process.exitCode=1})
