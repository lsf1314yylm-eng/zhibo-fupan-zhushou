// Reuses the same generated synthetic MP4 as tests/auto.cjs.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict')
;(async()=>{
  const browser=await chromium.launchPersistentContext('',{channel:'msedge',headless:true,locale:'zh-CN',viewport:{width:1440,height:960}})
  try{
    const page=await browser.newPage()
    page.on('pageerror',e=>console.error(e.message))
    await page.goto(process.argv[2],{timeout:80000})
    await page.getByRole('button',{name:/准备离线使用/}).click()
    await page.getByText(/离线基础包已就绪|准备失败，联网后重试/).first().waitFor({timeout:310000})
    assert.ok(await page.getByText('离线基础包已就绪').first().isVisible())
    await browser.setOffline(true)
    await page.reload()
    const choose=page.waitForEvent('filechooser')
    await page.getByText('一键分析录像').click()
    await (await choose).setFiles('.test/class.mp4')
    await page.locator('.busy').waitFor({state:'visible',timeout:10000})
    await page.locator('.busy').waitFor({state:'hidden',timeout:200000})
    console.log('alerts',await page.locator('[role=alert]').allTextContents())
    const info=await page.evaluate(async()=>{
      const s=await window.review.get((await window.review.history())[0].id)
      return {ai:s.ai,words:s.rows.filter(r=>r.text).length,comments:s.rows.filter(r=>r.comment).length,online:s.rows.find(r=>r.online)?.online,warnings:s.warnings}
    })
    console.log('offline',info)
    assert.equal(info.ai,'rules')
    assert.ok(info.words>0)
    assert.ok(info.comments>0)
    assert.equal(info.online,1286)
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
