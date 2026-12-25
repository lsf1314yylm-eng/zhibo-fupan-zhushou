// Only the fixed public build assets are cached. Never intercept user files or API requests.
const batch = "__BUILD_ID__"
const assets = __ASSET_URLS__
const paths = new Set(assets)
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const store=await caches.open(batch)
  let next=0,done=0
  async function fill(){
    while(next<assets.length){
      const path=assets[next++]
      // The cache name includes this build's digest. Keep successful downloads on retry.
      if(!await store.match(path)){
        const r=await fetch(path==='/index.html'?'/':path,{cache:'reload'})
        if(!r.ok||(!path.endsWith('.html')&&r.headers.get('content-type')?.includes('text/html')))throw Error(path)
        await store.put(path,r)
      }
      done++
      for(const client of await self.clients.matchAll({includeUncontrolled:true,type:'window'})){
        client.postMessage({type:'offline-progress',done,total:assets.length})
      }
    }
  }
  await Promise.all([fill(),fill(),fill()])
  await self.skipWaiting()
})()))
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const key of await caches.keys())if(key.startsWith('zhuke-static-')&&key!==batch)await caches.delete(key)
  await self.clients.claim()
})()))
self.addEventListener('fetch',event=>{
  const req=event.request, url=new URL(req.url)
  const path=url.pathname==='/'?'/index.html':url.pathname
  if(req.method!=='GET'||url.origin!==location.origin||!paths.has(path)||req.headers.has('range'))return
  event.respondWith((async()=>{
    const cache=await caches.open(batch)
    const hit=await cache.match(path)
    if(!hit)return fetch(req)
    // Navigations in manual redirect mode cannot use a followed redirect response.
    if(req.mode==='navigate'&&hit.redirected)return new Response(hit.body,{headers:hit.headers,status:hit.status})
    return hit
  })())
})
