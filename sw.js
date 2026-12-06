/* Nur service worker: keeps the app working offline. Bump VERSION on every release. */
const VERSION='nur-v3.3.0';
const FILES=['./','index.html','app.css','app.js','content.js','countries.js','leads-seed.json','leads-usa.json','leads-uae.json','leads-hk.json','dafza.json','maplibre-gl.css','manifest.webmanifest','jszip.min.js','epub.min.js','pdf.min.js','pdf.worker.min.js','xlsx.full.min.js',
 'icon-192.png','icon-512.png','icon-180.png',
 'amiri-quran-arabic-400-normal.woff2','amiri-arabic-400-normal.woff2','amiri-arabic-700-normal.woff2','amiri-latin-400-normal.woff2',
 'cormorant-garamond-latin-600-normal.woff2','cormorant-garamond-latin-ext-600-normal.woff2',
 'manrope-latin-400-normal.woff2','manrope-latin-600-normal.woff2','manrope-latin-700-normal.woff2',
 'manrope-latin-ext-400-normal.woff2','manrope-latin-ext-600-normal.woff2','manrope-latin-ext-700-normal.woff2'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(VERSION).then(c=>c.addAll(FILES)).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==VERSION).map(x=>caches.delete(x)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);
 if(e.request.method!=='GET'||u.origin!==location.origin)return; // never cache database traffic
 e.respondWith(fetch(e.request,{cache:'no-cache'}).then(r=>{if(r.ok){const c=r.clone();caches.open(VERSION).then(x=>x.put(e.request,c))}return r}).catch(()=>caches.match(e.request,{ignoreSearch:true}).then(r=>r||caches.match('index.html'))))});
self.addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil(self.clients.matchAll({type:'window'}).then(l=>l.length?l[0].focus():self.clients.openWindow('./')))});
