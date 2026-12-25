const assert=require('node:assert/strict')
const test=require('node:test')
const mod={exports:{}}
new Function('module',require('esbuild').buildSync({entryPoints:['src/decisions.ts'],bundle:true,platform:'node',write:false}).outputFiles[0].text)(mod)
const {diagnose,events,answer,compareValue,candidates,context}=mod.exports
const source=require('../dist/demo.json')
const demo={...source,book:{notes:[],done:[]}}
test('比对以销售环节为锚点保留前置时长，收尾场按同长度收尾',()=>{
 const windows=mod.exports.matchTimes
 const s={duration:180,report:{stages:[{t:60,end:67,name:'学员案例'}]}}
 const next={duration:300,report:{stages:[{t:15,end:22,name:'学员案例'},{t:180,end:187,name:'学员案例'}]}}
 assert.deepEqual(windows({t:30,end:90,stage:'学员案例'},s,next),[150])
 assert.deepEqual(windows({t:60,end:180,stage:''},s,next),[180])
 assert.deepEqual(windows({t:30,end:90,stage:'报价'},s,next),[])
})
test('一次小幅回落不能盖过整场可核对的重点片段',()=>{
 const s={...demo,report:{...demo.report,diagnosis:{...demo.report.diagnosis,startOnline:540,endOnline:538}}}
 assert.notEqual(diagnose(s).metric,'enters')
})
const change=(before,after)=>({...demo,report:{...demo.report,diagnosis:{...demo.report.diagnosis,before,after}}})
test('老板先看进场和支付反向变化，不能把自然流量或主播写成确定原因',()=>{
 const d=diagnose(demo)
 assert.match(d.head,/进场/)
 assert.match(d.fact,/645/)
 assert.match(d.fact,/23.*50/)
 assert.match(d.why,/消耗/)
 assert.equal(d.role,'投流')
 assert.equal(d.metric,'enters')
 assert.match(d.action,/渠道/)
})
test('只有在线人数不能拆进出，只有部分数据也不能推断来源',()=>{
 for(const s of [change(null,null),change({enters:120},{enters:70})]){
   assert.equal(diagnose(s).metric,'net')
   assert.match(diagnose(s).why,/缺少/)
 }
 const d=diagnose(change({enters:80,leaves:60},{enters:33,leaves:50}))
 assert.match(d.why,/消耗.*缺|缺.*消耗/)
 assert.doesNotMatch(d.why,/停投|减投/)
})
test('进入稳定、离开激增和人群同时更替要拆开',()=>{
 const a=diagnose(change({enters:100,leaves:90},{enters:101,leaves:180}))
 assert.match(a.head,/离场/)
 assert.equal(a.metric,'rate')
 const b=diagnose(change({enters:100,leaves:90},{enters:160,leaves:180}))
 assert.match(b.head,/更替/)
})
test('回看进人、掉人、支付，另列相对风险，不把不同窗口混算',()=>{
 const list=events(demo)
 assert.deepEqual(list.slice(0,3).map(e=>e.t),[1440,5940,2760])
 const risk=list.find(e=>e.kind==='rate')
 assert.match(risk.value,/62.4%/)
 assert.equal(risk.end-risk.t,180)
 const c=context(demo,list[0])
 assert.ok(c.marks.some(m=>m.t===1320&&m.label==='加投'))
 assert.ok(c.quotes.length&&c.comments.length)
 assert.ok(c.comments.every(r=>r.t>=1440&&r.t<1500))
})
test('问本场仅按已知证据回应，问题超出范围时明确告知',()=>{
 assert.match(answer(demo,'观众最关心的是什么').text,/时间安排.*279/)
 assert.match(answer(demo,'为什么后半场人越来越少').text,/645/)
 assert.ok(answer(demo,'哪些话术值得保留').span)
 assert.match(answer(demo,'主播下个月能赚多少钱').text,/暂不支持/)
})
test('只有话术时先给经营环节和原话，避免补造经营指标',()=>{
 const s={...demo,report:{...demo.report,diagnosis:null,ranks:{},summary:{},issues:[]},rows:[{text:'定价九百元',t:60,end:65}],
  briefs:[{t:60,end:65,title:'核对讲解内容',context:'公布价格',quotes:[{t:60,end:65,text:'定价九百元'}],fact:'仅有讲解内容',reason:'没有可关联的行为证据',role:'运营',advice:'核对讲解目标'}]}
 assert.match(diagnose(s).fact,/定价九百元/)
 assert.match(diagnose(s).head,/公布价格/)
 assert.doesNotMatch(diagnose(s).fact,/流失|支付|成交/)
 assert.match(answer(s,'有多少人有购买意愿').text,/缺少/)
})
test('榜首问题可以回看首条评论，单独提问投放不偷换成进场排名',()=>{
 const s={...demo,report:{...demo.report,issues:[{name:'时间安排',t:28,count:12,answered:3}]}}
 assert.equal(answer(s,'观众最关心什么').span.t,28)
 assert.match(answer(s,'投流花了多少钱').text,/33,559.56/)
})
test('同行不生成任何内部信号，缺失支付与投入不输出零',()=>{
 const peer={...demo,mode:'peer'}
 assert.ok(events(peer).every(e=>['comments','net'].includes(e.kind)))
 assert.ok(!context(peer,events(peer)[0]).marks.some(m=>m.role==='投流'))
 assert.doesNotMatch(answer(peer,'为什么后半场在线下降').text,/消耗|支付|订单/)
 assert.match(answer(peer,'成交怎么样').text,/公开/)
 const s={...demo,report:{...demo.report,diagnosis:null,summary:{},ranks:{},issues:[]},rows:[],briefs:[]}
 assert.match(diagnose(s).head,/不足|补充/)
 assert.match(answer(s,'成交多少单').text,/缺少/)
 assert.equal(events(s).length,0)
})
test('效果对比必须有两侧真实值，区分百分点和人数',()=>{
 assert.match(compareValue('rate',.2,.15),/下降 5 个百分点/)
 assert.match(compareValue('enters',0,40),/增加 40 人次/)
 assert.match(compareValue('orders',4,null),/不足/)
 assert.match(compareValue('net',-10,-20),/减少 10 人/)
})
test('建议对比场次按时间排序且隔离同行、异平台、历史、演示',()=>{
 const room={...demo,id:'a',start:'2026-10-03T15:00'}
 const next={...room,id:'b',start:'2026-10-04T15:00'}
 const rooms=[room,{...next,id:'demo'},next,{...next,id:'p',mode:'peer'},{...next,id:'z',start:'2026-10-02T15:00'},
 {...next,id:'c',platform:'快手'},{...next,id:'late',start:'2026-10-10T15:00'}]
 assert.deepEqual(candidates(room,rooms.reverse()).map(r=>r.id),['b','late'])
 assert.deepEqual(candidates(demo,rooms),[])
})
