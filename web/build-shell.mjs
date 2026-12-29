import {readFileSync,writeFileSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
const paths=['/','/favicon.svg','/manifest.webmanifest',...readdirSync('dist/kitchen').filter(name=>/\.webp$/.test(name)).map(name=>'/kitchen/'+name),...readdirSync('dist/assets')
  .filter(name=>/\.(js|css)$/.test(name)&&!/^(jspdf|html2canvas|purify)/.test(name)).map(name=>'/assets/'+name)];
const hash=createHash('sha256').update(JSON.stringify(paths)).update(readFileSync('dist/index.html')).digest('hex').slice(0,16);
writeFileSync('dist/sw.js', `
const version='haven-shell-${hash}';
const paths=${JSON.stringify(paths)};
self.addEventListener('install',e=>e.waitUntil(caches.open(version).then(c=>c.addAll(paths))));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('haven-shell-')&&k!==version).map(k=>caches.delete(k))))));
self.addEventListener('fetch',e=>{
  const req=e.request, u=new URL(req.url);
  if(req.method!=='GET'||u.origin!==self.location.origin||u.search||!paths.includes(u.pathname))return;
  if(u.pathname==='/'){
    e.respondWith(fetch(req).catch(()=>caches.open(version).then(c=>c.match('/'))));
  }else{
    e.respondWith(caches.open(version).then(async c=>(await c.match(req))||fetch(req)));
  }
});

self.addEventListener('push',event=>{
  event.waitUntil(self.registration.showNotification('HAVEN · Pantry check',{
    body:'Some dates are coming up. Open your pantry to review them.',
    tag:'haven-expiry',icon:'/favicon.svg'
  }));
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  event.waitUntil(self.clients.openWindow('/'));
});
`);
