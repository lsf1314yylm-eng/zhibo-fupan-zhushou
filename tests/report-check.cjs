const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {chromium,_electron}=require('playwright-core')
;(async()=>{
 const target=process.argv[2],web=target.startsWith('http')
 const folder=fs.mkdtempSync(path.resolve(web?'.test-report-':'.test-output-report-'))
 console.log(folder)
 const pdf=path.join(folder,'report.pdf'),xlsx=path.join(folder,'report.xlsx')
 const env={...process.env,LIVE_REVIEW_TEST_ROOT:folder,HTTP_PROXY:'http://127.0.0.1:1',HTTPS_PROXY:'http://127.0.0.1:1'}
 delete env.ELECTRON_RUN_AS_NODE
 const b=web?await chromium.launch({channel:'msedge',headless:true}):await _electron.launch({executablePath:path.resolve(target),env,timeout:60000})
 try{
  const p=web?await b.newPage({viewport:{width:1440,height:960}}):await b.firstWindow()
  const errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  if(web)await p.goto(target,{timeout:80000})
  else{
   await p.context().setOffline(true)
   await b.evaluate(({dialog,shell},{pdf,xlsx})=>{
    dialog.showSaveDialog=async(w,o)=>({filePath:o.defaultPath.endsWith('.pdf')?pdf:xlsx})
    shell.showItemInFolder=()=>{}
   },{pdf,xlsx})
  }
  const click=name=>p.getByRole('button',{name,exact:true}).first().click()
  await p.waitForSelector('.dashboard .executive',{timeout:70000})
  assert.ok(await p.locator('.exec-charts svg').count()>=2)
  await p.screenshot({path:path.join(folder,'owner.png')})
  const download=web?p.waitForEvent('download',{timeout:target.startsWith('https:')?1200000:80000}):null
  await click('导出 Excel')
  if(download)await (await download).saveAs(xlsx)
  await p.getByText('Excel 已导出').first().waitFor({timeout:30000})
  assert.equal(fs.readFileSync(xlsx).subarray(0,2).toString(),'PK')
  if(web){
   let done
   const printed=new Promise(r=>done=r)
   await p.exposeFunction('checkPrint',async()=>{await p.pdf({path:pdf,printBackground:true,preferCSSPageSize:true});done()})
   await p.evaluate(()=>{window.print=()=>window.checkPrint()})
   await p.evaluate(()=>{window.review.exportPDF=async()=>{await window.checkPrint();return true}})
   await click('导出 PDF')
   await printed
  }else{
   await click('导出 PDF');await p.getByText('PDF 已导出').first().waitFor()
  }
  assert.ok(fs.statSync(pdf).size>25000)
  assert.deepEqual(errors,[])
  console.log('Executive summary, chart, XLSX & PDF PASS')
 }finally{await b.close()}
})().catch(e=>{console.error(e.message.slice(0,450));process.exitCode=1})
