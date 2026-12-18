self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil((async()=>{
 for(const name of await caches.keys())if(/^nur-v[0-9]/.test(name))await caches.delete(name);
 await self.registration.unregister();
 for(const tab of await self.clients.matchAll({type:'window'}))if(tab.url.startsWith(self.registration.scope))await tab.navigate(tab.url);
})()));