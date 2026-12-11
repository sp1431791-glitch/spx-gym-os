// SPX GYM OS service worker: lets the app open when the network is down. Never stores /api answers (no private data in the cache).
const V='spx-shell-v1';
self.addEventListener('install',e=>{ self.skipWaiting(); });
self.addEventListener('activate',e=>{ e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==V).map(k=>caches.delete(k)))).then(()=>self.clients.claim())); });
self.addEventListener('fetch',e=>{
  const r=e.request, u=new URL(r.url);
  if(r.method!=='GET'||u.origin!==location.origin||u.pathname.startsWith('/api/')) return;
  const asset=/\.(woff2|png|svg|webmanifest)$/.test(u.pathname);
  if(asset&&u.pathname!=='/sw.js'){ e.respondWith(caches.match(r).then(c=>{ const n=fetch(r).then(x=>{ if(x.ok){ const cp=x.clone(); caches.open(V).then(ch=>ch.put(r,cp)) } return x }).catch(()=>c); return c||n })); return; }
  if(r.mode==='navigate'||u.pathname.endsWith('.html')||u.pathname.endsWith('.js')) e.respondWith(fetch(r).then(x=>{ if(x.ok){ const cp=x.clone(); caches.open(V).then(ch=>ch.put(r,cp)) } return x }).catch(()=>caches.match(r).then(c=>c||caches.match('/index.html'))));
});
