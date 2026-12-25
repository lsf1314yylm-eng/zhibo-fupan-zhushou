const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),vm=require('node:vm')
test('offline setup resumes completed files after a download interruption',async()=>{
  const assets=['/a.js','/b.js','/c.js','/d.js']
  const code=fs.readFileSync('offline-worker.template.js','utf8').replace('__ASSET_URLS__',JSON.stringify(assets))
  const cache=new Map(),calls=[],progress=[]
  const store={match:key=>cache.get(key),put:(key,val)=>cache.set(key,val)}
  let fail=true
  async function install(){
    let run
    vm.runInNewContext(code,{
      caches:{open:async()=>store},
      self:{addEventListener:(name,f)=>{if(name==='install')run=f},skipWaiting(){},
        clients:{matchAll:async()=>[{postMessage:msg=>progress.push(msg)}]}},
      fetch:async path=>{
        calls.push(path)
        if(fail&&path==='/d.js')throw Error('offline')
        return {ok:true,headers:{get:()=>null}}
      }
    })
    let promise
    run({waitUntil:p=>{promise=p}})
    await promise
  }
  await assert.rejects(install(),/offline/)
  fail=false
  await install()
  assert.equal(calls.filter(x=>x==='/a.js').length,1)
  assert.equal(cache.size,4)
  assert.equal(progress.at(-1).done,4)
})
