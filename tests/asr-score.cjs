// Browser upload only. No text, original script or timing information is given to the recognizer.
const {chromium}=require('playwright-core'),fs=require('fs'),assert=require('node:assert/strict')
const dir='.test/mandarin/'
const label=process.argv[2]||'result',url=process.argv[3]||'http://127.0.0.1:4285/'
const source=process.argv[4]||'course'
const clean=text=>text.normalize('NFKC').toLowerCase().replace(/[\p{P}\p{Z}\s]/gu,'')
function normalize(text){
 return clean(text).replace(/[零〇一二两三四五六七八九十百千万]+/g,word=>{
   const digits='零一二三四五六七八九'
   const units={十:10,百:100,千:1000,万:10000}
   word=word.replaceAll('两','二').replaceAll('〇','零')
   if(!/[十百千万]/.test(word))return [...word].map(d=>digits.indexOf(d)).join('')
   let n=0,digit=0
   for(const c of word){
     if(units[c]){n+=(digit||1)*units[c];digit=0}
     else digit=digits.indexOf(c)
   }
   return String(n+digit)
 })
}
function score(expected,actual,convert){
 const a=convert(expected),b=convert(actual)
 const dp=Array.from({length:a.length+1},()=>new Uint32Array(b.length+1))
 for(let i=0;i<=a.length;i++)dp[i][0]=i
 for(let j=1;j<=b.length;j++)dp[0][j]=j
 for(let i=1;i<=a.length;i++)for(let j=1;j<=b.length;j++)
   dp[i][j]=Math.min(dp[i-1][j]+1,dp[i][j-1]+1,dp[i-1][j-1]+(a[i-1]===b[j-1]?0:1))
 const errors=dp[a.length][b.length]
 return {chars:a.length,errors,cer:+(100*errors/a.length).toFixed(2)}
}
;(async()=>{
 const b=await chromium.launchPersistentContext('',{channel:'msedge',headless:true,locale:'zh-CN',viewport:{width:1400,height:930}})
 const p=await b.newPage()
 try{
   const failed=[]
   let model=false
   p.on('pageerror',e=>failed.push(e.message))
   p.on('request',r=>{if(/^https?:/.test(r.url())&&!['GET','HEAD'].includes(r.method()))failed.push('Unexpected network write')})
   p.on('response',r=>{if(r.url().includes('/sense/')&&r.status()===200)model=true})
   if(!process.argv.includes('full'))await p.route('**/*.gguf',r=>r.abort())
   if(process.argv.includes('tiny'))await p.route('**/sense/**',r=>r.abort())
   p.on('console',m=>{if(m.type()==='error'&&!m.text().includes('Content Security Policy')&&!m.text().includes('Failed to load'))console.log(m.text().slice(0,180).replace(/https?:\/\/\S+/g,'[url]'))})
   await p.goto(url,{timeout:90000})
   const click=name=>p.getByRole('button',{name,exact:true}).first().click()
   await p.waitForSelector('.dashboard',{timeout:70000})
   await click('导入录像')
   const choose=p.waitForEvent('filechooser')
   await p.getByRole('button',{name:/选择录像/}).first().click()
   await (await choose).setFiles(source==='example'?'public/example.mp4':dir+source+'.mp4')
   await p.getByLabel('识别画面中的弹幕').uncheck()
   const start=Date.now()
   await click('生成复盘')
   await p.waitForFunction(()=>!document.querySelector('.busy')&&(document.querySelector('.dashboard')||document.querySelector('[role=alert]')),undefined,{timeout:process.argv.includes('full')?2400000:1200000})
   const info=await p.evaluate(async()=>{
     const list=await window.review.history()
     if(!list.length)throw Error(document.querySelector('[role=alert]')?.innerText||'no session')
     const s=await window.review.get(list[0].id)
     return {duration:s.duration,engine:[...new Set(s.rows.filter(r=>r.source==='本地转写').map(r=>r.asr))],ai:s.ai,warnings:s.warnings,rows:s.rows.filter(r=>r.source==='本地转写').map(({t,end,text})=>({t,end,text}))}
   })
   const ref=source==='example'?fs.readFileSync('public/example.csv','utf8').split(/\r?\n/).slice(1).map(x=>x.split(',')[10]||'').join(''):
     JSON.parse(fs.readFileSync(dir+'reference.json','utf8')).map(r=>r.text).join('')
   const actual=info.rows.map(r=>r.text).join('')
   const result={source,model,seconds:(Date.now()-start)/1000,raw:score(ref,actual,clean),normalized:score(ref,actual,normalize),ref,...info}
   fs.writeFileSync(dir+label+'.json',JSON.stringify(result,null,2))
   console.log(JSON.stringify({...result,ref:undefined,rows:undefined}),actual)
   assert.ok(actual.length)
   if(process.argv.includes('check')){
     assert.deepEqual(info.engine,['SenseVoiceSmall'])
     assert.ok(result.normalized.cer<10,'CER >= 10%')
     assert.ok(info.rows.every((r,i)=>r.t>=0 && r.end>r.t && r.end<=info.duration && (!i||r.t>=info.rows[i-1].end)&&/[\p{L}\p{N}]/u.test(r.text)))
     if(source!=='example')assert.match(normalize(actual),/原价是2980元.*价格是980元/)
   }
   assert.deepEqual(failed,[])
   if(process.argv.includes('full'))assert.equal(info.ai,'local')
   await click('同步回放')
   await p.locator('.quote-row').first().waitFor()
   await p.locator('.transcript').scrollIntoViewIfNeeded()
   await p.screenshot({path:dir+label+'.png'})
 }finally{await b.close()}
})().catch(e=>{console.error(e.message.slice(0,320));process.exitCode=1})
