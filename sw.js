const CACHE='go-map-v5-offline-20261218-osaka-ward-blue-water-v51';
const FILES=['./','./index.html','./app.js','./style.css','./manifest.webmanifest','./icon.svg','./roads.json','./rail.json','./areas.json','./water.json','./places.json','./scope.json','./wards.json'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(async c=>{for(const f of FILES){const r=await fetch(f,{cache:'reload'});if(!r.ok)throw Error('Precache failed: '+f);await c.put(f,r)}}).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(Promise.all([caches.keys().then(keys=>Promise.all(keys.filter(k=>/^go-map-v[345]-offline-/.test(k)&&k!==CACHE).map(k=>caches.delete(k)))),self.clients.claim()]))});
self.addEventListener('fetch',e=>{if(e.request.method!=='GET')return;e.respondWith(caches.open(CACHE).then(c=>c.match(e.request)).then(c=>c||fetch(e.request)))});
