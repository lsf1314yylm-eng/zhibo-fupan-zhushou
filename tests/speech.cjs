const assert=require('node:assert/strict')
const test=require('node:test')
const mod={exports:{}}
new Function('module',require('esbuild').buildSync({entryPoints:['src/acoustic.ts'],bundle:true,platform:'node',write:false}).outputFiles[0].text)(mod)
const f=mod.exports
test('quiet split avoids cutting the sentence, continuous speech keeps full duration',()=>{
  const data=new Float32Array(16000*28).fill(.25)
  assert.equal(f.cut(data),data.length)
  data.fill(.0006,16000*21,16000*22)
  const split=f.cut(data)/16000
  assert.ok(split>21&&split<22)
  data.fill(0)
  assert.equal(f.cut(data),data.length)
})
test('speech features use 25 ms frames every 10 ms, stacked seven at a time',()=>{
  const x=Float32Array.from({length:16000},(_,i)=>.1*Math.sin(2*Math.PI*440*i/16000))
  const v=f.features(x,[new Array(560).fill(0),new Array(560).fill(1)])
  assert.equal(v.length,Math.ceil(98/6)*560)
  assert.ok(v.every(Number.isFinite))
  const band=v.slice(0,80)
  const k=band.indexOf(Math.max(...band))
  assert.ok(k>=13&&k<=16,'peak mel filter '+k)
})
test('short opening pause is used only for preview, continuous speech is not split early',()=>{
  const x=new Float32Array(16000*28).fill(.2)
  const opening=x.subarray(0,16000*10)
  assert.equal(f.cut(opening,5),opening.length)
  x.fill(0,16000*7,16000*8)
  assert.ok(f.cut(opening,5)<16000*8)
  assert.equal(f.cut(x),x.length)
})
test('CTC strips prompt symbols and merges duplicates while retaining real repetitions',()=>{
  const vocab=['<unk>','报','名','<|Speech|>','好','。']
  const ids=[1,2,1,3,1,1,2,0,2,5,...Array(11).fill(0),4]
  const out=new Float32Array(ids.length*vocab.length)
  ids.forEach((n,t)=>out[t*vocab.length+n]=9)
  const lines=f.decode(out,vocab,1.4)
  assert.deepEqual(lines.map(l=>l.text),['报名名。','好'])
  assert.equal(lines[0].timestamp[0],0)
  assert.ok(lines[1].timestamp[0]>.7&&lines[1].timestamp[1]<=1.4)
})
test('a delayed punctuation mark cannot become a sales clip',()=>{
  const vocab=['<unk>','你','好','，','。']
  const ids=[0,0,0,0,1,2,3,...Array(13).fill(0),4]
  const out=new Float32Array(ids.length*vocab.length)
  ids.forEach((n,t)=>out[t*vocab.length+n]=9)
  const rows=f.decode(out,vocab,1.6)
  assert.deepEqual(rows.map(line=>line.text),['你好。'])
  assert.ok(rows[0].timestamp[1]<.6)
})
test('48kHz resampling suppresses out-of-band whine and preserves phase-cancelled stereo speech',()=>{
  const make=hz=>Float32Array.from({length:4800},(_,i)=>.1*Math.sin(2*Math.PI*hz*i/48000))
  const talk=make(450)
  const mono=f.downsample([talk,talk.map(x=>-x)],48000,0)
  assert.equal(mono.length,1600)
  assert.ok(Math.max(...mono)>.08)
  const high=f.downsample([make(13000)],48000,0)
  assert.ok(Math.max(...high.slice(16,-16))<.012)
})
