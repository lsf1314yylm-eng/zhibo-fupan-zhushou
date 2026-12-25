const assert=require('node:assert/strict')
const test=require('node:test')
const {buildSync}=require('esbuild')

function load(entry,dependencies={}){
  const [out]=buildSync({entryPoints:[entry],bundle:true,packages:'external',write:false,platform:'node',format:'cjs'}).outputFiles
  const mod={exports:{}}
  new Function('require','module',out.text)(name=>dependencies[name]??require(name),mod)
  return mod.exports
}
const topics=load('src/topics.ts')
const {groups,tags}=topics
const clip=(text,extra={})=>({text,key:text,t:10,end:18,stage:'促单成交',...extra})
const room=(id,items,start='')=>({id,items,title:'合成场'+id,start,platform:'演练',mode:'own'})
const a=clip('同学们，点击下方链接报名，学费 99 元。',{
  pay:{t:25,end:55,count:3,events:1,kind:'bucket',stop:70},
  quotes:[{t:10,end:12,text:'同学们，点击下方链接报名，'},{t:12,end:18,text:'学费 99 元。'}]
})
const b=clip('各位同学，点一下下面的链接报名，学费９９元！',{
  risk:{t:10,end:40,count:.32,base:.12},objection:'价格顾虑',context:'公布价格 → 促单成交'
})
const rooms=[room('A',[a],'2026-01-01T12:00'),room('B',[b],'2026-01-02T12:00')]
const list=(category='all',search='',stage='',id='',reviews={})=>groups(rooms,[],search,category,stage,id,reviews)

test('有限同义替换保留每个场次的原文和独立证据',()=>{
  const {items,counts}=list()
  assert.equal(items.length,1)
  assert.equal(counts.all,1)
  assert.equal(items[0].sessionCount,2)
  assert.deepEqual(items[0].hits.map(h=>h.row),[a,b])
  assert.deepEqual(tags(a),['pay'])
  assert.deepEqual(tags(b),[])
})

test('金额、数字边界、否定、疑问和条款差异不能因相似被吞掉',()=>{
  const words=['99','9.9','9 9','-99','九十九','九十','99%'].map(n=>'本期可以分期报名，学费'+n+'元')
  words.push('本期不可以分期报名，学费99元','本期可以分期报名，学费99元？','本期可以分期报名，定金99元')
  const result=groups([room('X',words.map(w=>clip(w)))],[],'','all','','')
  assert.equal(result.items.length,words.length)
})

test('筛选只命中对应的片段，同时保留全组来源供正反对照',()=>{
  const {counts,items}=list('risk')
  assert.equal(counts.value,1)
  assert.equal(counts.risk,1)
  assert.equal(counts.objection,1)
  assert.deepEqual(items[0].hits.map(h=>h.row),[b])
  assert.equal(items[0].history.length,2)
  assert.equal(list('pay','','','B').items.length,0)
  assert.equal(list('all','公布价格').items[0].hits[0].row,b)
  assert.equal(list('objection','价格顾虑').items[0].hits[0].row,b)
  assert.equal(list('risk','','其他话术').items.length,0)
  assert.equal(list('all','','','A').items[0].history.length,2)
})

test('同行只展示公开证据，三个资料库互相隔离',()=>{
  const source={sessions:[...rooms,{...room('P',[{...a,...b,intent:{count:1,examples:[]}}]),mode:'peer'},room('demo',[a])],stars:[]}
  const peer=topics.scopedLibrary('peer',source).sessions
  assert.deepEqual(peer.map(s=>s.id),['P'])
  assert.deepEqual(tags(peer[0].items[0]),['intent'])
  assert.equal(peer[0].items[0].risk,undefined)
  assert.equal(peer[0].items[0].objection,'价格顾虑')
  assert.deepEqual(topics.scopedLibrary('own',source).sessions.map(s=>s.id),['A','B'])
  assert.deepEqual(topics.scopedLibrary('demo',source).sessions.map(s=>s.id),['demo'])
})

test('收藏与审核对应一次出现，旧版收藏仍能查找，异议按子主题筛选',()=>{
  const source=list().items[0].hits[0]
  const id=topics.clipId(source)
  const again={...source,row:{...a,t:20,end:22}}
  const sessions=[room('A',[a,again.row])]
  assert.notEqual(id,topics.clipId(again))
  assert.notEqual(id,topics.clipId({...source,row:clip('不同原文')}))
  assert.equal(groups(sessions,[id],'','star','','').items[0].hits.length,1)
  assert.equal(groups(sessions,[a.key],'','star','','').items[0].hits.length,2)
  assert.equal(list('objection','','价格顾虑').items[0].hits[0].row,b)
  const reviews={[id]:{decision:'approved',plan:'next'},[topics.clipId(list('risk').items[0].hits[0])]:{decision:'rejected'}}
  assert.equal(list('approved','','','',reviews).items[0].hits[0].row,a)
  assert.equal(list('planned','','','',reviews).items[0].hits[0].row,a)
  assert.equal(list('rejected','','','',reviews).items[0].hits[0].row,b)
})

test('按资料库重载计划和人工结论，证据必须属于另一场且可追溯，删除后无残留引用',()=>{
  const data=new Map()
  const store={getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value)}
  const [first,later]=list().items[0].hits
  const id=topics.clipId(first),actual=topics.clipId(later)
  assert.equal(topics.canFollow(first.room,first.room),false)
  assert.equal(topics.canFollow(later.room,first.room),false)
  assert.equal(topics.canFollow(first.room,later.room),true)
  assert.equal(topics.canFollow(first.room,room('C',[])),true)
  const pending={decision:'approved',plan:'next'}
  topics.saveReviews(store,'own',{[id]:pending})
  assert.deepEqual(topics.loadReviews(store,'own',rooms),{[id]:pending})
  const entry={decision:'approved',plan:'B',results:[{actual,verdict:'需调整'}]}
  topics.saveReviews(store,'own',{[id]:entry})
  const saved=topics.loadReviews(store,'own',rooms)
  assert.deepEqual(saved,{[id]:entry})
  assert.equal(list('verified','','','',saved).items[0].hits[0].row,a)
  assert.equal([...data.values()].join('').includes('学费'),false)
  assert.deepEqual(topics.loadReviews(store,'peer',rooms),{})
  assert.deepEqual(topics.loadReviews(store,'demo',rooms),{})
  assert.deepEqual(topics.loadReviews(store,'own',[rooms[0]]),{[id]:{decision:'approved'}})
  assert.deepEqual(topics.loadReviews(store,'own',[rooms[1]]),{})
  const changed=room('B',[clip('新内容')])
  assert.deepEqual(topics.loadReviews(store,'own',[rooms[0],changed]),{[id]:{decision:'approved',plan:'B'}})
  topics.saveReviews(store,'own',{[id]:{results:[{actual:id,verdict:'可复用'},{actual,verdict:'编造'}]}})
  assert.deepEqual(topics.loadReviews(store,'own',rooms),{})
})

const {createElement}=require('react')
const {renderToStaticMarkup}=require('react-dom/server')
const ui=load('src/TopicLibrary.tsx')
function render(sessions,reviews={},scope='own'){
  assert.equal(typeof ui.TopicBrowser,'function')
  return renderToStaticMarkup(createElement(ui.TopicBrowser,{scope,library:{sessions,stars:[]},reviews,replay:()=>{}}))
}

test('三级浏览、逐句回看、风险与正反例展示真实来源，保留原有入口',()=>{
  const html=render(rooms)
  for(const label of ['信号分类','销售环节','完整话术','高价值','流失风险','异议','正例','反例','合成场A','合成场B',
    '回看原话','收藏','通过','拒绝','3 单','1 条','逐句回看','00:00:12','加入复用计划','计划复用场次'])
    assert.ok(html.includes(label),label)
  for(const k of ['organic','intent','pay','star','all'])assert.ok(html.includes('data-category="'+k+'"'))
  assert.doesNotMatch(html,/无投流|自然流量|自然进人/)
  const risk=render([rooms[1]])
  assert.match(risk,/32%/)
  assert.match(risk,/12%/)
  assert.match(risk,/价格顾虑/)
  assert.match(risk,/公布价格 → 促单成交/)
  assert.doesNotMatch(risk,/0 单/)
})

test('跨场验证必须显式选择实际片段与人工结论，验证后仍可核对原始证据',()=>{
  const [first,later]=list().items[0].hits
  const id=topics.clipId(first),actual=topics.clipId(later)
  const plan=render(rooms,{[id]:{decision:'approved',plan:'B'}})
  for(const label of ['实际复用场次','实际复用片段','人工结论','保存验证'])assert.ok(plan.includes(label),label)
  assert.match(plan,/<button[^>]*disabled=""[^>]*>保存验证/)
  const verified=render(rooms,{[id]:{results:[{actual,verdict:'需调整'}]}})
  for(const label of ['验证记录','需调整','合成场B',b.text,'32%','回看复用片段'])assert.ok(verified.includes(label),label)
})

test('收录规则说明归属、分段与样本，同行界面无私有指标',()=>{
  assert.equal(typeof ui.Rules,'function')
  const rules=renderToStaticMarkup(createElement(ui.Rules,{peer:false}))
  for(const text of ['6 句','12 秒','45 秒','60 秒','180 秒','最近','一次','15%','2 倍','30','因果'])assert.ok(rules.includes(text),text)
  const peer=render([room('P',[clip('公开话术')])],{},'peer')+renderToStaticMarkup(createElement(ui.Rules,{peer:true}))
  assert.doesNotMatch(peer,/投流|支付|付款|消耗|流失|data-kind="organic"/)
})

test('开课时间不能被当作点击动作，多个空格不能合并相邻数字',()=>{
  const lines=['今晚9点开课','今晚9点课','学费9  9元','学费99元']
  assert.equal(groups([room('C',lines.map(text=>clip(text)))],[],'','all','','').items.length,4)
})

test('零消耗保留标签，跨场记录展示真实信号时段和回放目标',()=>{
  const source=clip('了解课程',{surge:{status:'zero',base:10,count:22,t:120,end:150,since:60,spend:0}})
  assert.deepEqual(tags(source),['organic'])
  const later=clip('第二次介绍',{t:100,end:110,risk:{t:110,end:140,count:.25,base:.09}})
  const sessions=[room('A',[source]),room('B',[later])]
  const [first,second]=Array.from(topics.clipIndex(sessions).keys())
  const html=render(sessions,{[first]:{results:[{actual:second,verdict:'证据不足'}]}})
  assert.ok(html.includes('data-kind="organic"'))
  assert.doesNotMatch(html,/无投流|自然流量|自然进人/)
  const result=html.split('验证记录').at(-1)
  for(const text of ['00:01:40','00:01:50','00:02:20','25%','证据不足','回看复用片段'])
    assert.ok(result.includes(text),text)
})

test('隐藏的库在场记版本变化时重新读取，原筛选不再显示冲突的零消耗信号',async t=>{
  const effects=[],loaded=[],reads=[]
  const react={...require('react'),useEffect:(run,deps)=>effects.push({run,deps}),
    useState:initial=>[initial,value=>{if(value?.sessions)loaded.push(value)}]}
  const {Topics}=load('src/TopicLibrary.tsx',{react})
  function effect(revision){
    effects.length=0
    renderToStaticMarkup(createElement(Topics,{initialScope:'own',revision}))
    return effects[0]
  }
  const first=effect(),next=effect(1)
  assert.deepEqual(first.deps,effect(0).deps)
  assert.notDeepEqual(first.deps,next.deps)
  global.window=Object.assign(new EventTarget(),{localStorage:{getItem:key=>{reads.push(key);return null}},review:{
    async library(scope){
      assert.equal(scope,'own')
      const surge={status:loaded.length?'conflict':'zero',base:10,count:22,t:120,end:150,since:60,spend:0}
      const sessions=[room('A',[clip('报名入口',{surge})])]
      return {sessions,stars:[]}
    }
  }})
  t.after(()=>{delete global.window})
  const dispose=first.run()
  await Promise.resolve()
  dispose()
  first.run()() // Superseded before the read resolves.
  const stop=next.run()
  await Promise.resolve()
  const filtered=loaded.map(({sessions,stars})=>groups(sessions,stars,'报名','organic','促单成交','A'))
  assert.deepEqual(filtered.map(g=>g.items.length),[1,0])
  assert.equal(filtered[1].counts.check,1)
  const notify=scope=>window.dispatchEvent(Object.assign(new Event('storage'),{key:topics.reviewKey(scope)}))
  notify('peer')
  notify('own')
  stop()
  notify('own')
  assert.deepEqual(reads,Array(3).fill(topics.reviewKey('own')))
})

test('一个标签页保存审核时保留另一标签页的其他片段与其他资料库',()=>{
  const data=new Map()
  const storage={getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value)}
  const [first,later]=Array.from(topics.clipIndex(rooms).keys())
  topics.saveReviews(storage,'peer',{[first]:{decision:'approved'}})
  topics.saveReviews(storage,'own',{[later]:{plan:'next'}})
  topics.saveReview(storage,'own',first,{decision:'rejected'})
  assert.deepEqual(topics.loadReviews(storage,'own',rooms),{[later]:{plan:'next'},[first]:{decision:'rejected'}})
  assert.deepEqual(topics.loadReviews(storage,'peer',rooms),{[first]:{decision:'approved'}})
})
