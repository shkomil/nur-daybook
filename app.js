'use strict';
{
/* =========================================================
   Nur — personal daybook. Offline-first:
   1) IndexedDB on each device  2) encrypted Supabase sync  3) backup files
   ========================================================= */
const $=s=>document.querySelector(s);
const h=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,7);
const pad=n=>String(n).padStart(2,'0');
const dkey=(d=new Date())=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
const parseD=s=>{const[y,m,d]=String(s).split('-').map(Number);return new Date(y,(m||1)-1,d||1)};
const addDays=(s,n)=>{const d=parseD(s);d.setDate(d.getDate()+n);return dkey(d)};
const today=()=>dkey();
const num=v=>{const n=parseFloat(v);return isFinite(n)?n:0};
const pct=(a,b)=>b>0?Math.max(0,Math.min(100,a/b*100)):0;
const fdate=s=>parseD(s).toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short'});
const httpsOnly=u=>/^https:\/\//i.test(u||'')?u:'';
const clone=o=>JSON.parse(JSON.stringify(o));
const C=window.NUR||{ayat:[],hadith:[],names:[],adhkar:[]};

const SECS=['settings','tasks','daily','money','goals','books','videos','notes','work','leads','crm'];
const CATS_DEF=['Rent & bills','Daily (meals, transport)','Groceries','Family','Sadaqah & charity','Health','Education','Shopping','Phone & internet','Travel','Other'];const CATS=CATS_DEF;
const CURS=['USD','AED','TJS'];
const PRAY=[['fajr','Fajr','الفجر'],['dhuhr','Dhuhr','الظهر'],['asr','Asr','العصر'],['maghrib','Maghrib','المغرب'],['isha','Isha','العشاء']];
const IVL=[1,2,4,7,15,30,60];
const DEF={
 settings:{name:'',pin:'',theme:'auto',style:'mushaf',gate:'always',plan:{inc:[{name:'Online — Alichon Group',amt:4000,cur:'TJS'},{name:'Offline — Dubai job',amt:5000,cur:'AED'}],exp:[{cat:'Rent & bills',amt:800,cur:'AED'},{cat:'Daily (meals, transport)',amt:1200,cur:'AED'}],save:{amt:3000,cur:'AED'}},city:{name:'Dubai',lat:25.2048,lng:55.2708,tz:4,fajr:18.2,isha:18.2},base:'USD',rates:{USD:1,AED:3.6725,TJS:10.9},incomeTarget:0,budget:0,catBudgets:{},sadaqahPct:2.5,sources:['Offline job','Online work'],reciter:'afs',readTarget:12,quranTarget:2},
 tasks:{items:[]},
 daily:{prayers:{},dhikr:{items:[{id:'istighfar',name:'Astaghfirullah',ar:'أَسْتَغْفِرُ اللَّهَ',target:100},{id:'subhan',name:'SubhanAllah',ar:'سُبْحَانَ اللَّهِ',target:33},{id:'hamd',name:'Alhamdulillah',ar:'الْحَمْدُ لِلَّهِ',target:33},{id:'takbir',name:'Allahu Akbar',ar:'اللَّهُ أَكْبَرُ',target:34}],log:{}},quran:{},intention:{},adhkar:{}},
 money:{tx:[],debts:[],savings:[]},
 goals:{items:[]},books:{items:[]},videos:{items:[]},notes:{items:[]},
 leads:{items:[],seeded:false},
 crm:{mine:[],ov:{},migrated:false},
 work:{spaces:[],tasks:[],targets:[],pipe:[],campaigns:[],sales:[]}
};
let S={},U={};
for(const k of SECS){S[k]=clone(DEF[k]);U[k]=0}
const ui={view:'home',month:today().slice(0,7),dk:'istighfar',ak:'',gh:'all',q:'',tag:'',ns:'all'};

/* ---------------- device storage (IndexedDB, falls back to localStorage) ---------------- */
const idb=(()=>{let p;
 const open=()=>p||(p=new Promise((res,rej)=>{try{const r=indexedDB.open('nur',1);r.onupgradeneeded=()=>r.result.createObjectStore('kv');r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)}catch(e){rej(e)}}));
 const run=async(mode,fn)=>{const db=await open();return new Promise((res,rej)=>{const t=db.transaction('kv',mode);const r=fn(t.objectStore('kv'));t.oncomplete=()=>res(r&&r.result);t.onerror=()=>rej(t.error)})};
 const ls=k=>'nur:'+k;
 return{
  async get(k){try{return await run('readonly',s=>s.get(k))}catch(e){try{return JSON.parse(localStorage.getItem(ls(k)))}catch(_){return undefined}}},
  async set(k,v){try{await run('readwrite',s=>s.put(v,k))}catch(e){try{localStorage.setItem(ls(k),JSON.stringify(v))}catch(_){}}},
  async del(k){try{await run('readwrite',s=>s.delete(k))}catch(e){try{localStorage.removeItem(ls(k))}catch(_){}}}
 }})();
function applyLoaded(o){if(!o||!o.S)return;for(const k of SECS)if(o.S[k])S[k]=Object.assign(clone(DEF[k]),o.S[k]);U=Object.assign(U,o.U||{})}
let cacheT;const cache=()=>{clearTimeout(cacheT);cacheT=setTimeout(()=>idb.set('state',{S,U}),150)};

let syncT,bkT;
function save(...secs){const now=Date.now();for(const s of secs)U[s]=now;cache();
 clearTimeout(syncT);syncT=setTimeout(()=>Sync.run(),1500);
 clearTimeout(bkT);bkT=setTimeout(()=>Backup.auto(),4000);
 render();Notify.plan()}

/* ---------------- sync status ---------------- */
let syncState={cls:'',text:'Saved on this device'};
function setSync(cls,text){syncState={cls,text};const d=$('#sd'),t=$('#st');if(d)d.className='dot '+cls;if(t)t.textContent=text;document.querySelectorAll('.ms').forEach(e=>e.textContent=text);document.querySelectorAll('.msd').forEach(e=>e.className='dot msd '+cls)}

/* ---------------- encryption (AES-GCM, key from passphrase via PBKDF2) ---------------- */
const enc=new TextEncoder(),dec=new TextDecoder();
const toB64=buf=>{const b=new Uint8Array(buf);let s='';for(let i=0;i<b.length;i+=0x8000)s+=String.fromCharCode.apply(null,b.subarray(i,i+0x8000));return btoa(s)};
const fromB64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
async function deriveKey(pass,saltB64){const base=await crypto.subtle.importKey('raw',enc.encode(pass),'PBKDF2',false,['deriveKey']);
 return crypto.subtle.deriveKey({name:'PBKDF2',salt:fromB64(saltB64),iterations:310000,hash:'SHA-256'},base,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])}
async function seal(key,text){const iv=crypto.getRandomValues(new Uint8Array(12));const ct=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,enc.encode(text));const out=new Uint8Array(12+ct.byteLength);out.set(iv);out.set(new Uint8Array(ct),12);return toB64(out)}
async function open_(key,b64){const b=fromB64(b64);const pt=await crypto.subtle.decrypt({name:'AES-GCM',iv:b.slice(0,12)},key,b.slice(12));return dec.decode(pt)}

/* ---------------- merge two copies of a section (used when two devices changed the same part) ---------------- */
function mergeData(r,l){if(l===undefined)return r;if(r===undefined)return l;
 if(Array.isArray(r)&&Array.isArray(l)){const isObj=a=>a.every(x=>x&&typeof x==='object'&&'id'in x);if(isObj(r)&&isObj(l)){const m=new Map();for(const x of r)m.set(x.id,x);for(const x of l)m.set(x.id,m.has(x.id)?mergeData(m.get(x.id),x):x);const ids=new Set(l.map(x=>x.id));return[...l.map(x=>m.get(x.id)),...r.filter(x=>!ids.has(x.id))]}
  if(r.every(x=>typeof x!=='object')&&l.every(x=>typeof x!=='object'))return[...new Set([...r,...l])];return l}
 if(r&&l&&typeof r==='object'&&typeof l==='object'){const o={...r};for(const k of Object.keys(l))o[k]=mergeData(r[k],l[k]);return o}
 return l}
/* ---------------- Supabase sync (REST, no library) ---------------- */
const Sync={cfg:null,key:null,busy:false,last:0,
 async load(){this.cfg=await idb.get('sync')||null;this.key=await idb.get('ckey')||null;this.status()},
 ready(){return!!(this.cfg&&this.cfg.url&&this.cfg.anon&&this.cfg.refresh&&this.key)},
 status(){if(!this.cfg||!this.cfg.url)setSync('','Saved on this device');else if(!this.cfg.refresh)setSync('bad','Sync: please sign in');else if(!this.key)setSync('bad','Sync: enter passphrase');else if(!navigator.onLine)setSync('busy','Offline — saved on this device');else setSync('ok',this.last?'Synced '+new Date(this.last).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}):'Sync ready')},
 base(){return this.cfg.url.replace(/\/+$/,'')},
 async auth(path,body){const r=await fetch(this.base()+'/auth/v1/'+path,{method:'POST',headers:{apikey:this.cfg.anon,'Content-Type':'application/json'},body:JSON.stringify(body)});const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.error_description||j.msg||j.message||('Sign-in failed ('+r.status+')'));return j},
 async keep(j){this.cfg.access=j.access_token;this.cfg.refresh=j.refresh_token;this.cfg.exp=Date.now()+(num(j.expires_in)||3600)*1000;if(j.user){this.cfg.uid=j.user.id;this.cfg.email=j.user.email||this.cfg.email}await idb.set('sync',this.cfg)},
 async token(){if(this.cfg.access&&this.cfg.exp>Date.now()+60000)return this.cfg.access;const j=await this.auth('token?grant_type=refresh_token',{refresh_token:this.cfg.refresh});await this.keep(j);return this.cfg.access},
 async rest(q,opt={}){const t=await this.token();const r=await fetch(this.base()+'/rest/v1/'+q,{...opt,headers:{apikey:this.cfg.anon,Authorization:'Bearer '+t,'Content-Type':'application/json',...(opt.headers||{})}});if(!r.ok){const j=await r.json().catch(()=>({}));throw new Error(j.message||('Database error '+r.status))}return r.status===204?null:r.json().catch(()=>null)},
 async connect(url,anon,email,pw,mode){this.cfg={url:url.trim(),anon:anon.trim(),email:email.trim()};
  const j=mode==='up'?await this.auth('signup',{email:this.cfg.email,password:pw}):await this.auth('token?grant_type=password',{email:this.cfg.email,password:pw});
  if(!j.access_token){await idb.set('sync',this.cfg);throw new Error('Account created. Check your email to confirm it, then press Sign in.')}
  await this.keep(j);this.status()},
 async setPass(pass){const rows=await this.rest('hub?select=payload&section=eq._meta');let meta=rows&&rows[0]?JSON.parse(rows[0].payload):null,key;
  if(meta){key=await deriveKey(pass,meta.salt);try{if(await open_(key,meta.check)!=='nur-ok')throw 0}catch(e){throw new Error('Wrong passphrase for this account.')}}
  else{const salt=toB64(crypto.getRandomValues(new Uint8Array(16)));key=await deriveKey(pass,salt);meta={salt,check:await seal(key,'nur-ok'),v:1};
   await this.rest('hub?on_conflict=user_id,section',{method:'POST',headers:{Prefer:'resolution=merge-duplicates'},body:JSON.stringify([{user_id:this.cfg.uid,section:'_meta',payload:JSON.stringify(meta),updated:Date.now()}])})}
  this.key=key;await idb.set('ckey',key);this.status();await this.run(true)},
 async signOut(){this.cfg=null;this.key=null;this.base={};await idb.del('sync');await idb.del('ckey');await idb.del('syncBase');this.status()},
 async run(force){if(!this.ready()||!navigator.onLine){this.status();return}if(this.busy){this.again=true;return}this.busy=true;setSync('busy','Syncing…');let changed=false;
  try{this.base=this.base||(await idb.get('syncBase'))||{};const rows=await this.rest('hub?select=section,payload,updated');const remote={};for(const r of rows||[])remote[r.section]=r;
   const up=[];
   for(const s of SECS){const r=remote[s],ru=r?num(r.updated):0,b=num(this.base[s]),locCh=U[s]>b,remCh=ru>b;
    let rd=null;if(r&&remCh){try{rd=JSON.parse(await open_(this.key,r.payload))}catch(e){throw new Error('Could not unlock synced data — check the passphrase.')}}
    if(rd&&!locCh){S[s]=Object.assign(clone(DEF[s]),rd);U[s]=ru;this.base[s]=ru;changed=true}
    else if(rd&&locCh){S[s]=Object.assign(clone(DEF[s]),mergeData(rd,S[s]));U[s]=Math.max(Date.now(),ru+1);changed=true;up.push({user_id:this.cfg.uid,section:s,payload:await seal(this.key,JSON.stringify(S[s])),updated:U[s]})}
    else if(locCh&&U[s]>ru){up.push({user_id:this.cfg.uid,section:s,payload:await seal(this.key,JSON.stringify(S[s])),updated:U[s]})}
    else if(ru&&!remCh)this.base[s]=Math.max(b,ru)}
   if(up.length){await this.rest('hub?on_conflict=user_id,section',{method:'POST',headers:{Prefer:'resolution=merge-duplicates'},body:JSON.stringify(up)});for(const x of up)this.base[x.section]=x.updated}
   await idb.set('syncBase',this.base);this.last=Date.now();this.busy=false;this.status();
   if(changed){cache();if(typing())pendingRender=true;else render();checkLock();Notify.plan()}
   if(this.again){this.again=false;setTimeout(()=>this.run(),300)}
  }catch(e){this.busy=false;if(/refresh|JWT|token|401|Invalid/i.test(e.message||'')){setSync('bad','Please sign in again (Settings)')}else setSync('bad',navigator.onLine?'Sync problem: '+e.message:'Offline — saved on this device')}},
 async push(){/* fast save when the app is hidden or closed */if(!this.ready()||!navigator.onLine)return;try{const base=this.base||{},up=[];for(const s of SECS)if(U[s]>num(base[s]))up.push({user_id:this.cfg.uid,section:s,payload:await seal(this.key,JSON.stringify(S[s])),updated:U[s]});
  if(!up.length)return;const t=await this.token();fetch(this.base_()+'/rest/v1/hub?on_conflict=user_id,section',{method:'POST',keepalive:true,headers:{apikey:this.cfg.anon,Authorization:'Bearer '+t,'Content-Type':'application/json',Prefer:'resolution=merge-duplicates'},body:JSON.stringify(up)}).then(r=>{if(r.ok){for(const x of up)base[x.section]=x.updated;idb.set('syncBase',base)}}).catch(()=>{})}catch(e){}},
 base_(){return this.cfg.url.replace(/\/+$/,'')}
};
addEventListener('online',()=>Sync.run());addEventListener('offline',()=>Sync.status());
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')Sync.run()});
setInterval(()=>{if(document.visibilityState==='visible')Sync.run()},45000);
addEventListener('pagehide',()=>Sync.push());
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')Sync.push()});
const SB_DEFAULT={url:'https://mpeteeaomdjapddlkuhf.supabase.co',anon:'sb_publishable_FJmgiD_oBAwqeNgespSJ_w_Bt2iiAqC'};
const SQL=`create table if not exists public.hub (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  section text not null,
  payload text not null,
  updated bigint not null,
  primary key (user_id, section)
);
alter table public.hub enable row level security;
create policy "own rows only" on public.hub
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);`;

/* ---------------- backup files ---------------- */
const Backup={handle:null,perm:'',
 json(){return JSON.stringify({nur:1,at:new Date().toISOString(),S,U})},
 name(){return'nur-backup-'+today()+'.json'},
 async download(encrypted){let text=this.json(),name=this.name();
  if(encrypted){if(!Sync.key)return toast('Set up the sync passphrase first');text=JSON.stringify({nur:1,enc:1,meta:Sync.cfg&&Sync.cfg.uid,data:await seal(Sync.key,text)});name=name.replace('.json','-locked.json')}
  const file=new File([text],name,{type:'application/json'});
  if(navigator.canShare&&/iPhone|iPad|Android/i.test(navigator.userAgent)&&navigator.canShare({files:[file]})){try{await navigator.share({files:[file],title:'Nur backup'});await this.mark();return}catch(e){if(e.name==='AbortError')return}}
  const a=document.createElement('a');a.href=URL.createObjectURL(file);a.download=name;document.body.append(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},2000);await this.mark();toast('Backup saved: '+name)},
 async mark(){await idb.set('lastBackup',Date.now());this.lastAt=Date.now()},
 async restoreText(text){let o=JSON.parse(text);if(o.enc){if(!Sync.key)throw new Error('This backup is locked. Enter your sync passphrase first.');o=JSON.parse(await open_(Sync.key,o.data))}
  if(!o||!o.S)throw new Error('Not a Nur backup');const prev={S:clone(S),U:{...U}};applyLoaded({S:o.S,U:{}});save(...SECS);toast('Backup restored',()=>{S=prev.S;save(...SECS)})},
 supported(){return'showSaveFilePicker'in window},
 async choose(){try{const hd=await showSaveFilePicker({suggestedName:'nur-auto-backup.json',types:[{description:'Nur backup',accept:{'application/json':['.json']}}]});this.handle=hd;await idb.set('bkh',hd);this.perm='granted';await this.auto(true);toast('Auto-backup file connected');render()}catch(e){if(e.name!=='AbortError')toast('Could not open that file')}},
 async load(){this.lastAt=await idb.get('lastBackup')||0;this.autoAt=await idb.get('lastAuto')||0;if(!this.supported())return;this.handle=await idb.get('bkh')||null;if(this.handle){try{this.perm=await this.handle.queryPermission({mode:'readwrite'})}catch(e){this.perm=''}}},
 async allow(){if(!this.handle)return;try{this.perm=await this.handle.requestPermission({mode:'readwrite'});if(this.perm==='granted'){await this.auto(true);toast('Auto-backup is on')}render()}catch(e){}},
 async auto(){if(!this.handle||this.perm!=='granted')return;try{const w=await this.handle.createWritable();await w.write(this.json());await w.close();this.autoAt=Date.now();await idb.set('lastAuto',this.autoAt);await this.mark()}catch(e){this.perm='';}}
};

/* ---------------- notifications (while the app is open or recently opened) ---------------- */
const Notify={timers:[],on:false,
 async load(){this.on=!!(await idb.get('notify'))&&'Notification'in window&&Notification.permission==='granted'},
 async enable(){if(!('Notification'in window))return toast('Notifications are not supported here');const p=await Notification.requestPermission();this.on=p==='granted';await idb.set('notify',this.on);toast(this.on?'Reminders on':'Notifications were blocked');this.plan();render()},
 async off(){this.on=false;await idb.set('notify',false);this.plan();render()},
 async show(title,body){try{const reg=await navigator.serviceWorker?.getRegistration();if(reg)return reg.showNotification(title,{body,icon:'icon-192.png',badge:'icon-192.png',tag:title});new Notification(title,{body})}catch(e){}},
 plan(){clearTimeout(this.pt);this.pt=setTimeout(()=>this._plan(),500)},
 _plan(){for(const t of this.timers)clearTimeout(t);this.timers=[];if(!this.on)return;
  const now=Date.now(),at=(min,fn)=>{const d=new Date();d.setHours(0,0,0,0);const ms=d.getTime()+min*60000-now;if(ms>0&&ms<864e5)this.timers.push(setTimeout(fn,ms))};
  const off=localOffset(),t=ptimes(cityNow());
  for(const[k,l]of PRAY)if(!prayed()[k])at(t[k]+off,()=>this.show(l+' time','It is time for '+l+'. May Allah accept it.'));
  at(t.fajr+off+30,()=>{if(!adhDone('m'))this.show('Morning adhkar','Begin your day with the remembrance of Allah.')});
  at(t.asr+off+30,()=>{if(!adhDone('e'))this.show('Evening adhkar','A few minutes of evening adhkar.')});
  for(const tk of todays())if(tk.time&&!isDone(tk,today())){const[H,M]=tk.time.split(':').map(Number);at(H*60+M,()=>this.show('Task: '+tk.title,'Scheduled for '+tk.time))}
  for(const wt of S.work.tasks)if(wt.time&&wt.status!=='done'&&wt.due===today()){const[H,M]=wt.time.split(':').map(Number);at(H*60+M,()=>this.show('Work: '+wt.title,spaceName(wt.space)+' · '+wt.time))}
  for(const wc of wchecks())if(wc.time&&!wchkDone(wc.id)){const[H,M]=wc.time.split(':').map(Number);at(H*60+M,()=>{if(!wchkDone(wc.id))this.show(wc.name,'Daily work checklist')})}
  for(const pp of S.work.pipe)if(pp.next===today()&&pp.stage!=='Enrolled')at(12*60+5,()=>this.show('Follow up: '+pp.name,pp.note||'Student follow-up'));
  {const nl=(t.fajr+1440-t.maghrib)%1440,lt=(t.maghrib+Math.round(nl*2/3))%1440;if(st().tahajjudRem!==false)at((lt<t.maghrib?lt+1440:lt)+off,()=>this.show('Tahajjud','The last third of the night has begun. Allah descends to the lowest heaven — ask Him.'))
   const tm=addDays(today(),1);if((S.daily.sfast||{})[tm])at(21*60,()=>this.show('Fasting tomorrow','Intention for tomorrow\'s sunnah fast — remember suhoor.'))}
  at(20*60,()=>{const n=dlog().istighfar||0,it=S.daily.dhikr.items.find(i=>i.id==='istighfar');if(it&&n<it.target)this.show('Istighfar','You have '+n+' of '+it.target+' today. A few minutes before sleep?')});
  at(24*60+1,()=>{render();this._plan()})}
};
const localOffset=()=>{const tz=num(st().city.tz)*60,dev=-new Date().getTimezoneOffset();return dev-tz};

/* ---------------- install ---------------- */
let installEvt=null;
addEventListener('beforeinstallprompt',e=>{e.preventDefault();installEvt=e;if(ui.view==='setup'||ui.view==='home')render()});
const standalone=()=>matchMedia('(display-mode: standalone)').matches||navigator.standalone;
if('serviceWorker'in navigator&&location.protocol!=='file:'){let reloaded=false;
 navigator.serviceWorker.addEventListener('controllerchange',()=>{if(reloaded||typing())return;reloaded=true;location.reload()});
 addEventListener('load',()=>navigator.serviceWorker.register('sw.js',{updateViaCache:'none'}).then(reg=>{const chk=()=>reg.update().catch(()=>{});chk();setInterval(chk,30*60000);document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')chk()})}).catch(()=>{}))}

/* ---------------- money ---------------- */
const st=()=>S.settings;
const rate=c=>num(st().rates[c])||1;
const toBase=(a,c)=>num(a)/rate(c)*rate(st().base);
const money=(v,c=st().base)=>{if(typeof HIDE!=='undefined'&&HIDE)return'•••••';try{return new Intl.NumberFormat('en',{style:'currency',currency:c,maximumFractionDigits:v%1?2:0}).format(v)}catch(e){return c+' '+Math.round(v)}};
function monthSum(m){const tx=S.money.tx.filter(t=>String(t.date).startsWith(m));let inc=0,exp=0,sad=0;const cat={},src={};
 for(const t of tx){const v=toBase(t.amount,t.cur);if(t.type==='income'){inc+=v;src[t.cat]=(src[t.cat]||0)+v}else{exp+=v;cat[t.cat]=(cat[t.cat]||0)+v;if(t.cat==='Sadaqah & charity')sad+=v}}
 return{tx,inc,exp,sad,cat,src}}

/* ---------------- prayer times (calculated) ---------------- */
const rad=d=>d*Math.PI/180,deg=r=>r*180/Math.PI,fixH=x=>((x%24)+24)%24,fixA=x=>((x%360)+360)%360;
function julian(y,m,d){if(m<=2){y--;m+=12}const A=Math.floor(y/100),B=2-A+Math.floor(A/4);return Math.floor(365.25*(y+4716))+Math.floor(30.6001*(m+1))+d+B-1524.5}
function sunPos(jd){const D=jd-2451545,g=rad(fixA(357.529+0.98560028*D)),q=fixA(280.459+0.98564736*D),L=rad(fixA(q+1.915*Math.sin(g)+0.020*Math.sin(2*g))),e=rad(23.439-0.00000036*D);
 const RA=deg(Math.atan2(Math.cos(e)*Math.sin(L),Math.cos(L)))/15;let eqt=q/15-fixH(RA);if(eqt>12)eqt-=24;if(eqt<-12)eqt+=24;return{dec:Math.asin(Math.sin(e)*Math.sin(L)),eqt}}
function cityNow(){return new Date(Date.now()+(num(st().city.tz)*60+new Date().getTimezoneOffset())*60000)}
function ptimes(d){const c=st().city,lat=rad(num(c.lat)),jd=julian(d.getFullYear(),d.getMonth()+1,d.getDate())-num(c.lng)/360+0.5,{dec,eqt}=sunPos(jd);
 const T=a=>deg(Math.acos(Math.max(-1,Math.min(1,(-Math.sin(rad(a))-Math.sin(dec)*Math.sin(lat))/(Math.cos(dec)*Math.cos(lat))))))/15;
 const noon=12-eqt,adj=num(c.tz)-num(c.lng)/15,asrA=-deg(Math.atan(1/(1+Math.tan(Math.abs(lat-dec)))));
 const m=x=>Math.round(fixH(x+adj)*60);
 return{fajr:m(noon-T(num(c.fajr)||18)),sunrise:m(noon-T(0.833)),dhuhr:m(noon)+2,asr:m(noon+T(asrA)),maghrib:m(noon+T(0.833))+1,isha:m(noon+T(num(c.isha)||18))}}
const hm=m=>{m=((m%1440)+1440)%1440;const H=Math.floor(m/60),M=m%60;return(H%12||12)+':'+pad(M)+' '+(H<12?'AM':'PM')};
function nextPrayer(){const n=cityNow(),nm=n.getHours()*60+n.getMinutes(),t=ptimes(n);for(const[k,l,ar]of PRAY)if(t[k]>nm)return{k,l,ar,at:t[k],left:t[k]-nm,t,nm};
 const tm=new Date(n);tm.setDate(tm.getDate()+1);const t2=ptimes(tm);return{k:'fajr',l:'Fajr',ar:'الفجر',at:t2.fajr,left:t2.fajr+1440-nm,t,nm}}
const dur=m=>m>=60?Math.floor(m/60)+'h '+pad(m%60)+'m':m+'m';
const hijri=d=>{try{return new Intl.DateTimeFormat('en-u-ca-islamic-umalqura',{day:'numeric',month:'long',year:'numeric'}).format(d)}catch(e){return''}};

/* ---------------- tasks, dhikr, adhkar ---------------- */
function dueOn(t,d){if(t.date&&d<t.date)return false;if(t.repeat==='daily')return true;
 if(t.repeat==='weekdays'){const w=parseD(d).getDay();return w>0&&w<6}
 if(t.repeat==='weekly')return parseD(d).getDay()===parseD(t.date).getDay();return t.date===d}
const isDone=(t,d)=>!!(t.done&&t.done[t.repeat==='once'?t.date:d]);
const overdue=()=>S.tasks.items.filter(t=>t.repeat==='once'&&t.date<today()&&!isDone(t));
const todays=()=>S.tasks.items.filter(t=>dueOn(t,today()));
const dlog=(d=today())=>S.daily.dhikr.log[d]||{};
const prayed=(d=today())=>S.daily.prayers[d]||{};
const pcount=d=>PRAY.filter(([k])=>prayed(d)[k]).length;
function prayStreak(){let n=0,d=today();if(pcount(d)<5)d=addDays(d,-1);while(pcount(d)===5){n++;d=addDays(d,-1)}return n}
function dhikrStreak(id){let n=0;const it=S.daily.dhikr.items.find(i=>i.id===id);if(!it)return 0;let d=today();if((dlog(d)[id]||0)<it.target)d=addDays(d,-1);while((dlog(d)[id]||0)>=it.target){n++;d=addDays(d,-1)}return n}
const adhList=w=>C.adhkar.filter(a=>a.when==='both'||a.when===(w==='m'?'morning':'evening'));
const adhLog=(w,d=today())=>((S.daily.adhkar||{})[d]||{})[w]||{};
const adhDone=w=>adhList(w).every(a=>(adhLog(w)[a.id]||0)>=a.n);
const adhProg=w=>{const l=adhList(w);return pct(l.filter(a=>(adhLog(w)[a.id]||0)>=a.n).length,l.length)};
const adhNow=()=>{const n=cityNow(),nm=n.getHours()*60+n.getMinutes(),t=ptimes(n);return nm>=t.asr||nm<t.fajr?'e':'m'};
const videosDue=()=>S.videos.items.filter(v=>v.next<=today()).sort((a,b)=>a.next<b.next?-1:1);
const goalPct=g=>g.steps&&g.steps.length?pct(g.steps.filter(s=>s.done).length,g.steps.length):(g.done?100:0);
const dayNo=()=>Math.floor(parseD(today()).getTime()/864e5+0.5);
const pick=(arr,salt=0)=>arr.length?arr[(dayNo()+salt)%arr.length]:null;

/* ---------------- view helpers ---------------- */
const PIN=['home','today','dhikr','work'];
const NAV=[['home','Home','الرئيسية'],['today','Today','اليوم'],['calendar','Calendar','التقويم'],['prayer','Prayer','الصلاة'],['dhikr','Adhkar','الأذكار'],['quran','Quran','القرآن'],['work','Work','العمل'],['money','Money','المال'],['goals','Goals','الأهداف'],['reading','Reading','القراءة'],['videos','Videos','المراجعة'],['notes','Notes','المذكرات'],['review','Weekly review','المحاسبة'],['setup','Settings','الإعدادات']];
const opt=(arr,sel)=>arr.map(a=>{const[v,l]=Array.isArray(a)?a:[a,a];return`<option value="${h(v)}"${v===sel?' selected':''}>${h(l)}</option>`}).join('');
const barH=(p,cls='')=>`<div class="bar ${cls}"><i style="width:${p.toFixed(1)}%"></i></div>`;
const star=(cls='orn')=>`<svg class="${cls}" aria-hidden="true"><use href="#star"/></svg>`;
const band=(ar,title,sub)=>`<div class="band">${star()}<div class="t"><span class="ar" lang="ar">${ar}</span><h1>${title}</h1>${sub?`<p>${sub}</p>`:''}</div>${star()}</div><div class="msync"><span class="dot msd ${syncState.cls}"></span><span class="ms">${h(syncState.text)}</span></div>`;
const frame=inner=>`<div class="page">${['tl','tr','bl','br'].map(c=>`<svg class="corner ${c}" aria-hidden="true"><use href="#corner"/></svg>`).join('')}${inner}</div>`;
const marker=n=>`<span class="marker">${star('')}<span style="position:relative">${n}</span></span>`;
const verse=(kind,o)=>o?`<div class="card gold verse"><span class="kind">${kind}</span><p class="ar" lang="ar">${h(o.ar)}</p><p class="en">${h(o.en)}</p><div class="ref">${h(o.ref)}</div></div>`:'';

function arcSVG(){const np=nextPrayer(),t=np.t,W=720,H=170,base=120,X=m=>m/1440*W,sr=t.sunrise,ss=t.maghrib,peak=28;
 const Y=m=>{if(m>sr&&m<ss)return base-(base-peak)*Math.sin(Math.PI*(m-sr)/(ss-sr));const d=m<sr?sr-m:m-ss;return base+Math.min(34,d/6)};
 let path='';for(let m=0;m<=1440;m+=10)path+=(m?'L':'M')+X(m).toFixed(1)+' '+Y(m).toFixed(1);
 const marks=PRAY.map(([k])=>`<g transform="translate(${X(t[k]).toFixed(1)} ${Y(t[k]).toFixed(1)})"><rect x="-6" y="-6" width="12" height="12" transform="rotate(45)" fill="${prayed()[k]?'var(--green2)':'var(--card)'}" stroke="var(--gold)" stroke-width="2"/></g>`).join('');
 const nx=X(np.nm).toFixed(1),ny=Y(np.nm).toFixed(1);
 return`<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="The sun's path today with the five prayers">
 <path d="${path} L${W} ${H} L0 ${H}Z" fill="var(--gold2)" opacity=".10"/>
 <line x1="0" x2="${W}" y1="${base}" y2="${base}" stroke="var(--gold)" stroke-width="1.5" stroke-dasharray="2 5"/>
 <path d="${path}" fill="none" stroke="var(--gold)" stroke-width="2.5"/>${marks}
 <circle cx="${nx}" cy="${ny}" r="22" fill="var(--gold2)" opacity=".2"/><circle cx="${nx}" cy="${ny}" r="12" fill="var(--gold2)" stroke="var(--gold)" stroke-width="2"/></svg>`}
function prayRow(d=today()){const np=nextPrayer(),t=ptimes(parseD(d)),p=prayed(d);
 return`<div class="pr">${PRAY.map(([k,l,ar])=>`<button data-a="pray" data-k="${k}" data-d="${d}" class="${p[k]?'on':''} ${d===today()&&np.k===k&&!p[k]?'nx':''}" aria-pressed="${!!p[k]}" aria-label="${l}"><span class="ar" lang="ar">${ar}</span><b>${l}</b><span>${hm(t[k])}</span></button>`).join('')}</div>`}

/* ---------------- views ---------------- */
const V={};
V.home=()=>{const n=new Date(),name=st().name,np=nextPrayer(),tt=todays(),dn=tt.filter(t=>isDone(t,today())).length,od=overdue(),ms=monthSum(today().slice(0,7)),vd=videosDue();
 const inten=S.daily.intention[today()]||'',fri=n.getDay()===5,sadGoal=ms.inc*num(st().sadaqahPct)/100,bud=planTotals().exp||num(st().budget),bp=pct(ms.exp,bud);
 const reading=S.books.items.filter(b=>b.status==='reading').slice(0,2),goals=S.goals.items.filter(g=>!g.done).slice(0,4);
 const nm=pick(C.names),w=adhNow(),bkOld=SECS.some(k=>U[k])&&Date.now()-(Backup.lastAt||0)>7*864e5;
 return frame(`<p class="basmala ar" lang="ar">بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ</p>`+
 band('السَّلَامُ عَلَيْكُمْ',`Assalamu alaikum${name?', '+h(name):''}`,`${h(n.toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long'}))} · ${h(hijri(n))}`)+
 (od.length?`<div class="alert r"><b>${od.length} task${od.length>1?'s':''} missed</b><span class="grow">${h(od.slice(0,3).map(t=>t.title).join(' · '))}</span><button class="btn sm" data-a="moveall">Move to today</button></div>`:'')+
 (bud&&bp>=80?`<div class="alert ${bp>=100?'r':''}"><b>Budget ${bp>=100?'exceeded':'almost used'}</b><span>${money(ms.exp)} of ${money(bud)} spent this month</span></div>`:'')+
 (fri?`<div class="alert"><b>Jumuʿah</b><span class="grow">A blessed day for sadaqah, Surah Al-Kahf and sending salawat upon the Prophet ﷺ.</span><a class="btn sm" href="#money">Log sadaqah</a></div>`:'')+
 (bkOld&&!(Backup.handle&&Backup.perm==='granted')?`<div class="alert"><b>Backup</b><span class="grow">No backup file in the last 7 days.</span><button class="btn sm" data-a="bk">Download backup</button></div>`:'')+
 (!Sync.ready()?`<div class="alert"><b>☁ Sync is off on this device</b><span class="grow">${Sync.cfg&&Sync.cfg.refresh?'Enter your passphrase to finish.':'Sign in once so this device saves online too.'}</span><a class="btn sm" href="#setup" data-a="gosync">Sign in</a></div>`:'')+
 (installEvt&&!standalone()?`<div class="alert"><b>Install Nur</b><span class="grow">Put it on your home screen so it opens like an app and works offline.</span><button class="btn sm" data-a="install">Install</button></div>`:'')+
 scoreCard()+verse('Ayah of the day',pick(C.ayat))+
 `<div class="g2" style="margin:22px 0 16px">${verse('Hadith of the day',pick(C.hadith,3))}
 ${nm?`<div class="card gold verse name"><span class="kind">Name of Allah · ${(dayNo()%C.names.length)+1} of 99</span><p class="ar" lang="ar">${h(nm[0])}</p><p class="en"><b>${h(nm[1])}</b> — ${h(nm[2])}</p><div class="ref"><a href="#names" data-a="go" data-v="names">All 99 Names</a></div></div>`:''}</div>
 <div class="arc"><div class="row between"><div><div class="mut small">Next prayer · ${h(st().city.name)}</div><div class="big">${np.l} <span class="ar" lang="ar" style="font-size:.6em">${np.ar}</span> <span class="mut" style="font-size:.55em">${hm(np.at)}</span></div></div><div style="text-align:right"><div class="mut small">in</div><div class="big" style="color:var(--gold)">${dur(np.left)}</div></div></div>${arcSVG()}${prayRow()}</div>
 <div class="grid">
 <div class="card"><h3>${w==='m'?'Morning':'Evening'} adhkar <a href="#dhikr" data-a="adh" data-v="${w}">Open</a></h3><div class="row between"><span class="big">${Math.round(adhProg(w))}%</span><span class="mut small">${adhDone(w)?'Completed, alhamdulillah':'of today’s '+(w==='m'?'morning':'evening')+' adhkar'}</span></div>${barH(adhProg(w))}</div>
 <div class="card"><h3>Today's intention</h3><form data-f="intent" class="row"><input name="v" class="grow" maxlength="200" placeholder="My niyyah for today…" value="${h(inten)}"><button class="btn sm">Save</button></form></div>
 <div class="card"><h3>Today <a href="#today">Open</a></h3><div class="row between"><span class="big">${dn}<span class="mut" style="font-size:.5em"> / ${tt.length}</span></span><span class="mut small">tasks done</span></div>${barH(pct(dn,tt.length))}
  <ul class="list">${tt.filter(t=>!isDone(t,today())).slice(0,4).map(t=>`<li><button class="ck" data-a="tdone" data-id="${t.id}" aria-label="Done">✓</button><span class="grow">${h(t.title)}</span><span class="tag">${h(t.slot)}</span></li>`).join('')||'<li class="empty">All clear for today.</li>'}</ul></div>
 ${workChecklist(true)}
 <div class="card"><h3>Habits <a href="#today">Open</a></h3>${(()=>{const L=habits(),d=L.filter(x=>habitDone(x,today())).length;return`<div class="row between"><span class="big">${d}<span class="mut" style="font-size:.5em"> / ${L.length}</span></span><span class="mut small">kept today</span></div>${barH(pct(d,L.length))}<div class="chips" style="margin-top:6px">${L.map(x=>`<span class="tag ${habitDone(x,today())?'t':''}">${habitDone(x,today())?'✓ ':''}${h(x.name)}</span>`).join('')}</div>`})()}</div>
 <div class="card"><h3>Dhikr today <a href="#dhikr">Count</a></h3>${S.daily.dhikr.items.slice(0,4).map(i=>{const c=dlog()[i.id]||0;return`<div class="row between small"><b>${h(i.name)}</b><span class="mut">${c} / ${i.target}</span></div>${barH(pct(c,i.target))}`}).join('')}
  <div class="row between small" style="margin-top:6px"><b>Quran pages</b><span class="mut">${num(S.daily.quran[today()])} / ${num(st().quranTarget)}</span></div></div>
 <div class="card"><h3>This month <a href="#money">Money</a></h3>
  <div class="row between"><span class="mut small">Income</span><b>${money(ms.inc)}</b></div>${(()=>{const pt=planTotals();return pt.inc?barH(pct(ms.inc,pt.inc))+`<div class="mut small">${Math.round(pct(ms.inc,pt.inc))}% of planned ${money(pt.inc)}</div>`:''})()}
  <div class="row between" style="margin-top:8px"><span class="mut small">Spent</span><b>${money(ms.exp)}</b></div>${(()=>{const pt=planTotals();return pt.exp?barH(pct(ms.exp,pt.exp),ms.exp>pt.exp?'over':ms.exp>pt.exp*.85?'warn':''):''})()}
  <div class="row between" style="margin-top:8px"><span class="mut small">Sadaqah given</span><b style="color:var(--gold)">${money(ms.sad)}</b></div>${sadGoal?barH(pct(ms.sad,sadGoal),'warn')+`<div class="mut small">Goal ${money(sadGoal)} (${st().sadaqahPct}% of income)</div>`:''}</div>
 <div class="card"><h3>Goals <a href="#goals">All</a></h3>${goals.map(g=>`<div class="row between small"><b>${h(g.title)}</b><span class="tag">${h(g.horizon)}</span></div>${barH(goalPct(g))}`).join('')||'<p class="empty">Add your first goal.</p>'}</div>
 <div class="card"><h3>Watch again <a href="#videos">Videos</a></h3>${vd.slice(0,4).map(v=>`<div class="row" style="padding:4px 0"><span class="grow">${h(v.title)}</span><button class="btn sm ghost" data-a="vdone" data-id="${v.id}">Watched</button></div>`).join('')||'<p class="empty">Nothing due today.</p>'}</div>
 <div class="card"><h3>Reading <a href="#reading">Shelf</a></h3>${reading.map(b=>`<div class="row between small"><b>${h(b.title)}</b><span class="mut">${Math.round(bookPct(b))}%</span></div>${barH(bookPct(b))}`).join('')||'<p class="empty">No book in progress.</p>'}
  <div class="mut small" style="margin-top:6px">${S.books.items.filter(b=>b.status==='done'&&String(b.finished||'').startsWith(String(n.getFullYear()))).length} of ${num(st().readTarget)} books finished this year</div></div>
 <div class="card"><h3>Consistency</h3><div class="row between"><span>All five prayers</span><b>${prayStreak()} days</b></div><div class="row between"><span>Istighfar target</span><b>${dhikrStreak('istighfar')} days</b></div><p class="mut small" style="margin:8px 0 0">The deeds most beloved to Allah are the consistent ones, even if small.</p></div>
 </div>`)};

V.names=()=>frame(band('الأَسْمَاءُ الحُسْنَى','The 99 Names of Allah','Learn one each day. Today’s is highlighted.')+
 `<div class="grid">${C.names.map((n,i)=>`<div class="card ${i===dayNo()%C.names.length?'gold':''}" style="text-align:center"><div class="row" style="justify-content:center">${marker(i+1)}</div><p class="ar" lang="ar" style="font-size:30px;margin:0;color:var(--green)">${h(n[0])}</p><b>${h(n[1])}</b><div class="mut small">${h(n[2])}</div></div>`).join('')}</div>`);

V.today=()=>{const d=today(),tt=todays(),od=overdue(),up=S.tasks.items.filter(t=>t.repeat==='once'&&t.date>d).sort((a,b)=>a.date<b.date?-1:1);
 const row=(t,dd=d,extra='')=>`<li class="${isDone(t,dd)?'done':''}"><button class="ck ${isDone(t,dd)?'on':''}" data-a="tdone" data-id="${t.id}" aria-label="Done">✓</button><span class="grow"><span class="t">${h(t.title)}</span>${t.time?` <span class="mut small">${h(t.time)}</span>`:''}</span>${t.repeat!=='once'?`<span class="tag t">${h(t.repeat)}</span>`:''}${extra}<button class="x" data-a="tdel" data-id="${t.id}" aria-label="Delete">×</button></li>`;
 const slot=(s,ar)=>{const l=tt.filter(t=>t.slot===s).sort((a,b)=>(a.time||'99')<(b.time||'99')?-1:1);return`<div class="card"><h3><span>${s[0].toUpperCase()+s.slice(1)} <span class="ar" lang="ar" style="font-size:18px;color:var(--gold)">${ar}</span></span><span class="mut small">${l.filter(t=>isDone(t,d)).length}/${l.length}</span></h3><ul class="list">${l.map(t=>row(t)).join('')||'<li class="empty">Nothing here.</li>'}</ul></div>`};
 return frame(band('اليَوْم','Today',h(fdate(d))+' · routines and one-off tasks')+
 `<div class="card" style="margin-bottom:16px"><form class="f" data-f="task"><label class="w">Task<input name="title" required maxlength="160" placeholder="e.g. Send invoice to client"></label>
 <label>Part of day<select name="slot">${opt(['morning','afternoon','night'],hrSlot())}</select></label><label>Repeats<select name="repeat">${opt([['once','Just once'],['daily','Every day'],['weekdays','Weekdays (Mon–Fri)'],['weekly','Every week']],'once')}</select></label>
 <label>Date<input type="date" name="date" value="${d}"></label><label>Reminder time<input type="time" name="time"></label><button class="btn">Add task</button></form></div>`+
 (od.length?`<div class="card" style="margin-bottom:16px;border-color:var(--red)"><h3>Missed <button class="btn sm" data-a="moveall">Move all to today</button></h3><ul class="list">${od.map(t=>row(t,t.date,`<span class="tag r">${h(fdate(t.date))}</span><button class="btn sm ghost" data-a="tmove" data-id="${t.id}">Today</button>`)).join('')}</ul></div>`:'')+
 `<div class="grid">${slot('morning','الصباح')}${slot('afternoon','الظهيرة')}${slot('night','المساء')}</div>
 <div class="g2" style="margin-top:16px">${habitsCard()}${muhasabaCard()}</div>
 <div class="card" style="margin-top:16px"><h3>Upcoming</h3><ul class="list">${up.map(t=>row(t,t.date,`<span class="tag a">${h(fdate(t.date))}</span>`)).join('')||'<li class="empty">No upcoming tasks. Add one with a future date.</li>'}</ul></div>`)};
const hrSlot=()=>{const H=new Date().getHours();return H<12?'morning':H<17?'afternoon':'night'};

V.prayer=()=>{const np=nextPrayer(),t=np.t,days=[...Array(7)].map((_,i)=>addDays(today(),-i)),wk=days.reduce((a,d)=>a+pcount(d),0);
 return frame(band('الصَّلَاة','Prayer',`${h(st().city.name)} · calculated times, may differ 1–3 min from the official timetable`)+
 `<div class="arc"><div class="row between"><div><div class="mut small">Next</div><div class="big">${np.l} · ${hm(np.at)}</div></div><div class="big" style="color:var(--gold)">${dur(np.left)}</div></div>${arcSVG()}${prayRow()}<p class="mut small" style="margin:10px 0 0">Tap a prayer to mark it as prayed. Sunrise ${hm(t.sunrise)}.</p></div>
 <div class="g2"><div class="card"><h3>Last 7 days</h3><div class="scroll"><table class="wk"><thead><tr><th></th>${PRAY.map(([,l])=>`<th style="text-align:center">${l.slice(0,3)}</th>`).join('')}</tr></thead><tbody>
 ${days.map(d=>`<tr><td>${h(fdate(d))}</td>${PRAY.map(([k,l])=>`<td><button data-a="pray" data-k="${k}" data-d="${d}" class="${prayed(d)[k]?'on':''}" aria-label="${l} ${d}"></button></td>`).join('')}</tr>`).join('')}</tbody></table></div></div>
 <div class="card"><h3>Your record</h3><div class="big">${wk}<span class="mut" style="font-size:.45em"> / 35 this week</span></div>${barH(pct(wk,35))}<p>Days with all five: <b>${prayStreak()}</b> in a row</p>${verse('Reminder',C.ayat[1])}</div></div><div class="g2" style="margin-top:16px">${sunnahCard()}${qadaCard()}</div>`)};

V.dhikr=()=>{const items=S.daily.dhikr.items,it=items.find(i=>i.id===ui.dk)||items[0],w=ui.ak||adhNow();
 let counter='';
 if(it){ui.dk=it.id;const c=dlog()[it.id]||0,p=pct(c,it.target),R=46,Cc=2*Math.PI*R,days=[...Array(14)].map((_,i)=>addDays(today(),i-13)),mx=Math.max(it.target,...days.map(d=>dlog(d)[it.id]||0));
  counter=`<div class="chips" style="margin-bottom:8px">${items.map(i=>`<button class="chip ${i.id===it.id?'on':''}" data-a="dsel" data-id="${i.id}">${h(i.name)} · ${dlog()[i.id]||0}</button>`).join('')}</div>
  <div class="g2"><div class="card" style="text-align:center">${it.ar?`<p class="ar" lang="ar" style="font-size:30px;margin:0;color:var(--green)">${h(it.ar)}</p>`:''}<h3 style="justify-content:center">${h(it.name)}</h3>
  <div class="counter"><svg viewBox="0 0 100 100" style="transform:rotate(-90deg)"><circle cx="50" cy="50" r="${R}" fill="none" stroke="var(--line)" stroke-width="4"/><circle cx="50" cy="50" r="${R}" fill="none" stroke="${c>=it.target?'var(--gold)':'var(--green2)'}" stroke-width="4" stroke-linecap="round" stroke-dasharray="${(Cc*p/100).toFixed(1)} ${Cc.toFixed(1)}"/></svg>
  <button data-a="dinc" data-id="${it.id}" aria-label="Count one"><span class="n">${c}</span><span class="small" style="opacity:.75">of ${it.target}${c>=it.target?' · done':''}</span></button></div>
  <div class="row" style="justify-content:center"><button class="btn sm ghost" data-a="ddec" data-id="${it.id}">−1</button><button class="btn sm ghost" data-a="dadd" data-id="${it.id}" data-n="10">+10</button><button class="btn sm ghost" data-a="dadd" data-id="${it.id}" data-n="33">+33</button><button class="btn sm ghost" data-a="dreset" data-id="${it.id}">Reset today</button>${items.length>1?`<button class="btn sm ghost" data-a="ddel" data-id="${it.id}">Remove</button>`:''}</div>
  <p class="mut small">Streak: ${dhikrStreak(it.id)} days reaching ${it.target}</p></div>
  <div class="card"><h3>Last 14 days</h3><div class="hist">${days.map(d=>{const v=dlog(d)[it.id]||0;return`<i class="${v?'':'z'}" style="height:${Math.max(3,pct(v,mx))}%" title="${d}: ${v}"></i>`}).join('')}</div><div class="row between mut small"><span>${h(fdate(days[0]))}</span><span>Today</span></div>
  <h3 style="margin-top:18px">Quran today</h3><div class="row"><button class="btn sm ghost" data-a="qadd" data-n="-1">−1</button><span class="big">${num(S.daily.quran[today()])}</span><button class="btn sm" data-a="qadd" data-n="1">+1 page</button><span class="mut small">target ${num(st().quranTarget)} pages a day</span></div>
  ${verse('Reminder',C.ayat.find(a=>a.ref.startsWith('Ar-Raʿd'))||null)}</div></div>`}
 const L=adhList(w),log=adhLog(w);
 return frame(band('الأَذْكَار','Adhkar & Dhikr','Morning and evening adhkar, your daily counters and Quran pages')+
 `<div class="card gold" style="margin-bottom:18px"><h3><span>${w==='m'?'Morning':'Evening'} adhkar <span class="ar" lang="ar" style="font-size:20px;color:var(--gold)">${w==='m'?'أذكار الصباح':'أذكار المساء'}</span></span><span class="mut small">${Math.round(adhProg(w))}%</span></h3>
 <div class="chips" style="margin-bottom:6px"><button class="chip ${w==='m'?'on':''}" data-a="adh" data-v="m">Morning</button><button class="chip ${w==='e'?'on':''}" data-a="adh" data-v="e">Evening</button></div>${barH(adhProg(w))}
 ${L.map((a,i)=>{const c=log[a.id]||0,full=c>=a.n;return`<div class="dk ${full?'full':''}"><p class="ar" lang="ar" style="margin:0">${h(a.ar)}</p><div class="mut small">${h(a.en)} <span style="color:var(--gold);font-weight:700">· ${h(a.ref)}</span></div>
  <div class="tap">${marker(i+1)}<button class="btn sm ${full?'gold':''}" data-a="adhinc" data-w="${w}" data-id="${a.id}">${full?'Done ✓':'Tap'} · ${c}/${a.n}</button>${c?`<button class="x" data-a="adhdec" data-w="${w}" data-id="${a.id}" aria-label="Undo one">↺</button>`:''}</div></div>`}).join('')}
 <p class="mut small" style="margin:10px 0 0">Arabic text with short meanings in plain words. Check against your own mushaf or book of adhkar.</p></div>`+
 counter+`<div class="card" style="margin-top:16px"><h3>Add a dhikr counter</h3><form class="f" data-f="dhikr"><label>Name<input name="name" required maxlength="60" placeholder="e.g. La ilaha illallah"></label><label>Arabic (optional)<input name="ar" dir="rtl" maxlength="120"></label><label>Daily target<input name="target" type="number" min="1" value="100"></label><button class="btn">Add</button></form></div>`)};

V.goals=()=>{const hz=['daily','weekly','monthly','yearly','life'],list=S.goals.items.filter(g=>ui.gh==='all'||g.horizon===ui.gh);
 return frame(band('الأَهْدَاف','Goals & aims','Break big aims into steps. Progress fills as you tick them off.')+visionCard()+
 `<div class="card" style="margin-bottom:16px"><form class="f" data-f="goal"><label class="w">Goal<input name="title" required maxlength="140" placeholder="e.g. Reach ${money(3000)} monthly income"></label>
 <label>Timeframe<select name="horizon">${opt(hz,'monthly')}</select></label><label>Area<select name="area">${opt(['Deen','Work','Money','Health','Learning','Family','Personal'],'Work')}</select></label><label>Target date<input type="date" name="due"></label>
 <label class="w">Why it matters (my niyyah)<input name="why" maxlength="240"></label><label class="w">Plan · what I need to learn<textarea name="plan" maxlength="2000"></textarea></label><button class="btn">Add goal</button></form></div>
 <div class="chips" style="margin-bottom:14px">${['all',...hz].map(x=>`<button class="chip ${ui.gh===x?'on':''}" data-a="gh" data-v="${x}">${x[0].toUpperCase()+x.slice(1)}</button>`).join('')}</div>
 <div class="g2">${list.map(g=>{const p=goalPct(g);return`<div class="card"><h3><span>${h(g.title)}</span><button class="x" data-a="gdel" data-id="${g.id}" aria-label="Delete">×</button></h3>
 <div class="row small"><span class="tag t">${h(g.horizon)}</span><span class="tag">${h(g.area)}</span>${g.due?`<span class="tag ${g.due<today()&&p<100?'r':'a'}">by ${h(fdate(g.due))}</span>`:''}<span class="grow"></span><b>${Math.round(p)}%</b></div>${barH(p)}
 ${g.why?`<p class="small"><b>Niyyah:</b> ${h(g.why)}</p>`:''}${g.plan?`<p class="small note"><b>Plan:</b> ${h(g.plan)}</p>`:''}
 <ul class="list">${(g.steps||[]).map(s=>`<li class="${s.done?'done':''}"><button class="ck ${s.done?'on':''}" data-a="step" data-g="${g.id}" data-id="${s.id}" aria-label="Done">✓</button><span class="grow t">${h(s.t)}</span><button class="x" data-a="sdelstep" data-g="${g.id}" data-id="${s.id}" aria-label="Delete">×</button></li>`).join('')}</ul>
 <form class="row" data-f="step" data-g="${g.id}" style="margin-top:8px"><input name="t" required maxlength="140" placeholder="Add a step" class="grow"><button class="btn sm">Add</button></form>
 ${!(g.steps||[]).length?`<button class="btn sm ghost" style="margin-top:8px" data-a="gdone" data-id="${g.id}">${g.done?'Mark not done':'Mark done'}</button>`:''}</div>`}).join('')||'<p class="empty">No goals here yet.</p>'}</div>`)};

V.reading=()=>{const b=S.books.items,yr=String(new Date().getFullYear()),fin=b.filter(x=>x.status==='done'&&String(x.finished||'').startsWith(yr)).length;
 return frame(band('القِرَاءَة','Reading',`${fin} of ${num(st().readTarget)} books finished in ${yr}`)+barH(pct(fin,num(st().readTarget)))+
 `<div class="card" style="margin:16px 0"><form class="f" data-f="book"><label class="w">Title<input name="title" required maxlength="140"></label><label>Author<input name="author" maxlength="80"></label><label>Total pages<input name="pages" type="number" min="1"></label><label>Status<select name="status">${opt([['reading','Reading now'],['want','Want to read'],['done','Finished']],'reading')}</select></label><button class="btn">Add book</button></form>
 <div class="row" style="margin-top:12px"><span class="btn gold filebtn">Open a book file (EPUB, PDF, TXT)<input type="file" accept=".epub,.pdf,.txt,application/epub+zip,application/pdf,text/plain" data-c="bknew" aria-label="Open a book file"></span></div><p class="mut small" style="margin:8px 0 0">Book files stay on this device. Your page, progress and saved passages sync to your other devices.</p></div>
 <div class="g2">${['reading','want','done'].flatMap(s=>b.filter(x=>x.status===s)).map(x=>{const p=bookPct(x),hf=Reader.have.has(x.id);return`<div class="card"><h3><span>${h(x.title)}${x.author?`<div class="mut small" style="font-family:Manrope">${h(x.author)}</div>`:''}</span><button class="x" data-a="bdel" data-id="${x.id}" aria-label="Delete">×</button></h3>
 <div class="row"><select data-c="bstatus" data-id="${x.id}" style="width:auto">${opt([['reading','Reading now'],['want','Want to read'],['done','Finished']],x.status)}</select><span class="grow"></span><b>${Math.round(p)}%</b></div>${barH(p)}
 <div class="row" style="margin:6px 0 10px">${hf?`<button class="btn" data-a="ropen" data-id="${x.id}">Read${x.kind?' '+h(x.kind.toUpperCase()):''}</button><button class="btn sm ghost" data-a="rdrop" data-id="${x.id}">Remove file from this device</button>`:`<span class="btn ghost sm filebtn">${x.file?'Attach '+h(x.file)+' on this device':'Attach book file'}<input type="file" accept=".epub,.pdf,.txt,application/epub+zip,application/pdf,text/plain" data-c="bkfile" data-id="${x.id}" aria-label="Attach book file"></span>`}</div><form class="row" data-f="bpage" data-id="${x.id}"><label class="grow">Current page<input name="v" type="number" min="0" value="${num(x.current)}"></label><button class="btn sm" style="align-self:end">Update</button></form>
 <h3 style="margin-top:14px;font-size:18px">Notes & passages</h3><ul class="list">${(x.notes||[]).map(n=>`<li><span class="grow note small">${n.page?`<b>p. ${h(n.page)}</b> `:''}${n.cfi?'<span class="tag a">highlight</span> ':''}${h(n.text)}</span><button class="x" data-a="bndel" data-b="${x.id}" data-id="${n.id}" aria-label="Delete">×</button></li>`).join('')||'<li class="empty small">No notes yet.</li>'}</ul>
 <form class="f" data-f="bnote" data-id="${x.id}" style="margin-top:8px"><label class="w">Passage or thought<textarea name="text" required maxlength="4000" style="min-height:64px"></textarea></label><label>Page<input name="page" type="number" min="0"></label><button class="btn sm">Save note</button></form></div>`}).join('')||'<p class="empty">Your shelf is empty.</p>'}</div>`)};

V.videos=()=>{const due=videosDue(),later=S.videos.items.filter(v=>v.next>today()).sort((a,b)=>a.next<b.next?-1:1);
 const vrow=(v,isDue)=>{const u=httpsOnly(v.url);return`<li><span class="grow">${u?`<a href="${h(u)}" target="_blank" rel="noopener" style="color:var(--ink);font-weight:700">${h(v.title)}</a>`:`<b>${h(v.title)}</b>`}${v.note?`<div class="mut small">${h(v.note)}</div>`:''}<div class="mut small">Watched ${num(v.reviews)}× · ${isDue?(v.next<today()?'overdue':'due today'):'next '+h(fdate(v.next))}</div></span>${isDue?`<button class="btn sm" data-a="vdone" data-id="${v.id}">Watched</button><button class="btn sm ghost" data-a="vskip" data-id="${v.id}">Tomorrow</button>`:''}<button class="x" data-a="vdel" data-id="${v.id}" aria-label="Delete">×</button></li>`};
 return frame(band('المُرَاجَعَة','Videos to repeat','Each time you watch, the next reminder moves further out: 1, 2, 4, 7, 15, 30, 60 days.')+
 `<div class="card" style="margin-bottom:16px"><form class="f" data-f="video"><label class="w">Title<input name="title" required maxlength="140"></label><label class="w">Link (YouTube, Instagram…)<input name="url" type="url" placeholder="https://"></label><label class="w">Why I keep it<input name="note" maxlength="200"></label><button class="btn">Add video</button></form></div>
 <div class="g2"><div class="card"><h3>Due now <span class="tag a">${due.length}</span></h3><ul class="list">${due.map(v=>vrow(v,true)).join('')||'<li class="empty">Nothing due. Come back tomorrow.</li>'}</ul></div>
 <div class="card"><h3>Coming up</h3><ul class="list">${later.map(v=>vrow(v,false)).join('')||'<li class="empty">Videos you have watched wait here.</li>'}</ul></div></div>`)};

function notesList(){const q=ui.q.trim().toLowerCase(),tag=ui.tag;
 return S.notes.items.filter(n=>(ui.ns==='all'||n.kind===ui.ns)&&(!tag||(n.tags||[]).includes(tag))&&(!q||(n.title+' '+n.body+' '+(n.tags||[]).join(' ')).toLowerCase().includes(q)))
 .sort((a,b)=>(b.pin?1:0)-(a.pin?1:0)||(a.date<b.date?1:-1))
 .map(n=>`<div class="card"><h3><span>${n.pin?'<span class="tag a">Pinned</span> ':''}${h(n.title||'Untitled')}</span><span class="row" style="gap:0"><button class="x" data-a="npin" data-id="${n.id}" aria-label="Pin" title="Pin">★</button><button class="x" data-a="ndel" data-id="${n.id}" aria-label="Delete">×</button></span></h3>
 <div class="mut small">${h(fdate(n.date))} · ${n.kind==='journal'?'Journal':'Note'}${n.voice?' · 🎙 '+num(n.len)+'s':''}</div>${n.voice?`<button class="btn sm" data-a="vnplay" data-id="${n.id}">▶ Play</button><audio data-vn="${n.id}" controls hidden style="width:100%;margin-top:6px"></audio>`:''}<p class="note">${h(n.body)}</p><div class="chips">${(n.tags||[]).map(t=>`<button class="tag" style="border:0;cursor:pointer" data-a="ntag" data-v="${h(t)}">#${h(t)}</button>`).join('')}</div></div>`).join('')||'<p class="empty">No notes match.</p>'}
V.notes=()=>{const tags=[...new Set(S.notes.items.flatMap(n=>n.tags||[]))].sort();
 return frame(band('المُذَكِّرَات','Notes & journal','Your private notebook. Everything is searchable and tagged.')+
 `<div class="card" style="margin-bottom:16px"><form class="f" data-f="note"><label class="w">Title<input name="title" maxlength="140"></label><label class="w">Write<textarea name="body" required maxlength="20000"></textarea></label><div class="w row" style="gap:8px"><button type="button" class="btn sm ghost" id="dictbtn" data-a="dictate">🗣 Dictate</button>${VN.rec?'<button type="button" class="btn sm gold" data-a="vnstop">■ Stop & save voice note</button>':'<button type="button" class="btn sm ghost" data-a="vnrec">🎙 Record voice note</button>'}<select data-c="dictlang" style="width:auto;min-height:36px;padding:4px 8px" aria-label="Dictation language">${opt([['en-US','English'],['ru-RU','Русский'],['tg-TJ','Тоҷикӣ'],['ar-SA','العربية']],st().dictLang||'en-US')}</select></div><label>Tags (comma separated)<input name="tags" placeholder="ideas, work"></label><label>Type<select name="kind">${opt([['note','Note'],['journal','Journal entry']],'note')}</select></label><button class="btn">Save</button></form></div>
 <div class="row" style="margin-bottom:12px"><input id="q" class="grow" type="search" placeholder="Search notes" value="${h(ui.q)}" style="max-width:420px"><div class="chips">${[['all','All'],['note','Notes'],['journal','Journal']].map(([v,l])=>`<button class="chip ${ui.ns===v?'on':''}" data-a="ns" data-v="${v}">${l}</button>`).join('')}</div></div>
 ${tags.length?`<div class="chips" style="margin-bottom:14px">${tags.map(t=>`<button class="chip ${ui.tag===t?'on':''}" data-a="ntag" data-v="${h(t)}">#${h(t)}</button>`).join('')}</div>`:''}
 <div class="g2" id="nl">${notesList()}</div>`)};

V.setup=()=>{const s=st(),c=s.city,sc=Sync.cfg||{},ago=t=>t?new Date(t).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}):'never';
 const syncCard=!sc.refresh?`<p class="small" style="margin-top:0">Sign in once on each device (and once inside the installed app). After that Nur stays signed in and syncs by itself.</p><form class="f" data-f="sbin"><label>Email<input name="email" type="email" required value="${h(sc.email||'')}" autocomplete="username"></label><label>Password<input name="pw" type="password" required minlength="8" autocomplete="current-password"></label><label class="w">Encryption passphrase<input name="pass" type="password" minlength="10" autocomplete="current-password" placeholder="The passphrase you wrote down"></label><details class="w"><summary class="small mut">Server details (already filled in)</summary><label class="w">Supabase project URL<input name="url" type="url" required value="${h(sc.url||SB_DEFAULT.url)}"></label><label class="w">Anon public key<input name="anon" required value="${h(sc.anon||SB_DEFAULT.anon)}" autocomplete="off"></label></details><input type="hidden" name="mode" value="in"><button class="btn" data-a="mode" data-v="in">Sign in & sync</button><button class="btn ghost" data-a="mode" data-v="up">Create account</button></form>
  <details style="margin-top:12px"><summary><b>How to set up Supabase (5 minutes, free)</b></summary><ol class="steps small"><li>Go to <b>supabase.com</b>, sign up for free and click <b>New project</b>. Pick a strong database password and the region closest to you.</li><li>In the project open <b>SQL Editor</b>, paste the code below and press <b>Run</b>.</li><li>Open <b>Project Settings → API</b> (or <b>Data API</b>). Copy the <b>Project URL</b> and the <b>anon public</b> key into the fields above.</li><li>Choose an email and password, press <b>Create account</b>, confirm the email Supabase sends, then press <b>Sign in</b>.</li><li>Set your passphrase. Use the same URL, key, email, password and passphrase on your other devices.</li></ol><pre id="sql">${h(SQL)}</pre><button class="btn sm ghost" data-a="copysql">Copy SQL</button></details>`
 :!Sync.key?`<p class="small">Signed in as <b>${h(sc.email)}</b>. Now enter your <b>encryption passphrase</b>. Your data is locked with it before it leaves this device. On your first device you are creating it, so write it down somewhere safe: <b>if it is lost, synced data cannot be recovered</b> (your device copy and backup files still work).</p><form class="f" data-f="sbpass"><label class="w">Passphrase (at least 10 characters)<input name="p" type="password" required minlength="10" autocomplete="new-password"></label><button class="btn">Unlock sync</button></form><button class="btn sm ghost" style="margin-top:10px" data-a="sbout">Sign out</button>`
 :`<p class="small">Signed in as <b>${h(sc.email)}</b>. Encrypted on this device before upload. Last sync: <b>${h(ago(Sync.last))}</b>.</p><div class="row"><button class="btn" data-a="sbnow">Sync now</button><button class="btn ghost" data-a="sbout">Sign out on this device</button></div>`;
 return frame(band('الإِعْدَادَات','Settings','You, security, sync, backups, location, currencies and targets')+
 `<div class="card gold" style="margin-bottom:16px"><h3>Design</h3><div class="designs">${[['serene','Serene Blue','Calm sky-to-sea blue','linear-gradient(120deg,#163f73,#1f6fa8 55%,#2aa3a0)'],['dawn','Fajr Dawn','Dawn blue with rose and gold','linear-gradient(120deg,#2c3a78,#5868b0 45%,#d98a9c 80%,#f0c27b)'],['sky','Bright Sky','Bright blue and clean white','linear-gradient(120deg,#1e6bff,#3ba7ff 55%,#8fd8ff)'],['night','Night Sky','Deep navy with gentle gold','linear-gradient(130deg,#0b1a3d,#1b2b5e 60%,#2a2350)'],['garden','Emerald Garden','Garden greens with light and gold','radial-gradient(circle at 85% 20%,#f3d27a88,transparent 40%),linear-gradient(125deg,#0b3d2c,#0f6b4a 55%,#1f8f6a)'],['dunes','Desert Dunes','Sunset over the dunes','radial-gradient(ellipse 120% 55% at 25% 125%,#f2b45a 0,transparent 60%),linear-gradient(170deg,#2d1b4e,#7a3a5e 45%,#d9784a 85%,#f2b45a)'],['andalus','Andalus Tiles','Teal and terracotta, tile pattern','repeating-conic-gradient(from 45deg,#ffffff22 0 25%,transparent 0 50%) 0 0/18px 18px,linear-gradient(120deg,#0c4d57,#138896 60%,#cf7048)'],['aurora','Aurora','Northern lights on a night sky','linear-gradient(120deg,#0b1a3a,#0e5c5a,#3a1f6e,#0b6e5a)'],['kiswah','Kiswah','Black and gold, calm and noble','linear-gradient(transparent 66%,#b8922f 66% 74%,transparent 74%),linear-gradient(180deg,#141414,#1f1b13)'],['mushaf','Mushaf','Cream paper, green and gold','linear-gradient(120deg,#0f4a37,#1d6b52 60%,#c9a443)']].map(([k,l,d,g])=>`<button data-a="look" data-k="style" data-v="${k}" class="${(s.style==='blue'?'serene':s.style||'mushaf')===k?'on':''}" aria-pressed="${(s.style||'mushaf')===k}"><div class="sw" style="background:${g}"></div><b>${l}</b><span>${d}</span></button>`).join('')}</div>
 ${!['night','aurora','kiswah'].includes(s.style)?`<div class="row" style="margin-top:12px"><span class="small mut" style="font-weight:700">Day or night</span><div class="seg" style="background:var(--paper);border:1px solid var(--line)">${[['auto','Auto'],['light','Day'],['dark','Night']].map(([v,l])=>`<button style="color:var(--ink)" data-a="look" data-k="theme" data-v="${v}" class="${(s.theme||'auto')===v?'on':''}">${l}</button>`).join('')}</div></div>`:''}</div>
 <div class="g2">
 <div class="card gold"><h3>Sync between devices</h3>${syncCard}</div>
 <div class="card gold"><h3>Backup files</h3><p class="small">A backup file is your safety net, even if you lose the online database. Last backup on this device: <b>${h(ago(Backup.lastAt))}</b>.</p>
  <div class="row"><button class="btn" data-a="bk">Download backup</button>${Sync.key?'<button class="btn ghost" data-a="bkenc">Download locked backup</button>':''}</div>
  ${Backup.supported()?`<p class="small" style="margin-top:14px"><b>Automatic backup file</b> (laptop): Nur keeps one file on your computer up to date after every change.${Backup.handle?` Last written: <b>${h(ago(Backup.autoAt))}</b>.`:''}</p><div class="row">${!Backup.handle?'<button class="btn ghost" data-a="bkpick">Choose backup file</button>':Backup.perm!=='granted'?'<button class="btn gold" data-a="bkallow">Allow auto-backup</button><button class="btn ghost sm" data-a="bkpick">Change file</button>':'<span class="tag t">On</span><button class="btn ghost sm" data-a="bkpick">Change file</button>'}</div>`:'<p class="small mut" style="margin-top:12px">Automatic backup files work in Chrome or Edge on a laptop. On the phone, use Download backup and save it to Files or Google Drive.</p>'}
  <form class="f" data-f="restore" style="margin-top:14px"><label class="w">Restore from a backup file<input type="file" name="file" accept=".json,application/json" required></label><button class="btn ghost">Restore</button></form></div>
 <div class="card"><h3>You</h3><form class="f" data-f="prof"><label class="w">Your name<input name="name" value="${h(s.name)}" maxlength="60"></label><label>Sadaqah goal (% of income)<input name="sadaqahPct" type="number" min="0" step="0.5" value="${num(s.sadaqahPct)}"></label><label>Books per year<input name="readTarget" type="number" min="0" value="${num(s.readTarget)}"></label><label>Quran pages per day<input name="quranTarget" type="number" min="0" value="${num(s.quranTarget)}"></label><label>Celebrations<select name="celebrate">${opt([['on','On — confetti when I finish'],['off','Off']],s.celebrate===false?'off':'on')}</select></label><label>Reminders before sections<select name="gate">${opt([['always','Every time I open a section'],['daily','Once a day'],['off','Off']],s.gate||'always')}</select></label><button class="btn">Save</button></form></div>
 <div class="card"><h3>PIN lock</h3><p class="small mut">${s.pin?'A PIN is set. Nur asks for it each time it opens.':'Add a 4–8 digit PIN so Nur asks for it every time it opens.'}</p><form class="f" data-f="pin"><label>New PIN<input name="p1" inputmode="numeric" pattern="[0-9]{4,8}" type="password" autocomplete="new-password" required></label><label>Repeat PIN<input name="p2" inputmode="numeric" pattern="[0-9]{4,8}" type="password" autocomplete="new-password" required></label><button class="btn">${s.pin?'Change PIN':'Set PIN'}</button></form>${s.pin?'<button class="btn ghost sm" style="margin-top:10px" data-a="pinoff">Remove PIN</button>':''}
  <h3 style="margin-top:18px">Reminders</h3><p class="small mut">Prayer times, morning and evening adhkar, task times and an istighfar nudge at 8 PM. They work while Nur is open or running in the background; fully closed-app reminders come with the Android/iOS version.</p>${Notify.on?'<span class="tag t">On</span> <button class="btn sm ghost" data-a="noff">Turn off</button>':'<button class="btn sm" data-a="non">Turn on reminders</button>'}
  ${installEvt&&!standalone()?'<h3 style="margin-top:18px">Install</h3><button class="btn gold" data-a="install">Install Nur on this device</button>':!standalone()?'<p class="small mut" style="margin-top:14px"><b>Install:</b> on iPhone, tap Share → Add to Home Screen. On Android or a laptop, use the browser menu → Install app.</p>':''}</div>
 <div class="card"><h3>Prayer location</h3><form class="f" data-f="city"><label class="w">City name<input name="name" value="${h(c.name)}"></label><label>Latitude<input name="lat" type="number" step="0.0001" value="${num(c.lat)}"></label><label>Longitude<input name="lng" type="number" step="0.0001" value="${num(c.lng)}"></label><label>UTC offset (hours)<input name="tz" type="number" step="0.5" value="${num(c.tz)}"></label><label>Fajr angle<input name="fajr" type="number" step="0.1" value="${num(c.fajr)}"></label><label>Isha angle<input name="isha" type="number" step="0.1" value="${num(c.isha)}"></label><button class="btn">Save</button></form><p class="small mut">Dubai uses 18.2° for both. Asr follows the standard (Shafiʿi) method.</p></div>
 <div class="card"><h3>Currencies</h3><form class="f" data-f="cur"><label>Show totals in<select name="base">${opt(CURS,s.base)}</select></label>${CURS.map(k=>`<label>1 USD in ${k}<input name="r_${k}" type="number" step="0.0001" min="0" value="${num(s.rates[k])}" ${k==='USD'?'readonly':''}></label>`).join('')}<button class="btn">Save</button></form><p class="small mut">Update the TJS rate from time to time. AED is pegged at 3.6725.</p></div>
 </div>`)};


/* ---------------- e-book reader (EPUB, PDF, TXT; files stay on this device) ---------------- */
const loadScript=src=>new Promise((res,rej)=>{if(document.querySelector('script[data-src="'+src+'"]'))return res();const s=document.createElement('script');s.src=src;s.dataset.src=src;s.onload=res;s.onerror=()=>rej(new Error('Could not load the reader. Open Nur once with internet.'));document.head.append(s)});
const bookPct=b=>b.pct!=null&&!(b.pages&&b.kind==='pdf')?num(b.pct):pct(num(b.current),num(b.pages));
const kindOf=f=>{const n=(f.name||'').toLowerCase();if(n.endsWith('.epub')||f.type==='application/epub+zip')return'epub';if(n.endsWith('.pdf')||f.type==='application/pdf')return'pdf';if(n.endsWith('.txt')||f.type.startsWith('text/'))return'txt';return''};
const Reader={have:new Set(),size:100,b:null,
 async load(){this.have=new Set(await idb.get('bookfiles')||[]);this.size=num(await idb.get('readerSize'))||100},
 async attach(id,file){const kind=kindOf(file);if(!kind)return toast('Please choose an EPUB, PDF or TXT file');
  toast('Saving the book on this device…');const buf=await file.arrayBuffer();await idb.set('bf:'+id,{name:file.name,kind,buf});this.have.add(id);await idb.set('bookfiles',[...this.have]);
  const b=S.books.items.find(x=>x.id===id);if(b){b.kind=kind;b.file=file.name;save('books')}return kind},
 async addFromFile(file){const kind=kindOf(file);if(!kind)return toast('Please choose an EPUB, PDF or TXT file');
  const id=uid();S.books.items.unshift({id,title:file.name.replace(/\.(epub|pdf|txt)$/i,'').replace(/[_-]+/g,' '),author:'',pages:0,current:0,status:'reading',notes:[],finished:'',autoTitle:true});
  await this.attach(id,file);this.open(id)},
 async drop(id){await idb.del('bf:'+id);this.have.delete(id);await idb.set('bookfiles',[...this.have])},
 colors(){const cs=getComputedStyle(document.documentElement);return{bg:cs.getPropertyValue('--paper2').trim()||'#faf3e0',ink:cs.getPropertyValue('--ink').trim()||'#2a2014'}},
 async open(id){const b=S.books.items.find(x=>x.id===id);if(!b)return;const f=await idb.get('bf:'+id);if(!f)return toast('Attach the book file on this device first');
  this.close();this.b=b;this.kind=f.kind;this.sel=null;
  const el=document.createElement('div');el.className='reader';el.setAttribute('role','dialog');el.setAttribute('aria-label','Reading '+b.title);
  el.innerHTML='<div class="rbar"><button data-a="rclose" aria-label="Close reader">‹ Back</button><span class="rt"></span><button data-a="rsize" data-n="-10" aria-label="Smaller text">A−</button><button data-a="rsize" data-n="10" aria-label="Larger text">A+</button></div><div class="rbody" id="rbody"></div><div class="rnav"><button data-a="rprev" aria-label="Previous page">‹</button><span class="rp"></span><button class="rsave" data-a="rsave" hidden>Save passage</button><button data-a="rnext" aria-label="Next page">›</button></div>';
  el.querySelector('.rt').textContent=b.title;document.body.append(el);document.body.style.overflow='hidden';this.el=el;this.body=el.querySelector('#rbody');
  this.body.classList.add(f.kind);
  try{if(f.kind==='epub')await this.epub(f.buf);else if(f.kind==='pdf')await this.pdfOpen(f.buf);else this.txt(f.buf)}catch(e){toast(e.message||'Could not open this book');console.error(e)}
  this.swipe(this.body)},
 close(){if(!this.el)return;try{this.rendition&&this.rendition.destroy();this.book&&this.book.destroy()}catch(e){}this.rendition=this.book=this.pdf=null;this.el.remove();this.el=null;document.body.style.overflow='';if(this.b){save('books')}this.b=null},
 prog(t){const p=this.el&&this.el.querySelector('.rp');if(p)p.textContent=t},
 persist(){clearTimeout(this.pt);this.pt=setTimeout(()=>{U.books=Date.now();cache();clearTimeout(syncT);syncT=setTimeout(()=>Sync.run(),3000)},600)},
 showSave(){const b=this.el&&this.el.querySelector('.rsave');if(b)b.hidden=!this.sel},
 savePassage(){if(!this.sel||!this.b)return;const b=this.b;b.notes=b.notes||[];b.notes.push({id:uid(),text:this.sel.text.slice(0,4000),page:this.sel.page||'',cfi:this.sel.cfi||'',date:today()});
  if(this.sel.cfi&&this.rendition)try{this.rendition.annotations.highlight(this.sel.cfi,{},()=>{},'nur-hl',{fill:'#c9a443','fill-opacity':'0.35'})}catch(e){}
  this.sel=null;this.showSave();try{(this.rendition?this.rendition.getContents()[0]?.window:window).getSelection().removeAllRanges()}catch(e){}U.books=Date.now();cache();toast('Passage saved to this book’s notes')},
 move(d){if(this.kind==='epub'&&this.rendition)return d>0?this.rendition.next():this.rendition.prev();
  if(this.kind==='pdf'&&this.pdf){const n=Math.min(this.pdf.numPages,Math.max(1,this.page+d));if(n!==this.page){this.page=n;this.pdfRender()}return}
  if(this.kind==='txt')this.body.scrollBy({top:d*(this.body.clientHeight-60),behavior:'smooth'})},
 async resize(d){this.size=Math.min(200,Math.max(60,this.size+d));await idb.set('readerSize',this.size);
  if(this.rendition)this.rendition.themes.fontSize(this.size+'%');else if(this.kind==='pdf')this.pdfRender();else this.body.style.setProperty('--rs',this.size/100)},
 swipe(el){let x0=null;el.addEventListener('touchstart',e=>{x0=e.changedTouches[0].clientX},{passive:true});el.addEventListener('touchend',e=>{if(x0==null)return;const dx=e.changedTouches[0].clientX-x0;x0=null;if(Math.abs(dx)>60&&!String(getSelection())) this.move(dx<0?1:-1)},{passive:true})},
 async epub(buf){await loadScript('jszip.min.js');await loadScript('epub.min.js');const b=this.b,book=ePub(buf);this.book=book;
  const r=book.renderTo(this.body,{width:'100%',height:'100%',flow:'paginated',spread:'none',allowScriptedContent:false});this.rendition=r;
  const c=this.colors();r.themes.default({body:{background:c.bg+' !important',color:c.ink+' !important','line-height':'1.6 !important'},'a':{color:'inherit !important'}});r.themes.fontSize(this.size+'%');
  r.on('relocated',loc=>{if(!this.b)return;b.loc=loc.start.cfi;if(book.locations.length()){b.pct=Math.round(book.locations.percentageFromCfi(loc.start.cfi)*100);this.prog(b.pct+'%')}else this.prog('');this.persist()});
  r.on('selected',(cfi,contents)=>{const t=String(contents.window.getSelection()).trim();this.sel=t?{text:t,cfi}:null;this.showSave()});
  let x0=null;r.on('touchstart',e=>{x0=e.changedTouches[0].screenX});r.on('touchend',e=>{if(x0==null)return;const dx=e.changedTouches[0].screenX-x0;x0=null;if(Math.abs(dx)>60)this.move(dx<0?1:-1)});
  r.on('keyup',e=>{if(e.key==='ArrowRight')this.move(1);if(e.key==='ArrowLeft')this.move(-1)});
  await r.display(b.loc||undefined);
  for(const n of b.notes||[])if(n.cfi)try{r.annotations.highlight(n.cfi,{},()=>{},'nur-hl',{fill:'#c9a443','fill-opacity':'0.35'})}catch(e){}
  book.loaded.metadata.then(m=>{if(b.autoTitle&&m&&m.title){b.title=m.title;b.author=m.creator||'';delete b.autoTitle;const t=this.el&&this.el.querySelector('.rt');if(t)t.textContent=b.title;this.persist()}}).catch(()=>{});
  book.ready.then(()=>book.locations.generate(1200)).then(()=>{if(this.rendition&&b.loc){b.pct=Math.round(book.locations.percentageFromCfi(b.loc)*100);this.prog(b.pct+'%')}}).catch(()=>{})},
 async pdfOpen(buf){await loadScript('pdf.min.js');pdfjsLib.GlobalWorkerOptions.workerSrc='pdf.worker.min.js';
  this.pdf=await pdfjsLib.getDocument({data:new Uint8Array(buf)}).promise;const b=this.b;b.pages=this.pdf.numPages;b.kind='pdf';this.page=Math.min(this.pdf.numPages,Math.max(1,num(b.current)||1));await this.pdfRender()},
 async pdfRender(){const pg=await this.pdf.getPage(this.page),W=Math.max(200,this.body.clientWidth-24),v0=pg.getViewport({scale:1}),scale=W/v0.width*(this.size/100),vp=pg.getViewport({scale}),dpr=devicePixelRatio||1;
  const wrap=document.createElement('div');wrap.className='pdfpage';wrap.style.width=vp.width+'px';wrap.style.height=vp.height+'px';wrap.style.setProperty('--scale-factor',scale);
  const cv=document.createElement('canvas');cv.width=Math.floor(vp.width*dpr);cv.height=Math.floor(vp.height*dpr);cv.style.width=vp.width+'px';cv.style.height=vp.height+'px';
  const tl=document.createElement('div');tl.className='textLayer';wrap.append(cv,tl);this.body.replaceChildren(wrap);this.body.scrollTop=0;
  await pg.render({canvasContext:cv.getContext('2d'),viewport:vp,transform:dpr!==1?[dpr,0,0,dpr,0,0]:null}).promise;
  try{const tc=await pg.getTextContent();pdfjsLib.renderTextLayer({textContentSource:tc,container:tl,viewport:vp,textDivs:[]})}catch(e){}
  const b=this.b;b.current=this.page;b.pct=Math.round(this.page/this.pdf.numPages*100);this.prog('Page '+this.page+' of '+this.pdf.numPages);this.persist()},
 txt(buf){const t=new TextDecoder('utf-8').decode(buf);const frag=document.createDocumentFragment();for(const para of t.split(/\n\s*\n/)){const p=document.createElement('p');p.textContent=para.trim();frag.append(p)}
  this.body.replaceChildren(frag);this.body.style.setProperty('--rs',this.size/100);const b=this.b;
  requestAnimationFrame(()=>{this.body.scrollTop=num(b.pos)*(this.body.scrollHeight-this.body.clientHeight)});
  this.body.addEventListener('scroll',()=>{const m=this.body.scrollHeight-this.body.clientHeight;b.pos=m>0?this.body.scrollTop/m:0;b.pct=Math.round(b.pos*100);this.prog(b.pct+'%');this.persist()},{passive:true})}
};
document.addEventListener('selectionchange',()=>{if(!Reader.el||Reader.kind==='epub')return;const s=getSelection(),t=String(s).trim();Reader.sel=t&&Reader.body.contains(s.anchorNode)?{text:t,page:Reader.kind==='pdf'?Reader.page:''}:null;Reader.showSave()});
document.addEventListener('keydown',e=>{if(!Reader.el)return;if(e.key==='Escape')Reader.close();if(Reader.kind!=='epub'&&!/INPUT|TEXTAREA/.test(document.activeElement.tagName)){if(e.key==='ArrowRight')Reader.move(1);if(e.key==='ArrowLeft')Reader.move(-1)}});
addEventListener('resize',()=>{if(Reader.el&&Reader.kind==='pdf'){clearTimeout(Reader.rt);Reader.rt=setTimeout(()=>Reader.pdfRender(),250)}});



/* ---------------- Quran audio (stream online, download for offline) ---------------- */
const RECITERS=[['afs','Mishary Alafasy','https://server8.mp3quran.net/afs/'],['basit','Abdul Basit (Murattal)','https://server7.mp3quran.net/basit/'],['husr','Mahmoud Al-Husary','https://server13.mp3quran.net/husr/'],['sds','Abdur-Rahman As-Sudais','https://server11.mp3quran.net/sds/'],['minsh','Muhammad Al-Minshawi','https://server10.mp3quran.net/minsh/'],['maher','Maher Al-Muaiqly','https://server12.mp3quran.net/maher/'],['gmd','Saad Al-Ghamdi','https://server7.mp3quran.net/s_gmd/'],['shur','Saud Ash-Shuraim','https://server7.mp3quran.net/shur/'],['kurdi','Raad Al-Kurdi','https://cdn.mp3quran.net/audio/raad-kurdi/r1/'],['yasser','Yasser Al-Dossari','https://cdn.mp3quran.net/audio/yasser-dosari/r1/']];
const SUR=C.surahs||[];
const Q={audio:new Audio(),cur:0,rec:'',saved:new Set(),dling:{},rep:'off',url:null,used:0,
 recUrl(r,n){const R=RECITERS.find(x=>x[0]===r)||RECITERS[0];return R[2]+String(n).padStart(3,'0')+'.mp3'},
 key(r,n){return r+':'+n},
 async load(){this.saved=new Set(await idb.get('quranSaved')||[]);const l=await idb.get('quranLast');if(l){this.cur=l.n;this.rec=l.r;this.lastT=l.t||0}this.rep=(await idb.get('quranRep'))||'off';this.estimate();
  const a=this.audio;a.preload='metadata';
  a.addEventListener('timeupdate',()=>{this.tick();if(Math.floor(a.currentTime)%5===0)idb.set('quranLast',{n:this.cur,r:this.rec,t:a.currentTime})});
  a.addEventListener('play',()=>this.paint());a.addEventListener('pause',()=>this.paint());a.addEventListener('loadedmetadata',()=>this.tick());
  a.addEventListener('ended',()=>{if(this.rep==='one'){a.currentTime=0;a.play()}else if(this.rep==='all'||this.rep==='next'){if(this.cur<114)this.play(this.cur+1)}else this.paint()});
  if('mediaSession'in navigator){const ms=navigator.mediaSession;ms.setActionHandler('play',()=>a.play());ms.setActionHandler('pause',()=>a.pause());ms.setActionHandler('previoustrack',()=>this.cur>1&&this.play(this.cur-1));ms.setActionHandler('nexttrack',()=>this.cur<114&&this.play(this.cur+1));try{ms.setActionHandler('seekto',e=>{a.currentTime=e.seekTime})}catch(e){}}},
 async estimate(){try{const e=await navigator.storage.estimate();this.used=e.usage||0;this.quota=e.quota||0}catch(e){}},
 async src(r,n){const u=this.recUrl(r,n);if(this.saved.has(this.key(r,n))){try{const c=await caches.open('nur-audio');const m=await c.match(u);if(m){if(this.url)URL.revokeObjectURL(this.url);this.url=URL.createObjectURL(await m.blob());return this.url}}catch(e){}this.saved.delete(this.key(r,n));idb.set('quranSaved',[...this.saved])}
  if(!navigator.onLine)throw new Error('This surah is not downloaded. Connect to the internet or download it first.');return u},
 async play(n,resume){const r=st().reciter||'afs';try{const src=await this.src(r,n);this.cur=n;this.rec=r;const a=this.audio;a.src=src;
  if(resume&&this.lastT)a.currentTime=this.lastT;this.lastT=0;await a.play();idb.set('quranLast',{n,r,t:a.currentTime});
  if('mediaSession'in navigator&&window.MediaMetadata){const S_=SUR[n-1];navigator.mediaSession.metadata=new MediaMetadata({title:n+'. '+S_[1]+' — '+S_[2],artist:(RECITERS.find(x=>x[0]===r)||[])[1]||'',album:'Quran · Nur',artwork:[{src:'icon-512.png',sizes:'512x512',type:'image/png'}]})}
  this.paint()}catch(e){toast(e.message||'Could not play')}},
 toggle(){const a=this.audio;if(!a.src){return this.play(this.cur||1,true)}a.paused?a.play():a.pause()},
 async download(n,r=st().reciter||'afs'){const k=this.key(r,n);if(this.saved.has(k)||this.dling[k]!=null)return;if(!navigator.onLine)return toast('Connect to the internet to download');
  this.dling[k]=0;this.paint();try{const u=this.recUrl(r,n),res=await fetch(u);if(!res.ok)throw new Error('Download failed ('+res.status+')');
   const total=+res.headers.get('content-length')||0,rd=res.body.getReader(),parts=[];let got=0,lastP=-1;
   for(;;){const{done,value}=await rd.read();if(done)break;parts.push(value);got+=value.length;const p=total?Math.floor(got/total*100):0;if(p!==lastP){lastP=p;this.dling[k]=p;this.paintRow(n)}}
   const blob=new Blob(parts,{type:'audio/mpeg'});const c=await caches.open('nur-audio');await c.put(u,new Response(blob,{headers:{'Content-Type':'audio/mpeg','Content-Length':String(blob.size)}}));
   this.saved.add(k);await idb.set('quranSaved',[...this.saved])}catch(e){toast(e.message||'Download failed')}finally{delete this.dling[k];this.estimate().then(()=>this.paint())}},
 async downloadMany(list){for(const n of list){await this.download(n)}toast('Downloads finished')},
 async remove(n,r=st().reciter||'afs'){try{const c=await caches.open('nur-audio');await c.delete(this.recUrl(r,n))}catch(e){}this.saved.delete(this.key(r,n));await idb.set('quranSaved',[...this.saved]);await this.estimate();this.paint()},
 async removeAll(){try{await caches.delete('nur-audio')}catch(e){}this.saved=new Set();await idb.set('quranSaved',[]);await this.estimate();toast('Downloaded audio removed');this.paint()},
 fmt(t){t=Math.floor(t||0);return Math.floor(t/60)+':'+String(t%60).padStart(2,'0')},
 tick(){const a=this.audio,sk=$('#qseek'),tm=$('#qtime');if(sk&&!sk.matches(':active')){sk.max=a.duration||0;sk.value=a.currentTime||0}if(tm)tm.textContent=this.fmt(a.currentTime)+' / '+this.fmt(a.duration)},
 paint(){if(ui.view==='quran'&&!typing()){const y=scrollY;render();scrollTo(0,y)}this.mini()},
 paintRow(n){const b=document.querySelector('[data-dlrow="'+n+'"]');const k=this.key(st().reciter||'afs',n);if(b&&this.dling[k]!=null)b.textContent=this.dling[k]+'%'},
 mini(){let m=$('#mini');const a=this.audio,show=a.src&&ui.view!=='quran'&&!(a.paused&&a.currentTime===0);
  if(!show){m&&m.remove();return}if(!m){m=document.createElement('div');m.id='mini';m.className='mini';document.body.append(m)}
  const S_=SUR[this.cur-1]||['','',''];m.innerHTML=`<button data-a="qtoggle" aria-label="${a.paused?'Play':'Pause'}">${a.paused?'▶':'❚❚'}</button><b></b><button data-a="go" data-v="quran" aria-label="Open Quran">↗</button><button data-a="qstop" aria-label="Stop">×</button>`;m.querySelector('b').textContent=this.cur+'. '+S_[1]}
};

/* ---------------- Quran reader v2 (Quran.com: 15-line pages, word by word, ayah audio, tafsir, search) ---------------- */
const QAPI='https://api.quran.com/api/v4/';
const TRS=[['en','20','English · Saheeh International'],['ru','45','Русский · Кулиев'],['tg','139','Тоҷикӣ · Khawaja Mirof']];
const QRECS=[[7,'Mishary Alafasy'],[2,'Abdul Basit (Murattal)'],[1,'Abdul Basit (Mujawwad)'],[6,'Mahmoud Al-Husary'],[12,'Al-Husary (Teaching)'],[3,'Abdur-Rahman As-Sudais'],[10,'Saud Ash-Shuraim'],[9,'Al-Minshawi (Murattal)'],[8,'Al-Minshawi (Mujawwad)'],[4,'Abu Bakr Ash-Shatri'],[5,'Hani Ar-Rifai'],[11,'Mohamed Al-Tablawi']];
const TAFS=[[169,'Ibn Kathir (English)'],[168,'Maʿarif al-Quran (English)'],[817,'Tazkirul Quran (English)'],[170,'As-Saʿdi (Русский)'],[16,'Al-Muyassar (العربية)'],[14,'Ibn Kathir (العربية)']];
const QT={size:100,dl:null,all:false,cache:{},
 async load(){this.size=num(await idb.get('qsize'))||100;this.all=!!(await idb.get('qtAll2'))},
 url(p){return QAPI+'verses/by_page/'+p+'?words=true&word_fields=text_uthmani,text_uthmani_tajweed,line_number&fields=text_uthmani_tajweed,page_number,juz_number,hizb_number&translations=20,45,139&word_translation_language=en&per_page=60'},
 conv(v){const tr={};for(const t of v.translations||[])tr[t.resource_id]=String(t.text||'').replace(/<sup[^>]*>.*?<\/sup>/g,'').replace(/<[^>]*>/g,'').trim();
  return{k:v.verse_key,p:v.page_number,j:v.juz_number,hz:v.hizb_number,t:v.text_uthmani_tajweed||'',tr,w:(v.words||[]).map(w=>({t:w.text_uthmani_tajweed||w.text_uthmani||w.text||'',l:w.line_number,c:w.char_type_name,m:(w.translation||{}).text||'',tl:(w.transliteration||{}).text||'',a:w.audio_url||''}))}},
 async page(p){if(this.cache[p])return this.cache[p];let d=await idb.get('qp2:'+p);
  if(!d){if(!navigator.onLine)throw new Error('This page is not saved yet. Connect to the internet once, or use “Download the whole Quran”.');
   const r=await fetch(this.url(p));if(!r.ok)throw new Error('Could not load page '+p);d=(await r.json()).verses.map(v=>this.conv(v));await idb.set('qp2:'+p,d)}
  this.cache[p]=d;return d},
 async downloadAll(){if(this.dl!=null)return;if(!navigator.onLine)return toast('Connect to the internet to download');this.dl=0;render();
  try{for(let p=1;p<=604;p++){if(!(await idb.get('qp2:'+p))){const r=await fetch(this.url(p));if(!r.ok)throw new Error('Download stopped at page '+p);await idb.set('qp2:'+p,(await r.json()).verses.map(v=>this.conv(v)))}this.dl=Math.round(p/604*100);const b=$('#qdlp');if(b)b.textContent=this.dl+'%'}
   await idb.set('qtAll2',1);this.all=true;toast('The whole Quran is saved for offline reading')}catch(e){toast(e.message||'Download failed')}finally{this.dl=null;Q.estimate().then(()=>render())}},
 tj(html){return h(String(html).replace(/<(?:tajweed|rule) class=([a-z_]+)>/g,'\u0001$1\u0002').replace(/<\/(?:tajweed|rule)>/g,'\u0003').replace(/<span class=end>([^<]*)<\/span>/g,'\u0004$1\u0005').replace(/<[^>]*>/g,''))
  .replace(/\u0001([a-z_]+)\u0002/g,'<span class="t-$1">').replace(/\u0003/g,'</span>').replace(/\u0004([^\u0005]*)\u0005/g,'<span class="aend">$1</span>')},
 plain(html){return String(html).replace(/<[^>]*>/g,'')}
};
const qpage=()=>Math.min(604,Math.max(1,num(st().qpage)||1));
const surahOfPage=p=>{const sp=C.surahPages||[];let s=1;for(let i=0;i<sp.length;i++)if(sp[i]<=p)s=i+1;return s};
const arNum=n=>String(n).replace(/\d/g,d=>'٠١٢٣٤٥٦٧٨٩'[d]);

/* ---------- ayah-by-ayah audio (Quran.com) ---------- */
const QA={el:new Audio(),list:[],i:-1,rep:1,left:1,on:false,dl:null,
 rec(){return num(st().qrec)||7},
 async files(p){const r=this.rec(),key='qa:'+r+':'+p;let f=await idb.get(key);if(!f){if(!navigator.onLine)throw new Error('Audio for this page is not saved. Connect to the internet.');const res=await fetch(QAPI+'recitations/'+r+'/by_page/'+p+'?per_page=60');if(!res.ok)throw new Error('Could not load audio');f=(await res.json()).audio_files.map(x=>[x.verse_key,x.url]);await idb.set(key,f)}return f},
 full(u){return/^https?:/.test(u)?u:(u.startsWith('//')?'https:'+u:'https://verses.quran.com/'+u)},
 async startAt(k){try{const p=qpage();this.list=await this.files(p);this.page=p;let i=this.list.findIndex(x=>x[0]===k);if(i<0)i=0;this.i=i;this.on=true;this.left=this.rep;await this.play()}catch(e){toast(e.message)}},
 async play(){const it=this.list[this.i];if(!it)return this.stop();const u=this.full(it[1]);let src=u;try{const c=await caches.open('nur-ayah');const m=await c.match(u);if(m){if(this.ou)URL.revokeObjectURL(this.ou);this.ou=URL.createObjectURL(await m.blob());src=this.ou}}catch(e){}
  if(!navigator.onLine&&src===u){toast('This ayah audio is not saved offline');return this.stop()}
  this.el.src=src;this.el.playbackRate=num(st().qspeed)||1;ui.qplayK=it[0];this.mark();try{await this.el.play()}catch(e){}this.bar();
  if('mediaSession'in navigator&&window.MediaMetadata){const[c]=it[0].split(':');navigator.mediaSession.metadata=new MediaMetadata({title:it[0]+' · '+((SUR[c-1]||[])[1]||''),artist:(QRECS.find(x=>x[0]===this.rec())||[])[1]||'',album:'Quran · Nur'})}},
 async next(){if(this.left>1||this.rep===0){if(this.rep!==0)this.left--;this.el.currentTime=0;return this.el.play()}
  this.left=this.rep;this.i++;if(this.i>=this.list.length){const np=this.page+1;if(np>604)return this.stop();try{this.list=await this.files(np);this.page=np;this.i=0;if(ui.view==='quran'&&qpage()!==np){st().qpage=np;U.settings=Date.now();cache();render()}}catch(e){toast(e.message);return this.stop()}}await this.play()},
 async prev(){if(this.i>0){this.i--;this.left=this.rep;await this.play()}},
 toggle(){if(!this.on)return this.startAt(ui.qsel||'');this.el.paused?this.el.play():this.el.pause();this.bar()},
 stop(){this.on=false;this.el.pause();ui.qplayK='';this.mark();this.bar()},
 mark(){document.querySelectorAll('.playing').forEach(e=>e.classList.remove('playing'));const k=ui.qplayK;if(!k)return;const els=document.querySelectorAll('[data-k="'+CSS.escape(k)+'"]');els.forEach(e=>e.classList.add('playing'));const f=els[0];if(f&&st().qfollow!==false)f.scrollIntoView({block:'center',behavior:'smooth'})},
 bar(){const b=$('#qbar');if(!b)return;const pl=this.on&&!this.el.paused;b.querySelector('[data-a=qatog]').textContent=pl?'❚❚':'▶';const l=b.querySelector('.qnow');if(l)l.textContent=this.on&&ui.qplayK?ui.qplayK:'Tap an ayah or ▶ to listen'},
 async saveSurah(c){if(this.dl!=null)return;if(!navigator.onLine)return toast('Connect to the internet to download');try{this.dl=0;const res=await fetch(QAPI+'recitations/'+this.rec()+'/by_chapter/'+c+'?per_page=300');const fl=(await res.json()).audio_files,ca=await caches.open('nur-ayah');
  for(let i=0;i<fl.length;i++){const u=this.full(fl[i].url);if(!(await ca.match(u))){const r=await fetch(u);if(r.ok)await ca.put(u,r)}this.dl=Math.round((i+1)/fl.length*100);const e=$('#qadl');if(e)e.textContent=this.dl+'%'}
  const sv=new Set(await idb.get('qaSaved')||[]);sv.add(this.rec()+':'+c);await idb.set('qaSaved',[...sv]);toast('Surah audio saved for offline')}catch(e){toast('Download failed')}finally{this.dl=null;Q.estimate();render()}}
};
QA.el.addEventListener('ended',()=>QA.next());QA.el.addEventListener('play',()=>QA.bar());QA.el.addEventListener('pause',()=>QA.bar());
const playWord=a=>{if(!a)return;const x=new Audio('https://audio.qurancdn.com/'+a);x.play().catch(()=>toast('Word audio needs internet'))};

/* ---------- views ---------- */
function mushafView(){const p=qpage(),s=st(),langs=s.qtr||['en'],tjOn=s.qtj!==false,mode=s.qmode||'page',bm=(s.qbm||[]),isBm=bm.some(b=>b.p===p&&!b.k),readToday=((S.daily.qread||{})[today()]||[]).includes(p);
 const sn=SUR[surahOfPage(p)-1]||['','',''],jz=(C.juzPages||[]).filter(x=>x<=p).length;
 return`<div class="card gold mushafbar"><div class="row between"><div><b>${h(sn[1])}</b> <span class="ar" lang="ar" style="color:var(--gold)">${h(sn[0])}</span><div class="mut small">Juz ${jz} · Page ${p} of 604</div></div>
 <div class="seg qmode"><button class="${mode==='page'?'on':''}" data-a="qmode" data-v="page">Page</button><button class="${mode==='trans'?'on':''}" data-a="qmode" data-v="trans">Translation</button></div></div>
 <div class="row" style="margin-top:10px;gap:8px"><select data-c="qsur" aria-label="Go to surah" style="width:auto;flex:1;min-width:150px">${SUR.map((x,i)=>`<option value="${i+1}" ${i+1===surahOfPage(p)?'selected':''}>${i+1}. ${h(x[1])}</option>`).join('')}</select>
 <select data-c="qjuz" aria-label="Go to juz" style="width:auto">${[...Array(30)].map((_,i)=>`<option value="${i+1}" ${i+1===jz?'selected':''}>Juz ${i+1}</option>`).join('')}</select>
 <form data-f="qgo" class="row" style="gap:6px"><input name="p" maxlength="7" value="${p}" style="width:96px" aria-label="Page number or ayah like 2:255" title="Page (1–604) or ayah like 2:255"><button class="btn sm ghost">Go</button></form></div>
 <form data-f="qsearch" class="row" style="margin-top:8px;gap:6px"><input name="q" type="search" placeholder="Search the Quran (English, Arabic) or type 2:255" class="grow" value="${h(ui.qq2||'')}"><button class="btn sm">Search</button></form>
 <div class="row" style="margin-top:10px;gap:6px"><button class="chip ${tjOn?'on':''}" data-a="qtj">Tajweed</button>${TRS.map(([k,,l])=>`<button class="chip ${langs.includes(k)?'on':''}" data-a="qlang" data-v="${k}" title="${h(l)}">${k.toUpperCase()}</button>`).join('')}${mode==='trans'?`<button class="chip ${s.qwbw?'on':''}" data-a="qwbw">Word by word</button>`:''}<span class="grow"></span><button class="btn sm ghost" data-a="qfs" data-n="-10" aria-label="Smaller">A−</button><button class="btn sm ghost" data-a="qfs" data-n="10" aria-label="Larger">A+</button></div>
 <div class="row" style="margin-top:8px;gap:6px"><button class="btn sm ${isBm?'gold':'ghost'}" data-a="qbm">${isBm?'★ Bookmarked':'☆ Bookmark page'}</button><button class="btn sm ${readToday?'gold':''}" data-a="qread" ${readToday?'disabled':''}>${readToday?'✓ Counted today':'✓ I read this page'}</button></div></div>
 <div id="qsearchres"></div>
 <div class="mushafnav"><button class="btn ghost" data-a="qpg" data-n="1" ${p>=604?'disabled':''}>‹ Next</button><span class="mut small">Page ${p}</span><button class="btn ghost" data-a="qpg" data-n="-1" ${p<=1?'disabled':''}>Previous ›</button></div>
 <div class="mushaf ${tjOn?'':'notj'} ${mode}" id="mushaf" style="--qs:${QT.size/100}"><p class="mut" style="text-align:center">Loading page ${p}…</p></div>
 ${tjOn?`<details class="small" style="margin:6px 0 14px"><summary>Tajweed colour guide</summary><div class="tjlegend">${[['ghunnah','Ghunnah'],['ikhafa','Ikhfa'],['ikhafa_shafawi','Ikhfa shafawi'],['iqlab','Iqlab'],['idgham_ghunnah','Idgham with ghunnah'],['idgham_wo_ghunnah','Idgham without ghunnah'],['idgham_shafawi','Idgham shafawi'],['qalaqah','Qalqalah'],['madda_normal','Madd 2'],['madda_permissible','Madd 2/4/6'],['madda_obligatory','Madd 4/5'],['madda_necessary','Madd 6'],['ham_wasl','Hamzat wasl / silent']].map(([c,l])=>`<span><i class="t-${c}">ب</i> ${l}</span>`).join('')}</div></details>`:''}
 <div id="qtrans"></div>
 <div class="mushafnav"><button class="btn ghost" data-a="qpg" data-n="1" ${p>=604?'disabled':''}>‹ Next</button><span class="mut small">Swipe or use ← → keys</span><button class="btn ghost" data-a="qpg" data-n="-1" ${p<=1?'disabled':''}>Previous ›</button></div>
 <div class="g2" style="margin-top:16px"><div class="card"><h3>Bookmarks & notes</h3><ul class="list">${bm.slice().reverse().map(b=>`<li><button class="btn sm ghost" data-a="qgo" data-v="${b.p}" data-k="${h(b.k||'')}">${b.k?h(b.k):'Page '+b.p}</button><span class="grow">${h((SUR[surahOfPage(b.p)-1]||[])[1]||'')}</span><span class="mut small">${h(fdate(b.date))}</span><button class="x" data-a="qbmdel" data-v="${b.p}|${h(b.k||'')}" aria-label="Remove">×</button></li>`).join('')}
 ${Object.entries(s.qnotes||{}).map(([k,n])=>`<li><span class="tag a">📝 ${h(k)}</span><span class="grow small">${h(n.t)}</span><button class="btn sm ghost" data-a="qgoK" data-k="${h(k)}">Open</button></li>`).join('')||(bm.length?'':'<li class="empty">Tap ☆, or tap an ayah to bookmark it or add a note.</li>')}</ul></div>
 <div class="card"><h3>Offline</h3><p class="small">${QT.all?'✓ The whole Quran text, word meanings and translations are saved on this device.':'Pages you open are saved automatically. Download everything once to read anywhere without internet (about 40 MB).'}</p>${QT.all?'':`<button class="btn" data-a="qdlall">${QT.dl!=null?'Downloading… <span id="qdlp">'+QT.dl+'%</span>':'Download the whole Quran'}</button>`}
 <p class="small" style="margin-top:12px">Ayah audio for <b>${h(sn[1])}</b> (${h((QRECS.find(x=>x[0]===QA.rec())||[])[1]||'')}):</p><button class="btn sm ghost" data-a="qasave" data-v="${surahOfPage(p)}">${QA.dl!=null?'Saving… <span id="qadl">'+QA.dl+'%</span>':'⬇ Save this surah’s audio for offline'}</button>
 <p class="mut small" style="margin-bottom:0">Text, words, audio and tafsir: Quran.com. Translations: Saheeh International, Elmir Kuliev, Khawaja Mirof.</p></div></div>
 <div class="qbar" id="qbar"><select data-c="qrec" aria-label="Reciter">${opt(QRECS.map(r=>[String(r[0]),r[1]]),String(QA.rec()))}</select><button data-a="qaprev" aria-label="Previous ayah">⏮</button><button data-a="qatog" class="qplay" aria-label="Play or pause">${QA.on&&!QA.el.paused?'❚❚':'▶'}</button><button data-a="qanext" aria-label="Next ayah">⏭</button><span class="qnow">${QA.on&&ui.qplayK?h(ui.qplayK):'Tap an ayah or ▶ to listen'}</span>
 <select data-c="qrep" aria-label="Repeat each ayah" title="Repeat each ayah">${opt([['1','Once'],['2','×2'],['3','×3'],['5','×5'],['10','×10'],['0','∞']],String(num(st().qrep)===0&&st().qrep!==undefined?0:(num(st().qrep)||1)))}</select><select data-c="qspeed" aria-label="Speed">${opt([['0.75','0.75×'],['1','1×'],['1.25','1.25×'],['1.5','1.5×']],String(num(st().qspeed)||1))}</select><button data-a="qastop" aria-label="Stop">■</button></div>`}
function verseWords(v,wbw){return v.w.map(w=>w.c==='end'?`<span class="aend" data-a="qay" data-k="${h(v.k)}">${h(w.t.replace(/<[^>]*>/g,''))}</span>`:`<span class="wd" data-a="qword" data-k="${h(v.k)}" data-m="${h(w.m)}" data-tl="${h(w.tl)}" data-au="${h(w.a)}"><span class="wt">${QT.tj(w.t)}</span>${wbw?`<small class="wm"><i>${h(w.tl)}</i>${h(w.m)}</small>`:''}</span>`).join(' ')}
function surahHead(c){const S_=SUR[c-1]||['','',''];return`<div class="shead"><span class="ar" lang="ar">سُورَةُ ${h(S_[0])}</span><span class="small">${c}. ${h(S_[1])} · ${h(S_[2])} · ${S_[3]} ayat</span></div>`}
const BSM='<div class="bsm" lang="ar">بِسۡمِ ٱللَّهِ ٱلرَّحۡمَٰنِ ٱلرَّحِيمِ</div>';
async function fillMushaf(){const el=$('#mushaf');if(!el)return;const p=qpage();let vs;try{vs=await QT.page(p)}catch(e){el.innerHTML=`<p class="empty" style="text-align:center">${h(e.message)}</p>`;return}
 if(qpage()!==p||!$('#mushaf'))return;const mode=st().qmode||'page',langs=st().qtr||['en'],L=TRS.filter(t=>langs.includes(t[0])),notes=st().qnotes||{};let html='';
 if(mode==='page'){const lines={};const starts={};for(const v of vs){const[c,n]=v.k.split(':').map(Number);for(const w of v.w){(lines[w.l]=lines[w.l]||[]).push([v,w])}if(n===1)starts[Math.min(...v.w.map(w=>w.l))]=c}
  const used=new Set();for(let ln=1;ln<=15;ln++){if(lines[ln]){html+=`<div class="mline">${lines[ln].map(([v,w])=>w.c==='end'?`<span class="aend" data-a="qay" data-k="${h(v.k)}">${h(w.t.replace(/<[^>]*>/g,''))}</span>`:`<span class="wd" data-a="qword" data-k="${h(v.k)}" data-m="${h(w.m)}" data-tl="${h(w.tl)}" data-au="${h(w.a)}">${QT.tj(w.t)}</span>`).join('')}</div>`;continue}
   const nx=Object.keys(starts).map(Number).filter(x=>x>ln).sort((a,b)=>a-b)[0];if(nx==null)continue;const c=starts[nx];
   if(!used.has('h'+c)){used.add('h'+c);html+=surahHead(c);if(c!==1&&c!==9&&!lines[ln+1]){used.add('b'+c);html+=BSM;ln++}}else if(!used.has('b'+c)&&c!==1&&c!==9){used.add('b'+c);html+=BSM}}
  el.innerHTML=`<div class="mpage ${p<=2?'first':''}" lang="ar" dir="rtl">${html}</div><div class="pgno">${arNum(p)}</div>`}
 else{for(const v of vs){const[c,n]=v.k.split(':').map(Number);if(n===1){html+=surahHead(c);if(c!==1&&c!==9)html+=BSM}
  html+=`<div class="vrow" data-k="${h(v.k)}"><div class="vtop"><b class="tag a">${h(v.k)}</b><span class="grow"></span><button class="btn sm ghost" data-a="qplayK" data-k="${h(v.k)}" aria-label="Play ${h(v.k)}">▶</button><button class="btn sm ghost" data-a="qtafsir" data-k="${h(v.k)}">Tafsir</button><button class="btn sm ghost" data-a="qnote" data-k="${h(v.k)}" aria-label="Note">📝</button><button class="btn sm ghost" data-a="qaybm" data-k="${h(v.k)}" aria-label="Bookmark">☆</button></div>
  <div class="varab ${st().qwbw?'wbw':''}" lang="ar" dir="rtl">${verseWords(v,!!st().qwbw)}</div>${L.map(([k,id])=>v.tr[id]?`<p class="vtr" lang="${k}">${h(v.tr[id])}</p>`:'').join('')}${notes[v.k]?`<p class="vnote">📝 ${h(notes[v.k].t)}</p>`:''}</div>`}
  el.innerHTML=`<div class="tlist">${html}</div>`}
 const tr=$('#qtrans');if(tr)tr.innerHTML=mode==='page'&&L.length?`<div class="card"><h3>Translation · page ${p}</h3>${vs.map(v=>`<div class="trv ${ui.qsel===v.k?'sel':''}" data-k="${h(v.k)}"><b class="tag a">${h(v.k)}</b>${L.map(([k,id])=>v.tr[id]?`<p lang="${k}">${h(v.tr[id])}</p>`:'').join('')}${notes[v.k]?`<p class="vnote">📝 ${h(notes[v.k].t)}</p>`:''}</div>`).join('')}</div>`:'';
 if(ui.qsel){el.querySelectorAll('[data-k="'+CSS.escape(ui.qsel)+'"]').forEach(e=>e.classList.add('sel'));const f=el.querySelector('.sel');if(f)f.scrollIntoView({block:'center'})}
 QA.mark();QA.bar()}
function quranSwipe(){const el=$('#mushaf');if(!el||el.dataset.sw)return;el.dataset.sw=1;let x0=null,y0=null;el.addEventListener('touchstart',e=>{x0=e.changedTouches[0].clientX;y0=e.changedTouches[0].clientY},{passive:true});el.addEventListener('touchend',e=>{if(x0==null)return;const dx=e.changedTouches[0].clientX-x0,dy=e.changedTouches[0].clientY-y0;x0=null;if(Math.abs(dx)>70&&Math.abs(dx)>Math.abs(dy)*1.5)A.qpg({n:dx>0?1:-1})},{passive:true})}
document.addEventListener('keydown',e=>{if(ui.view!=='quran'||(ui.qtab||'read')!=='read'||Reader.el||/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName))return;if(e.key==='ArrowLeft')A.qpg({n:1});if(e.key==='ArrowRight')A.qpg({n:-1});if(e.key===' '){e.preventDefault();QA.toggle()}});
function qSheet(title,body){closeSheet();const d=document.createElement('div');d.className='sheet';d.id='sheet';d.innerHTML=`<div class="in" role="dialog" aria-label="${h(title)}"><div class="row between"><h2>${h(title)}</h2><button class="x" data-a="sheetx" aria-label="Close">×</button></div>${body}</div>`;document.body.append(d);d.addEventListener('click',e=>{if(e.target===d)closeSheet()});return d}
function ayahMenu(k,word){const v=(QT.cache[qpage()]||[]).find(x=>x.k===k),langs=st().qtr||['en'],L=TRS.filter(t=>langs.includes(t[0])),note=(st().qnotes||{})[k];
 qSheet(k+' · '+((SUR[+k.split(':')[0]-1]||[])[1]||''),`${word?`<div class="wpop"><span class="ar" lang="ar">${word.html}</span><div><b>${h(word.m)}</b><div class="mut">${h(word.tl)}</div></div>${word.au?`<button class="btn sm ghost" data-a="qwplay" data-au="${h(word.au)}">🔊 Word</button>`:''}</div>`:''}
 ${v?`<p class="ar" lang="ar" dir="rtl" style="font-family:'Amiri Quran',Amiri;font-size:26px;line-height:2.1;margin:8px 0">${QT.tj(v.t)}</p>${L.map(([kk,id])=>v.tr[id]?`<p lang="${kk}" style="margin:6px 0">${h(v.tr[id])}</p>`:'').join('')}`:''}
 <div class="row" style="gap:8px;margin-top:12px"><button class="btn" data-a="qplayK" data-k="${h(k)}">▶ Play from here</button><button class="btn ghost" data-a="qtafsir" data-k="${h(k)}">Tafsir</button><button class="btn ghost" data-a="qaybm" data-k="${h(k)}">☆ Bookmark</button><button class="btn ghost" data-a="qaycopy" data-k="${h(k)}">Copy</button></div>
 <form data-f="qnote" data-k="${h(k)}" class="f" style="margin-top:12px"><label class="w">My note / reflection on this ayah<textarea name="t" maxlength="2000" style="min-height:60px">${h(note?note.t:'')}</textarea></label><button class="btn sm">Save note</button></form>`)}
async function showTafsir(k){const id=num(st().qtaf)||169,d=qSheet('Tafsir · '+k,`<select data-c="qtaf" style="margin-bottom:10px" aria-label="Tafsir">${opt(TAFS.map(t=>[String(t[0]),t[1]]),String(id))}</select><div id="tafbody" class="tafbody"><p class="mut">Loading…</p></div>`);d.dataset.k=k;
 try{let t=await idb.get('tf:'+id+':'+k);if(!t){if(!navigator.onLine)throw new Error('Tafsir needs internet the first time.');const r=await fetch(QAPI+'tafsirs/'+id+'/by_ayah/'+k);if(!r.ok)throw new Error('Tafsir not available');t=(await r.json()).tafsir.text||'';await idb.set('tf:'+id+':'+k,t)}
  const doc=new DOMParser().parseFromString(String(t).replace(/<\/(p|h\d|div)>|<br\s*\/?>/gi,'\n\n'),'text/html'),txt=doc.body.textContent.trim(),ar=TAFS.find(x=>x[0]===id)[1].includes('العربية');
  const b=$('#tafbody');if(b)b.innerHTML=txt?txt.split(/\n{2,}/).map(p=>p.trim()).filter(Boolean).map(p=>`<p ${ar||/[؀-ۿ]{6}/.test(p)&&!/[a-zа-я]{4}/i.test(p)?'dir="rtl" lang="ar" class="ar"':''}>${h(p)}</p>`).join(''):'<p class="empty">No tafsir text for this ayah.</p>'}
 catch(e){const b=$('#tafbody');if(b)b.innerHTML=`<p class="empty">${h(e.message)}</p>`}}
async function qSearch(q){const box=$('#qsearchres');if(!box)return;q=q.trim();if(!q){box.innerHTML='';return}
 const m=q.match(/^(\d{1,3})\s*[:.]\s*(\d{1,3})$/);if(m)return goKey(+m[1]+':'+ +m[2]);
 if(!navigator.onLine){box.innerHTML='<p class="empty">Search needs internet.</p>';return}box.innerHTML='<p class="mut">Searching…</p>';
 try{const r=await fetch(QAPI+'search?q='+encodeURIComponent(q)+'&size=20&language=en');const j=await r.json(),res=(j.search||{}).results||[];
  box.innerHTML=`<div class="card"><h3><span>Results for “${h(q)}”</span><span class="mut small">${num((j.search||{}).total_results)} found</span></h3><ul class="list">${res.map(x=>`<li><button class="btn sm ghost" data-a="qgoK" data-k="${h(x.verse_key)}">${h(x.verse_key)}</button><span class="grow"><span class="ar" lang="ar" dir="rtl" style="font-size:20px">${h(QT.plain(x.text))}</span>${(x.translations||[]).slice(0,1).map(t=>`<div class="small mut">${h(QT.plain(t.text))}</div>`).join('')}</span></li>`).join('')||'<li class="empty">Nothing found.</li>'}</ul><button class="btn sm ghost" data-a="qsclose">Close results</button></div>`}catch(e){box.innerHTML='<p class="empty">Search failed. Try again.</p>'}}
async function goKey(k){try{let p=null;for(const [pp,vs] of Object.entries(QT.cache))if(vs.some(v=>v.k===k))p=+pp;
 if(!p){const r=await fetch(QAPI+'verses/by_key/'+k+'?fields=page_number');if(!r.ok)throw 0;p=(await r.json()).verse.page_number}
 ui.qsel=k;st().qpage=p;ui.qq2='';save('settings');scrollTo(0,0)}catch(e){toast('Could not find '+k+(navigator.onLine?'':' offline'))}}


const mb=b=>b>1e9?(b/1e9).toFixed(2)+' GB':Math.round(b/1e6)+' MB';
const quranListen=()=>{const r=st().reciter||'afs',a=Q.audio,n=Q.cur||1,S_=SUR[n-1]||['','','',0],q=(ui.qq||'').toLowerCase().trim(),only=ui.qonly;
 const list=SUR.map((x,i)=>[i+1,...x]).filter(([i,ar,tr,en])=>(!q||(i+' '+tr+' '+en+' '+ar).toLowerCase().includes(q))&&(!only||Q.saved.has(Q.key(r,i))));
 const savedN=[...Q.saved].filter(k=>k.startsWith(r+':')).length;
 return (
 `<div class="card gold player" style="margin-bottom:16px"><div class="now"><span class="ar" lang="ar">${h(S_[0])}</span><div class="grow"><b>${n}. ${h(S_[1])}</b><div class="mut small">${h(S_[2])} · ${S_[3]} ayat · ${h((RECITERS.find(x=>x[0]===r)||[])[1])}</div></div></div>
 <input type="range" class="seek" id="qseek" min="0" step="1" value="0" aria-label="Position"><div class="times"><span id="qtime">0:00 / 0:00</span><span>${Q.saved.has(Q.key(r,n))?'Saved offline ✓':navigator.onLine?'Streaming':'Offline'}</span></div>
 <div class="ctrls"><button class="btn ghost" data-a="qprev" aria-label="Previous surah">⏮</button><button class="btn ghost" data-a="qback" aria-label="Back 10 seconds">−10s</button><button class="btn play" data-a="qtoggle" aria-label="${a.paused?'Play':'Pause'}">${a.paused?'▶':'❚❚'}</button><button class="btn ghost" data-a="qfwd" aria-label="Forward 10 seconds">+10s</button><button class="btn ghost" data-a="qnext" aria-label="Next surah">⏭</button></div>
 <div class="row" style="justify-content:center"><div class="seg" style="background:var(--paper);border:1px solid var(--line)">${[['off','Stop at end'],['one','Repeat surah'],['next','Play next']].map(([v,l])=>`<button style="color:var(--ink)" class="${Q.rep===v?'on':''}" data-a="qrep" data-v="${v}">${l}</button>`).join('')}</div></div>
 <label>Reciter<select data-c="reciter">${opt(RECITERS.map(x=>[x[0],x[1]]),r)}</select></label></div>
 <div class="card" style="margin-bottom:16px"><div class="row between"><span class="small"><b>${savedN}</b> ${savedN===1?"surah":"surahs"} saved offline for this reciter · storage used ${mb(Q.used)}</span><span class="row"><button class="btn sm ghost" data-a="qdlset" data-v="juzamma">Download Juz ʿAmma (78–114)</button><button class="btn sm ghost" data-a="qdlset" data-v="fav">Download Al-Kahf, Yasin, Al-Mulk, Al-Waqiʿah</button>${Q.saved.size?'<button class="btn sm ghost" data-a="qrmall">Remove all downloads</button>':''}</span></div></div>
 <div class="row" style="margin-bottom:10px"><input id="qq" type="search" class="grow" placeholder="Search surah (name, number, meaning)" value="${h(ui.qq||'')}" style="max-width:420px"><div class="chips"><button class="chip ${!only?'on':''}" data-a="qonly" data-v="">All 114</button><button class="chip ${only?'on':''}" data-a="qonly" data-v="1">Downloaded</button></div></div>
 <div class="card"><ul class="list slist" id="qlist">${list.map(([i,ar,tr,en,v])=>{const k=Q.key(r,i),d=Q.dling[k];return`<li class="${i===n&&a.src?'cur':''}">${marker(i)}<span class="nm"><b>${h(tr)}</b><span class="mut small">${h(en)} · ${v} ayat</span></span><span class="ar" lang="ar">${h(ar)}</span>
 <button class="btn sm ${i===n&&!a.paused?'gold':''}" data-a="qplay" data-n="${i}" aria-label="Play ${h(tr)}">${i===n&&!a.paused?'❚❚':'▶'}</button>
 ${Q.saved.has(k)?`<button class="btn sm ghost dl" data-a="qrm" data-n="${i}" title="Saved offline — tap to remove" aria-label="Remove download of ${h(tr)}">✓</button>`:`<button class="btn sm ghost dl" data-a="qdl" data-n="${i}" data-dlrow="${i}" aria-label="Download ${h(tr)}">${d!=null?d+'%':'↓'}</button>`}</li>`}).join('')||'<li class="empty">Nothing here yet.</li>'}</ul></div>`)};
V.quran=()=>{const t=ui.qtab||'read';return frame(band('القُرْآن الكَرِيم','Quran','Read the mushaf with tajweed colours, or listen to your favourite reciter')+`<div class="seg qtabs" role="tablist"><button role="tab" class="${t==='read'?'on':''}" data-a="qtab" data-v="read" aria-selected="${t==='read'}">📖 Read</button><button role="tab" class="${t==='listen'?'on':''}" data-a="qtab" data-v="listen" aria-selected="${t==='listen'}">🎧 Listen</button></div>`+(t==='read'?mushafView():quranListen()))};


/* =========================================================
   v2: Work, Money plan, habits, muhasaba, weekly review, quick add, intro reminders
   ========================================================= */
const cats=()=>{const s=st().cats&&st().cats.length?st().cats:CATS_DEF;const used=new Set(S.money.tx.filter(t=>t.type!=='income').map(t=>t.cat));return[...new Set([...s,...used])]};
const incNames=()=>[...new Set([...(st().plan?.inc||[]).map(x=>x.name),'Bonus','Gift','Other income'])];
const PAL=['#2563eb','#0ea5a4','#f59e0b','#e11d48','#8b5cf6','#10b981','#f97316','#0ea5e9','#d946ef','#84cc16','#64748b','#a16207'];
let HIDE=false;try{HIDE=localStorage.getItem('nur-hide')==='1'}catch(e){}
const weekStart=d=>{const x=parseD(d);const w=(x.getDay()+6)%7;x.setDate(x.getDate()-w);return dkey(x)};
const gateFrame=(key,inner)=>inner;

/* ---------- intro reminders (gates) ---------- */
const GATED=['dhikr','work','money','quran','prayer','goals'];
const gateSeen={};
let homeGateDone=false;
function gateOn(v){const m=st().gate||'always';if(m==='off'||v==='setup'||v==='names')return false;if(v==='home'&&homeGateDone)return false;if(gateSeen[v])return false;if(!(C.gates||{})[v]&&!(C.pool||[]).length)return false;
 if(m==='daily'){try{if(localStorage.getItem('nur-gate-'+v)===today())return false}catch(e){}}return true}
function gateView(v){const pool=C.pool||[],idx=NAV.findIndex(n=>n[0]===v),g=(C.gates||{})[v]||pool[(dayNo()+Math.max(0,idx)*3)%pool.length],nm=v==='home'?'Nur':(NAV.find(n=>n[0]===v)||[])[1]||'';
 return frame(`<div class="gate"><p class="kind">Before you begin · ${h(nm)}${g.cat?' · '+h(g.cat):''}</p><h1>${h(g.title)}</h1>
 <div class="card gold verse" style="margin:18px 0"><span class="kind">Quran</span><p class="ar" lang="ar">${h(g.ar)}</p><p class="en">${h(g.en)}</p><div class="ref">${h(g.ref)}</div></div>
 <ul class="gpoints">${g.points.map(p=>`<li>${h(p)}</li>`).join('')}</ul>
 ${g.h?`<div class="card verse" style="margin:16px 0"><span class="kind">Hadith</span><p class="ar" lang="ar" style="font-size:24px">${h(g.h.ar)}</p><p class="en">${h(g.h.en)}</p><div class="ref">${h(g.h.ref)}</div></div>`:''}
 <div class="row" style="justify-content:center;margin-top:18px"><button class="btn" data-a="gatego" data-v="${v}" style="min-width:220px">Bismillah — begin</button></div>
 <p class="mut small" style="text-align:center">You can change how often this appears in Settings → Reminders before sections.</p></div>`)}

/* ---------- habits ---------- */
const HABITS_DEF=[{id:'quran',name:'Quran',auto:'quran'},{id:'adhm',name:'Morning adhkar',auto:'adhm'},{id:'adhe',name:'Evening adhkar',auto:'adhe'},{id:'ist',name:'Istighfar 100',auto:'ist'},{id:'arabic',name:'Arabic study (15 min)'},{id:'russian',name:'Russian practice'},{id:'english',name:'English speaking practice'}];
const habits=()=>st().habits&&st().habits.length?st().habits:HABITS_DEF;
function habitDone(hb,d){switch(hb.auto){case'quran':return num(S.daily.quran[d])>=Math.max(1,num(st().quranTarget));case'adhm':return adhList('m').every(a=>(adhLog('m',d)[a.id]||0)>=a.n);case'adhe':return adhList('e').every(a=>(adhLog('e',d)[a.id]||0)>=a.n);
 case'ist':{const it=S.daily.dhikr.items.find(i=>i.id==='istighfar');return(dlog(d).istighfar||0)>=(it?it.target:100)}default:return!!((S.daily.habits||{})[d]||{})[hb.id]}}
function habitStreak(hb){let n=0,d=today();if(!habitDone(hb,d))d=addDays(d,-1);while(habitDone(hb,d)&&n<999){n++;d=addDays(d,-1)}return n}
function habitsCard(){const L=habits(),days=[...Array(7)].map((_,i)=>addDays(today(),i-6)),done=L.filter(x=>habitDone(x,today())).length;
 return`<div class="card"><h3><span>Daily habits</span><span class="mut small">${done}/${L.length} today</span></h3>${barH(pct(done,L.length))}
 <ul class="list">${L.map(x=>{const dn=habitDone(x,today());return`<li><button class="ck ${dn?'on':''}" ${x.auto?`data-a="go" data-v="${x.auto==='quran'||x.auto==='ist'?'dhikr':'dhikr'}" title="Counted automatically from Adhkar & Quran"`:`data-a="habit" data-id="${x.id}"`} aria-label="${h(x.name)}">✓</button><span class="grow"><span class="t">${h(x.name)}${x.auto==='quran'?' ('+num(st().quranTarget)+' pages)':''}</span>${x.auto?' <span class="tag t">auto</span>':''}</span>
 <span class="dots" aria-label="Last 7 days">${days.map(d=>`<i class="${habitDone(x,d)?'on':''}"></i>`).join('')}</span><b class="small" title="Streak">${habitStreak(x)}🔥</b>${x.auto?'':`<button class="x" data-a="habitdel" data-id="${x.id}" aria-label="Remove habit">×</button>`}</li>`}).join('')}</ul>
 <form class="row" data-f="habit" style="margin-top:8px"><input name="name" required maxlength="60" placeholder="Add a habit (e.g. Read 10 pages)" class="grow"><button class="btn sm">Add</button></form></div>`}

/* ---------- muhasaba ---------- */
function muhasabaCard(d=today()){const m=(S.daily.muhasaba||{})[d]||{},np=nextPrayer(),eve=np.nm>=np.t.maghrib||np.nm<np.t.fajr;
 return`<div class="card ${eve?'gold':''}"><h3><span>Muhasaba · evening review <span class="ar" lang="ar" style="font-size:18px;color:var(--gold)">مُحَاسَبَة</span></span>${m.saved?'<span class="tag t">saved</span>':''}</h3>
 <p class="mut small" style="margin-top:0">Take account of yourself before you are taken to account. A few honest lines each evening.</p>
 <form class="f" data-f="muhasaba" data-d="${d}"><label class="w">Alhamdulillah for… (what went well today)<textarea name="shukr" maxlength="2000" style="min-height:60px">${h(m.shukr||'')}</textarea></label>
 <label class="w">What I can do better<textarea name="improve" maxlength="2000" style="min-height:60px">${h(m.improve||'')}</textarea></label>
 <label class="w">Astaghfirullah for…<input name="ist" maxlength="300" value="${h(m.ist||'')}"></label>
 <label class="w">Intention for tomorrow<input name="tomorrow" maxlength="300" value="${h(m.tomorrow||'')}"></label>
 <div class="w"><span class="small mut" style="font-weight:700">How was today?</span><div class="chips" style="margin-top:4px">${[1,2,3,4,5].map(n=>`<label class="chip ${num(m.rate)===n?'on':''}" style="display:inline-flex"><input type="radio" name="rate" value="${n}" ${num(m.rate)===n?'checked':''} style="position:absolute;opacity:0;width:1px;height:1px">${['😞','😐','🙂','😊','🤲'][n-1]}</label>`).join('')}</div></div>
 <button class="btn">Save review</button></form></div>`}

/* ---------- work ---------- */
const STAGES=['Lead','Documents','Applied','Offer','Enrolled'];
/* ---------- Work v2: tabs, Meta Ads, sales, students, tasks, daily checklist, Excel import ---------- */
const WCHK_DEF=[{id:'ads',name:'Check Meta Ads campaigns',time:'10:00',go:'ads'},{id:'stu',name:'Follow up my students',time:'12:00',go:'students'},{id:'cli',name:'Check in with clients',time:'15:00',go:'tasks'},{id:'sales',name:'Log today’s sales',time:'20:00',go:'sales'}];
const wchecks=()=>st().wchecks&&st().wchecks.length?st().wchecks:WCHK_DEF;
const wchkDone=(id,d=today())=>!!(((S.daily.wchk||{})[d]||{})[id]);
function workChecklist(compact){const L=wchecks(),dn=L.filter(x=>wchkDone(x.id)).length;
 return`<div class="card ${compact?'':'gold'}"><h3><span>Daily work checklist</span><span class="mut small">${dn}/${L.length}</span></h3>${barH(pct(dn,L.length))}
 <ul class="list">${L.map(x=>`<li class="${wchkDone(x.id)?'done':''}"><button class="ck ${wchkDone(x.id)?'on':''}" data-a="wchk" data-id="${x.id}" aria-label="Done">✓</button><span class="grow t">${h(x.name)}</span><span class="tag">${h(x.time||'')}</span><button class="btn sm ghost" data-a="wgo" data-v="${x.go||'today'}">Open</button></li>`).join('')}</ul></div>`}
const W=()=>S.work;
const spaceName=id=>(W().spaces.find(s=>s.id===id)||{}).name||'';
const spaceOf=kind=>(W().spaces.find(s=>s.kind===kind)||W().spaces[0]||{}).id;
const mkey=()=>today().slice(0,7);
function campStats(c,m=mkey()){let sp=0,ld=0,days=0;for(const[d,x]of Object.entries(c.log||{}))if(d.startsWith(m)){sp+=num(x.spend);ld+=num(x.leads);days++}return{sp,ld,cpl:ld?sp/ld:0,days}}
function salesStats(m=mkey()){const L=W().sales.filter(s=>String(s.date).startsWith(m));let pcs=0,rev=0;const byP={},byD={};for(const s of L){const t=toBase(num(s.total)||num(s.qty)*num(s.price),s.cur);pcs+=num(s.qty);rev+=t;byP[s.product]=byP[s.product]||{q:0,r:0};byP[s.product].q+=num(s.qty);byP[s.product].r+=t;byD[s.date]=(byD[s.date]||0)+t}return{L,pcs,rev,byP,byD}}
V.work=()=>{const w=W(),tab=ui.wt||'today',mo=pick(C.work||[]);
 const tabs=[['today','Today'],['leads','🌍 Suppliers map'],['dafza','🏢 DAFZA'],['ads','Meta Ads'],['sales','Sales'],['students','Students'],['tasks','Tasks']];
 let body='';
 if(tab==='today'){const open=w.tasks.filter(t=>t.status!=='done'&&(!t.due||t.due<=today())),ss=salesStats(),todayS=W().sales.filter(s=>s.date===today()),ads=w.campaigns.filter(c=>c.status==='active').map(c=>campStats(c)),sp=ads.reduce((a,x)=>a+x.sp,0),ld=ads.reduce((a,x)=>a+x.ld,0);
  const kpi=(l,v,s,go)=>`<button class="card stat kpi" data-a="wtab" data-v="${go}"><div class="mut small">${l}</div><div class="big">${v}</div>${s?`<div class="mut small">${s}</div>`:''}</button>`;
  body=`<div class="g2">${workChecklist()}<div class="grid kpis">${kpi('Ad spend this month',money(sp),w.campaigns.filter(c=>c.status==='active').length+' active campaigns','ads')}${kpi('Leads this month',ld,ld?'cost per lead '+money(sp/ld):'','ads')}${kpi('Sold today',todayS.reduce((a,s)=>a+num(s.qty),0)+' pcs',money(todayS.reduce((a,s)=>a+toBase(num(s.total)||num(s.qty)*num(s.price),s.cur),0)),'sales')}${kpi('Sold this month',ss.pcs+' pcs',money(ss.rev),'sales')}${kpi('Students in progress',w.pipe.filter(p=>p.stage!=='Enrolled').length,w.pipe.filter(p=>p.stage==='Enrolled').length+' enrolled','students')}${kpi('Tasks due',open.length,'','tasks')}</div></div>
  <div class="card" style="margin-top:16px"><h3><span>Due today</span><button class="btn sm" data-a="quick" data-v="work">+ Task</button></h3><ul class="list">${open.map(taskRow).join('')||'<li class="empty">Nothing due. Alhamdulillah.</li>'}</ul></div>
  ${hoursCard()}${targetsCard()}`}
 if(tab==='ads'){const C2=w.campaigns;
  body=`<div class="row between" style="margin-bottom:10px"><p class="mut" style="margin:0">Log each campaign once a day: spend, leads and a short note. It ticks “Check Meta Ads” on your checklist.</p><button class="btn" data-a="wsheet" data-v="camp">+ Campaign</button></div>
  <div class="g2">${C2.map(c=>{const s=campStats(c),t=(c.log||{})[today()],last=Object.keys(c.log||{}).sort().slice(-7).reverse();return`<div class="card ${c.status==='active'?'gold':''}"><h3><span>${h(c.name)} <span class="tag ${c.status==='active'?'t':''}">${h(c.status)}</span></span><span class="row" style="gap:2px"><button class="btn sm ghost" data-a="campstat" data-id="${c.id}">${c.status==='active'?'Pause':'Activate'}</button><button class="x" data-a="campdel" data-id="${c.id}" aria-label="Delete">×</button></span></h3>
  <div class="mut small">${c.objective?h(c.objective)+' · ':''}${c.budget?'Budget '+money(num(c.budget),c.cur)+'/day':''}${c.start?' · since '+h(fdate(c.start)):''}</div>
  <div class="grid3"><div><span class="mut small">Spent (month)</span><b>${money(s.sp)}</b></div><div><span class="mut small">Leads</span><b>${s.ld}</b></div><div><span class="mut small">Cost / lead</span><b>${s.ld?money(s.cpl):'—'}</b></div></div>
  <form class="f" data-f="camplog" data-id="${c.id}" style="margin-top:10px"><label>Spend today (${h(c.cur||st().base)})<input name="spend" type="number" step="0.01" min="0" value="${t?num(t.spend):''}"></label><label>Leads today<input name="leads" type="number" min="0" value="${t?num(t.leads):''}"></label><label class="w">Note<input name="note" maxlength="200" value="${h(t?.note||'')}" placeholder="What I changed / noticed"></label><button class="btn sm">${t?'Update today':'Save today’s check'}</button></form>
  ${last.length?`<details style="margin-top:8px"><summary class="small">Last ${last.length} days</summary><table><tbody>${last.map(d=>{const x=c.log[d];return`<tr><td>${h(fdate(d))}</td><td class="n">${money(num(x.spend),c.cur)}</td><td class="n">${num(x.leads)} leads</td><td class="small mut">${h(x.note||'')}</td></tr>`}).join('')}</tbody></table></details>`:''}</div>`}).join('')||'<p class="empty">Add your campaigns with “+ Campaign”.</p>'}</div>`}
 if(tab==='sales'){const ss=salesStats(),days=Object.entries(ss.byD).sort(),prod=Object.entries(ss.byP).sort((a,b)=>b[1].r-a[1].r),rows=w.sales.slice().sort((a,b)=>a.date<b.date?1:-1).slice(0,ui.sall?9999:30);
  body=`<div class="card gold"><h3>Log a sale</h3><form class="f" data-f="sale"><label class="w">Product<input name="product" required maxlength="80" list="prodlist" placeholder="What did you sell?"><datalist id="prodlist">${[...new Set(w.sales.map(s=>s.product))].map(p=>`<option value="${h(p)}">`).join('')}</datalist></label>
  <label>Pieces<input name="qty" type="number" min="0" step="1" required value="1"></label><label>Price per piece<input name="price" type="number" min="0" step="0.01"></label><label>Currency<select name="cur">${opt(CURS,'AED')}</select></label><label>Date<input type="date" name="date" value="${today()}"></label><label class="w">Customer (optional)<input name="customer" maxlength="80"></label><button class="btn">Add sale</button></form></div>
  <div class="grid" style="margin-top:16px"><div class="card stat"><div class="mut small">Pieces this month</div><div class="big">${ss.pcs}</div></div><div class="card stat"><div class="mut small">Sales this month</div><div class="big">${money(ss.rev)}</div></div><div class="card stat"><div class="mut small">Today</div><div class="big">${money(num(ss.byD[today()]))}</div></div></div>
  <div class="g2" style="margin-top:16px"><div class="card"><h3>Sales per day</h3>${(()=>{const[y,mo2]=mkey().split('-').map(Number),n=new Date(y,mo2,0).getDate(),per=[...Array(n)].map((_,i)=>num(ss.byD[mkey()+'-'+pad(i+1)])),mx=Math.max(1,...per);return`<div class="dbars">${per.map((v,i)=>`<i class="${i+1===+today().slice(8)?'td':''}" style="height:${Math.max(2,v/mx*100)}%;background:var(--gold2)" title="${i+1}: ${HIDE?'':money(v)}"></i>`).join('')}</div>`})()}</div>
  <div class="card"><h3>Top products</h3><ul class="list">${prod.slice(0,8).map(([p,x])=>`<li><span class="grow">${h(p)}</span><span class="tag">${x.q} pcs</span><b>${money(x.r)}</b></li>`).join('')||'<li class="empty">No sales yet this month.</li>'}</ul></div></div>
  <div class="card" style="margin-top:16px"><h3><span>All sales</span><span class="row"><button class="btn sm ghost" data-a="wsheet" data-v="import">⬆ Import Excel</button></span></h3><div class="scroll"><table class="stack"><thead><tr><th>Date</th><th>Product</th><th class="n">Pcs</th><th class="n">Price</th><th class="n">Total</th><th>Customer</th><th></th></tr></thead><tbody>
  ${rows.map(s=>`<tr><td>${h(fdate(s.date))}</td><td>${h(s.product)}</td><td class="n">${num(s.qty)}</td><td class="n">${s.price?money(num(s.price),s.cur):''}</td><td class="n"><b>${money(num(s.total)||num(s.qty)*num(s.price),s.cur)}</b></td><td class="small mut">${h(s.customer||'')}</td><td><button class="x" data-a="saledel" data-id="${s.id}" aria-label="Delete">×</button></td></tr>`).join('')||'<tr><td colspan="7" class="empty">No sales yet. Add one above or import your Excel file.</td></tr>'}</tbody></table></div>
  ${w.sales.length>30&&!ui.sall?`<button class="btn sm ghost" data-a="sall">Show all ${w.sales.length}</button>`:''}</div>`}
 if(tab==='leads'){body=leadsView()}
 if(tab==='dafza'){body=dafzaView()}
 if(tab==='students'){const pp=w.pipe;
  body=`<div class="stages">${STAGES.map(s=>`<div><b>${pp.filter(p=>p.stage===s).length}</b><span>${s}</span></div>`).join('')}</div>
  <div class="card gold"><h3>Add a student</h3><form class="f" data-f="pipe"><input type="hidden" name="space" value="${spaceOf('online')}"><label>Name<input name="name" required maxlength="80"></label><label>Stage<select name="stage">${opt(STAGES,'Lead')}</select></label><label>University / country<input name="note" maxlength="160"></label><label>Next follow-up<input type="date" name="next" value="${addDays(today(),2)}"></label><button class="btn">Add</button></form></div>
  <div class="card" style="margin-top:16px"><h3>My students</h3><ul class="list">${pp.slice().sort((a,b)=>(a.next||'9')<(b.next||'9')?-1:1).map(p=>{const due=p.next&&p.next<=today()&&p.stage!=='Enrolled';return`<li><span class="grow"><b>${h(p.name)}</b><div class="small mut">${h(p.note||'')}</div><div class="row small" style="gap:6px;margin-top:4px">${p.next?`<span class="tag ${due?'r':'a'}">${due?'follow up now':'next '+h(fdate(p.next))}</span>`:''}</div></span>
  <select data-c="pstage" data-id="${p.id}" style="width:auto;min-height:36px;padding:4px 8px" aria-label="Stage">${opt(STAGES,p.stage)}</select><button class="btn sm ghost" data-a="pfollow" data-id="${p.id}">Followed up ✓</button><button class="x" data-a="pdel" data-id="${p.id}" aria-label="Delete">×</button></li>`}).join('')||'<li class="empty">No students yet.</li>'}</ul></div>`}
 if(tab==='tasks'){const open=w.tasks.filter(t=>t.status!=='done').sort((a,b)=>({high:0,normal:1,low:2}[a.prio]-{high:0,normal:1,low:2}[b.prio])||((a.due||'9')<(b.due||'9')?-1:1)),done=w.tasks.filter(t=>t.status==='done').slice(-10).reverse();
  body=`<div class="card gold"><h3>New task or reminder</h3><form class="f" data-f="wtask"><label class="w">Task<input name="title" required maxlength="160" placeholder="e.g. Call client about new intake"></label><label>Work<select name="space">${opt(w.spaces.map(s=>[s.id,s.name+' ('+s.kind+')']))}</select></label><label>Priority<select name="prio">${opt([['normal','Normal'],['high','High'],['low','Low']],'normal')}</select></label><label>Due<input type="date" name="due" value="${today()}"></label><label>Remind at<input type="time" name="time"></label><button class="btn">Add</button></form></div>
  <div class="card" style="margin-top:16px"><h3><span>Open</span><span class="mut small">${open.length}</span></h3><ul class="list">${open.map(taskRow).join('')||'<li class="empty">No open tasks.</li>'}</ul>${done.length?`<details style="margin-top:8px"><summary class="small mut">Done recently (${done.length})</summary><ul class="list">${done.map(taskRow).join('')}</ul></details>`:''}</div>
  ${targetsCard()}`}
 return frame(band('العَمَل','Work','Online: Alichon Group (Meta Ads, students) · Offline: Dubai (sales)')+
 (mo?`<details class="card gold verse wmo" ${ui.wmo?'':'open'} style="margin-bottom:16px"><summary class="kind">For your work today</summary><p class="ar" lang="ar">${h(mo.ar)}</p><p class="en">${h(mo.en)}</p><div class="ref">${h(mo.ref)}</div></details>`:'')+
 `<div class="seg wtabs" role="tablist">${tabs.map(([k,l])=>`<button role="tab" aria-selected="${tab===k}" class="${tab===k?'on':''}" data-a="wtab" data-v="${k}">${l}</button>`).join('')}</div>`+body)};
function taskRow(t){const od=t.due&&t.due<today()&&t.status!=='done';return`<li class="${t.status==='done'?'done':''}"><button class="ck ${t.status==='done'?'on':''}" data-a="wdone" data-id="${t.id}" aria-label="Done">✓</button><span class="grow"><span class="t">${h(t.title)}</span>
 <div class="row small" style="gap:6px;margin-top:2px"><span class="tag">${h(spaceName(t.space))}</span>${t.prio==='high'?'<span class="tag r">high</span>':''}${t.due?`<span class="tag ${od?'r':'a'}">${od?'overdue · ':''}${h(fdate(t.due))}${t.time?' '+h(t.time):''}</span>`:''}</div></span>${t.status!=='done'?`<button class="btn sm ghost" data-a="focus" data-id="${t.id}" title="Focus on this task" aria-label="Focus on ${h(t.title)}">⏱</button>`:''}<button class="x" data-a="wdel" data-id="${t.id}" aria-label="Delete">×</button></li>`}
function targetsCard(){const tg=W().targets,mk=mkey();return`<div class="card" style="margin-top:16px"><h3><span>Monthly targets</span><button class="btn sm ghost" data-a="wsheet" data-v="target">+ Target</button></h3>
 ${tg.map(t=>{const v=num((t.log||{})[mk]),p=pct(v,num(t.target));return`<div style="margin:10px 0"><div class="row between small"><b>${h(t.name)}</b><span><b>${v}</b> / ${num(t.target)} ${h(t.unit||'')}</span></div>${barH(p)}<div class="row" style="gap:6px"><span class="tag">${h(spaceName(t.space))}</span><span class="grow"></span><button class="btn sm ghost" data-a="tgadd" data-id="${t.id}" data-n="-1" aria-label="Minus one">−1</button><button class="btn sm" data-a="tgadd" data-id="${t.id}" data-n="1" aria-label="Plus one">+1</button><button class="x" data-a="tgdel" data-id="${t.id}" aria-label="Delete">×</button></div></div>`}).join('')||'<p class="empty">No targets yet.</p>'}</div>`}
function openWSheet(kind){closeSheet();const w=W(),d=document.createElement('div');d.className='sheet';d.id='sheet';let inner='';
 if(kind==='camp')inner=`<h2>New Meta Ads campaign</h2><form class="f" data-f="camp" data-close="1"><label class="w">Name<input name="name" required maxlength="80" placeholder="e.g. Study in Malaysia — Leads"></label><label>Objective<select name="objective">${opt(['Leads','Messages','Traffic','Awareness','Sales'],'Leads')}</select></label><label>Daily budget<input name="budget" type="number" min="0" step="0.01"></label><label>Currency<select name="cur">${opt(CURS,'USD')}</select></label><label>Start date<input type="date" name="start" value="${today()}"></label><button class="btn">Add campaign</button></form>`;
 if(kind==='target')inner=`<h2>New monthly target</h2><form class="f" data-f="target" data-close="1"><label class="w">Target<input name="name" required maxlength="80" placeholder="e.g. Students applied"></label><label>Goal number<input name="target" type="number" min="1" required></label><label>Unit<input name="unit" maxlength="20" placeholder="students"></label><label>Work<select name="space">${opt(w.spaces.map(s=>[s.id,s.name]))}</select></label><button class="btn">Add target</button></form>`;
 if(kind==='import')inner=`<h2>Import sales from Excel</h2><p class="small">Choose your .xlsx, .xls or .csv file. On the next step you match your columns (date, product, pieces, price, total).</p><label class="btn gold filebtn">Choose Excel file<input type="file" accept=".xlsx,.xls,.csv" data-c="ximport" aria-label="Choose Excel file"></label><div id="ximap"></div>`;
 d.innerHTML=`<div class="in" role="dialog"><div class="row between"><span></span><button class="x" data-a="sheetx" aria-label="Close">×</button></div>${inner}</div>`;document.body.append(d);d.addEventListener('click',e=>{if(e.target===d)closeSheet()})}
/* Excel import */
const XI={rows:null,head:null,
 async read(file){try{await loadScript('xlsx.full.min.js')}catch(e){return toast('Could not load the Excel reader. Open Nur once with internet.')}
  const wb=XLSX.read(await file.arrayBuffer(),{type:'array',cellDates:true}),ws=wb.Sheets[wb.SheetNames[0]],a=XLSX.utils.sheet_to_json(ws,{header:1,raw:true,defval:''});
  const hi=a.findIndex(r=>r.filter(x=>String(x).trim()).length>=2);if(hi<0)return toast('That sheet looks empty');this.head=a[hi].map((x,i)=>String(x).trim()||('Column '+(i+1)));this.rows=a.slice(hi+1).filter(r=>r.some(x=>String(x).trim()));this.map()},
 guess(re){const i=this.head.findIndex(x=>re.test(x));return i},
 map(){const H=this.head,g={date:this.guess(/date|дата|сана|تاريخ/i),product:this.guess(/product|item|name|товар|мол|наим/i),qty:this.guess(/qty|quant|pcs|pieces|кол|шт|адад/i),price:this.guess(/price|цена|нарх|سعر/i),total:this.guess(/total|amount|sum|сумма|итог|ҷамъ/i),customer:this.guess(/customer|client|клиент|харидор/i)};
  const sel=(k,l,req)=>`<label>${l}${req?' *':''}<select name="${k}"><option value="-1">— none —</option>${H.map((x,i)=>`<option value="${i}" ${g[k]===i?'selected':''}>${h(x)}</option>`).join('')}</select></label>`;
  $('#ximap').innerHTML=`<p class="small"><b>${this.rows.length}</b> rows found. Match the columns:</p><form class="f" data-f="ximport">${sel('date','Date')}${sel('product','Product',1)}${sel('qty','Pieces',1)}${sel('price','Price per piece')}${sel('total','Total')}${sel('customer','Customer')}<label>Currency<select name="cur">${opt(CURS,'AED')}</select></label><button class="btn">Import ${this.rows.length} sales</button></form>
  <div class="scroll" style="margin-top:10px"><table><thead><tr>${H.map(x=>`<th>${h(x)}</th>`).join('')}</tr></thead><tbody>${this.rows.slice(0,4).map(r=>`<tr>${H.map((_,i)=>`<td class="small">${h(r[i] instanceof Date?dkey(r[i]):r[i])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`},
 toDate(v){if(v instanceof Date&&!isNaN(v))return dkey(v);if(typeof v==='number'&&v>20000&&v<80000){const d=new Date(Math.round((v-25569)*864e5));return dkey(new Date(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate()))}
  const s=String(v).trim();let m=s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);if(m)return m[1]+'-'+pad(+m[2])+'-'+pad(+m[3]);m=s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);if(m){const y=m[3].length===2?'20'+m[3]:m[3];return y+'-'+pad(+m[2])+'-'+pad(+m[1])}return today()},
 run(v){const c=k=>+v[k],get=(r,k)=>c(k)>=0?r[c(k)]:'';let n=0;const batch=uid();
  for(const r of this.rows){const product=String(get(r,'product')).trim();if(!product)continue;const qty=num(get(r,'qty'))||0,price=num(String(get(r,'price')).replace(/[^\d.-]/g,'')),total=num(String(get(r,'total')).replace(/[^\d.-]/g,''));
   W().sales.push({id:uid(),date:c('date')>=0?this.toDate(get(r,'date')):today(),product,qty,price,total:total||qty*price,cur:v.cur,customer:String(get(r,'customer')||'').trim(),batch});n++}
  this.rows=null;save('work');closeSheet();toast(n+' sales imported',()=>{W().sales=W().sales.filter(s=>s.batch!==batch);save('work')})}
};

/* ---------- money (plan, quick add, charts, table) ---------- */
function planTotals(){const p=st().plan||{inc:[],exp:[]};const inc=(p.inc||[]).reduce((a,x)=>a+toBase(x.amt,x.cur),0),exp=(p.exp||[]).reduce((a,x)=>a+toBase(x.amt,x.cur),0),sv=p.save?toBase(p.save.amt,p.save.cur):0;return{inc,exp,sv}}
function donut(entries){const tot=entries.reduce((a,e)=>a+e[1],0);if(!tot)return'<p class="empty">No spending yet this month.</p>';let off=0;const R=15.915;
 const segs=entries.map(([k,v],i)=>{const p=v/tot*100,s=`<circle r="${R}" cx="21" cy="21" fill="none" stroke="${PAL[i%PAL.length]}" stroke-width="6" stroke-dasharray="${p.toFixed(2)} ${(100-p).toFixed(2)}" stroke-dashoffset="${(25-off).toFixed(2)}"><title>${h(k)}: ${Math.round(p)}%</title></circle>`;off+=p;return s}).join('');
 return`<div class="donut"><svg viewBox="0 0 42 42" role="img" aria-label="Spending by category"><circle r="${R}" cx="21" cy="21" fill="none" stroke="var(--line)" stroke-width="6"/>${segs}<text x="21" y="22.5" text-anchor="middle" font-size="4" font-weight="700" fill="var(--ink)">${HIDE?'•••':h(money(tot).replace(/\.\d+$/,''))}</text></svg>
 <ul class="legend">${entries.map(([k,v],i)=>`<li><i style="background:${PAL[i%PAL.length]}"></i><span class="grow">${h(k)}</span><b>${money(v)}</b><span class="mut small">${Math.round(v/tot*100)}%</span></li>`).join('')}</ul></div>`}
function dailyBars(m,tx){const[y,mo]=m.split('-').map(Number),n=new Date(y,mo,0).getDate(),per=Array(n).fill(0);for(const t of tx)if(t.type!=='income'){const d=+String(t.date).slice(8,10);if(d)per[d-1]+=toBase(t.amount,t.cur)}
 const mx=Math.max(1,...per),td=today().startsWith(m)?+today().slice(8,10):n,avg=per.slice(0,td).reduce((a,b)=>a+b,0)/Math.max(1,td);
 return`<div class="dbars" aria-label="Spending per day">${per.map((v,i)=>`<i class="${i+1===td&&today().startsWith(m)?'td':''} ${v>avg*1.6&&v>0?'hi':''}" style="height:${Math.max(2,v/mx*100)}%" title="${i+1}: ${HIDE?'':money(v)}"></i>`).join('')}</div><div class="row between small mut"><span>1</span><span>Average per day: <b>${money(avg)}</b></span><span>${n}</span></div>`}
V.money=()=>{const m=ui.month,ms=monthSum(m),base=st().base,p=st().plan||{inc:[],exp:[]},pt=planTotals(),mlabel=parseD(m+'-01').toLocaleDateString('en-GB',{month:'long',year:'numeric'});
 const left=ms.inc-ms.exp,catE=Object.entries(ms.cat).sort((a,b)=>b[1]-a[1]),sadGoal=ms.inc*num(st().sadaqahPct)/100,debts=S.money.debts.filter(x=>!x.settled);
 const f=ui.mf||{type:'all',cat:'',q:'',sort:'new'};let rows=ms.tx.filter(t=>(f.type==='all'||t.type===f.type)&&(!f.cat||t.cat===f.cat)&&(!f.q||(t.cat+' '+(t.note||'')).toLowerCase().includes(f.q.toLowerCase())));
 rows.sort((a,b)=>f.sort==='old'?(a.date<b.date?-1:1):f.sort==='big'?toBase(b.amount,b.cur)-toBase(a.amount,a.cur):(a.date<b.date?1:a.date>b.date?-1:0));
 const editing=ui.planEdit,qa=ui.qa||{type:'expense',cat:cats()[0]};
 return frame(band('المَال','Money','Monthly plan, daily spending, charts and savings')+
 `<div class="row between" style="margin-bottom:14px"><div class="row"><button class="btn sm ghost" data-a="mprev" aria-label="Previous month">‹</button><b style="min-width:140px;text-align:center">${h(mlabel)}</b><button class="btn sm ghost" data-a="mnext" aria-label="Next month">›</button></div>
 <div class="row"><button class="btn sm ghost" data-a="hide" aria-pressed="${HIDE}">${HIDE?'👁 Show amounts':'🙈 Hide amounts'}</button><label class="row small" style="gap:6px">Totals in<select data-c="base" style="width:auto;min-height:36px;padding:4px 8px">${opt(CURS,base)}</select></label></div></div>
 <div class="card gold quick" style="margin-bottom:16px"><div class="seg" style="margin-bottom:10px"><button data-a="qatype" data-v="expense" class="${qa.type==='expense'?'on':''}">Expense</button><button data-a="qatype" data-v="income" class="${qa.type==='income'?'on':''}">Income</button></div>
 <form data-f="tx" class="qform"><input type="hidden" name="type" value="${qa.type}"><input type="hidden" name="date" value="${m===today().slice(0,7)?today():m+'-01'}">
 <div class="row" style="gap:8px"><input name="amount" type="number" step="0.01" min="0" required inputmode="decimal" placeholder="0.00" class="amt" aria-label="Amount"><select name="cur" style="width:auto" aria-label="Currency">${opt(CURS,qa.cur||base)}</select></div>
 <div class="chips" style="margin:10px 0">${(qa.type==='income'?incNames():cats()).map(c=>`<label class="chip ${((qa.type==='income'?qa.icat:qa.cat)||'')===c?'on':''}"><input type="radio" name="cat" value="${h(c)}" ${((qa.type==='income'?qa.icat:qa.cat)||'')===c?'checked':''} required style="position:absolute;opacity:0;width:1px;height:1px">${h(c)}</label>`).join('')}</div>
 <div class="row"><input name="note" maxlength="120" placeholder="Note (optional)" class="grow"><button class="btn">Add ${qa.type}</button></div></form></div>
 <div class="grid">
 <div class="card"><div class="mut small">Income this month</div><div class="big">${money(ms.inc)}</div>${pt.inc?barH(pct(ms.inc,pt.inc))+`<div class="mut small">Planned ${money(pt.inc)}</div>`:''}</div>
 <div class="card"><div class="mut small">Spent this month</div><div class="big" style="color:${pt.exp&&ms.exp>pt.exp?'var(--red)':'inherit'}">${money(ms.exp)}</div>${pt.exp?barH(pct(ms.exp,pt.exp),ms.exp>pt.exp?'over':ms.exp>pt.exp*.85?'warn':'')+`<div class="mut small">${ms.exp>pt.exp?'Over plan by '+money(ms.exp-pt.exp):money(pt.exp-ms.exp)+' left in plan'}</div>`:''}</div>
 <div class="card"><div class="mut small">Left to save</div><div class="big" style="color:${left<0?'var(--red)':'var(--green2)'}">${money(left)}</div>${pt.sv?barH(pct(left,pt.sv))+`<div class="mut small">Savings plan ${money(pt.sv)}</div>`:''}</div>
 <div class="card gold"><div class="mut small">Sadaqah & charity</div><div class="big" style="color:var(--gold)">${money(ms.sad)}</div>${sadGoal?barH(pct(ms.sad,sadGoal),'warn')+`<div class="mut small">Goal ${money(sadGoal)} · ${st().sadaqahPct}% of income</div>`:''}</div></div>
 <div class="g2" style="margin-top:16px"><div class="card"><h3>Where the money went</h3>${donut(catE)}</div><div class="card"><h3>Spending per day</h3>${dailyBars(m,ms.tx)}</div></div>
 <div class="card" style="margin-top:16px"><h3><span>Monthly plan</span><button class="btn sm ghost" data-a="planedit">${editing?'Done':'Edit plan'}</button></h3>
 ${editing?`<form data-f="plan" class="planf"><b class="small">Income</b>${(p.inc||[]).map((x,i)=>`<div class="row"><input name="in_${i}" value="${h(x.name)}" class="grow" aria-label="Income name"><input name="ia_${i}" type="number" step="0.01" value="${num(x.amt)}" style="width:120px" aria-label="Amount"><select name="ic_${i}" style="width:auto" aria-label="Currency">${opt(CURS,x.cur)}</select><button type="button" class="x" data-a="plandel" data-k="inc" data-i="${i}" aria-label="Remove">×</button></div>`).join('')}
 <button type="button" class="btn sm ghost" data-a="planadd" data-k="inc">+ Income line</button>
 <b class="small" style="margin-top:10px">Expenses</b>${(p.exp||[]).map((x,i)=>`<div class="row"><select name="ec_${i}" class="grow" aria-label="Category">${opt(cats(),x.cat)}</select><input name="ea_${i}" type="number" step="0.01" value="${num(x.amt)}" style="width:120px" aria-label="Amount"><select name="ecur_${i}" style="width:auto" aria-label="Currency">${opt(CURS,x.cur)}</select><button type="button" class="x" data-a="plandel" data-k="exp" data-i="${i}" aria-label="Remove">×</button></div>`).join('')}
 <button type="button" class="btn sm ghost" data-a="planadd" data-k="exp">+ Expense line</button>
 <b class="small" style="margin-top:10px">Savings each month</b><div class="row"><input name="sa" type="number" step="0.01" value="${num(p.save?.amt)}" style="width:140px" aria-label="Savings amount"><select name="sc" style="width:auto">${opt(CURS,p.save?.cur||'AED')}</select></div>
 <b class="small" style="margin-top:10px">Categories (comma separated)</b><input name="cats" value="${h(cats().join(', '))}">
 <button class="btn" style="margin-top:10px">Save plan</button></form>`:
 `<div class="g2"><div><b class="small mut">Income</b>${(p.inc||[]).map(x=>{const act=ms.tx.filter(t=>t.type==='income'&&t.cat===x.name).reduce((a,t)=>a+toBase(t.amount,t.cur),0),pl=toBase(x.amt,x.cur);return`<div style="margin:8px 0"><div class="row between small"><b>${h(x.name)}</b><span>${money(act)} / ${money(num(x.amt),x.cur)}</span></div>${barH(pct(act,pl))}</div>`}).join('')||'<p class="empty">No income lines.</p>'}</div>
 <div><b class="small mut">Expenses</b>${(p.exp||[]).map(x=>{const act=num(ms.cat[x.cat]),pl=toBase(x.amt,x.cur),pp=pct(act,pl);return`<div style="margin:8px 0"><div class="row between small"><b>${h(x.cat)}</b><span>${money(act)} / ${money(num(x.amt),x.cur)}</span></div>${barH(act>pl?100:pp,act>pl?'over':pp>85?'warn':'')}</div>`}).join('')||'<p class="empty">No expense lines.</p>'}
 ${p.save?`<div style="margin:8px 0"><div class="row between small"><b>Savings</b><span>${money(Math.max(0,left))} / ${money(num(p.save.amt),p.save.cur)}</span></div>${barH(pct(left,toBase(p.save.amt,p.save.cur)))}</div>`:''}</div></div>`}</div>
 <div class="card" style="margin-top:16px"><h3><span>All entries</span><span class="mut small">${rows.length} shown</span></h3>
 <div class="row" style="margin-bottom:8px"><div class="chips">${[['all','All'],['expense','Expenses'],['income','Income']].map(([v,l])=>`<button class="chip ${f.type===v?'on':''}" data-a="mf" data-k="type" data-v="${v}">${l}</button>`).join('')}</div>
 <select data-c="mfcat" style="width:auto;min-height:36px;padding:4px 8px" aria-label="Category filter"><option value="">All categories</option>${opt([...cats(),...incNames()],f.cat)}</select>
 <select data-c="mfsort" style="width:auto;min-height:36px;padding:4px 8px" aria-label="Sort">${opt([['new','Newest'],['old','Oldest'],['big','Biggest']],f.sort)}</select>
 <input id="mfq" type="search" placeholder="Search notes" value="${h(f.q)}" style="max-width:200px;min-height:36px;padding:4px 10px"></div>
 <div class="scroll"><table><thead><tr><th>Date</th><th>Category</th><th>Note</th><th class="n">Amount</th><th></th></tr></thead><tbody id="mrows">
 ${rows.map(t=>`<tr><td style="white-space:nowrap">${h(fdate(t.date))}</td><td>${h(t.cat)}</td><td class="small mut">${h(t.note||'')}</td><td class="n" style="color:${t.type==='income'?'var(--green2)':'inherit'};font-weight:700">${t.type==='income'?'+':'−'}${money(num(t.amount),t.cur)}${t.cur!==base?`<div class="mut small" style="font-weight:400">${money(toBase(t.amount,t.cur))}</div>`:''}</td><td><button class="x" data-a="txdel" data-id="${t.id}" aria-label="Delete">×</button></td></tr>`).join('')||'<tr><td colspan="5" class="empty">Nothing here.</td></tr>'}</tbody></table></div>
 <details style="margin-top:10px"><summary class="small">Add with a different date</summary><form class="f" data-f="tx" style="margin-top:8px"><label>Type<select name="type" data-c="txtype">${opt([['expense','Expense'],['income','Income']],'expense')}</select></label><label>Amount<input name="amount" type="number" step="0.01" min="0" required></label><label>Currency<select name="cur">${opt(CURS,base)}</select></label><label>Category<select name="cat" id="txcat">${opt(cats())}</select></label><label>Date<input type="date" name="date" value="${today()}"></label><label>Note<input name="note" maxlength="120"></label><button class="btn">Add</button></form></details></div>
 <div class="g2" style="margin-top:16px"><div class="card"><h3>Savings goals</h3>
 ${S.money.savings.map(s=>{const pp2=pct(num(s.saved),num(s.target)),mon=num(s.monthly),left2=num(s.target)-num(s.saved);return`<div style="margin-top:14px"><div class="row between"><b>${h(s.name)}</b><span class="small">${money(num(s.saved),s.cur)} / ${money(num(s.target),s.cur)}</span></div>${barH(pp2)}
 <div class="mut small">${Math.round(pp2)}%${mon?` · ${money(mon,s.cur)} a month → about ${Math.max(0,Math.ceil(left2/mon))} months to go`:''}</div>
 <form class="row" data-f="dep" data-id="${s.id}"><input name="v" type="number" step="0.01" placeholder="Add amount" class="grow" required><button class="btn sm">Add</button><button type="button" class="x" data-a="sdel" data-id="${s.id}" aria-label="Delete">×</button></form></div>`}).join('')||'<p class="empty">No savings goals yet.</p>'}
 <form class="f" data-f="saving" style="margin-top:14px"><label>For<input name="name" required maxlength="60" placeholder="e.g. Hajj, home"></label><label>Target<input name="target" type="number" min="1" required></label><label>Monthly<input name="monthly" type="number" min="0"></label><label>Currency<select name="cur">${opt(CURS,'TJS')}</select></label><button class="btn sm">Add goal</button></form></div>
 <div class="card"><h3>Lent & owed</h3><ul class="list">${debts.map(x=>`<li><span class="tag ${x.dir==='lent'?'t':'r'}">${x.dir==='lent'?'Owes me':'I owe'}</span><span class="grow">${h(x.person)}${x.due?` <span class="mut small">due ${h(fdate(x.due))}</span>`:''}</span><b>${money(num(x.amount),x.cur)}</b><button class="btn sm ghost" data-a="settle" data-id="${x.id}">Settled</button></li>`).join('')||'<li class="empty">No open debts.</li>'}</ul>
 <form class="f" data-f="debt" style="margin-top:10px"><label>Person<input name="person" required maxlength="60"></label><label>Direction<select name="dir">${opt([['lent','I lent them'],['owed','I owe them']],'lent')}</select></label><label>Amount<input name="amount" type="number" step="0.01" min="0" required></label><label>Currency<select name="cur">${opt(CURS,base)}</select></label><label>Due<input type="date" name="due"></label><button class="btn sm">Add</button></form></div></div>`)};

/* ---------- weekly review ---------- */
V.review=()=>{const ws=ui.wk||weekStart(today()),days=[...Array(7)].map((_,i)=>addDays(ws,i)),past=days.filter(d=>d<=today());
 const pr=days.reduce((a,d)=>a+pcount(d),0),adh=days.filter(d=>habitDone({auto:'adhm'},d)).length+days.filter(d=>habitDone({auto:'adhe'},d)).length,
  ist=days.reduce((a,d)=>a+(dlog(d).istighfar||0),0),qp=days.reduce((a,d)=>a+num(S.daily.quran[d]),0),
  tdone=S.tasks.items.reduce((a,t)=>a+days.filter(d=>t.done&&t.done[t.repeat==='once'?t.date:d]&&(t.repeat==='once'?t.date===d:dueOn(t,d))).length,0),
  wdone=S.work.tasks.filter(t=>t.status==='done'&&t.doneAt&&days.includes(t.doneAt)).length,
  spent=S.money.tx.filter(t=>t.type!=='income'&&days.includes(t.date)).reduce((a,t)=>a+toBase(t.amount,t.cur),0),
  L=habits(),hb=L.length?Math.round(L.reduce((a,x)=>a+past.filter(d=>habitDone(x,d)).length,0)/Math.max(1,L.length*past.length)*100):0,
  wk=(S.daily.weekly||{})[ws]||'';
 const avgScore=Math.round(past.reduce((a,d)=>a+nurScore(d).total,0)/Math.max(1,past.length));const stat=(l,v,s)=>`<div class="card stat"><div class="mut small">${l}</div><div class="big">${v}</div>${s?`<div class="mut small">${s}</div>`:''}</div>`;
 return frame(band('المُحَاسَبَة','Weekly review',`${h(fdate(days[0]))} – ${h(fdate(days[6]))}`)+
 `<div class="row" style="justify-content:center;margin-bottom:14px"><button class="btn sm ghost" data-a="wkp" aria-label="Previous week">‹ Previous</button><button class="btn sm ghost" data-a="wkt">This week</button><button class="btn sm ghost" data-a="wkn" aria-label="Next week">Next ›</button></div>
 <div class="grid">${stat('Average Nur score',avgScore,'out of 100')}${stat('Prayers',pr+' / 35',Math.round(pr/35*100)+'%')}${stat('Adhkar sessions',adh+' / 14')}${stat('Istighfar',ist)}${stat('Quran pages',qp,'target '+num(st().quranTarget)*7)}${stat('Habits kept',hb+'%')}${stat('Tasks done',tdone+wdone,'daily '+tdone+' · work '+wdone)}${stat('Spent',money(spent))}</div>
 <div class="card" style="margin-top:16px"><h3>Your year of Nur</h3>${heatmap(innerWidth<600?20:52)}</div>
 <div class="card" style="margin-top:16px"><h3>Habits this week</h3><div class="scroll"><table class="wk"><thead><tr><th></th>${days.map(d=>`<th style="text-align:center">${h(parseD(d).toLocaleDateString('en-GB',{weekday:'short'}))}</th>`).join('')}</tr></thead><tbody>
 ${L.map(x=>`<tr><td>${h(x.name)}</td>${days.map(d=>`<td><span class="hdot ${habitDone(x,d)?'on':''} ${d>today()?'fut':''}"></span></td>`).join('')}</tr>`).join('')}</tbody></table></div></div>
 <div class="card" style="margin-top:16px"><h3>Evening reviews</h3>${days.map(d=>{const m=(S.daily.muhasaba||{})[d];return m&&(m.shukr||m.improve)?`<div class="mrev"><b>${h(fdate(d))}</b> ${m.rate?['😞','😐','🙂','😊','🤲'][num(m.rate)-1]:''}${m.shukr?`<p><span class="tag t">Alhamdulillah</span> ${h(m.shukr)}</p>`:''}${m.improve?`<p><span class="tag a">Better</span> ${h(m.improve)}</p>`:''}${m.tomorrow?`<p class="mut small">Intention: ${h(m.tomorrow)}</p>`:''}</div>`:''}).join('')||'<p class="empty">No evening reviews this week. Write one on the Today page.</p>'}</div>
 <div class="card gold" style="margin-top:16px"><h3>My reflection for this week</h3><form data-f="weekly" data-w="${ws}" class="f"><label class="w">What did I learn? What will I change next week?<textarea name="t" maxlength="4000">${h(wk)}</textarea></label><button class="btn">Save</button></form></div>`)};

/* ---------- quick add ---------- */
function openQuick(kind){closeSheet();const k=kind||ui.qk||'expense';ui.qk=k;const d=document.createElement('div');d.className='sheet';d.id='sheet';const w=S.work;
 const forms={expense:`<form class="f" data-f="tx" data-close="1"><input type="hidden" name="type" value="expense"><input type="hidden" name="date" value="${today()}"><label>Amount<input name="amount" type="number" step="0.01" min="0" required inputmode="decimal" autofocus></label><label>Currency<select name="cur">${opt(CURS,st().base)}</select></label><label class="w">Category<select name="cat">${opt(cats())}</select></label><label class="w">Note<input name="note" maxlength="120"></label><button class="btn">Add expense</button></form>`,
  income:`<form class="f" data-f="tx" data-close="1"><input type="hidden" name="type" value="income"><input type="hidden" name="date" value="${today()}"><label>Amount<input name="amount" type="number" step="0.01" min="0" required inputmode="decimal"></label><label>Currency<select name="cur">${opt(CURS,st().base)}</select></label><label class="w">Source<select name="cat">${opt(incNames())}</select></label><label class="w">Note<input name="note" maxlength="120"></label><button class="btn">Add income</button></form>`,
  task:`<form class="f" data-f="task" data-close="1"><label class="w">Task<input name="title" required maxlength="160"></label><label>Part of day<select name="slot">${opt(['morning','afternoon','night'],hrSlot())}</select></label><label>Repeats<select name="repeat">${opt([['once','Just once'],['daily','Every day'],['weekdays','Weekdays'],['weekly','Every week']],'once')}</select></label><label>Date<input type="date" name="date" value="${today()}"></label><label>Remind at<input type="time" name="time"></label><button class="btn">Add task</button></form>`,
  work:`<form class="f" data-f="wtask" data-close="1"><label class="w">Work task<input name="title" required maxlength="160"></label><label>Workspace<select name="space">${opt(w.spaces.map(s=>[s.id,s.name]))}</select></label><label>Priority<select name="prio">${opt([['normal','Normal'],['high','High'],['low','Low']],'normal')}</select></label><label>Due<input type="date" name="due" value="${today()}"></label><label>Remind at<input type="time" name="time"></label><button class="btn">Add work task</button></form>`,
  note:`<form class="f" data-f="note" data-close="1"><label class="w">Title<input name="title" maxlength="140"></label><label class="w">Note<textarea name="body" required maxlength="20000"></textarea></label><label>Tags<input name="tags"></label><input type="hidden" name="kind" value="note"><button class="btn">Save note</button></form>`};
 d.innerHTML=`<div class="in" role="dialog" aria-label="Quick add"><div class="row between"><h2>Quick add</h2><button class="x" data-a="sheetx" aria-label="Close">×</button></div>
 <div class="chips" style="margin:10px 0 14px">${[['expense','Expense'],['income','Income'],['task','Task / reminder'],['work','Work task'],['note','Note']].map(([v,l])=>`<button class="chip ${k===v?'on':''}" data-a="quick" data-v="${v}">${l}</button>`).join('')}</div>${forms[k]}</div>`;
 document.body.append(d);d.addEventListener('click',e=>{if(e.target===d)closeSheet()});setTimeout(()=>d.querySelector('input:not([type=hidden])')?.focus(),50)}

/* ---------- first-run seeding of your plan (only once, only when safe) ---------- */
function seedOnce(){const s=st();if(Sync.cfg&&Sync.cfg.refresh&&!Sync.last)return;if(s.seeded&&!s.seeded2&&!W().campaigns.length){W().campaigns=[{id:uid(),name:'Campaign 1',objective:'Leads',budget:0,cur:'USD',start:today(),status:'active',log:{}},{id:uid(),name:'Campaign 2',objective:'Leads',budget:0,cur:'USD',start:today(),status:'active',log:{}}];s.seeded2=1;U.work=Date.now();U.settings=Date.now();cache()}if(s.seeded)return;if(Sync.cfg&&Sync.cfg.refresh&&!Sync.last)return;
 const gid=()=>uid();
 if(!S.work.spaces.length){const a=gid(),b=gid();S.work.spaces=[{id:a,name:'Alichon Group',kind:'online',about:'Meta ads targeting · applying students to universities'},{id:b,name:'Dubai job',kind:'offline',about:'Research (USCIS, countries) and office work'}];
  S.work.targets=[{id:gid(),space:a,name:'Meta ad campaigns launched',target:8,unit:'campaigns',log:{}},{id:gid(),space:a,name:'Leads from ads',target:100,unit:'leads',log:{}},{id:gid(),space:a,name:'Students applied to universities',target:10,unit:'students',log:{}},{id:gid(),space:b,name:'Research topics completed',target:4,unit:'topics',log:{}}];
  S.work.tasks=[{id:gid(),space:a,title:'Plan this month’s Meta ad targeting',prio:'high',due:today(),time:'',status:'todo'},{id:gid(),space:a,title:'Follow up students’ university applications',prio:'normal',due:today(),time:'',status:'todo'},{id:gid(),space:b,title:'USCIS / country research',prio:'normal',due:today(),time:'',status:'todo'}];U.work=Date.now()}
 if(!S.goals.items.some(g=>/100,?000/.test(g.title))){const G=(title,horizon,area,why,steps)=>({id:gid(),title,horizon,area,due:'',why,plan:'',steps:steps.map(t=>({id:gid(),t,done:false})),created:today()});
  S.goals.items.unshift(G('Save 100,000 somoni for Tajikistan','life','Money','A secure base for my future in Tajikistan',['Save 10,000 somoni every month','Open a separate savings account','Review progress each month']),
   G('Recite 5 pages of Quran daily','daily','Deen','Closeness to Allah',['Fix a time after Fajr','Track pages in Adhkar & Quran']),
   G('Morning & evening adhkar every day','daily','Deen','Protection and remembrance',['Morning after Fajr','Evening after Asr']),
   G('Start learning Arabic','yearly','Learning','To understand the Quran',['Choose a course or teacher','Learn the alphabet and reading','Study 15 minutes daily']),
   G('Become fluent in Russian','yearly','Learning','Work and family',['Daily practice','Speak with a partner weekly']),
   G('Strong English communication','yearly','Learning','Better work with clients',['Speaking practice 3× a week','Watch and repeat useful videos']));U.goals=Date.now()}
 if(!S.money.savings.some(x=>x.name==='Tajikistan savings')){S.money.savings.unshift({id:gid(),name:'Tajikistan savings',target:100000,saved:0,monthly:10000,cur:'TJS'});U.money=Date.now()}
 s.quranTarget=Math.max(5,num(s.quranTarget));s.base='AED';s.seeded=1;U.settings=Date.now();cache();clearTimeout(syncT);syncT=setTimeout(()=>Sync.run(),1500)}

function showAyBar(k){$('#aybar')?.remove();const b=document.createElement('div');b.id='aybar';b.className='aybar';b.innerHTML=`<b>${h(k)}</b><button class="btn sm" data-a="qaybm" data-k="${h(k)}">☆ Bookmark</button><button class="btn sm ghost" data-a="qaycopy" data-k="${h(k)}">Copy</button><button class="btn sm ghost" data-a="qayplay" data-k="${h(k)}">▶ Listen to surah</button><button class="x" data-a="qay" data-k="${h(k)}" aria-label="Close">×</button>`;document.body.append(b)}

/* =========================================================
   v3: Focus timer & work hours, Calendar, Nur score, Qada, Vision board, Sunnah planner, Voice notes
   ========================================================= */
/* ---------- Hijri helpers ---------- */
function hparts(ds){try{const f=new Intl.DateTimeFormat('en-u-ca-islamic-umalqura',{day:'numeric',month:'numeric',year:'numeric'}).formatToParts(parseD(ds));const g=t=>+((f.find(p=>p.type===t)||{}).value||0);return{d:g('day'),m:g('month'),y:parseInt((f.find(p=>p.type==='year')||{}).value)||0}}catch(e){return{d:0,m:0,y:0}}}
const HMONTHS=['Muharram','Safar','Rabiʿ I','Rabiʿ II','Jumada I','Jumada II','Rajab','Shaʿban','Ramadan','Shawwal','Dhul-Qaʿdah','Dhul-Hijjah'];
function sunnahFast(ds){const x=hparts(ds),w=parseD(ds).getDay(),r=[];if(x.m===9)return['Ramadan'];if(x.m===10&&x.d===1)return[];if(x.m===12&&x.d>=10&&x.d<=13)return[];
 if(x.m===12&&x.d===9)r.push('Day of ʿArafah');if(x.m===1&&(x.d===9||x.d===10))r.push(x.d===10?'ʿAshura':'Tasuʿa (9 Muharram)');if(x.d>=13&&x.d<=15)r.push('White day ('+x.d+')');if(w===1)r.push('Monday');if(w===4)r.push('Thursday');if(x.m===10&&x.d>1)r.push('Shawwal (6 days)');return r}

/* ---------- Nur score (0–100) ---------- */
function nurScore(d=today()){const pr=pcount(d)*8,am=habitDone({auto:'adhm'},d)?10:0,ae=habitDone({auto:'adhe'},d)?10:0,qt=Math.max(1,num(st().quranTarget)),q=Math.min(1,num(S.daily.quran[d])/qt)*15,
 it=S.daily.dhikr.items.find(i=>i.id==='istighfar'),ist=Math.min(1,(dlog(d).istighfar||0)/(it?it.target:100))*10,
 man=habits().filter(x=>!x.auto),hb=man.length?man.filter(x=>habitDone(x,d)).length/man.length*5:5,
 tt=S.tasks.items.filter(t=>dueOn(t,d)),tk=tt.length?tt.filter(t=>isDone(t,d)).length/tt.length*5:5;
 return{total:Math.round(pr+am+ae+q+ist+hb+tk),parts:[['Prayers',pr,40],['Morning adhkar',am,10],['Evening adhkar',ae,10],['Quran',Math.round(q),15],['Istighfar',Math.round(ist),10],['Habits',Math.round(hb),5],['Tasks',Math.round(tk),5]]}}
function scoreCard(){const s=nurScore(),R=40,Cc=2*Math.PI*R,days=[...Array(7)].map((_,i)=>addDays(today(),i-6)),word=s.total>=85?'Excellent — alhamdulillah':s.total>=60?'Good — keep going':s.total>=30?'Keep striving':'A new chance — begin now';
 return`<div class="card gold score"><div class="ring"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="${R}" fill="none" stroke="var(--line)" stroke-width="8"/><circle cx="50" cy="50" r="${R}" fill="none" stroke="var(--green2)" stroke-width="8" stroke-linecap="round" stroke-dasharray="${(Cc*s.total/100).toFixed(1)} ${Cc.toFixed(1)}" transform="rotate(-90 50 50)"/></svg><div><b>${s.total}</b><span>Nur score</span></div></div>
 <div class="grow"><h3 style="margin-bottom:4px">${word}</h3><div class="sparts">${s.parts.map(([l,v,m])=>`<span class="tag ${v>=m?'t':''}">${l} ${v}/${m}</span>`).join('')}</div>
 <div class="spark" aria-label="Last 7 days">${days.map(d=>{const v=nurScore(d).total;return`<i style="height:${Math.max(4,v)}%" title="${d}: ${v}"></i>`}).join('')}</div><div class="mut small">Last 7 days</div></div><div class="hmwrap"><b class="small">Your consistency</b>${heatmap(innerWidth<600?14:20)}</div></div>`}

/* ---------- Focus timer & work hours ---------- */
const FT={st:null,iv:null,
 load(){try{this.st=JSON.parse(localStorage.getItem('nur-focus')||'null')}catch(e){}if(this.st)this.run()},
 persist(){try{localStorage.setItem('nur-focus',JSON.stringify(this.st))}catch(e){}},
 start(o){this.st=Object.assign({start:Date.now(),min:25,mode:'focus',paused:0,pauseAt:0},o);this.persist();this.run();toast((this.st.mode==='focus'?'Focus started: ':'Break: ')+this.st.min+' min · Bismillah')},
 left(){const s=this.st;if(!s)return 0;const now=s.pauseAt||Date.now();return Math.max(0,s.min*60000-(now-s.start-s.paused))},
 run(){clearInterval(this.iv);this.iv=setInterval(()=>this.tick(),1000);this.tick()},
 tick(){const s=this.st;if(!s){this.bar();return}const l=this.left();if(l<=0&&!s.pauseAt)return this.finish();this.bar()},
 pause(){const s=this.st;if(!s)return;if(s.pauseAt){s.paused+=Date.now()-s.pauseAt;s.pauseAt=0}else s.pauseAt=Date.now();this.persist();this.bar()},
 stop(save){const s=this.st;if(!s)return;if(save&&s.mode==='focus'){const m=Math.round((s.min*60000-this.left())/60000);if(m>=1)this.log(m)}this.st=null;this.persist();clearInterval(this.iv);this.bar();render()},
 finish(){const s=this.st;clearInterval(this.iv);if(s.mode==='focus'){this.log(s.min);Notify.show('Focus done — '+s.min+' min','Alhamdulillah. Take a short break.');try{navigator.vibrate&&navigator.vibrate([200,100,200])}catch(e){}toast('Focus session done: '+s.min+' min logged');celebrate();this.st={start:Date.now(),min:5,mode:'break',paused:0,pauseAt:0,title:'Break'};this.persist();this.run()}else{Notify.show('Break over','Back to work with Bismillah.');this.st=null;this.persist();this.bar()}render()},
 log(m){const w=S.work;w.hours=w.hours||[];const s=this.st||{};w.hours.push({id:uid(),date:today(),min:m,space:s.space||'',task:s.title||'',tid:s.tid||''});save('work')},
 bar(){let b=$('#ftbar');const s=this.st;if(!s){b&&b.remove();return}if(!b){b=document.createElement('div');b.id='ftbar';b.className='ftbar';document.body.append(b)}
  const l=Math.ceil(this.left()/1000),mm=Math.floor(l/60),ss=String(l%60).padStart(2,'0');
  b.className='ftbar '+(s.mode==='break'?'brk':'');b.innerHTML=`<span class="ftt">${s.mode==='break'?'☕':'⏱'} ${mm}:${ss}</span><b></b><button data-a="ftpause" aria-label="${s.pauseAt?'Resume':'Pause'}">${s.pauseAt?'▶':'❚❚'}</button><button data-a="ftstop" aria-label="Stop and save">■</button>`;b.querySelector('b').textContent=s.title||'Focus'}
};
function hoursCard(){const hs=(S.work.hours||[]),ws=weekStart(today()),mk=today().slice(0,7),wk=hs.filter(x=>x.date>=ws),mo=hs.filter(x=>String(x.date).startsWith(mk)),td=hs.filter(x=>x.date===today());
 const fm=m=>Math.floor(m/60)+'h '+String(m%60).padStart(2,'0')+'m',sum=a=>a.reduce((s,x)=>s+num(x.min),0),by={};for(const x of mo){const k=spaceName(x.space)||'Other';by[k]=(by[k]||0)+num(x.min)}
 const days=[...Array(7)].map((_,i)=>addDays(ws,i)),mx=Math.max(60,...days.map(d=>sum(hs.filter(x=>x.date===d))));
 return`<div class="card" style="margin-top:16px"><h3><span>⏱ Focus & work hours</span><span class="row" style="gap:6px"><button class="btn sm" data-a="focus" data-v="25">Focus 25</button><button class="btn sm ghost" data-a="focus" data-v="50">50 min</button></span></h3>
 <div class="grid" style="gap:10px"><div><div class="mut small">Today</div><b class="big" style="font-size:28px">${fm(sum(td))}</b></div><div><div class="mut small">This week</div><b class="big" style="font-size:28px">${fm(sum(wk))}</b></div><div><div class="mut small">This month</div><b class="big" style="font-size:28px">${fm(sum(mo))}</b></div></div>
 <div class="hist" style="height:60px;margin-top:10px">${days.map(d=>{const v=sum(hs.filter(x=>x.date===d));return`<i class="${v?'':'z'}" style="height:${Math.max(3,v/mx*100)}%" title="${d}: ${fm(v)}"></i>`}).join('')}</div><div class="row between mut small"><span>Mon</span><span>Sun</span></div>
 ${Object.keys(by).length?`<div class="chips" style="margin-top:8px">${Object.entries(by).map(([k,v])=>`<span class="tag t">${h(k)} · ${fm(v)}</span>`).join('')}</div>`:''}
 <p class="mut small" style="margin-bottom:0">Tap ⏱ on any work task to focus on it. Time is saved when the session ends.</p></div>`}

/* ---------- Qada tracker ---------- */
const QK=[['fajr','Fajr'],['dhuhr','Dhuhr'],['asr','Asr'],['maghrib','Maghrib'],['isha','Isha'],['witr','Witr'],['fast','Fasts']];
function qadaCard(){const q=S.daily.qada=S.daily.qada||{owe:{},done:{}},tot=QK.reduce((a,[k])=>a+num(q.owe[k]),0),dn=QK.reduce((a,[k])=>a+num(q.done[k]),0);
 return`<div class="card"><h3><span>Qada — make-up tracker</span><span class="mut small">${tot?Math.max(0,tot-dn)+' left':''}</span></h3>
 <p class="mut small" style="margin-top:0">Set how many you owe once, then tap “Made up” each time you pray or fast one.</p>
 <ul class="list">${QK.map(([k,l])=>{const o=num(q.owe[k]),d=num(q.done[k]),left=Math.max(0,o-d);return`<li><span class="grow"><b>${l}</b><div class="mut small">${o?`${d} of ${o} made up`:'Nothing owed'}</div>${o?barH(pct(d,o)):''}</span>
 <input type="number" min="0" value="${o}" data-c="qadaowe" data-k="${k}" aria-label="${l} owed" style="width:84px;min-height:38px;padding:4px 8px"><button class="btn sm" data-a="qadadone" data-k="${k}" ${left?'':'disabled'}>Made up +1</button>${d?`<button class="x" data-a="qadaundo" data-k="${k}" aria-label="Undo">↺</button>`:''}</li>`}).join('')}</ul></div>`}

/* ---------- Sunnah fasts & Tahajjud ---------- */
function sunnahCard(){const t=ptimes(cityNow()),nightLen=(t.fajr+1440-t.maghrib)%1440,lastThird=(t.maghrib+Math.round(nightLen*2/3))%1440,mid=(t.maghrib+Math.round(nightLen/2))%1440;
 const up=[...Array(21)].map((_,i)=>addDays(today(),i)).map(d=>[d,sunnahFast(d)]).filter(([,r])=>r.length).slice(0,6),sf=S.daily.sfast||{},th=S.daily.tahajjud||{},yd=addDays(today(),-1);
 const thDays=[...Array(7)].map((_,i)=>addDays(today(),i-6)),hp=hparts(today());
 return`<div class="card"><h3><span>Sunnah fasts & Tahajjud</span><span class="mut small">${hp.d} ${HMONTHS[hp.m-1]||''}</span></h3>
 <div class="row between" style="margin-bottom:8px"><span>🌙 Last third of the night starts</span><b>${hm(lastThird)}</b></div><div class="row between mut small" style="margin-bottom:10px"><span>Middle of the night</span><span>${hm(mid)} · Fajr ${hm(t.fajr)}</span></div>
 <div class="row" style="margin-bottom:12px"><button class="btn sm ${th[yd]?'gold':''}" data-a="tahajjud" data-d="${yd}">${th[yd]?'✓ Prayed Tahajjud last night':'I prayed Tahajjud last night'}</button><span class="dots">${thDays.map(d=>`<i class="${th[d]?'on':''}"></i>`).join('')}</span></div>
 <b class="small">Coming sunnah fasts</b><ul class="list">${up.map(([d,r])=>`<li><span class="grow"><b>${h(fdate(d))}</b> <span class="mut small">${h(r.join(' · '))}</span></span>${r[0]==='Ramadan'?'<span class="tag a">Ramadan</span>':`<button class="btn sm ${sf[d]?'gold':'ghost'}" data-a="sfast" data-d="${d}">${sf[d]?'✓ Fasting':'I will fast'}</button>`}</li>`).join('')||'<li class="empty">None in the next 3 weeks.</li>'}</ul>
 <p class="mut small" style="margin-bottom:0">With reminders on, Nur reminds you the evening before a planned fast, and at the last third of the night.</p></div>`}

/* ---------- Vision board ---------- */
function visionCard(){const v=S.goals.vision=S.goals.vision||{y1:[],y3:[],y5:[]},cols=[['y1','1 year','Within this year'],['y3','3 years','Where I want to be'],['y5','5 years','My big picture']];
 return`<div class="card gold" style="margin-bottom:16px"><h3><span>Vision board</span><span class="mut small">for dunya and akhirah</span></h3><div class="vision">${cols.map(([k,l,s])=>`<div class="vcol"><b>${l}</b><span class="mut small">${s}</span>
 <ul>${(v[k]||[]).map(x=>`<li><span class="grow">${h(x.t)}${x.area?` <span class="tag">${h(x.area)}</span>`:''}</span><button class="x" data-a="vdelv" data-k="${k}" data-id="${x.id}" aria-label="Remove">×</button></li>`).join('')}</ul>
 <form class="row" data-f="vision" data-k="${k}"><input name="t" required maxlength="120" placeholder="Add a dream or aim" class="grow"><select name="area" style="width:auto;min-height:38px;padding:4px 6px" aria-label="Area">${opt(['','Deen','Family','Work','Money','Health','Learning','Travel'])}</select><button class="btn sm">+</button></form></div>`).join('')}</div></div>`}

/* ---------- Calendar ---------- */
function calItems(d){const it=[];for(const t of S.tasks.items)if(dueOn(t,d)&&(t.repeat==='once'||d>=today()))it.push(['task',t.title+(t.time?' · '+t.time:''),isDone(t,d)]);
 for(const t of S.work.tasks||[])if(t.due===d)it.push(['work',t.title,t.status==='done']);
 for(const p of S.work.pipe||[])if(p.next===d)it.push(['work','Follow up: '+p.name,false]);
 for(const g of S.goals.items)if(g.due===d)it.push(['goal','Goal: '+g.title,!!g.done]);
 for(const x of S.money.debts)if(x.due===d&&!x.settled)it.push(['money',(x.dir==='lent'?'Collect from ':'Pay ')+x.person,false]);
 for(const v of S.videos.items)if(v.next===d&&d>=today())it.push(['video','Rewatch: '+v.title,false]);
 const sf=sunnahFast(d);if(sf.length&&sf[0]!=='Ramadan')it.push(['deen','Sunnah fast: '+sf.join(', '),!!(S.daily.sfast||{})[d]]);
 const hp=hparts(d);if(hp.m===9&&hp.d===1)it.push(['deen','Ramadan begins',false]);if(hp.m===10&&hp.d===1)it.push(['deen','ʿEid al-Fitr',false]);if(hp.m===12&&hp.d===10)it.push(['deen','ʿEid al-Adha',false]);if(hp.m===1&&hp.d===1)it.push(['deen','Islamic New Year',false]);
 if(parseD(d).getDay()===5)it.push(['deen','Jumuʿah · Al-Kahf',false]);return it}
V.calendar=()=>{const m=ui.cm||today().slice(0,7),[y,mo]=m.split('-').map(Number),first=new Date(y,mo-1,1),n=new Date(y,mo,0).getDate(),off=(first.getDay()+6)%7,sel=ui.cd||today();
 const cells=[];for(let i=0;i<off;i++)cells.push('<div class="cday empty"></div>');
 for(let d=1;d<=n;d++){const ds=m+'-'+String(d).padStart(2,'0'),its=calItems(ds),hp=hparts(ds),kinds=[...new Set(its.map(x=>x[0]))];
  cells.push(`<button class="cday ${ds===today()?'td':''} ${ds===sel?'sel':''}" data-a="cday" data-d="${ds}"><span class="gd">${d}</span><span class="hd">${hp.d}</span><span class="cdots">${kinds.map(k=>`<i class="k-${k}"></i>`).join('')}</span></button>`)}
 const its=calItems(sel),lbl={task:'Task',work:'Work',goal:'Goal',money:'Money',video:'Video',deen:'Deen'},hs=hparts(sel);
 return frame(band('التَّقْوِيم','Calendar','Tasks, work, follow-ups, payments, goals and Islamic dates in one view')+
 `<div class="row between" style="margin-bottom:12px"><button class="btn sm ghost" data-a="cmon" data-n="-1" aria-label="Previous month">‹</button><b>${h(first.toLocaleDateString('en-GB',{month:'long',year:'numeric'}))} <span class="mut small">· ${h(HMONTHS[hparts(m+'-15').m-1]||'')}</span></b><button class="btn sm ghost" data-a="cmon" data-n="1" aria-label="Next month">›</button></div>
 <div class="cal">${['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(d=>`<div class="cdow">${d}</div>`).join('')}${cells.join('')}</div>
 <div class="clegend">${Object.entries(lbl).map(([k,l])=>`<span><i class="k-${k}"></i>${l}</span>`).join('')}</div>
 <div class="card" style="margin-top:14px"><h3><span>${h(fdate(sel))}</span><span class="mut small">${hs.d} ${h(HMONTHS[hs.m-1]||'')} ${hs.y||''}</span></h3><ul class="list">${its.map(([k,t,dn])=>`<li class="${dn?'done':''}"><i class="cdot k-${k}"></i><span class="grow t">${h(t)}</span><span class="tag">${lbl[k]}</span></li>`).join('')||'<li class="empty">Nothing planned.</li>'}</ul>
 <form class="row" data-f="calTask" data-d="${sel}" style="margin-top:10px"><input name="title" required maxlength="160" placeholder="Add a task for this day" class="grow"><input name="time" type="time" style="width:auto" aria-label="Time"><button class="btn sm">Add</button></form></div>`)};

/* ---------- Voice notes ---------- */
const VN={rec:null,chunks:[],url:{},
 async start(btn){if(!navigator.mediaDevices||!window.MediaRecorder)return toast('Voice recording is not supported in this browser');
  try{const s=await navigator.mediaDevices.getUserMedia({audio:true});this.chunks=[];this.rec=new MediaRecorder(s);this.rec.ondataavailable=e=>e.data.size&&this.chunks.push(e.data);
   this.rec.onstop=async()=>{s.getTracks().forEach(t=>t.stop());const blob=new Blob(this.chunks,{type:this.rec.mimeType||'audio/webm'}),id=uid();await idb.set('vn:'+id,blob);
    S.notes.items.push({id,title:'Voice note '+new Date().toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}),body:'',tags:['voice'],kind:'note',date:today(),pin:false,voice:1,len:Math.round((Date.now()-this.t0)/1000)});this.rec=null;save('notes');toast('Voice note saved on this device')};
   this.t0=Date.now();this.rec.start();render()}catch(e){toast('Microphone permission was not given')}},
 stop(){if(this.rec)this.rec.stop()},
 async play(id){const b=await idb.get('vn:'+id);if(!b)return toast('This voice note is on another device');if(!this.url[id])this.url[id]=URL.createObjectURL(b);const a=document.querySelector('audio[data-vn="'+id+'"]');if(a){a.src=this.url[id];a.hidden=false;a.play().catch(()=>{})}},
 dictate(){const SR=window.SpeechRecognition||window.webkitSpeechRecognition;if(!SR)return toast('Dictation is not supported here — try Chrome');const r=new SR();r.lang=st().dictLang||'en-US';r.interimResults=false;r.continuous=false;
  const ta=document.querySelector('form[data-f=note] textarea[name=body]');r.onresult=e=>{const t=[...e.results].map(x=>x[0].transcript).join(' ');if(ta){ta.value=(ta.value?ta.value+' ':'')+t;ta.focus()}};r.onerror=()=>toast('Could not hear — try again');r.onend=()=>{const b=$('#dictbtn');if(b)b.textContent='🗣 Dictate'};r.start();const b=$('#dictbtn');if(b)b.textContent='Listening…'}
};


/* ---------------- delight: celebrations & year heatmap ---------------- */
function celebrate(msg){if(st().celebrate===false)return;if(msg)toast(msg);if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
 const cv=document.createElement('canvas');cv.className='confetti';cv.width=innerWidth*devicePixelRatio;cv.height=innerHeight*devicePixelRatio;document.body.append(cv);const x=cv.getContext('2d');x.scale(devicePixelRatio,devicePixelRatio);
 const cs=getComputedStyle(document.documentElement),cols=['--green2','--gold2','--gold','--green'].map(v=>cs.getPropertyValue(v).trim()||'#c9a443').concat(['#ffffff']);
 const P=[...Array(120)].map(()=>({x:innerWidth/2+(Math.random()-.5)*120,y:innerHeight*.35,vx:(Math.random()-.5)*12,vy:-Math.random()*11-4,r:Math.random()*6+3,c:cols[Math.random()*cols.length|0],a:Math.random()*6,s:Math.random()<.35}));
 let t=0;(function f(){x.clearRect(0,0,innerWidth,innerHeight);for(const p of P){p.vy+=.32;p.vx*=.99;p.x+=p.vx;p.y+=p.vy;p.a+=.15;x.save();x.translate(p.x,p.y);x.rotate(p.a);x.fillStyle=p.c;if(p.s){x.beginPath();for(let i=0;i<8;i++){const R=i%2?p.r*.45:p.r;x.lineTo(Math.cos(i*Math.PI/4)*R,Math.sin(i*Math.PI/4)*R)}x.fill()}else x.fillRect(-p.r/2,-p.r/4,p.r,p.r/2);x.restore()}
  if(++t<110)requestAnimationFrame(f);else cv.remove()})()}
function heatmap(weeks=18){const end=today(),start=addDays(weekStart(end),-(weeks-1)*7),cols=[];
 for(let w=0;w<weeks;w++){const cells=[];for(let d=0;d<7;d++){const ds=addDays(start,w*7+d);if(ds>end){cells.push('<i class="hm fut"></i>');continue}const v=nurScore(ds).total,lv=v>=85?4:v>=60?3:v>=30?2:v>0?1:0;cells.push(`<i class="hm l${lv}" title="${ds}: ${v}"></i>`)}cols.push(`<div class="hmc">${cells.join('')}</div>`)}
 return`<div class="hmap" aria-label="Nur score heatmap">${cols.join('')}</div><div class="row between small mut" style="margin-top:6px"><span>${h(fdate(start))}</span><span class="hmleg">Less <i class="hm l0"></i><i class="hm l1"></i><i class="hm l2"></i><i class="hm l3"></i><i class="hm l4"></i> More</span><span>Today</span></div>`}


/* =========================================================
   Supplier & lead map (Work → Suppliers map)
   ========================================================= */
const CTRY=(window.NUR_COUNTRIES||[]).reduce((m,c)=>(m[c[0]]={iso:c[0],name:c[1],lat:c[2],lng:c[3],codes:c[4],ru:c[5]},m),{});
const ctryName=iso=>(CTRY[iso]||{}).name||(iso==='??'?'Unknown':iso);
const flag=iso=>iso&&iso!=='??'&&iso.length===2?`<img class="flag" src="https://flagcdn.com/w40/${iso.toLowerCase()}.png" alt="" loading="lazy" onerror="this.style.display='none'">`:'<span class="flag nf">🌐</span>';
const CITY={'hong kong':[114.17,22.31],'dushanbe':[68.787,38.56],'khujand':[69.622,40.283],'dubai':[55.27,25.2],'sharjah':[55.41,25.35],'abu dhabi':[54.37,24.45],'shenzhen':[114.06,22.54],'guangzhou':[113.26,23.13],'beijing':[116.4,39.9],'shanghai':[121.47,31.23],'moscow':[37.62,55.75],'tashkent':[69.24,41.3],'almaty':[76.89,43.24],'astana':[71.43,51.13],'bishkek':[74.6,42.87],'istanbul':[28.98,41.01],'tehran':[51.39,35.69],'kabul':[69.17,34.53],'karachi':[67.01,24.86],'lahore':[74.35,31.55],'delhi':[77.21,28.61],'mumbai':[72.88,19.08],'singapore':[103.82,1.35],'london':[-0.13,51.5],'berlin':[13.4,52.52],'warsaw':[21.01,52.23],'riyadh':[46.68,24.71],'jeddah':[39.19,21.49],'doha':[51.53,25.29],'kuwait city':[47.98,29.38],'baku':[49.87,40.41],'tbilisi':[44.79,41.72],'yerevan':[44.51,40.18],'ashgabat':[58.38,37.95],'minsk':[27.56,53.9],'kyiv':[30.52,50.45],'samarkand':[66.96,39.65],'bukhara':[64.42,39.77],'osh':[72.8,40.53],'kulob':[69.78,37.91],'bokhtar':[68.78,37.84]};
const HKD={'kwun tong':[114.225,22.311],'mong kok':[114.169,22.319],'tsim sha tsui':[114.172,22.298],'sham shui po':[114.162,22.33],'wan chai':[114.173,22.277],'central':[114.158,22.282],'kowloon bay':[114.212,22.323],'tsuen wan':[114.115,22.371],'kwai chung':[114.13,22.36],'sheung wan':[114.15,22.287],'causeway bay':[114.184,22.28],'yau ma tei':[114.17,22.312],'hung hom':[114.183,22.304],'tseung kwan o':[114.26,22.31],'lai chi kok':[114.148,22.337],'cheung sha wan':[114.155,22.336],'san po kong':[114.197,22.335],'sha tin':[114.188,22.383],'fo tan':[114.193,22.397],'kwai fong':[114.128,22.357],'jordan':[114.169,22.305],'prince edward':[114.168,22.325],'tuen mun':[113.977,22.391],'yuen long':[114.03,22.445],'aberdeen':[114.155,22.248],'chai wan':[114.237,22.265],'north point':[114.2,22.291],'quarry bay':[114.213,22.288],'kowloon':[114.18,22.32]};
const hsh=s=>{let x=0;for(const c of String(s))x=(x*31+c.charCodeAt(0))|0;return x};
function leadPos(L){if(L.lat&&L.lng)return[+L.lng,+L.lat];const j=hsh(L.id),jx=((j&1023)/1023-.5),jy=(((j>>10)&1023)/1023-.5),txt=((L.addr||'')+' '+(L.city||'')).toLowerCase();
 if(L.country==='HK'){for(const k in HKD)if(txt.includes(k)){const p=HKD[k];return[p[0]+jx*.012,p[1]+jy*.01]}return[114.17+jx*.06,22.31+jy*.04]}
 const c=CITY[(L.city||'').toLowerCase().trim()];if(c)return[c[0]+jx*.08,c[1]+jy*.06];const C=CTRY[L.country];if(C)return[C.lng+jx*1.2,C.lat+jy*.9];return[0,0]}
const tcase=x=>String(x||'').toLowerCase().replace(/(^|[\s-])\S/g,c=>c.toUpperCase());
function leadCity(L){if(L.country==='HK'&&L.district)return L.district;if(L.country==='AE'&&L.area)return L.area;if(L.country==='HK'){const t=((L.addr||'')+' '+(L.city||'')).toLowerCase();for(const k in HKD)if(k!=='kowloon'&&t.includes(k))return tcase(k);return t.includes('kowloon')?'Kowloon':'Hong Kong (other)'}const c=String(L.city||'').split(/[,;/]/)[0].trim();if(L.country==='US')return c?(L.state&&!c.includes('(')?c+', '+L.state:c):'USA (nationwide)';return c?tcase(c):'City not set'}
const LSTAT=[['New','#2563eb'],['Contacted','#f59e0b'],['Replied','#8b5cf6'],['Negotiating','#0ea5a4'],['Supplier ✓','#10b981'],['Not relevant','#94a3b8']];
const statColor=s=>(LSTAT.find(x=>x[0]===s)||LSTAT[0])[1];
const LPACKS=[['hk-tj','leads-seed.json','Hong Kong + Tajikistan'],['usa-2026-12','leads-usa.json','USA research'],['uae-2026-12','leads-uae.json','Dubai / UAE research'],['hk-2026-12','leads-hk.json','Hong Kong master research']];
const LD={map:null,ready:false,sel:'',city:'',hide:false,
 orig:new Map(),pv:0,ck:null,all:[],
 items(){const c=S.crm;if(this.ck&&this.ck[0]===c&&this.ck[1]===c.ov&&this.ck[2]===c.mine&&this.ck[3]===this.pv)return this.all;
  const ov=c.ov||{},out=[];for(const o of this.orig.values()){const d=ov[o.id];if(d&&d._del)continue;const x=Object.assign({},o);if(d)for(const k in d){if(d[k]===null)delete x[k];else x[k]=d[k]}out.push(x)}
  for(const m of c.mine||[])if(!this.orig.has(m.id)&&!m._del)out.push(m);this.all=out;this.ck=[c,c.ov,c.mine,this.pv];return out},
 diff(x){const o=this.orig.get(x.id);if(!o)return null;const d={};for(const k of new Set([...Object.keys(o),...Object.keys(x)])){const a=o[k],b=x[k];if(a===b)continue;if(typeof a==='object'||typeof b==='object'){if(JSON.stringify(a)===JSON.stringify(b))continue}d[k]=b===undefined?null:b}return d},
 commit(ids){const c=S.crm,ov=c.ov||(c.ov={});const list=ids?this.items().filter(x=>ids.includes(x.id)):this.items();for(const x of list){if(!this.orig.has(x.id))continue;const d=this.diff(x);if(d&&Object.keys(d).length)ov[x.id]=d;else delete ov[x.id]}save('crm')},
 inval(){this.ck=null},
 async seed(){if(this.seeding||this.loaded)return this.migrate();this.seeding=true;
  try{const got=await Promise.all(LPACKS.map(async([id,file])=>{try{const r=await fetch(file);return r.ok?await r.json():[]}catch(e){return[]}}));for(const a of got)for(const x of a)this.orig.set(x.id,x);this.pv++;this.loaded=true;this.migrate();leadLive()}catch(e){}this.seeding=false},
 migrate(){const c=S.crm,old=(S.leads&&S.leads.items)||[];if(c.migrated||!old.length||!this.orig.size)return;c.ov=c.ov||{};c.mine=c.mine||[];
  for(const x of old){if(this.orig.has(x.id)){if(!c.ov[x.id]){const o=this.orig.get(x.id),d={};for(const k of['status','log','fu','last','notes','upd'])if(x[k]!==undefined&&JSON.stringify(x[k])!==JSON.stringify(o[k]))d[k]=x[k];if(Object.keys(d).length)c.ov[x.id]=d}}else if(!c.mine.some(m=>m.id===x.id))c.mine.push(x)}c.migrated=true;this.inval();save('crm');leadLive()},
 filtered(loc=true){const f=ui.lf||{},q=(f.q||'').toLowerCase().trim(),td=today(),wk=Date.now()-7*864e5;return this.items().filter(L=>(!loc||!this.sel||L.country===this.sel)&&(!loc||!this.city||leadCity(L)===this.city)&&(!f.brand||(f.brand==='Other'?!/apple|iphone|samsung|galaxy/i.test((L.brands||'')+(L.products||'')+(L.models||'')):new RegExp(f.brand==='Apple'?'apple|iphone':'samsung|galaxy','i').test((L.brands||'')+' '+(L.products||'')+' '+(L.models||''))))&&(!f.status||(L.status||'New')===f.status)
  &&(!f.has||(f.has==='wa'?(L.wa||[]).length:f.has==='email'?(L.emails||[]).length:f.has==='prices'?(L.prices||[]).length:f.has==='phone'?(L.phones||[]).length+(L.wa||[]).length:f.has==='notes'?(L.log||[]).length||L.notes:1))
  &&(!f.kind||(L.ltype||'Supplier')===f.kind)&&(!f.tier||L.tier===f.tier)&&(!f.fu||(L.fu&&L.fu<=td))&&(!f.upd||(L.upd||0)>wk)
  &&(!q||[L.name,L.alt,L.city,L.addr,L.brands,L.products,L.models,L.contacts,L.notes,L.state,L.area,L.allbrands,(L.people||[]).map(x=>x.n+' '+(x.t||'')).join(' '),(L.log||[]).map(x=>x.t).join(' '),(L.phones||[]).join(' '),(L.wa||[]).join(' '),(L.emails||[]).join(' '),L.sid].join(' ').toLowerCase().includes(q)))},
 base(){return this.filtered(false)},
 byCountry(list){const m={};for(const L of list){const k=L.country||'??';m[k]=(m[k]||0)+1}return Object.entries(m).sort((a,b)=>b[1]-a[1])},
 byCity(iso){const m={};for(const L of this.base()){if(iso&&L.country!==iso)continue;const k=L.country+'|'+leadCity(L);(m[k]=m[k]||{iso:L.country,name:leadCity(L),ls:[]}).ls.push(L)}
  return Object.values(m).map(c=>{const ps=c.ls.map(leadPos);c.n=c.ls.length;c.pos=[ps.reduce((a,p)=>a+p[0],0)/ps.length,ps.reduce((a,p)=>a+p[1],0)/ps.length];return c}).sort((a,b)=>b.n-a.n)},
 geo(){const all=this.base(),bc=this.byCountry(all);
  return{c:{type:'FeatureCollection',features:bc.filter(([k])=>CTRY[k]).map(([k,n])=>{const C=CTRY[k],cp=CITY[(all.find(L=>L.country===k&&CITY[(L.city||'').toLowerCase()])||{}).city?.toLowerCase()];return{type:'Feature',properties:{iso:k,n,name:C.name},geometry:{type:'Point',coordinates:k==='HK'?[114.17,22.31]:[C.lng,C.lat]}}})},
   l:{type:'FeatureCollection',features:all.filter(L=>L.country&&L.country!=='??').map(L=>({type:'Feature',properties:{id:L.id,name:L.name,st:statColor(L.status),fresh:(L.upd||0)>Date.now()-864e5},geometry:{type:'Point',coordinates:leadPos(L)}}))}}},
 async initMap(){const el=$('#lmap');if(!el)return;if(this.map&&this.map.getContainer()===el.querySelector('.lcanvas'))return;
  try{if(!document.querySelector('link[href="maplibre-gl.css"]')){const l=document.createElement('link');l.rel='stylesheet';l.href='maplibre-gl.css';document.head.append(l)}await loadScript('maplibre-gl.js');for(let i=0;i<100&&!window.maplibregl;i++)await new Promise(r=>setTimeout(r,50));if(!window.maplibregl)throw 0;if(!$('#lmap')||(this.map&&this.map.getContainer()===el.querySelector('.lcanvas')))return}catch(e){el.querySelector('.lhint').textContent='The map needs internet the first time.';return}
  if(!navigator.onLine){el.querySelector('.lhint').textContent='Offline — the map needs internet. Your leads below still work.';}
  if(this.map){try{this.cam={center:this.map.getCenter(),zoom:this.map.getZoom()};this.map.remove()}catch(e){}}this.ready=false;this.mk=[];
  const dk=document.documentElement.dataset.theme==='dark';
  const m=this.map=new maplibregl.Map({container:el.querySelector('.lcanvas'),style:'https://tiles.openfreemap.org/styles/'+(dk?'dark':'liberty'),center:this.cam?this.cam.center:[62,30],zoom:this.cam?this.cam.zoom:innerWidth<700?1:1.7,attributionControl:{compact:true},dragRotate:false,pitchWithRotate:false,cooperativeGestures:false});
  m.doubleClickZoom.disable();m.on('error',e=>console.warn('map',e&&e.error&&e.error.message));m.touchZoomRotate.disableRotation();
  m.on('load',()=>{this.ready=true;this.draw()});m.on('moveend',()=>this.draw())},
 mk:[],
 draw(){const m=this.map;if(!m||!this.ready)return;for(const x of this.mk)x.remove();this.mk=[];if(this.hide)return;
  const z=m.getZoom(),g=this.geo(),add=(ll,el)=>{const k=new maplibregl.Marker({element:el,anchor:'center'}).setLngLat(ll).addTo(m);this.mk.push(k)};
  const bub=(n,cls)=>{const e=document.createElement('div');e.className='lbub '+(cls||'');const r=n>=1000?34:n>=200?28:n>=50?24:n>=10?20:17;e.style.width=e.style.height=r*2+'px';e.textContent=n>=1000?(n/1000).toFixed(1)+'k':n;return e};
  if((z>=4||this.sel)&&z<11){const gs=[];for(const c of this.byCity(z<4?this.sel:undefined)){if(c.iso==='??')continue;const pt=m.project(c.pos);const g2=gs.find(g=>Math.hypot(g.x-pt.x,g.y-pt.y)<64);if(g2){g2.cs.push(c)}else gs.push({x:pt.x,y:pt.y,cs:[c]})}
   for(const g2 of gs){const n=g2.cs.reduce((a,c)=>a+c.n,0);if(g2.cs.length===1){const c=g2.cs[0],e=bub(c.n,'city'+(this.city===c.name?' on':''));e.title=c.name+' · '+c.n+' leads';const lab=document.createElement('span');lab.className='lbl';lab.textContent=c.name;e.append(lab);
     e.addEventListener('click',ev=>{ev.stopPropagation();this.pickCity(c.iso,c.name,true)});add(c.pos,e)}
    else{const e=bub(n,'city grp'),pos=[g2.cs.reduce((a,c)=>a+c.pos[0]*c.n,0)/n,g2.cs.reduce((a,c)=>a+c.pos[1]*c.n,0)/n];e.title=g2.cs.map(c=>c.name+' '+c.n).join(', ');const lab=document.createElement('span');lab.className='lbl';lab.textContent=g2.cs.length+' areas';e.append(lab);
     e.addEventListener('click',ev=>{ev.stopPropagation();m.easeTo({center:pos,zoom:Math.min(z+1.5,10.9)})});add(pos,e)}}if(z<4)this.drawCountries(g,add,bub,this.sel);return}
  if(z<4){this.drawCountries(g,add,bub);return}
  const b=m.getBounds().toArray(),cell=z>=13?26:56,cl=[];
  for(const f of g.l.features){const c=f.geometry.coordinates;if(c[0]<b[0][0]-1||c[0]>b[1][0]+1||c[1]<b[0][1]-1||c[1]>b[1][1]+1)continue;const pt=m.project(c);let best=null,bd=cell*cell;for(const g2 of cl){const dx=g2.x-pt.x,dy=g2.y-pt.y,d=dx*dx+dy*dy;if(d<bd){bd=d;best=g2}}if(best){best.fs.push(f);const n=best.fs.length;best.x+=(pt.x-best.x)/n;best.y+=(pt.y-best.y)/n}else cl.push({x:pt.x,y:pt.y,fs:[f]})}
  const rad=n=>n<=1?10:n>=1000?36:n>=200?30:n>=50?26:n>=10?22:19;
  for(let again=true,guard=0;again&&guard<20;guard++){again=false;for(let i=0;i<cl.length;i++)for(let j=i+1;j<cl.length;j++){const A=cl[i],Bq=cl[j];if(Math.hypot(A.x-Bq.x,A.y-Bq.y)<rad(A.fs.length)+rad(Bq.fs.length)+6){const n=A.fs.length+Bq.fs.length;A.x=(A.x*A.fs.length+Bq.x*Bq.fs.length)/n;A.y=(A.y*A.fs.length+Bq.y*Bq.fs.length)/n;A.fs=A.fs.concat(Bq.fs);cl.splice(j,1);j--;again=true}}}
  for(const {fs} of cl){if(fs.length===1){const f=fs[0],e=document.createElement('div');e.className='ldot'+(f.properties.fresh?' fresh':'');e.style.background=f.properties.st;e.title=f.properties.name;
     if(z>=11){const t=document.createElement('span');t.textContent=f.properties.name;e.append(t)}
     e.addEventListener('click',ev=>{ev.stopPropagation();openLead(f.properties.id)});add(f.geometry.coordinates,e)}
   else{const lng=fs.reduce((a,f)=>a+f.geometry.coordinates[0],0)/fs.length,lat=fs.reduce((a,f)=>a+f.geometry.coordinates[1],0)/fs.length,e=bub(fs.length);
     e.addEventListener('click',ev=>{ev.stopPropagation();m.easeTo({center:[lng,lat],zoom:Math.min(z+2,16)})});add([lng,lat],e)}}},
 refresh(){this.draw()},
 applyHide(){this.draw()},
 pick(iso){this.sel=this.sel===iso?'':iso;this.city='';ui.llim=60;leadLive()},
 pickCity(iso,name,fly){const off=this.city===name&&this.sel===iso;this.sel=iso;this.city=off?'':name;ui.llim=60;paintLeads();this.draw();
  if(fly&&this.map){const c=this.byCity(iso).find(x=>x.name===name);if(off)this.focus(iso);else if(c)this.map.flyTo({center:c.pos,zoom:iso==='HK'?14:12})}},
 drawCountries(g,add,bub,skip){const m=this.map,mxn=Math.max(1,...g.c.features.map(f=>f.properties.n));for(const f of g.c.features){const p=f.properties;if(p.iso===skip)continue;const e=bub(p.n,this.sel===p.iso?'on':'');const t=Math.sqrt(p.n/mxn);e.style.background=`hsl(${215+t*10} ${70+t*20}% ${62-t*22}%)`;e.title=p.name+' · '+p.n+' leads — click to open its cities';const lab=document.createElement('span');lab.className='lbl';lab.textContent=p.name;e.append(lab);
   e.addEventListener('click',ev=>{ev.stopPropagation();if(this.sel!==p.iso)this.pick(p.iso);this.focus(p.iso)});add(f.geometry.coordinates,e)}},
 focus(iso){const C=CTRY[iso];if(!this.map)return;const ps=this.base().filter(L=>L.country===iso).map(leadPos).filter(p=>p[0]||p[1]);
  if(ps.length>1){const xs=ps.map(p=>p[0]),ys=ps.map(p=>p[1]);this.map.fitBounds([[Math.min(...xs),Math.min(...ys)],[Math.max(...xs),Math.max(...ys)]],{padding:innerWidth<700?40:70,maxZoom:iso==='HK'?10.5:8,duration:1200})}
  else if(C)this.map.flyTo({center:ps[0]||[C.lng,C.lat],zoom:iso==='HK'?10:5.2})}
};
window.NUR_LD=LD;
/* ---- supplier CRM extras: filters bar, pipeline, activity, messages ---- */
function touch(L,k,t){L.upd=Date.now();(L.log=L.log||[]).unshift({id:uid(),d:new Date().toISOString(),k,t});if(L.log.length>200)L.log.length=200}
function leadFilterBar(){const f=ui.lf||{},ch=(k,v,l)=>`<button class="chip ${(f[k]||'')===v?'on':''}" data-a="lf" data-k="${k}" data-v="${(f[k]||'')===v&&v?'':v}">${l}</button>`;const td=today(),due=LD.base().filter(L=>L.fu&&L.fu<=td).length;
 return`<div class="lfilters"><input id="lq" type="search" placeholder="Search company, address, phone, email, model, note…" value="${h(f.q||'')}" class="grow">
 <select data-c="lstatus" aria-label="Status filter" style="width:auto"><option value="">All statuses</option>${opt(LSTAT.map(x=>x[0]),f.status||'')}</select></div>
 <div class="lfrow"><span class="lfl">Brand</span>${['','Apple','Samsung','Other'].map(b=>`<button class="chip ${(f.brand||'')===b?'on':''}" data-a="lf" data-k="brand" data-v="${b}">${b||'All'}</button>`).join('')}</div>
 <div class="lfrow"><span class="lfl">Kind</span>${[...new Set(LD.items().filter(L=>!LD.sel||L.country===LD.sel).map(L=>L.ltype||'Supplier'))].slice(0,8).map(k=>ch('kind',k,({Supplier:'🏭 ',Reseller:'🏪 ',DAFZA:'✈ ',Mainland:'🏙 ','Free zone':'🏗 ','Licensed dealer':'📜 '}[k]||'')+k)).join('')}${ch('tier','1','Tier 1 · authorized')}${ch('tier','2','Tier 2 · big volume')}${ch('tier','3','Tier 3 · trader')}</div>
 <div class="lfrow"><span class="lfl">Has</span>${ch('has','wa','💬 WhatsApp')}${ch('has','phone','📞 Phone')}${ch('has','email','✉ Email')}${ch('has','prices','💲 Prices')}${ch('has','notes','📝 My notes')}</div>
 <div class="lfrow"><span class="lfl">Live</span>${ch('fu','1','⏰ Follow-up due'+(due?` <b class="lbadge">${due}</b>`:''))}${ch('upd','1','🟢 Updated this week')}${Object.values(f).some(Boolean)?`<button class="chip" data-a="lfclear">✕ Clear filters</button>`:''}</div>`}
function leadTabs(){const v=ui.lv||'list';return`<div class="lvt">${[['list','📋 List'],['board','🗂 Pipeline'],['activity','🕑 Activity']].map(([k,l])=>`<button class="${v===k?'on':''}" data-a="lview" data-v="${k}">${l}</button>`).join('')}<span class="grow"></span><span class="btn sm ghost filebtn">⬆ Import Excel / CSV<input type="file" accept=".xlsx,.xls,.csv" data-c="limport" multiple aria-label="Import leads"></span><button class="btn sm ghost" data-a="ladd">+ Add lead</button><button class="btn sm ghost" data-a="lexport">⬇ Export</button></div>`}
function leadBody(){const v=ui.lv||'list';if(v==='board')return leadBoard();if(v==='activity')return leadActivity();return leadRows()}
function leadBoard(){const list=LD.filtered(),td=today();
 return`<div class="lboard">${LSTAT.map(([st,c],i)=>{const cs=list.filter(L=>(L.status||'New')===st).sort((a,b)=>(a.fu||'9')<(b.fu||'9')?-1:1);return`<div class="lcol" style="--sc:${c}"><div class="lcolh"><b>${h(st)}</b><span>${cs.length}</span></div>
 ${cs.slice(0,40).map(L=>`<div class="lcard"><button class="lcardb" data-a="lopen" data-id="${h(L.id)}"><b>${h(L.name)}</b><span class="mut small">${flag(L.country)} ${h(leadCity(L))}</span>${L.fu?`<span class="small ${L.fu<=td?'due':''}">⏰ ${h(L.fu)}</span>`:''}</button>
 <div class="lmv">${i>0?`<button data-a="lmove" data-id="${h(L.id)}" data-v="${i-1}" aria-label="Move back">◀</button>`:'<span></span>'}${i<LSTAT.length-1?`<button data-a="lmove" data-id="${h(L.id)}" data-v="${i+1}" aria-label="Move forward">▶</button>`:''}</div></div>`).join('')}${cs.length>40?`<p class="mut small">+${cs.length-40} more — use filters</p>`:''}</div>`}).join('')}</div>`}
function leadActivity(){const ev=[];for(const L of LD.filtered())for(const e of L.log||[])ev.push([e,L]);ev.sort((a,b)=>a[0].d<b[0].d?1:-1);
 const ic={note:'📝',status:'🔁',contact:'📞',msg:'💬',fu:'⏰',edit:'✏️',add:'➕'};
 return ev.length?`<div class="lact">${ev.slice(0,120).map(([e,L])=>`<button class="lacti" data-a="lopen" data-id="${h(L.id)}"><span class="lai">${ic[e.k]||'•'}</span><span class="grow"><b>${h(L.name)}</b> <span class="mut small">${flag(L.country)} ${h(leadCity(L))}</span><br><span class="small">${h(e.t)}</span></span><span class="mut small">${h(ldt(e.d))}</span></button>`).join('')}</div>`:'<p class="empty">No activity yet. Notes, status changes and messages you send will appear here, newest first.</p>'}
const LTPL=[['intro_en','Intro — English',"Assalamu alaikum, {company} team.\n{meEN} We buy iPhone and Samsung smartphones wholesale (new/sealed and A-grade).\nCould you please share your current price list, available models & storage, MOQ and shipping/delivery to Dubai?\nThank you!"],
 ['intro_ru','Знакомство — Русский',"Ассаламу алейкум, {company}!\n{meRU} Мы закупаем оптом iPhone и Samsung (новые/запечатанные и A-grade).\nПришлите, пожалуйста, актуальный прайс, модели и память, минимальный заказ и доставку в Дубай.\nСпасибо!"],
 ['price','Price request',"Hello {company},\nPlease quote your best wholesale price for:\n- iPhone 16 / 16 Pro / 16 Pro Max (128/256GB)\n- Samsung Galaxy S25 / S25 Ultra\nQuantity: ___ pcs. Specs/region, warranty and delivery time please.\nThanks{meSig}"],
 ['follow','Follow-up',"Hello {company}, following up on my message from {last}. Do you have an updated price list this week? Thank you{meSig}"],
 ['forward','Forward to my team',"Supplier: {company}\nAddress: {address}\nPhone/WhatsApp: {phones}\nEmail: {emails}\nBrands/products: {products}\nStatus: {status}\nMy notes: {notes}"]];
function fillTpl(t,L){const me=(S.settings&&S.settings.name)||'';const last=(L.log||[]).find(e=>e.k==='msg'||e.k==='contact');
 return t.replace(/\{meEN\}/g,me?`My name is ${me}, I'm based in Dubai.`:"I'm based in Dubai.").replace(/\{meRU\}/g,me?`Меня зовут ${me}, я из Дубая.`:'Я из Дубая.').replace(/\{company\}/g,L.name||'').replace(/\{meSig\}/g,me?', '+me:'').replace(/\{me\}/g,me).replace(/\{last\}/g,last?ldt(last.d).slice(0,10):L.last||'last week').replace(/\{address\}/g,fullAddr(L)).replace(/\{phones\}/g,[...(L.wa||[]),...(L.phones||[])].join(', ')||'—').replace(/\{emails\}/g,(L.emails||[]).join(', ')||'—').replace(/\{products\}/g,[L.brands,L.products].filter(Boolean).join(' · ')||'—').replace(/\{status\}/g,L.status||'New').replace(/\{notes\}/g,[(L.log||[]).filter(e=>e.k==='note').slice(0,3).map(e=>e.t).join(' | '),L.notes].filter(Boolean).join(' | ')||'—')}
const ldt=d=>{const x=new Date(d);return isNaN(x)?'':x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0')+'-'+String(x.getDate()).padStart(2,'0')+' '+String(x.getHours()).padStart(2,'0')+':'+String(x.getMinutes()).padStart(2,'0')};
const lday=n=>{const t=new Date();t.setDate(t.getDate()+n);return t.getFullYear()+'-'+String(t.getMonth()+1).padStart(2,'0')+'-'+String(t.getDate()).padStart(2,'0')};
function fullAddr(L){return[L.addr,L.city&&!(L.addr||'').toLowerCase().includes(L.city.toLowerCase())?L.city:'',ctryName(L.country)].filter(Boolean).join(', ')}

function leadsSidebar(){const all=LD.base(),bc=LD.byCountry(all),mx=bc.length?bc[0][1]:1;
 if(LD.sel){const cs=LD.byCity(LD.sel),cm=cs.length?cs[0].n:1,tot=cs.reduce((a,c)=>a+c.n,0);
  return`<button class="lback" data-a="lpick" data-v="${LD.sel}">← All countries</button><div class="lctry">${flag(LD.sel)}<b>${h(ctryName(LD.sel))}</b><span>${tot} leads · ${cs.length} ${LD.sel==='HK'?'districts':LD.sel==='AE'?'areas':'cities'}</span></div>
  <div class="lch"><span>${LD.sel==='HK'?'DISTRICTS':LD.sel==='AE'?'AREAS':'CITIES'}</span><span>LEADS</span></div>${cs.map(c=>`<button class="lcr ${LD.city===c.name?'on':''}" data-a="lcity" data-v="${h(c.name)}"><span class="lcn"><span>📍 ${h(c.name)}</span><b>${c.n}</b></span><i style="--w:${(c.n/cm*100).toFixed(1)}%"></i></button>`).join('')}
  <div class="lch" style="margin-top:10px"><span>WHAT THEY SELL</span><span></span></div>${leadMix(LD.city?cs.find(c=>c.name===LD.city)?.ls||[]:cs.flatMap(c=>c.ls))}`}
 return`<div class="lch"><span>COUNTRIES</span><span>LEADS</span></div>${bc.map(([k,n])=>`<button class="lcr ${LD.sel===k?'on':''}" data-a="lpick" data-v="${k}"><span class="lcn">${flag(k)}<span>${h(ctryName(k))}</span><b>${n}</b></span><i style="--w:${(n/mx*100).toFixed(1)}%"></i></button>`).join('')||'<p class="empty">No leads yet — import an Excel file.</p>'}`}
function leadMix(ls){const n=ls.length||1,cnt=re=>ls.filter(L=>re.test([L.brands,L.products,L.models].join(' '))).length,
  rows=[['Apple / iPhone',cnt(/apple|iphone/i),'#111827'],['Samsung',cnt(/samsung|galaxy/i),'#1d4ed8'],['Xiaomi / Redmi',cnt(/xiaomi|redmi|poco/i),'#f97316'],['Laptops / PCs',cnt(/laptop|computer|pc\b|macbook/i),'#0ea5a4'],['Accessories',cnt(/accessor|charger|case|cable/i),'#8b5cf6'],['WhatsApp contact',ls.filter(L=>(L.wa||[]).length).length,'#10b981'],['Email',ls.filter(L=>(L.emails||[]).length).length,'#64748b'],['Has prices',ls.filter(L=>(L.prices||[]).length).length,'#d97706']];
 return rows.filter(r=>r[1]).map(([l,v,c])=>`<div class="lmix"><span>${l}</span><b>${v}</b><i style="--w:${(v/n*100).toFixed(1)}%;--c:${c}"></i></div>`).join('')}
function leadRows(){const list=LD.filtered(),lim=ui.llim||60;
 return`<div class="lrh"><b>${list.length}</b> ${LD.city?'in '+h(LD.city):LD.sel?'in '+h(ctryName(LD.sel)):'leads'}${LD.sel?` <button class="chip on" data-a="lpick" data-v="${LD.sel}">${flag(LD.sel)} ${h(ctryName(LD.sel))} ×</button>`:''}${LD.city?` <button class="chip on" data-a="lcity" data-v="${h(LD.city)}">📍 ${h(LD.city)} ×</button>`:''}</div>
 <div class="ltable">${list.slice(0,lim).map(L=>`<button class="lrow" data-a="lopen" data-id="${h(L.id)}"><span class="lnm"><b>${h(L.name)}</b><span class="mut small">${flag(L.country)} ${h(leadCity(L))}${L.sid?' · '+h(L.sid):''}</span></span>
 <span class="lfo small">${h(L.brands||'')}${L.brands&&L.products?' · ':''}<span class="mut">${h((L.products||L.type||'').slice(0,70))}</span></span>
 <span class="lct small">${(L.wa||[]).length?'<span class="tag t">WhatsApp</span>':''}${(L.phones||[]).length?'<span class="tag">📞</span>':''}${(L.emails||[]).length?'<span class="tag">✉</span>':''}${(L.prices||[]).length?'<span class="tag a">prices</span>':''}${L.tier?`<span class="tag tier t${h(L.tier)}">T${h(L.tier)}</span>`:''}</span>
 <span class="lst" style="--sc:${statColor(L.status)}">${h(L.status||'New')}</span></button>`).join('')||'<p class="empty">No leads match.</p>'}</div>
 ${list.length>lim?`<button class="btn ghost" style="margin-top:10px;width:100%" data-a="lmore">Show more (${list.length-lim} left)</button>`:''}`}
function leadLive(){const fb=$('#lfbar');if(fb){const a=document.activeElement&&document.activeElement.id==='lq';fb.innerHTML=leadFilterBar();bindLq();if(a){const q=$('#lq');q.focus();q.setSelectionRange(q.value.length,q.value.length)}}paintLeads();LD.draw()}
function bindLq(){const lq=$('#lq');if(lq&&!lq.dataset.b){lq.dataset.b=1;let t=null;lq.addEventListener('input',()=>{ui.lf=Object.assign(ui.lf||{},{q:lq.value});ui.llim=60;clearTimeout(t);t=setTimeout(()=>{paintLeads();LD.draw()},200)})}}
function paintLeads(){const s=$('#lside');if(s)s.innerHTML=leadsSidebar();const r=$('#lrows');if(r)r.innerHTML=leadBody();const st=$('#lstats');if(st)st.innerHTML=leadStats()}
function leadStats(){const all=LD.base(),list=all.filter(L=>(!LD.sel||L.country===LD.sel)&&(!LD.city||leadCity(L)===LD.city));return`<div class="ls on"><b>${list.length}</b><span>${LD.city?h(LD.city):LD.sel?h(ctryName(LD.sel)):'Leads'}</span></div><div class="ls"><b>${LD.sel?LD.byCity(LD.sel).length:LD.byCountry(all).length}</b><span>${LD.sel?(LD.sel==='HK'?'Districts':LD.sel==='AE'?'Areas':'Cities'):'Countries'}</span></div><div class="ls"><b>${list.filter(L=>(L.status||'New')==='New').length}</b><span>New</span></div><div class="ls"><b>${list.filter(L=>L.status==='Supplier ✓').length}</b><span>Suppliers ✓</span></div>`}
function leadsView(){LD.seed();const f=ui.lf||{};
 return`<div class="lmapcard card"><div class="lhead"><div><h3 style="margin:0">Supplier map</h3><div class="mut small">Electronics wholesalers · iPhone · Samsung</div></div><div class="lstats" id="lstats">${leadStats()}</div></div>
 <div class="lbody"><div class="lmapbox" id="lmap"><div class="lcanvas"></div><button class="lhide" data-a="lhide">${LD.hide?'👁 Show leads':'🙈 Hide leads'}</button><div class="lhint">Click a country → its cities → each lead</div>
 <div class="lzoom"><button data-a="lz" data-v="in" aria-label="Zoom in">+</button><button data-a="lz" data-v="out" aria-label="Zoom out">−</button><button data-a="lz" data-v="home" aria-label="Show the whole world">⌂</button></div></div>
 <aside class="lside" id="lside">${leadsSidebar()}</aside></div></div>
 <div class="card" style="margin-top:16px"><div id="lfbar">${leadFilterBar()}</div>${leadTabs()}<div id="lrows" style="margin-top:12px">${leadBody()}</div></div>`}
function openLead(id){const L=LD.items().find(x=>x.id===id);if(!L)return;const wa=n=>'https://wa.me/'+String(n).replace(/[^\d]/g,''),tel=n=>'tel:'+String(n).replace(/[^\d+]/g,'');
 const row=(l,v)=>v?`<div class="ldr"><span>${l}</span><div>${v}</div></div>`:'';const link=(u,t)=>httpsOnly(u)||/^http:/.test(u||'')?`<a href="${h(u)}" target="_blank" rel="noopener">${h(t||u.replace(/^https?:\/\/(www\.)?/,'').slice(0,40))}</a>`:h(u||'');
 const d=qSheet(L.name,`<div class="laddr"><span>📍 ${h(fullAddr(L))}</span><button class="chip" data-a="lcopy" data-v="${h(L.name+'\n'+fullAddr(L))}">Copy name + address</button></div><div class="ldhead">${flag(L.country)}<span>${h(leadCity(L))}, ${h(ctryName(L.country))}${L.sid?' · '+h(L.sid):''}</span><select data-c="lstat" data-id="${h(L.id)}" style="width:auto;margin-left:auto;border-color:${statColor(L.status)}">${opt(LSTAT.map(x=>x[0]),L.status||'New')}</select></div>
 <div class="lacts">${(L.wa||[]).map(n=>`<a class="btn sm" href="${wa(n)}" target="_blank" rel="noopener" title="${h((L.waP||{})[n]||'')}">💬 ${h(n)}${(L.waP||{})[n]?` <small>· ${h(String(L.waP[n]).split(' · ')[0].slice(0,28))}</small>`:''}</a>`).join('')}${(L.phones||[]).map(n=>`<a class="btn sm ghost" href="${tel(n)}" title="${h((L.phT||{})[n]||'')}">📞 ${h(n)}${(L.phT||{})[n]?` <small>· ${h(String(L.phT[n]).slice(0,22))}</small>`:''}</a>`).join('')}${(L.emails||[]).map(e=>`<a class="btn sm ghost" href="mailto:${h(e)}">✉ ${h(e)}</a>`).join('')}${L.web?`<a class="btn sm ghost" href="${h(/^https?:/.test(L.web)?L.web:'https://'+L.web)}" target="_blank" rel="noopener">🌐 Website</a>`:''}${L.gmap?`<a class="btn sm ghost" href="${h(L.gmap)}" target="_blank" rel="noopener">📍 Map</a>`:''}</div>
 <div class="ldet">${row('Kind',h([L.ltype,L.tier?'Tier '+L.tier:'',L.score?'score '+L.score+'/5':''].filter(Boolean).join(' · ')))}${row('Type',h(L.type))}${row('⚠ Check',h(L.warn))}${row('Area',h(L.area&&L.area!==L.addr?L.area:''))}${row('Building',h(L.building))}${row('Also listed as',h(L.alt))}${row('All brands',h(L.allbrands&&L.allbrands!==L.brands?L.allbrands:''))}${row('Condition',h(L.cond))}${row('Specs / markets',h(L.specs))}${row('Volume',h(L.volume))}${row('Customs records',h(L.customs))}${row('Evidence',h(L.evidence))}${row('Exports to',h(L.exportm))}${row('Dubai / UAE link',h(L.dubai))}${row('MOQ',h(L.moq))}${row('WeChat',h(L.wechat))}${row('Facebook',L.fb?link(L.fb,'Facebook'):'')}${row('Brands',h(L.brands))}${row('Products',h(L.products))}${row('Models',h(L.models))}${row('Stock',h([L.stock,L.grade].filter(Boolean).join(' · ')))}${row('Stock notes',h(L.stocknote))}${row('Price / MOQ',h(L.price))}${row('Shipping',h(L.ship))}
 ${row('Contacts',h(L.contacts))}${row('Hours',h(L.hours))}${row('Address',h(L.addr))}${row('Pickup',h(L.pickup&&L.pickup!==L.addr?L.pickup:''))}${row('Telegram',h(L.tg))}${row('Instagram',L.ig?link(L.ig.startsWith('@')?'https://instagram.com/'+L.ig.slice(1).split(/[;, ]/)[0]:L.ig,L.ig):'')}${row('LinkedIn',L.li?link(L.li,'LinkedIn'):'')}${row('Priority',h(L.prio))}${row('Research',h(L.outreach))}${row('Research notes',h(L.research))}${row('Found via',h(L.via))}${row('Sources',L.sources?String(L.sources).split(/\s*\n\s*/).filter(Boolean).slice(0,8).map(u=>/^https?:/.test(u)?link(u):h(u)).join('<br>'):'')}${row('Last contacted',h(L.last))}${row('Source',h(L.src))}</div>
 ${(L.people||[]).length?`<h3 style="margin-top:14px">👥 People (${L.people.length})</h3><div class="lppl">${L.people.map(p=>`<div class="lpp"><b>${h(p.n)}</b><span class="mut small">${h(p.t||'')}</span><span class="row" style="gap:4px;flex-wrap:wrap">${p.wa?`<a class="chip" href="${wa(p.wa)}" target="_blank" rel="noopener">💬 ${h(p.wa)}</a>`:''}${p.ph?`<a class="chip" href="${tel(p.ph)}">📞 ${h(p.ph)}</a>`:''}${p.em?`<a class="chip" href="mailto:${h(p.em)}">✉ ${h(p.em)}</a>`:''}${p.li&&/linkedin/.test(p.li)?`<a class="chip" href="${h(p.li)}" target="_blank" rel="noopener">in</a>`:''}</span></div>`).join('')}</div>`:''}
 ${(L.prices||[]).length?`<h3 style="margin-top:14px">Published prices</h3><div class="scroll"><table><thead><tr><th>Model</th><th>Storage</th><th>Variant</th><th class="n">Price</th><th>Date</th></tr></thead><tbody>${L.prices.map(p=>`<tr><td>${h(p.model)}</td><td>${h(p.storage)}</td><td class="small">${h(p.variant)}</td><td class="n"><b>${h(p.cur)} ${h(p.price)}</b></td><td class="small mut">${h(p.date)}</td></tr>`).join('')}</tbody></table></div>`:''}
 <div class="lsec"><h3>⏰ Follow-up</h3><div class="row"><input type="date" data-c="lfu" data-id="${h(L.id)}" value="${h(L.fu||'')}" style="width:auto" aria-label="Follow-up date">${[1,3,7].map(n=>`<button class="chip" data-a="lfuq" data-id="${h(L.id)}" data-v="${n}">+${n}d</button>`).join('')}${L.fu?`<button class="chip" data-a="lfuq" data-id="${h(L.id)}" data-v="0">Clear</button>`:''}</div></div>
 <div class="lsec"><h3>💬 Send a message</h3><div class="row" style="gap:6px;flex-wrap:wrap">${LTPL.map(t=>`<button class="chip ${(ui.ltpl||'intro_en')===t[0]?'on':''}" data-a="ltpl" data-id="${h(L.id)}" data-v="${t[0]}">${h(t[1])}</button>`).join('')}</div>
 <textarea id="lmsg" style="min-height:110px;margin-top:8px">${h(fillTpl((LTPL.find(t=>t[0]===(ui.ltpl||'intro_en'))||LTPL[0])[2],L))}</textarea>
 <div class="row" style="gap:6px;margin-top:8px;flex-wrap:wrap">${(L.wa||[]).length?(L.wa).map(n=>`<button class="btn sm" data-a="lsend" data-id="${h(L.id)}" data-k="wa" data-v="${h(n)}">💬 WhatsApp ${h(n)}</button>`).join(''):''}${(L.emails||[]).length?`<button class="btn sm ghost" data-a="lsend" data-id="${h(L.id)}" data-k="mail" data-v="${h(L.emails[0])}">✉ Email</button>`:''}<button class="btn sm ghost" data-a="lsend" data-id="${h(L.id)}" data-k="wa" data-v="">➡ Send to my team (WhatsApp)</button><button class="btn sm ghost" data-a="lsend" data-id="${h(L.id)}" data-k="share" data-v="">↗ Share / copy</button></div></div>
 <div class="lsec"><h3>📝 Notes & history</h3><form class="f" data-f="lnote" data-id="${h(L.id)}"><label class="w"><textarea name="t" maxlength="2000" placeholder="What did they say? Prices, models, payment terms, next step…" style="min-height:64px"></textarea></label><button class="btn sm">Add note</button></form>
 <div class="ltl">${(L.log||[]).map(e=>`<div class="ltli k-${h(e.k)}"><span class="mut small">${h(ldt(e.d))}</span><div>${h(e.t)}</div>${e.k==='note'?`<button class="x" data-a="lnotedel" data-id="${h(L.id)}" data-v="${h(e.id)}" aria-label="Delete note">×</button>`:''}</div>`).join('')}${L.notes?`<div class="ltli"><span class="mut small">Imported note</span><div>${h(L.notes)}</div></div>`:''}${!(L.log||[]).length&&!L.notes?'<p class="mut small">No notes yet.</p>':''}</div></div>
 <div class="row" style="margin-top:12px"><button class="btn sm" data-a="lcontacted" data-id="${h(L.id)}">✓ Contacted today</button><button class="btn sm ghost" data-a="ledit" data-id="${h(L.id)}">Edit</button><button class="btn sm ghost" data-a="lfocus" data-v="${h(L.country)}">Show on map</button>${L.dz?`<button class="btn sm ghost" data-a="dzgo2" data-v="${h(L.dz)}">🏢 DAFZA ${h(L.dz)}</button>`:''}<span class="grow"></span><button class="btn sm ghost" data-a="ldel" data-id="${h(L.id)}">Delete</button></div>`);d.classList.add('ldrawer')}
function leadForm(L){L=L||{};qSheet(L.id?'Edit lead':'Add a lead',`<form class="f" data-f="lsave" data-id="${h(L.id||'')}"><label class="w">Company name<input name="name" required maxlength="140" value="${h(L.name||'')}"></label>
 <label>Country<select name="country">${opt([['??','Unknown'],...Object.values(CTRY).sort((a,b)=>a.name<b.name?-1:1).map(c=>[c.iso,c.name])],L.country||(LD.sel||'??'))}</select></label><label>City<input name="city" value="${h(L.city||'')}"></label>
 <label class="w">Address<input name="addr" value="${h(L.addr||'')}"></label><label>Type<input name="type" value="${h(L.type||'')}" placeholder="Wholesale / distributor"></label><label>Brands<input name="brands" value="${h(L.brands||'')}" placeholder="Apple, Samsung"></label>
 <label class="w">Products / models<input name="products" value="${h(L.products||'')}"></label><label>WhatsApp (comma)<input name="wa" value="${h((L.wa||[]).join(', '))}"></label><label>Phones (comma)<input name="phones" value="${h((L.phones||[]).join(', '))}"></label>
 <label>Emails (comma)<input name="emails" value="${h((L.emails||[]).join(', '))}"></label><label>Website<input name="web" value="${h(L.web||'')}"></label><label>Contact person<input name="contacts" value="${h(L.contacts||'')}"></label><label>Price / MOQ<input name="price" value="${h(L.price||'')}"></label>
 <label>Status<select name="status">${opt(LSTAT.map(x=>x[0]),L.status||'New')}</select></label><label>Priority<select name="prio">${opt(['','High','Medium','Low'],L.prio||'')}</select></label><label class="w">Notes<textarea name="notes" style="min-height:60px">${h(L.notes||'')}</textarea></label><button class="btn">Save lead</button></form>`)}
/* ---------- import any Excel / CSV of leads ---------- */
const LCOLS=[['name',/^(business|company|supplier|shop|store)?\s*name$|^company$|^supplier$|business name|company name/i],['country',/^country$|страна/i],['city',/^city$|город/i],['addr',/address|location|адрес/i],['type',/channel|^type$|b2b|business type/i],['brands',/brand/i],['products',/product|focus|categor|main products/i],['models',/model/i],['wa',/whats\s*app/i],['phones',/phone|tel|mobile|calling|телефон/i],['emails',/e-?mail|почта/i],['web',/website|^site$|^url$|web/i],['tg',/telegram/i],['ig',/instagram/i],['li',/linkedin/i],['gmap',/google maps|^map/i],['contacts',/contact (name|person)|public contact|contact names|^contact$/i],['hours',/hours/i],['ship',/ship|dubai/i],['price',/price|moq|quote/i],['notes',/note|remark|comment/i],['prio',/priority/i],['stock',/stock/i],['sid',/supplier id|^id$/i]];
async function importLeads(files){try{await loadScript('xlsx.full.min.js')}catch(e){return toast('Import needs internet the first time')}let added=0,upd=0;
 for(const file of files){const wb=XLSX.read(await file.arrayBuffer(),{type:'array'});const fileCountry=guessCountry(file.name);
  for(const sn of wb.SheetNames){const rows=XLSX.utils.sheet_to_json(wb.Sheets[sn],{header:1,defval:''});let hi=-1,best=0;
   for(let i=0;i<Math.min(12,rows.length);i++){const sc=rows[i].filter(c=>LCOLS.some(([,re])=>re.test(String(c).trim()))).length;if(sc>best){best=sc;hi=i}}
   if(hi<0||best<2)continue;const hdr=rows[hi].map(c=>String(c).trim()),map={};hdr.forEach((c,i)=>{const m=LCOLS.find(([k,re])=>re.test(c)&&!(k in map&&k!=='wa'&&k!=='phones'));if(m){(map[m[0]]=map[m[0]]||[]).push(i)}});
   if(!map.name)continue;const shCountry=guessCountry(sn)||fileCountry;
   for(const r of rows.slice(hi+1)){const g=k=>(map[k]||[]).map(i=>String(r[i]??'').trim()).filter(Boolean),one=k=>g(k).join(' · '),name=one('name');if(!name)continue;
    const nums=k=>[...new Set(g(k).flatMap(v=>v.match(/\+?\d[\d\s()-]{6,}\d/g)||[]).map(x=>x.trim()))];const em=[...new Set(g('emails').flatMap(v=>v.match(/[\w.+-]+@[\w-]+\.[\w.-]+/g)||[]))];
    const ph=nums('phones'),wa=nums('wa'),country=(()=>{const c=one('country');if(c){const f=Object.values(CTRY).find(x=>x.name.toLowerCase()===c.toLowerCase()||x.iso===c.toUpperCase()||x.ru.toLowerCase()===c.toLowerCase());if(f)return f.iso}return shCountry||countryFromPhone(ph[0]||wa[0])||countryFromCity(one('city'))||'??'})();
    const L={id:one('sid')||('L-'+Math.abs(hsh(name+country)).toString(36)),sid:one('sid'),name,country,city:one('city'),addr:one('addr'),type:one('type'),brands:one('brands'),products:one('products'),models:one('models'),wa,phones:ph,emails:em,web:g('web')[0]||'',tg:one('tg'),ig:one('ig'),li:g('li')[0]||'',gmap:g('gmap')[0]||'',contacts:one('contacts'),hours:one('hours'),ship:one('ship'),price:one('price'),notes:one('notes'),prio:one('prio'),stock:one('stock'),status:'New',src:file.name+' · '+sn,added:today()};
    for(const k in L)if(L[k]===''||(Array.isArray(L[k])&&!L[k].length))delete L[k];
    const items=LD.items(),ex=items.find(x=>x.id===L.id||(x.name.toLowerCase()===name.toLowerCase()&&x.country===country));
    if(ex){Object.assign(ex,mergeData(ex,Object.fromEntries(Object.entries(L).filter(([k])=>k!=='status'&&k!=='id'))));upd++}else{S.crm.mine.push(L);LD.inval();added++}}}}
 LD.commit();LD.refresh();toast(`Imported: ${added} new, ${upd} updated`)}
function guessCountry(s){s=String(s||'').toLowerCase().replace(/[_-]+/g,' ');const hits=Object.values(CTRY).filter(c=>c.name.length>3&&s.includes(c.name.toLowerCase()));if(hits.length)return hits.sort((a,b)=>b.name.length-a.name.length)[0].iso;if(/\buae\b|dubai/.test(s))return'AE';return''}
function countryFromPhone(p){p=String(p||'').replace(/[^\d+]/g,'');if(!p.startsWith('+'))return'';let best='',bl=0;for(const c of Object.values(CTRY))for(const code of c.codes||[]){const cc=code.replace(/[^\d+]/g,'');if(cc&&p.startsWith(cc)&&cc.length>bl){best=c.iso;bl=cc.length}}return best}
function countryFromCity(c){c=String(c||'').toLowerCase().trim();const m={'hong kong':'HK','dushanbe':'TJ','khujand':'TJ','dubai':'AE','sharjah':'AE','shenzhen':'CN','guangzhou':'CN','moscow':'RU','tashkent':'UZ','almaty':'KZ','istanbul':'TR'};return m[c]||''}


/* =========================================================
   DAFZA map v2 — verified companies by building / wing / floor / warehouse
   ========================================================= */
const DZC={A:'#e11d48',B:'#f97316',C:'#eab308',D:'#84cc16',E:'#10b981',F:'#06b6d4',G:'#3b82f6',H:'#6366f1',I:'#a855f7',J:'#ec4899',K:'#78716c'};
const DZS={verified:['✅','Confirmed','#15803d','Two independent sources give the same address'],listed:['🟢','Listed','#16a34a','A public directory (Kadorf or 2GIS) lists this address'],single:['🟡','Only in your file','#ca8a04','Not found on Kadorf or 2GIS — only your research file gives this address'],conflict:['⚠️','Sources disagree','#ea580c','Sources give different addresses — check before visiting'],outside:['❌','Not in DAFZA?','#dc2626','Another source places it outside DAFZA'],none:['❔','Unit unknown','#64748b','No building or unit published']};
const DZSRC={kadorf:'Kadorf','2gis':'2GIS',research:'Your file'};
const FLN=f=>f==='G'?'Ground floor':f==='M'?'Mezzanine':f?`Floor ${f}`:'Floor not given';
const DZ={data:null,map:null,ready:false,sel:'',wing:'',mk:[],sat:true,
 async load(){if(this.data||this.loading)return;this.loading=true;try{const r=await fetch('dafza.json');const d=await r.json();this.data=d;this.B={};for(const b of d.B)this.B[b.code]=b;this.at={};for(const c of d.C){c._cat=this.cat([c.pr,c.kp,c.rb,c.ty,c.n,c.bm].join(' '));c._t=[c.n,c.alt,(c.aka||[]).join(' '),c.pr,c.kp,c.rb,c.ty,(c.ph||[]).join(' '),(c.wa||[]).join(' '),(c.em||[]).join(' '),(c.web||[]).join(' ')].join(' ').toLowerCase();for(const p of c.pl)(this.at[p.b]=this.at[p.b]||[]).push([c,p])}}catch(e){toast('DAFZA data needs internet the first time')}this.loading=false;dzPaint(true);if(this.ready)this.home(0);this.draw()},
 cat(t){t=String(t||'').toLowerCase();if(/mobile|phone|electronic|gadget|laptop|tablet|computer|\bpc\b|telecom|accessor|apple|iphone|samsung|smart ?watch|consumer electronics|it products|gsm|wireless|cellular/.test(t))return'tech';if(/cargo|logistic|freight|shipping|courier|warehous|customs|forwarding/.test(t))return'log';return'other'},
 ok(c){const f=ui.dzf||{},q=(f.q||'').toLowerCase().trim();return(f.am||!c.am)&&(!f.cat||c._cat===f.cat)&&(!f.cf||c.cf===f.cf)&&(!q||c._t.includes(q))},
 rows(code){return(this.at[code]||[]).filter(([c])=>this.ok(c))},
 stats(){const C=this.data?this.data.C.filter(c=>!c.am):[];const by=k=>C.filter(c=>c.cf===k).length;return{all:C.length,tech:C.filter(c=>c._cat==='tech').length,v:by('verified'),l:by('listed'),s:by('single'),x:by('conflict')+by('outside'),n:by('none'),placed:C.filter(c=>c.pl.length).length}},
 style(){return this.sat?{version:8,sources:{sat:{type:'raster',tiles:['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],tileSize:256,maxzoom:19,attribution:'Imagery © Esri, Maxar, Earthstar Geographics'}},layers:[{id:'sat',type:'raster',source:'sat'}]}:'https://tiles.openfreemap.org/styles/liberty'},
 async initMap(){const el=$('#dzmap');if(!el)return;if(this.map&&this.map.getContainer()===el.querySelector('.lcanvas'))return;
  try{if(!document.querySelector('link[href="maplibre-gl.css"]')){const l=document.createElement('link');l.rel='stylesheet';l.href='maplibre-gl.css';document.head.append(l)}await loadScript('maplibre-gl.js');for(let i=0;i<100&&!window.maplibregl;i++)await new Promise(r=>setTimeout(r,50));if(!window.maplibregl)throw 0}catch(e){return}
  if(!$('#dzmap'))return;if(this.map){try{this.map.remove()}catch(e){}}this.ready=false;this.mk=[];
  const m=this.map=new maplibregl.Map({container:el.querySelector('.lcanvas'),style:this.style(),center:[55.3685,25.2622],zoom:innerWidth<700?15.3:16.2,maxZoom:19.5,attributionControl:{compact:true},dragRotate:false,pitchWithRotate:false});
  m.touchZoomRotate.disableRotation();m.on('load',()=>{this.ready=true;this.home(0);this.draw()});m.on('zoomend',()=>this.draw());this.load()},
 home(dur=1000){const m=this.map;if(!m||!this.data)return;const ps=this.data.B.map(b=>b.p);m.fitBounds([[Math.min(...ps.map(p=>p[1])),Math.min(...ps.map(p=>p[0]))],[Math.max(...ps.map(p=>p[1])),Math.max(...ps.map(p=>p[0]))]],{padding:innerWidth<700?20:40,duration:dur})},
 draw(){const m=this.map;if(!m||!this.ready||!this.data)return;for(const x of this.mk)x.remove();this.mk=[];const z=m.getZoom(),f=ui.dzf||{},filt=f.q||f.cat||f.cf;
  const add=(ll,el)=>{this.mk.push(new maplibregl.Marker({element:el,anchor:'center'}).setLngLat(ll).addTo(m))};
  const comps={};for(const b of this.data.B)if(b.kind==='warehouse')(comps[b.comp]=comps[b.comp]||[]).push(b.p);
  if(z<17.2)for(const[c,ps]of Object.entries(comps)){const e=document.createElement('div');e.className='dzcomp';e.style.setProperty('--c',DZC[c]);e.textContent='Compound '+c;add([ps.reduce((a,p)=>a+p[1],0)/ps.length,ps.reduce((a,p)=>a+p[0],0)/ps.length],e)}
  for(const b of this.data.B){const all=(this.at[b.code]||[]).filter(([c])=>!c.am||f.am),rs=this.rows(b.code),n=rs.length,e=document.createElement('button');e.type='button';
   const vshare=all.length?all.filter(([c])=>c.cf==='verified'||c.cf==='listed').length/all.length:0,tech=all.some(([c])=>c._cat==='tech');
   if(b.kind==='office'){e.className='dzoff'+(this.sel===b.code?' on':'')+(filt&&!n?' dim':'');e.style.setProperty('--v',(vshare*100).toFixed(0)+'%');e.innerHTML=`<b>${b.code}</b><span>${n}</span><i></i>`}
   else{if(z<16.4&&!all.length&&this.sel!==b.code)continue;e.className='dzwh'+(this.sel===b.code?' on':'')+(filt&&!n?' dim':'')+(all.length?' has':'')+(tech?' tech':'')+(b.est?' est':'');e.style.setProperty('--c',DZC[b.comp]||'#64748b');e.innerHTML=z>=17.2?`${b.code}${all.length?`<i>${n}</i>`:''}`:(all.length?`${n}`:'');if(z<17.2)e.classList.add('sm')}
   e.title=`${b.kind==='office'?b.code+' Building':'Warehouse '+b.code} · ${all.length} companies`+(all.length?` (${Math.round(vshare*100)}% confirmed or listed)`:'');e.addEventListener('click',ev=>{ev.stopPropagation();this.pick(b.code,true)});add([b.p[1],b.p[0]],e)}},
 pick(code,fly,keep){if(!keep)this.sel=this.sel===code?'':code;else this.sel=code;this.wing='';ui.dzv='';dzPaint();this.draw();const b=this.B[code];if(fly&&b&&this.sel&&this.map)this.map.flyTo({center:[b.p[1],b.p[0]],zoom:Math.max(this.map.getZoom(),b.kind==='office'?17.4:18.2),duration:900});if(this.sel&&innerWidth<900)$('#dzside')?.scrollIntoView({behavior:'smooth',block:'start'})}
};
window.NUR_DZ=DZ;
const dzBadge=cf=>{const s=DZS[cf]||DZS.none;return`<span class="dzb" style="--k:${s[2]}" title="${h(s[3])}">${s[0]} ${s[1]}</span>`};
function dzIcons(c){const n=k=>(c[k]||[]).length;return[(n('wa')?'<span class="tag t">WhatsApp</span>':''),(n('ph')?'<span class="tag">📞</span>':''),(n('li')?'<span class="tag li">in</span>':''),(n('ig')?'<span class="tag ig">IG</span>':''),(n('fb')?'<span class="tag fb">f</span>':''),(n('web')?'<span class="tag">🌐</span>':''),(n('em')?'<span class="tag">✉</span>':'')].join('')}
const dzWhere=p=>p.k==='o'?`${p.b}${p.w||''}${p.u?' · Office '+p.u:''}${p.f?' · '+FLN(p.f):''}`:`Warehouse ${p.b}${p.r?' · Row '+p.r:''}`;
function dzRow(c,p){return`<button class="dzrow c-${c._cat}" data-a="dzco" data-id="${c.i}"><span class="dzrt"><b>${h(c.n)}</b>${dzBadge(c.cf)}</span><span class="small mut">${h(p?(p.k==='o'?(p.u?'Office '+p.u:'Unit not given'):(p.r?'Row '+p.r:'')):'')}${p&&p.k==='o'&&p.u?' · ':''}${h(String(c.pr||c.kp||c.rb||c.ty||'').slice(0,70))}</span><span class="lct">${c.L?'<span class="tag a">my lead</span>':''}${dzIcons(c)}</span></button>`}
function dzSide(){const D=DZ;if(!D.data)return'<p class="mut">Loading DAFZA data…</p>';
 if(ui.dzv==='unplaced'){const L=D.data.C.filter(c=>!c.am&&(!c.pl.length||c.cf==='outside')&&D.ok(c));return`<button class="lback" data-a="dzview" data-v="">← All buildings</button><div class="dzbh" style="--c:#64748b"><b>Not on the map (${L.length})</b><span>No unit published, or another source places them outside DAFZA</span></div><div class="dzlist" style="margin-top:8px">${L.map(c=>dzRow(c,null)).join('')||'<p class="empty">None match.</p>'}</div>`}
 if(D.sel&&D.B[D.sel]){const b=D.B[D.sel],all=D.rows(b.code),ll=b.p[0]+','+b.p[1];
  const wings=[...new Set(all.map(([,p])=>p.w||''))].sort();const vis=all.filter(([,p])=>!D.wing||(p.w||'')===(D.wing==='-'?'':D.wing));
  const cnt=k=>all.filter(([c])=>c.cf===k).length;
  let list='';if(b.kind==='office'){const fl={};for(const r of vis)(fl[r[1].f||'?']=fl[r[1].f||'?']||[]).push(r);const order=Object.keys(fl).sort((a,b2)=>(a==='G'?-2:a==='M'?-1:a==='?'?99:+a)-(b2==='G'?-2:b2==='M'?-1:b2==='?'?99:+b2));
   list=order.map(f=>`<div class="dzfl"><div class="dzflh"><b>${FLN(f==='?'?'':f)}</b><span>${fl[f].length}</span></div>${fl[f].sort((x,y)=>String(x[1].u||'zz').localeCompare(String(y[1].u||'zz'),undefined,{numeric:true})).map(([c,p])=>dzRow(c,p)).join('')}</div>`).join('')}
  else list=vis.map(([c,p])=>dzRow(c,p)).join('');
  return`<button class="lback" data-a="dzpick" data-v="${b.code}">← All buildings</button>
  <div class="dzbh" style="--c:${b.kind==='office'?'#2463eb':DZC[b.comp]}"><b>${h(b.kind==='office'?'DAFZA '+b.code+' Building':'Warehouse '+b.code)}</b><span>${b.kind==='office'?`Office tower · ${b.fl||'?'} floors · Al Quds street${wings.filter(Boolean).length?' · wings '+wings.filter(Boolean).join(', '):''}`:`Warehouse / LIU unit · Compound ${b.comp} · ${h(b.road)}${b.est?' · position estimated between neighbouring units':''}`}</span></div>
  <div class="dzsum"><span>${all.length} companies</span><span style="color:#15803d">✅ ${cnt('verified')}</span><span style="color:#16a34a">🟢 ${cnt('listed')}</span><span style="color:#ca8a04">🟡 ${cnt('single')}</span>${cnt('conflict')?`<span style="color:#ea580c">⚠️ ${cnt('conflict')}</span>`:''}</div>
  ${b.kind==='office'&&wings.length>1?`<div class="chips dzw">${['',...wings.map(w=>w||'-')].map(w=>`<button class="chip ${D.wing===w?'on':''}" data-a="dzwing" data-v="${w}">${w===''?'All wings':w==='-'?'Wing not given':b.code+w} <b>${w===''?all.length:all.filter(([,p])=>(p.w||'')===(w==='-'?'':w)).length}</b></button>`).join('')}</div>`:''}
  <div class="row" style="gap:6px;flex-wrap:wrap;margin:8px 0">${b.id?`<a class="chip" href="https://2gis.ae/dubai/geo/${b.id}/tab/photos" target="_blank" rel="noopener">📷 Photos</a><a class="chip" href="https://2gis.ae/dubai/geo/${b.id}" target="_blank" rel="noopener">2GIS</a>`:''}<a class="chip" href="https://www.google.com/maps/search/?api=1&query=${ll}" target="_blank" rel="noopener">📍 Maps</a><a class="chip" href="https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${ll}" target="_blank" rel="noopener">👁 Street View</a></div>
  <div class="dzlist">${list||'<p class="empty">No companies match.</p>'}</div>`}
 const offs=D.data.B.filter(b=>b.kind==='office').sort((a,b)=>a.code.localeCompare(b.code,undefined,{numeric:true})),comps={};for(const b of D.data.B)if(b.kind==='warehouse')(comps[b.comp]=comps[b.comp]||[]).push(b);
 const wl=code=>{const r=D.rows(code),w={};r.forEach(([,p])=>{const k=p.w||'';w[k]=(w[k]||0)+1});return Object.entries(w).sort().map(([k,n])=>`<i>${k?code+k:code}: ${n}</i>`).join('')};
 const off=b=>{const r=D.rows(b.code);if(!r.length&&((ui.dzf||{}).q||(ui.dzf||{}).cat||(ui.dzf||{}).cf))return'';const v=r.filter(([c])=>c.cf==='verified'||c.cf==='listed').length;return`<button class="lcr dzbr" data-a="dzpick" data-v="${b.code}"><span class="lcn"><span><i class="dzdot" style="--c:#2463eb"></i>${b.code} Building</span><b>${r.length}</b></span><span class="dzwl">${wl(b.code)}</span><i style="--w:${r.length?(v/r.length*100).toFixed(0):0}%" title="${v} confirmed or listed"></i></button>`};
 const unpl=D.data.C.filter(c=>!c.am&&(!c.pl.length||c.cf==='outside')&&D.ok(c)).length;
 return`<div class="lch"><span>OFFICE BUILDINGS · BY WING</span><span>COMPANIES</span></div>${offs.map(off).join('')}
 ${Object.keys(comps).sort().map(c=>{const ws=comps[c].sort((a,b)=>a.num-b.num),items=ws.map(b=>[b,D.rows(b.code).length]).filter(x=>x[1]);const tot=items.reduce((a,x)=>a+x[1],0);return items.length?`<div class="lch" style="margin-top:10px"><span><i class="dzdot" style="--c:${DZC[c]}"></i>COMPOUND ${c} · ${h(ws[0].road)}</span><span>${tot}</span></div><div class="dzwhs">${items.map(([b,n])=>`<button class="chip" data-a="dzpick" data-v="${b.code}" style="--c:${DZC[c]}">${b.code}${b.est?'*':''} <b>${n}</b></button>`).join('')}</div>`:''}).join('')}
 <button class="btn sm ghost" style="width:100%;margin-top:12px" data-a="dzview" data-v="unplaced">❔ Not on the map: ${unpl} companies</button>`}
function dzStats(){const s=DZ.data?DZ.stats():{all:0,tech:0,v:0,l:0,s:0,x:0,n:0};return`<div class="ls on"><b data-n="${s.all}">${s.all}</b><span>Companies</span></div><div class="ls"><b data-n="${s.v}" style="color:#15803d">${s.v}</b><span>✅ Confirmed</span></div><div class="ls"><b data-n="${s.l}" style="color:#16a34a">${s.l}</b><span>🟢 Listed</span></div><div class="ls"><b data-n="${s.s}" style="color:#ca8a04">${s.s}</b><span>🟡 Only your file</span></div><div class="ls"><b data-n="${s.x}" style="color:#ea580c">${s.x}</b><span>⚠️ Check</span></div><div class="ls"><b data-n="${s.tech}">${s.tech}</b><span>📱 Phones & tech</span></div>`}
function dzCount(){document.querySelectorAll('#dzstats b[data-n]').forEach(b=>{const n=+b.dataset.n,t0=performance.now();const step=t=>{const k=Math.min(1,(t-t0)/700);b.textContent=Math.round(n*(1-Math.pow(1-k,3)));if(k<1)requestAnimationFrame(step)};requestAnimationFrame(step)})}
function dzPaint(anim){const a=$('#dzside');if(a)a.innerHTML=dzSide();const s=$('#dzstats');if(s){s.innerHTML=dzStats();if(anim)dzCount()}const f=$('#dzfil');if(f)f.innerHTML=dzFilters()}
function dzFilters(){const f=ui.dzf||{};return['','tech','log','other'].map(c=>`<button class="chip ${(f.cat||'')===c?'on':''}" data-a="dzcat" data-v="${c}">${{'':'All',tech:'📱 Phones & electronics',log:'🚚 Logistics',other:'🏭 Other'}[c]}</button>`).join('')+'<span class="dzsep"></span>'+['','verified','listed','single','conflict','outside'].map(k=>`<button class="chip ${(f.cf||'')===k?'on':''}" data-a="dzcf" data-v="${k}">${k?DZS[k][0]+' '+DZS[k][1]:'Any status'}</button>`).join('')+`<button class="chip ${f.am?'on':''}" data-a="dzam">☕ Cafés, banks…</button>`}
function dafzaView(){DZ.load();return`<div class="lmapcard card"><div class="lhead"><div><h3 style="margin:0">DAFZA — Dubai Airport Free Zone</h3><div class="mut small">Every office block (by wing & floor) and warehouse unit · each company checked against Kadorf, 2GIS and your file</div></div><div class="lstats" id="dzstats">${dzStats()}</div></div>
 <div class="dzbar"><div class="dzqw"><input id="dzq" type="search" autocomplete="off" placeholder="Find a company, phone, unit or product…" value="${h((ui.dzf||{}).q||'')}"><div id="dzsug" class="dzsug"></div></div><div class="chips" id="dzfil">${dzFilters()}</div></div>
 <div class="lbody"><div class="lmapbox" id="dzmap"><div class="lcanvas"></div><button class="lhide" data-a="dzsat">${DZ.sat?'🗺 Street map':'🛰 Satellite'}</button>
 <div class="lzoom"><button data-a="dzz" data-v="in" aria-label="Zoom in">+</button><button data-a="dzz" data-v="out" aria-label="Zoom out">−</button><button data-a="dzz" data-v="home" aria-label="Whole free zone">⌂</button></div>
 <div class="dzleg"><span><i class="dzoffi"></i>Office block · green bar = share confirmed or listed</span><span><i class="dzwhi"></i>Warehouse (colour = compound)</span><span><i class="dzwhi tech"></i>Phones & tech inside</span><span><i class="dzwhi est"></i>Position estimated</span></div></div>
 <aside class="lside" id="dzside">${dzSide()}</aside></div>
 <p class="mut small" style="padding:8px 14px">Checked ${h(DZ.data?DZ.data.date:'6 Dec 2026')}: all 2,039 Kadorf company pages, every DAFZA building on 2GIS plus 2GIS name and phone searches, and your DAFZA file. Office codes like 4WA = building 4W, wing A. Warehouse codes like F12 = Compound F, unit 12.</p></div>`}
function dzCo(id){const c=DZ.data.C.find(x=>x.i===id);if(!c)return;const u=x=>/^https?:/.test(x)?x:'https://'+x,L=(arr,ic)=>(arr||[]).map(x=>`<a class="btn sm ghost" href="${h(u(x))}" target="_blank" rel="noopener">${ic} ${h(String(x).replace(/^(www\.)?(linkedin\.com|instagram\.com|facebook\.com|t\.me|youtube\.com)\//,'').replace(/\/$/,'').slice(0,34))}</a>`).join(''),s=DZS[c.cf]||DZS.none,q=encodeURIComponent(c.n.replace(/\(.*?\)/g,''));
 qSheet(c.n,`<div class="dzst" style="--k:${s[2]}"><b>${s[0]} ${s[1]}</b><span>${h(s[3])}</span></div>
 ${c.alt||c.aka?`<p class="small mut">Also known as: ${h([c.alt,...(c.aka||[])].filter(Boolean).join(', '))}</p>`:''}
 <h3 style="margin:12px 0 6px">📍 Where</h3><div class="ldet">${c.pl.map(p=>`<div class="ldr"><span>${p.k==='o'?'Office':'Warehouse'}</span><div><b>${h(dzWhere(p))}</b><br><span class="small">${p.s.map(x=>`<span class="dzsrc">${DZSRC[x]||x}</span>`).join(' ')}</span> <button class="chip" data-a="dzgo" data-v="${h(p.b)}">Show on map</button></div></div>`).join('')||'<div class="ldr"><span>—</span><div>No DAFZA unit published by any source.</div></div>'}
 ${c.ka?`<div class="ldr"><span>Kadorf says</span><div class="small">${h(c.ka)}</div></div>`:''}${c.gd||c.ga?`<div class="ldr"><span>2GIS says</span><div class="small">${h([c.gd,c.ga].filter(Boolean).join(' · '))}</div></div>`:''}${c.ra?`<div class="ldr"><span>Your file says</span><div class="small">${h(c.ra)}</div></div>`:''}</div>
 ${(c.no||[]).length?`<div class="dznote">${c.no.map(n=>`<div>⚠ ${h(n)}</div>`).join('')}</div>`:''}
 <h3 style="margin:14px 0 6px">📞 Contact</h3><div class="lacts">${(c.wa||[]).map(n=>`<a class="btn sm" href="https://wa.me/${String(n).replace(/\D/g,'')}" target="_blank" rel="noopener">💬 ${h(n)}</a>`).join('')}${(c.ph||[]).filter(n=>!(c.wa||[]).includes(n)).map(n=>`<a class="btn sm ghost" href="tel:${h(n)}">📞 ${h(n)}</a>`).join('')}${(c.em||[]).map(e=>`<a class="btn sm ghost" href="mailto:${h(e)}">✉ ${h(e)}</a>`).join('')}${L(c.web,'🌐')}${L(c.li,'in')}${L(c.ig,'📸')}${L(c.fb,'f')}${L(c.tg,'✈')}${L(c.yt,'▶')}${!(c.wa||c.ph||c.em||c.web)?'<span class="mut small">No contact published.</span>':''}</div>
 <div class="row small" style="gap:10px;flex-wrap:wrap;margin-top:6px">${!(c.li||[]).length?`<a href="https://www.linkedin.com/search/results/companies/?keywords=${q}" target="_blank" rel="noopener">Find on LinkedIn ↗</a>`:''}${!(c.ig||[]).length?`<a href="https://www.google.com/search?q=${q}+instagram" target="_blank" rel="noopener">Find Instagram ↗</a>`:''}<a href="https://www.google.com/maps/search/${q}+Dubai+Airport+Freezone" target="_blank" rel="noopener">Google Maps ↗</a><a href="https://www.google.com/search?q=%22${q}%22+DAFZA" target="_blank" rel="noopener">Google ↗</a></div>
 <div class="ldet" style="margin-top:12px">${[['What they sell',c.pr||c.kp],['2GIS category',c.rb],['Business type',c.ty||c.bm],['About',c.ab],['Decision makers',c.dm],['Your priority note',c.pi],['Flag',c.wn],['2GIS last updated',c.up]].filter(x=>x[1]).map(([k,v])=>`<div class="ldr"><span>${k}</span><div>${h(v)}</div></div>`).join('')}</div>
 <h3 style="margin:14px 0 6px">🔎 Sources</h3><div class="row" style="gap:6px;flex-wrap:wrap">${c.s.k?`<a class="chip" href="https://kadorf.com/company/${h(c.s.k)}" target="_blank" rel="noopener">Kadorf page</a>`:''}${c.s.g?`<a class="chip" href="https://2gis.ae/dubai/firm/${h(c.s.g)}" target="_blank" rel="noopener">2GIS page</a>`:''}${c.s.r?'<span class="chip">Your DAFZA file</span>':''}${(c.rl||[]).map(x=>`<a class="chip" href="${h(x)}" target="_blank" rel="noopener">${h(x.replace(/^https?:\/\/(www\.)?/,'').split('/')[0])}</a>`).join('')}</div>
 <div class="row" style="margin-top:14px">${c.L&&LD.items().some(x=>x.id===c.L)?`<button class="btn sm" data-a="lopen" data-id="${h(c.L)}">Open my lead (notes, status)</button>`:`<button class="btn sm" data-a="dzadd" data-id="${c.i}">＋ Add to my leads</button>`}</div>`)}
function dzSug(){const box=$('#dzsug'),q=($('#dzq')||{}).value||'';if(!box)return;const t=q.toLowerCase().trim();if(t.length<2){box.innerHTML='';box.classList.remove('on');return}
 const r=DZ.data?DZ.data.C.filter(c=>c._t.includes(t)).slice(0,8):[];box.innerHTML=r.map(c=>`<button data-a="dzsugp" data-id="${c.i}"><b>${h(c.n)}</b><span>${c.pl[0]?h(dzWhere(c.pl[0])):'not on map'} · ${DZS[c.cf][0]}</span></button>`).join('')||'<div class="mut small" style="padding:8px">No match</div>';box.classList.add('on')}

/* ---------------- look switch & menu ---------------- */
const styleSwitch=()=>{const s=st();return`<b>Design</b><div class="seg" role="group" aria-label="Design"><button data-a="look" data-k="style" data-v="mushaf" class="${s.style!=='blue'?'on':''}">Mushaf</button><button data-a="look" data-k="style" data-v="blue" class="${s.style==='blue'?'on':''}">Blue</button></div><div class="seg" role="group" aria-label="Day or night"><button data-a="look" data-k="theme" data-v="auto" class="${(s.theme||'auto')==='auto'?'on':''}">Auto</button><button data-a="look" data-k="theme" data-v="light" class="${s.theme==='light'?'on':''}">Day</button><button data-a="look" data-k="theme" data-v="dark" class="${s.theme==='dark'?'on':''}">Night</button></div>`};
function openSheet(){closeSheet();const d=document.createElement('div');d.className='sheet';d.id='sheet';const sc=Sync.cfg||{};
 d.innerHTML=`<div class="in" role="dialog" aria-label="All sections"><div class="row between"><h2>All sections</h2><button class="x" data-a="sheetx" aria-label="Close">×</button></div>
 <div class="tiles">${NAV.map(([k,l,ar])=>`<a href="#${k}" class="${k===ui.view?'on':''}"><span class="ar" lang="ar">${ar}</span><span>${l}</span></a>`).join('')}</div>
 <div class="row between" style="margin-top:16px"><span class="small mut">${sc.refresh?'Signed in as <b>'+h(sc.email||'')+'</b>':'Not signed in to sync'}</span>${sc.refresh?'<button class="btn sm ghost" data-a="sbout">Sign out</button>':'<a class="btn sm" href="#setup">Sign in</a>'}</div></div>`;
 document.body.append(d);d.addEventListener('click',e=>{if(e.target===d||e.target.closest('.tiles a')||e.target.closest('a.btn'))closeSheet()})}
function closeSheet(){$('#sheet')?.remove()}
let navOpen=true;try{navOpen=localStorage.getItem('nur-nav')!=='0'}catch(e){}
function setNav(o){navOpen=o;try{localStorage.setItem('nur-nav',o?'1':'0')}catch(e){}document.querySelector('.app').classList.toggle('closed',!o)}

/* ---------------- render ---------------- */
let pendingRender=false;
function typing(){const a=document.activeElement;return a&&/INPUT|TEXTAREA|SELECT/.test(a.tagName)&&$('#main').contains(a)&&a.type!=='file'}
document.addEventListener('focusout',()=>setTimeout(()=>{if(pendingRender&&!typing()){pendingRender=false;render()}},50));
function applyTheme(){if(st().style==='blue')st().style='serene';const sty=['sky','serene','dawn','night','garden','dunes','andalus','aurora','kiswah'].includes(st().style)?st().style:'mushaf',de=document.documentElement;de.dataset.style=sty;de.dataset.look=sty==='mushaf'?'mushaf':'modern';const t=['night','aurora','kiswah'].includes(sty)?'dark':st().theme;de.dataset.theme=t==='light'||t==='dark'?t:(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');
 const m=document.querySelector('meta[name=theme-color]');if(m){const dk=de.dataset.theme==='dark';m.content=sty==='mushaf'?(dk?'#08120e':'#0f4a37'):getComputedStyle(de).getPropertyValue('--navbg').trim()||'#123a63'}}
function render(){const v=V[ui.view]?ui.view:'home';ui.view=v;applyTheme();if(!$('.fab')){const fb=document.createElement('button');fb.className='fab';fb.dataset.a='quick';fb.setAttribute('aria-label','Quick add');fb.textContent='+';document.body.append(fb)}
 $('#navl').innerHTML=NAV.map(([k,l,ar])=>`<a href="#${k}" class="${k===v||(v==='names'&&k==='home')?'on':''} ${PIN.includes(k)?'pin':''}"><span>${l}</span><span class="ar" lang="ar">${ar}</span></a>`).join('')+`<a href="#add" class="navplus" data-a="quick"><span>Add</span><span class="ar" aria-hidden="true">+</span></a><a href="#more" class="more" data-a="menu"><span>More</span><span class="ar" lang="ar" aria-hidden="true">☰</span></a>`;

 const y=scrollY;$('#main').innerHTML=gateOn(v)?gateView(v):V[v]();scrollTo(0,y);
 const q=$('#q');if(q)q.addEventListener('input',()=>{ui.q=q.value;$('#nl').innerHTML=notesList()});
 const mq=$('#mfq');if(mq)mq.addEventListener('input',()=>{ui.mf=Object.assign(ui.mf||{type:'all',cat:'',q:'',sort:'new'},{q:mq.value});const pos=mq.selectionStart;render();const n2=$('#mfq');if(n2){n2.focus();n2.setSelectionRange(pos,pos)}});
 if(v==='work'&&!gateOn(v)&&ui.wt==='dafza'){DZ.initMap();const q=$('#dzq');if(q){q.addEventListener('input',()=>{ui.dzf=Object.assign(ui.dzf||{},{q:q.value});dzSug();clearTimeout(DZ.qt);DZ.qt=setTimeout(()=>{const a=$('#dzside');if(a)a.innerHTML=dzSide();DZ.draw()},250)});q.addEventListener('blur',()=>setTimeout(()=>$('#dzsug')?.classList.remove('on'),250));q.addEventListener('focus',dzSug)}}else if(DZ.map&&!$('#dzmap')){try{DZ.map.remove()}catch(e){}DZ.map=null;DZ.ready=false;DZ.mk=[]}
 if(v==='work'&&!gateOn(v)&&ui.wt==='leads'){LD.initMap();bindLq()}else if(LD.map&&!$('#lmap')){try{LD.cam={center:LD.map.getCenter(),zoom:LD.map.getZoom()};LD.map.remove()}catch(e){}LD.map=null;LD.ready=false;LD.mk=[]}
 if(v==='quran'&&!gateOn(v)&&(ui.qtab||'read')==='read'){fillMushaf();quranSwipe()}
 if(v==='quran'&&!gateOn(v)){Q.tick();const sk=$('#qseek');sk&&sk.addEventListener('input',()=>{Q.audio.currentTime=+sk.value});const qq=$('#qq');qq&&qq.addEventListener('input',()=>{ui.qq=qq.value;const y=scrollY;const pos=qq.selectionStart;render();const n2=$('#qq');n2.focus();n2.setSelectionRange(pos,pos);scrollTo(0,y)})}
 Q.mini()}
function route(){const v=(location.hash||'#home').slice(1);if(ui.view!==v)for(const k in gateSeen)if(k!==v)delete gateSeen[k];ui.view=V[v]?v:'home';render();scrollTo(0,0);const a=document.querySelector('nav a.on');if(a&&a.scrollIntoView)a.scrollIntoView({inline:'center',block:'nearest'})}
addEventListener('hashchange',()=>{closeSheet();route()});

let tT;function toast(msg,undo){const o=$('#ov');o.querySelector('.toast')?.remove();const d=document.createElement('div');d.className='toast';d.setAttribute('role','status');const s=document.createElement('span');s.textContent=msg;d.append(s);
 if(undo){const b=document.createElement('button');b.textContent='Undo';b.onclick=()=>{undo();d.remove()};d.append(b)}o.append(d);clearTimeout(tT);tT=setTimeout(()=>d.remove(),5000)}
function del(sec,fn,label){const prev=clone(S[sec]);fn();save(sec);toast(label+' deleted',()=>{S[sec]=prev;save(sec)})}

/* ---------------- actions ---------------- */
const findT=id=>S.tasks.items.find(t=>t.id===id);
const busy=async(btn,fn)=>{if(btn){btn.disabled=true}try{await fn()}catch(e){toast(e.message||'Something went wrong')}finally{if(btn)btn.disabled=false}};
const A={
 go(d){location.hash='#'+d.v},
 menu(){openSheet()},
 lpick(d){LD.pick(d.v);if(LD.sel)LD.focus(LD.sel);else if(LD.map)LD.map.flyTo({center:[62,30],zoom:innerWidth<700?1:1.7})},
 lopen(d){openLead(d.id)},
 dzpick(d){DZ.pick(d.v,true)},dzcat(d){ui.dzf=Object.assign(ui.dzf||{},{cat:d.v});dzPaint();DZ.draw()},
 dzcf(d){ui.dzf=Object.assign(ui.dzf||{},{cf:d.v});dzPaint();DZ.draw()},dzam(){ui.dzf=Object.assign(ui.dzf||{},{am:!(ui.dzf||{}).am});dzPaint();DZ.draw()},
 dzwing(d){DZ.wing=d.v;dzPaint()},dzview(d){ui.dzv=d.v;DZ.sel='';dzPaint();DZ.draw()},
 dzco(d){dzCo(d.id)},dzopen(d){dzCo(d.id)},
 dzsugp(d){const c=DZ.data.C.find(x=>x.i===d.id);const box=$('#dzsug');if(box){box.classList.remove('on')}if(c&&c.pl[0])DZ.pick(c.pl[0].b,true,true);dzCo(d.id)},
 dzgo2(d){closeSheet();ui.wt='dafza';DZ.sel='';render();const go=()=>{if(DZ.ready&&DZ.data)DZ.pick(d.v,true,true);else setTimeout(go,300)};setTimeout(go,300)},
 dzgo(d){closeSheet();if(d.v)DZ.pick(d.v,true,true)},
 dzsat(d,b){DZ.sat=!DZ.sat;if(DZ.map){DZ.map.setStyle(DZ.style());DZ.map.once('styledata',()=>DZ.draw())}b.textContent=DZ.sat?'🗺 Street map':'🛰 Satellite'},
 dzz(d){const m=DZ.map;if(!m)return;if(d.v==='in')m.zoomIn();else if(d.v==='out')m.zoomOut();else{DZ.sel='';ui.dzv='';dzPaint();DZ.home()}},
 dzadd(d){const c=DZ.data.C.find(x=>x.i===d.id);if(!c)return;const id='DZ-'+c.i;if(LD.items().some(x=>x.id===id)){toast('Already in your leads');return}const p=c.pl[0],b=p?DZ.B[p.b]:null,u=a=>(a||[]).map(x=>/^https?:/.test(x)?x:'https://'+x);
  const L={id,name:c.n,country:'AE',city:'Dubai',area:'DAFZA (Dubai Airport Free Zone)',building:p?(p.k==='o'?'DAFZA '+p.b+(p.w||''):'Warehouse '+p.b):'',dz:p?p.b:'',dzc:c.cf,addr:p?dzWhere(p)+', Dubai Airport Free Zone':(c.ka||c.ra||'Dubai Airport Free Zone'),lat:b?b.p[0]:25.2615,lng:b?b.p[1]:55.369,ltype:'DAFZA',type:c.rb||c.ty||'',products:c.pr||c.kp||'',wa:c.wa||[],phones:(c.ph||[]).filter(x=>!(c.wa||[]).includes(x)),emails:c.em||[],web:u(c.web)[0]||'',li:u(c.li)[0]||'',ig:u(c.ig)[0]||'',fb:u(c.fb)[0]||'',status:'New',src:'DAFZA map (verified data)',added:today()};
  S.crm.mine.push(L);LD.inval();touch(L,'add','Added from DAFZA map');LD.commit();closeSheet();toast('Added to your leads');dzPaint();DZ.draw()},
 lview(d){ui.lv=d.v;document.querySelectorAll('.lvt button[data-a=lview]').forEach(b=>b.classList.toggle('on',b.dataset.v===d.v));const r=$('#lrows');if(r)r.innerHTML=leadBody()},
 lfclear(){ui.lf={};ui.llim=60;leadLive()},
 lmove(d){const L=LD.items().find(x=>x.id===d.id);if(!L)return;const st=LSTAT[+d.v][0];touch(L,'status',(L.status||'New')+' → '+st);L.status=st;if(st!=='New'&&!L.last)L.last=today();LD.commit();leadLive()},
 lfuq(d){const L=LD.items().find(x=>x.id===d.id);if(!L)return;const n=+d.v;if(n){L.fu=lday(n);touch(L,'fu','Follow-up set for '+L.fu)}else{delete L.fu}LD.commit();openLead(L.id);leadLive()},
 ltpl(d){ui.ltpl=d.v;const L=LD.items().find(x=>x.id===d.id);const ta=$('#lmsg');if(L&&ta)ta.value=fillTpl(LTPL.find(t=>t[0]===d.v)[2],L);document.querySelectorAll('.lsec .chip[data-a=ltpl]').forEach(b=>b.classList.toggle('on',b.dataset.v===d.v))},
 async lsend(d){const L=LD.items().find(x=>x.id===d.id);const txt=($('#lmsg')||{}).value||'';if(!L)return;const tn=(LTPL.find(t=>t[0]===(ui.ltpl||'intro_en'))||LTPL[0])[1];
  if(d.k==='wa')window.open('https://wa.me/'+String(d.v).replace(/[^\d]/g,'')+'?text='+encodeURIComponent(txt),'_blank','noopener');
  else if(d.k==='mail')location.href='mailto:'+d.v+'?subject='+encodeURIComponent('Wholesale enquiry — iPhone / Samsung')+'&body='+encodeURIComponent(txt);
  else{try{if(navigator.share)await navigator.share({title:L.name,text:txt});else{await navigator.clipboard.writeText(txt);toast('Copied')}}catch(e){}}
  if(d.v&&d.k!=='share'){L.last=today();if((L.status||'New')==='New'){touch(L,'status','New → Contacted');L.status='Contacted'}}touch(L,'msg',(d.v?'Sent ':'Shared ')+tn+(d.v?' to '+d.v:''));LD.commit();leadLive()},
 async lcopy(d){try{await navigator.clipboard.writeText(d.v);toast('Copied')}catch(e){toast(d.v)}},
 lnotedel(d){const L=LD.items().find(x=>x.id===d.id);if(!L)return;L.log=(L.log||[]).filter(e=>e.id!==d.v);LD.commit();openLead(L.id)},lcity(d){LD.pickCity(LD.sel,d.v,true)},lmore(){ui.llim=(ui.llim||60)+100;const r=$('#lrows');if(r)r.innerHTML=leadRows()},
 lf(d){ui.lf=Object.assign(ui.lf||{},{[d.k]:d.v});ui.llim=60;leadLive()},
 lhide(d,b){LD.hide=!LD.hide;LD.applyHide();b.textContent=LD.hide?'👁 Show leads':'🙈 Hide leads'},
 lz(d){const m=LD.map;if(!m)return;if(d.v==='in')m.zoomIn();else if(d.v==='out')m.zoomOut();else{LD.sel='';LD.city='';paintLeads();LD.draw();m.flyTo({center:[62,30],zoom:innerWidth<700?1:1.7})}},
 lfocus(d){closeSheet();LD.sel=d.v;paintLeads();LD.focus(d.v);$('#lmap')?.scrollIntoView({behavior:'smooth'})},
 lcontacted(d){const L=LD.items().find(x=>x.id===d.id);if(L){L.last=today();touch(L,'contact','Contacted');if((L.status||'New')==='New'){touch(L,'status','New → Contacted');L.status='Contacted'}leadLive();LD.commit();openLead(d.id);toast('Marked contacted')}},
 ledit(d){leadForm(LD.items().find(x=>x.id===d.id))},ladd(){leadForm(null)},
 ldel(d){closeSheet();del('crm',()=>{if(LD.orig.has(d.id))S.crm.ov[d.id]={_del:1};else S.crm.mine=S.crm.mine.filter(x=>x.id!==d.id);LD.inval()},'Lead');leadLive()},
 lexport(){const list=LD.filtered(),cols=['sid','name','ltype','tier','country','state','city','addr','type','brands','products','models','wa','phones','emails','web','contacts','price','status','prio','last','notes'];const esc=v=>'"'+String(Array.isArray(v)?v.join(' / '):v??'').replace(/"/g,'""')+'"';
  const csv='\ufeff'+cols.join(',')+'\n'+list.map(L=>cols.map(c=>esc(c==='country'?ctryName(L.country):L[c])).join(',')).join('\n');const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv'}));a.download='leads-'+(LD.sel||'all')+'-'+today()+'.csv';document.body.append(a);a.click();setTimeout(()=>a.remove(),500);toast(list.length+' leads exported')},
 gosync(){gateSeen.setup=1;location.hash='#setup';setTimeout(()=>{const f=document.querySelector('form[data-f=sbin],form[data-f=sbpass]');if(f){f.scrollIntoView({block:'center'});f.querySelector('input')?.focus()}},300)},
 focus(d){const t=d.id?(S.work.tasks||[]).find(x=>x.id===d.id):null;FT.start({min:num(d.v)||num(st().focusMin)||25,title:t?t.title:'Focus session',space:t?t.space:'',tid:t?t.id:''})},
 ftpause(){FT.pause()},ftstop(){FT.stop(true)},
 qadadone(d){const q=S.daily.qada;q.done[d.k]=num(q.done[d.k])+1;(q.log=q.log||[]).push({k:d.k,date:today()});save('daily');toast('May Allah accept it')},
 qadaundo(d){const q=S.daily.qada;q.done[d.k]=Math.max(0,num(q.done[d.k])-1);save('daily')},
 tahajjud(d){const t=S.daily.tahajjud=S.daily.tahajjud||{};t[d.d]=!t[d.d];save('daily')},
 sfast(d){const f=S.daily.sfast=S.daily.sfast||{};f[d.d]=!f[d.d];save('daily');if(f[d.d])toast('Intention saved — reminder the evening before')},
 vdelv(d){const v=S.goals.vision;v[d.k]=(v[d.k]||[]).filter(x=>x.id!==d.id);save('goals')},
 cday(d){ui.cd=d.d;render()},cmon(d){const x=parseD((ui.cm||today().slice(0,7))+'-01');x.setMonth(x.getMonth()+num(d.n));ui.cm=dkey(x).slice(0,7);render()},
 vnrec(d,b){VN.start(b)},vnstop(){VN.stop()},vnplay(d){VN.play(d.id)},dictate(){VN.dictate()},
 wtab(d){ui.wt=d.v;render();scrollTo(0,0)},wgo(d){ui.wt=d.v==='today'?'today':d.v;if(ui.view!=='work'){gateSeen.work=1;location.hash='#work'}else render()},
 wchk(d){const c=S.daily.wchk=S.daily.wchk||{},x=c[today()]=c[today()]||{};x[d.id]=!x[d.id];save('daily')},
 wsheet(d){openWSheet(d.v)},sall(){ui.sall=1;render()},
 campstat(d){const c=W().campaigns.find(x=>x.id===d.id);if(c){c.status=c.status==='active'?'paused':'active';save('work')}},
 campdel(d){del('work',()=>W().campaigns=W().campaigns.filter(x=>x.id!==d.id),'Campaign')},
 saledel(d){del('work',()=>W().sales=W().sales.filter(x=>x.id!==d.id),'Sale')},
 pfollow(d){const p=W().pipe.find(x=>x.id===d.id);if(p){p.next=addDays(today(),3);p.upd=today();const c=S.daily.wchk=S.daily.wchk||{},x=c[today()]=c[today()]||{};x.stu=1;save('work','daily');toast('Next follow-up '+fdate(p.next))}},
 qtab(d){ui.qtab=d.v;render()},
 qpg(d){const n=Math.min(604,Math.max(1,qpage()+num(d.n)));if(n===qpage())return;st().qpage=n;ui.qsel='';U.settings=Date.now();cache();clearTimeout(syncT);syncT=setTimeout(()=>Sync.run(),4000);render();scrollTo(0,0)},
 qgo(d){st().qpage=Math.min(604,Math.max(1,num(d.v)));ui.qsel=d.k||'';save('settings');scrollTo(0,0)},
 qtj(){st().qtj=st().qtj===false;save('settings')},
 qlang(d){const L=new Set(st().qtr||['en']);L.has(d.v)?L.delete(d.v):L.add(d.v);st().qtr=[...L];save('settings')},
 async qfs(d){QT.size=Math.min(220,Math.max(70,QT.size+num(d.n)));await idb.set('qsize',QT.size);const m=$('#mushaf');if(m)m.style.setProperty('--qs',QT.size/100)},
 qbm(){const s=st(),p=qpage();s.qbm=s.qbm||[];const i=s.qbm.findIndex(b=>b.p===p&&!b.k);if(i>=0)s.qbm.splice(i,1);else s.qbm.push({p,k:'',date:today()});save('settings')},
 qbmdel(d){const[p,k]=d.v.split('|');st().qbm=(st().qbm||[]).filter(b=>!(String(b.p)===p&&(b.k||'')===k));save('settings')},
 qay(d){ui.qsel=d.k;ayahMenu(d.k)},
 qword(d,b){ui.qsel=d.k;ayahMenu(d.k,{html:b.innerHTML.replace(/<small[\s\S]*<\/small>/,''),m:d.m,tl:d.tl,au:d.au})},
 qwplay(d){playWord(d.au)},
 qmode(d){st().qmode=d.v;save('settings')},qwbw(){st().qwbw=!st().qwbw;save('settings')},
 qplayK(d){closeSheet();QA.startAt(d.k)},qatog(){QA.toggle()},qanext(){QA.on?QA.next():QA.startAt('')},qaprev(){QA.prev()},qastop(){QA.stop();render()},
 qtafsir(d){showTafsir(d.k)},qnote(d){ayahMenu(d.k)},qasave(d){QA.saveSurah(+d.v)},qsclose(){ui.qq2='';const b=$('#qsearchres');if(b)b.innerHTML=''},
 qgoK(d){closeSheet();goKey(d.k)},
 qaybm(d){const s=st();s.qbm=s.qbm||[];if(!s.qbm.some(b=>b.k===d.k))s.qbm.push({p:qpage(),k:d.k,date:today()});closeSheet();save('settings');toast('Ayah '+d.k+' bookmarked')},
 async qaycopy(d){const v=(QT.cache[qpage()]||[]).find(x=>x.k===d.k);if(!v)return;const txt=QT.tj(v.t).replace(/<[^>]*>/g,'')+' ['+d.k+']';try{await navigator.clipboard.writeText(new DOMParser().parseFromString(txt,'text/html').body.textContent);toast('Copied')}catch(e){toast('Copy was blocked')}},
 qread(){const r=S.daily.qread=S.daily.qread||{},a=r[today()]=r[today()]||[];const p=qpage();if(a.includes(p))return;a.push(p);S.daily.quran[today()]=num(S.daily.quran[today()])+1;save('daily');toast('Page counted · '+S.daily.quran[today()]+' of '+num(st().quranTarget)+' today')},
 qdlall(){QT.downloadAll()},
 quick(d){openQuick(d.v)},gatego(d){gateSeen[d.v]=1;if(d.v==='home')homeGateDone=true;try{localStorage.setItem('nur-gate-'+d.v,today())}catch(e){}render();scrollTo(0,0)},
 habit(d){const hb=S.daily.habits=S.daily.habits||{},x=hb[today()]=hb[today()]||{};x[d.id]=!x[d.id];save('daily')},
 habitdel(d){st().habits=habits().filter(x=>x.id!==d.id);save('settings')},
 ws(d){ui.ws=d.v;ui.wsadd=0;render()},wsadd(){ui.wsadd=1;render()},
 wsdel(d){del('work',()=>{S.work.spaces=S.work.spaces.filter(x=>x.id!==d.id)},'Workspace');ui.ws='all'},
 wdone(d){const t=S.work.tasks.find(x=>x.id===d.id);if(t){t.status=t.status==='done'?'todo':'done';t.doneAt=t.status==='done'?today():'';save('work')}},
 wstat(d){const t=S.work.tasks.find(x=>x.id===d.id);if(t){t.status=d.v;save('work')}},
 wdel(d){del('work',()=>S.work.tasks=S.work.tasks.filter(x=>x.id!==d.id),'Task')},
 tgadd(d){const t=S.work.targets.find(x=>x.id===d.id);if(t){const mk=today().slice(0,7);t.log=t.log||{};t.log[mk]=Math.max(0,num(t.log[mk])+num(d.n));save('work');if(t.log[mk]===num(t.target)&&num(d.n)>0)toast('Target reached — alhamdulillah!')}},
 tgdel(d){del('work',()=>S.work.targets=S.work.targets.filter(x=>x.id!==d.id),'Target')},
 pdel(d){del('work',()=>S.work.pipe=S.work.pipe.filter(x=>x.id!==d.id),'Entry')},
 hide(){HIDE=!HIDE;try{localStorage.setItem('nur-hide',HIDE?'1':'0')}catch(e){}render()},
 qatype(d){ui.qa=Object.assign(ui.qa||{},{type:d.v});render()},
 mf(d){ui.mf=Object.assign(ui.mf||{type:'all',cat:'',q:'',sort:'new'},{[d.k]:d.v});render()},
 planedit(){ui.planEdit=!ui.planEdit;render()},
 planadd(d){const p=st().plan=st().plan||{inc:[],exp:[]};if(d.k==='inc')p.inc.push({name:'New income',amt:0,cur:st().base});else p.exp.push({cat:cats()[0],amt:0,cur:st().base});save('settings')},
 plandel(d){const p=st().plan;p[d.k].splice(+d.i,1);save('settings')},
 wkp(){ui.wk=addDays(ui.wk||weekStart(today()),-7);render()},wkn(){ui.wk=addDays(ui.wk||weekStart(today()),7);render()},wkt(){ui.wk=weekStart(today());render()},
 qplay(d){const n=+d.n;if(n===Q.cur&&Q.audio.src){Q.toggle()}else Q.play(n)},qtoggle(){Q.toggle()},qstop(){Q.audio.pause();Q.audio.removeAttribute('src');Q.audio.load();Q.mini()},
 qprev(){if(Q.cur>1)Q.play(Q.cur-1)},qnext(){if(Q.cur<114)Q.play((Q.cur||0)+1)},qback(){Q.audio.currentTime=Math.max(0,Q.audio.currentTime-10)},qfwd(){Q.audio.currentTime=Math.min(Q.audio.duration||0,Q.audio.currentTime+10)},
 qrep(d){Q.rep=d.v;idb.set('quranRep',d.v);render()},qdl(d){Q.download(+d.n)},qrm(d){Q.remove(+d.n)},qrmall(){Q.removeAll()},qonly(d){ui.qonly=d.v;render()},
 qdlset(d){const l=d.v==='juzamma'?[...Array(37)].map((_,i)=>78+i):[18,36,67,56];toast('Downloading '+l.length+' surahs…');Q.downloadMany(l)},sheetx(){closeSheet()},navx(){setNav(false)},navo(){setNav(true)},
 look(d){st()[d.k]=d.v;save('settings');const sh=$('#sheet');if(sh){openSheet()}},
 ropen(d){Reader.open(d.id)},rclose(){Reader.close()},rprev(){Reader.move(-1)},rnext(){Reader.move(1)},rsave(){Reader.savePassage()},rsize(d){Reader.resize(num(d.n))},
 async rdrop(d){await Reader.drop(d.id);toast('File removed from this device. Notes are kept.');render()},
 tdone(d){const t=findT(d.id);if(!t)return;t.done=t.done||{};const k=t.repeat==='once'?t.date:today();if(t.done[k])delete t.done[k];else t.done[k]=1;save('tasks')},
 tdel(d){del('tasks',()=>S.tasks.items=S.tasks.items.filter(t=>t.id!==d.id),'Task')},
 tmove(d){const t=findT(d.id);if(t){t.date=today();save('tasks')}},
 moveall(){for(const t of overdue())t.date=today();save('tasks');toast('Moved to today')},
 pray(d){const p=S.daily.prayers[d.d]=S.daily.prayers[d.d]||{};p[d.k]=!p[d.k];save('daily')},
 dsel(d){ui.dk=d.id;render()},
 dinc(d){const l=S.daily.dhikr.log[today()]=S.daily.dhikr.log[today()]||{};l[d.id]=(l[d.id]||0)+1;const it=S.daily.dhikr.items.find(i=>i.id===d.id);try{navigator.vibrate&&navigator.vibrate(l[d.id]===it?.target?[60,40,60]:8)}catch(e){}save('daily')},
 dadd(d){const l=S.daily.dhikr.log[today()]=S.daily.dhikr.log[today()]||{};l[d.id]=(l[d.id]||0)+num(d.n);save('daily')},
 ddec(d){const l=S.daily.dhikr.log[today()]||{};if(l[d.id]>0){l[d.id]--;S.daily.dhikr.log[today()]=l;save('daily')}},
 dreset(d){const prev=clone(S.daily);const l=S.daily.dhikr.log[today()]||{};delete l[d.id];save('daily');toast('Today’s count reset',()=>{S.daily=prev;save('daily')})},
 ddel(d){del('daily',()=>{S.daily.dhikr.items=S.daily.dhikr.items.filter(i=>i.id!==d.id);ui.dk=S.daily.dhikr.items[0]?.id},'Dhikr')},
 qadd(d){S.daily.quran[today()]=Math.max(0,num(S.daily.quran[today()])+num(d.n));save('daily')},
 adh(d){ui.ak=d.v;if(ui.view!=='dhikr')location.hash='#dhikr';else render()},
 adhinc(d){const a=S.daily.adhkar=S.daily.adhkar||{},day=a[today()]=a[today()]||{},w=day[d.w]=day[d.w]||{},it=C.adhkar.find(x=>x.id===d.id);if(!it)return;w[d.id]=Math.min(it.n,(w[d.id]||0)+1);try{navigator.vibrate&&navigator.vibrate(w[d.id]===it.n?[40,30,40]:8)}catch(e){}save('daily');if(adhDone(d.w)&&w[d.id]===it.n)toast('Adhkar complete — may Allah accept')},
 adhdec(d){const w=((S.daily.adhkar||{})[today()]||{})[d.w];if(w&&w[d.id]>0){w[d.id]--;save('daily')}},
 mprev(){const x=parseD(ui.month+'-01');x.setMonth(x.getMonth()-1);ui.month=dkey(x).slice(0,7);render()},
 mnext(){const x=parseD(ui.month+'-01');x.setMonth(x.getMonth()+1);ui.month=dkey(x).slice(0,7);render()},
 txdel(d){del('money',()=>S.money.tx=S.money.tx.filter(t=>t.id!==d.id),'Transaction')},
 settle(d){const x=S.money.debts.find(x=>x.id===d.id);if(x){x.settled=today();save('money');toast('Marked settled',()=>{delete x.settled;save('money')})}},
 sdel(d){del('money',()=>S.money.savings=S.money.savings.filter(s=>s.id!==d.id),'Savings goal')},
 gh(d){ui.gh=d.v;render()},
 gdel(d){del('goals',()=>S.goals.items=S.goals.items.filter(g=>g.id!==d.id),'Goal')},
 gdone(d){const g=S.goals.items.find(g=>g.id===d.id);if(g){g.done=!g.done;save('goals')}},
 step(d){const g=S.goals.items.find(g=>g.id===d.g),s=g?.steps.find(s=>s.id===d.id);if(s){s.done=!s.done;g.done=g.steps.every(x=>x.done);save('goals')}},
 sdelstep(d){const g=S.goals.items.find(g=>g.id===d.g);if(g){g.steps=g.steps.filter(s=>s.id!==d.id);save('goals')}},
 bdel(d){Reader.drop(d.id);del('books',()=>S.books.items=S.books.items.filter(b=>b.id!==d.id),'Book')},
 bndel(d){const b=S.books.items.find(b=>b.id===d.b);if(b)del('books',()=>b.notes=b.notes.filter(n=>n.id!==d.id),'Note')},
 vdone(d){const v=S.videos.items.find(v=>v.id===d.id);if(!v)return;v.reviews=num(v.reviews)+1;v.level=Math.min(IVL.length-1,num(v.level)+(v.reviews>1?1:0));v.next=addDays(today(),IVL[v.level]);v.last=today();save('videos');toast('Next review '+fdate(v.next))},
 vskip(d){const v=S.videos.items.find(v=>v.id===d.id);if(v){v.next=addDays(today(),1);save('videos')}},
 vdel(d){del('videos',()=>S.videos.items=S.videos.items.filter(v=>v.id!==d.id),'Video')},
 ns(d){ui.ns=d.v;render()},
 ntag(d){ui.tag=ui.tag===d.v?'':d.v;if(ui.view!=='notes')location.hash='#notes';else render()},
 npin(d){const n=S.notes.items.find(n=>n.id===d.id);if(n){n.pin=!n.pin;save('notes')}},
 ndel(d){del('notes',()=>S.notes.items=S.notes.items.filter(n=>n.id!==d.id),'Note')},
 pinoff(){st().pin='';save('settings');toast('PIN removed')},
 bk(d,b){busy(b,()=>Backup.download(false))},
 bkenc(d,b){busy(b,()=>Backup.download(true))},
 bkpick(){Backup.choose()},
 bkallow(){Backup.allow()},
 non(){Notify.enable()},noff(){Notify.off()},
 async install(){if(!installEvt)return;installEvt.prompt();await installEvt.userChoice.catch(()=>{});installEvt=null;render()},
 mode(d,b){const f=b.form;if(f)f.elements.mode.value=d.v;if(f&&f.reportValidity())f.requestSubmit()},
 sbnow(d,b){busy(b,()=>Sync.run(true))},
 sbout(d,b){closeSheet();busy(b,async()=>{await Sync.signOut();toast('Signed out on this device. Your data stays here.');render()})},
 async copysql(){try{await navigator.clipboard.writeText(SQL);toast('SQL copied')}catch(e){toast('Select the text and copy it')}}
};
const F={
 wtask(v){S.work.tasks.push({id:uid(),space:v.space,title:v.title.trim(),prio:v.prio,due:v.due||'',time:v.time||'',status:'todo'});save('work');toast('Work task added'+(v.time?' — reminder at '+v.time:''))},
 target(v){S.work.targets.push({id:uid(),space:v.space,name:v.name.trim(),target:num(v.target),unit:(v.unit||'').trim(),log:{}});save('work')},
 pipe(v){S.work.pipe.push({id:uid(),space:v.space||spaceOf('online'),name:v.name.trim(),stage:v.stage,note:(v.note||'').trim(),next:v.next||'',upd:today()});save('work')},
 space(v){const id=uid();S.work.spaces.push({id,name:v.name.trim(),kind:v.kind,about:(v.about||'').trim()});ui.ws=id;ui.wsadd=0;save('work')},
 habit(v){const L=habits().slice();L.push({id:uid(),name:v.name.trim()});st().habits=L;save('settings')},
 muhasaba(v,f){const m=S.daily.muhasaba=S.daily.muhasaba||{};m[f.dataset.d]={shukr:v.shukr||'',improve:v.improve||'',ist:v.ist||'',tomorrow:v.tomorrow||'',rate:num(v.rate),saved:1};save('daily');toast('Review saved — may Allah accept')},
 weekly(v,f){const w=S.daily.weekly=S.daily.weekly||{};w[f.dataset.w]=v.t;save('daily');toast('Reflection saved')},
 plan(v){const p=st().plan;p.inc=p.inc.map((x,i)=>({name:(v['in_'+i]||'').trim()||x.name,amt:num(v['ia_'+i]),cur:v['ic_'+i]||x.cur}));p.exp=p.exp.map((x,i)=>({cat:v['ec_'+i]||x.cat,amt:num(v['ea_'+i]),cur:v['ecur_'+i]||x.cur}));p.save={amt:num(v.sa),cur:v.sc};const cs=(v.cats||'').split(',').map(x=>x.trim()).filter(Boolean);if(cs.length)st().cats=cs;ui.planEdit=0;save('settings');toast('Plan saved')},
 qgo(v){const x=String(v.p||'').trim();if(/^\d{1,3}\s*[:.]\s*\d{1,3}$/.test(x))return goKey(x.replace(/\s/g,'').replace('.',':'));A.qgo({v:x})},
 qsearch(v){ui.qq2=v.q;qSearch(v.q)},
 qnote(v,f){const n=st().qnotes=st().qnotes||{};if(v.t.trim())n[f.dataset.k]={t:v.t.trim(),date:today()};else delete n[f.dataset.k];closeSheet();save('settings');toast('Note saved')},
 camp(v){W().campaigns.push({id:uid(),name:v.name.trim(),objective:v.objective,budget:num(v.budget),cur:v.cur,start:v.start||today(),status:'active',log:{}});save('work');ui.wt='ads'},
 camplog(v,f){const c=W().campaigns.find(x=>x.id===f.dataset.id);if(!c)return;c.log=c.log||{};c.log[today()]={spend:num(v.spend),leads:num(v.leads),note:(v.note||'').trim()};const k=S.daily.wchk=S.daily.wchk||{},x=k[today()]=k[today()]||{};if(W().campaigns.filter(z=>z.status==='active').every(z=>z.log&&z.log[today()]))x.ads=1;save('work','daily');toast('Saved for today')},
 sale(v){W().sales.push({id:uid(),date:v.date||today(),product:v.product.trim(),qty:num(v.qty),price:num(v.price),total:num(v.qty)*num(v.price),cur:v.cur,customer:(v.customer||'').trim()});if((v.date||today())===today()){const k=S.daily.wchk=S.daily.wchk||{},x=k[today()]=k[today()]||{};x.sales=1}save('work','daily');toast('Sale added')},
 ximport(v){XI.run(v)},
 vision(v,f){const vv=S.goals.vision=S.goals.vision||{y1:[],y3:[],y5:[]};(vv[f.dataset.k]=vv[f.dataset.k]||[]).push({id:uid(),t:v.t.trim(),area:v.area||''});save('goals')},
 calTask(v,f){S.tasks.items.push({id:uid(),title:v.title.trim(),slot:hrSlot(),repeat:'once',date:f.dataset.d,time:v.time||'',done:{}});save('tasks');toast('Added to '+fdate(f.dataset.d))},
 lnote(v,f){const L=LD.items().find(x=>x.id===f.dataset.id);if(L&&v.t.trim()){touch(L,'note',v.t.trim());LD.commit();openLead(L.id);leadLive();toast('Note added')}},
 lsave(v,f){const sp=x=>String(x||'').split(',').map(s=>s.trim()).filter(Boolean),id=f.dataset.id;let L=id&&LD.items().find(x=>x.id===id);if(!L){L={id:'L-'+uid(),added:today(),src:'Added by me'};S.crm.mine.push(L);LD.inval()}
  Object.assign(L,{name:v.name.trim(),country:v.country,city:v.city.trim(),addr:v.addr.trim(),type:v.type.trim(),brands:v.brands.trim(),products:v.products.trim(),wa:sp(v.wa),phones:sp(v.phones),emails:sp(v.emails),web:v.web.trim(),contacts:v.contacts.trim(),price:v.price.trim(),status:v.status,prio:v.prio,notes:v.notes});
  touch(L,id?'edit':'add',id?'Details edited':'Lead added');closeSheet();LD.commit();leadLive();toast('Lead saved')},
 intent(v){S.daily.intention[today()]=v.v.trim();save('daily');toast('Intention saved')},
 task(v){S.tasks.items.push({id:uid(),title:v.title.trim(),slot:v.slot,repeat:v.repeat,date:v.date||today(),time:v.time||'',done:{}});save('tasks');toast('Task added')},
 dhikr(v){const id=uid();S.daily.dhikr.items.push({id,name:v.name.trim(),ar:(v.ar||'').trim(),target:Math.max(1,num(v.target))});ui.dk=id;save('daily')},
 tx(v){if(!v.cat)return toast('Choose a category');ui.qa=Object.assign(ui.qa||{type:v.type},{cur:v.cur});S.money.tx.push({id:uid(),type:v.type,amount:num(v.amount),cur:v.cur,cat:v.cat,date:v.date||today(),note:v.note.trim()});ui.month=(v.date||today()).slice(0,7);save('money');toast((v.type==='income'?'Income':'Expense')+' added'+(v.cat==='Sadaqah & charity'?' — may Allah accept it':''))},
 debt(v){S.money.debts.push({id:uid(),person:v.person.trim(),dir:v.dir,amount:num(v.amount),cur:v.cur,due:v.due||''});save('money')},
 saving(v){S.money.savings.push({id:uid(),name:v.name.trim(),target:num(v.target),saved:0,monthly:num(v.monthly),cur:v.cur});save('money')},
 dep(v,f){const s=S.money.savings.find(s=>s.id===f.dataset.id);if(s){s.saved=num(s.saved)+num(v.v);save('money')}},
 goal(v){S.goals.items.unshift({id:uid(),title:v.title.trim(),horizon:v.horizon,area:v.area,due:v.due||'',why:v.why.trim(),plan:v.plan.trim(),steps:[],created:today()});save('goals');toast('Goal added')},
 step(v,f){const g=S.goals.items.find(g=>g.id===f.dataset.g);if(g){g.steps=g.steps||[];g.steps.push({id:uid(),t:v.t.trim(),done:false});g.done=false;save('goals')}},
 book(v){S.books.items.unshift({id:uid(),title:v.title.trim(),author:v.author.trim(),pages:num(v.pages),current:0,status:v.status,notes:[],finished:v.status==='done'?today():''});save('books')},
 bpage(v,f){const b=S.books.items.find(b=>b.id===f.dataset.id);if(b){b.current=num(v.v);if(b.pages&&b.current>=b.pages&&b.status!=='done'){b.status='done';b.finished=today();toast('Finished — well done')}save('books')}},
 bnote(v,f){const b=S.books.items.find(b=>b.id===f.dataset.id);if(b){b.notes=b.notes||[];b.notes.push({id:uid(),text:v.text.trim(),page:v.page,date:today()});save('books')}},
 video(v){S.videos.items.push({id:uid(),title:v.title.trim(),url:v.url.trim(),note:v.note.trim(),level:0,reviews:0,next:today(),added:today()});save('videos');toast('Added — due today')},
 note(v){S.notes.items.push({id:uid(),title:v.title.trim(),body:v.body,tags:v.tags.split(',').map(t=>t.trim().toLowerCase()).filter(Boolean),kind:v.kind,date:today(),pin:false});save('notes');toast('Saved')},
 prof(v){const s=st();s.name=v.name.trim();s.gate=v.gate;s.celebrate=v.celebrate!=='off';for(const k of['sadaqahPct','readTarget','quranTarget'])s[k]=num(v[k]);save('settings');toast('Saved')},
 async pin(v){if(v.p1!==v.p2)return toast('The two PINs don’t match');st().pin=await hash(v.p1);unlocked(true);save('settings');toast('PIN set')},
 city(v){Object.assign(st().city,{name:v.name.trim()||'Dubai',lat:num(v.lat),lng:num(v.lng),tz:num(v.tz),fajr:num(v.fajr),isha:num(v.isha)});save('settings');toast('Location saved')},
 cur(v){const s=st();s.base=v.base;for(const k of CURS)s.rates[k]=k==='USD'?1:(num(v['r_'+k])||s.rates[k]);save('settings');toast('Currencies saved')},
 async restore(v){const f=v.file;if(!f||!f.size)return;try{await Backup.restoreText(await f.text())}catch(e){toast(e.message||'That file is not a Nur backup')}},
 async sbin(v,f){await busy(f.querySelector('button'),async()=>{await Sync.connect(v.url,v.anon,v.email,v.pw,v.mode);if(v.pass&&v.pass.length>=10){toast('Signed in — unlocking…');await Sync.setPass(v.pass);toast('Signed in and synced ✓');celebrate()}else toast('Signed in — now enter your passphrase');render()})},
 async sbpass(v,f){await busy(f.querySelector('button'),async()=>{toast('Unlocking…');await Sync.setPass(v.p);toast('Sync is on');render()})}
};
{const w=(k,fn)=>{const o=A[k];if(o)A[k]=function(d,b){const r=o.apply(this,arguments);try{fn(d)}catch(e){}return r}};
 w('pray',d=>{if(d.d===today()&&pcount(today())===5)celebrate('All five prayers today — alhamdulillah! 🤲')});
 w('tdone',()=>{const tt=todays();if(tt.length&&tt.every(t=>isDone(t,today())))celebrate('Every task for today is done — mashaAllah!')});
 w('adhinc',d=>{if(adhDone(d.w)&&!(ui.adhC||{})[d.w+today()]){ui.adhC=Object.assign(ui.adhC||{},{[d.w+today()]:1});celebrate()}});
 w('tgadd',d=>{const t=S.work.targets.find(x=>x.id===d.id);if(t&&num((t.log||{})[today().slice(0,7)])===num(t.target)&&num(d.n)>0)celebrate()});
 w('habit',()=>{const L=habits();if(L.every(x=>habitDone(x,today())))celebrate('All habits kept today!')});
 w('qread',()=>{if(num(S.daily.quran[today()])===num(st().quranTarget))celebrate('Quran target reached today 📖')});}
document.addEventListener('click',e=>{const b=e.target.closest('[data-a]');if(!b)return;const f=A[b.dataset.a];if(f){e.preventDefault();f(b.dataset,b)}});
document.addEventListener('submit',e=>{const f=e.target.closest('form[data-f]');if(!f)return;e.preventDefault();const fn=F[f.dataset.f];if(fn){fn(Object.fromEntries(new FormData(f)),f);if(f.dataset.close)closeSheet()}});
document.addEventListener('change',e=>{const el=e.target;if(el.dataset.c==='bstatus'){const b=S.books.items.find(b=>b.id===el.dataset.id);if(b){b.status=el.value;if(el.value==='done'&&!b.finished)b.finished=today();save('books')}}
 if(el.dataset.c==='ximport'&&el.files[0]){XI.read(el.files[0])}
 if(el.dataset.c==='lstatus'){ui.lf=Object.assign(ui.lf||{},{status:el.value});ui.llim=60;leadLive()}
 if(el.dataset.c==='lfu'){const L=LD.items().find(x=>x.id===el.dataset.id);if(L){if(el.value){L.fu=el.value;touch(L,'fu','Follow-up set for '+L.fu)}else delete L.fu;LD.commit();leadLive()}}
 if(el.dataset.c==='lstat'){const L=LD.items().find(x=>x.id===el.dataset.id);if(L){touch(L,'status',(L.status||'New')+' → '+el.value);L.status=el.value;if(el.value!=='New'&&!L.last)L.last=today();el.style.borderColor=statColor(el.value);LD.commit();LD.refresh()}}
 if(el.dataset.c==='limport'&&el.files.length){importLeads([...el.files]).catch(e=>toast('Import failed: '+e.message))}
 if(el.dataset.c==='qrec'){st().qrec=num(el.value);save('settings');if(QA.on){const k=ui.qplayK;QA.stop();QA.startAt(k)}}
 if(el.dataset.c==='qrep'){st().qrep=num(el.value);QA.rep=num(el.value);QA.left=QA.rep;U.settings=Date.now();cache()}
 if(el.dataset.c==='qspeed'){st().qspeed=num(el.value);QA.el.playbackRate=num(el.value);U.settings=Date.now();cache()}
 if(el.dataset.c==='qtaf'){st().qtaf=num(el.value);U.settings=Date.now();cache();const sh=$('#sheet');if(sh&&sh.dataset.k)showTafsir(sh.dataset.k)}
 if(el.dataset.c==='qsur'){A.qgo({v:(C.surahPages||[])[+el.value-1]||1})}
 if(el.dataset.c==='qjuz'){A.qgo({v:(C.juzPages||[])[+el.value-1]||1})}
 if(el.dataset.c==='qadaowe'){const q=S.daily.qada=S.daily.qada||{owe:{},done:{}};q.owe[el.dataset.k]=Math.max(0,num(el.value));save('daily')}
 if(el.dataset.c==='dictlang'){st().dictLang=el.value;save('settings')}
 if(el.dataset.c==='reciter'){st().reciter=el.value;save('settings')}
 if(el.dataset.c==='bknew'&&el.files[0]){Reader.addFromFile(el.files[0]).catch(e=>toast(e.message))}
 if(el.dataset.c==='bkfile'&&el.files[0]){Reader.attach(el.dataset.id,el.files[0]).then(k=>{if(k){render();Reader.open(el.dataset.id)}}).catch(e=>toast(e.message))}
 if(el.dataset.c==='txtype'){const c=$('#txcat');if(c)c.innerHTML=el.value==='income'?opt(incNames()):opt(cats())}
 if(el.dataset.c==='mfcat'||el.dataset.c==='mfsort'){ui.mf=Object.assign(ui.mf||{type:'all',cat:'',q:'',sort:'new'},{[el.dataset.c==='mfcat'?'cat':'sort']:el.value});render()}
 if(el.dataset.c==='base'){st().base=el.value;save('settings')}
 if(el.dataset.c==='pstage'){const p=S.work.pipe.find(x=>x.id===el.dataset.id);if(p){p.stage=el.value;p.upd=today();save('work')}}
 if(el.name==='cat'&&el.type==='radio'&&el.closest('.qform')){ui.qa=Object.assign(ui.qa||{type:'expense'},ui.qa&&ui.qa.type==='income'?{icat:el.value}:{cat:el.value});el.closest('.chips').querySelectorAll('.chip').forEach(c=>c.classList.toggle('on',c.contains(el)))}
 if(el.name==='rate'&&el.type==='radio'){el.closest('.chips').querySelectorAll('.chip').forEach(c=>c.classList.toggle('on',c.contains(el)))}});

/* ---------------- PIN lock ---------------- */
async function hash(p){const b=await crypto.subtle.digest('SHA-256',enc.encode('nur:'+p));return toB64(b)}
function unlocked(set){try{if(set)sessionStorage.setItem('nur-ok',st().pin);return sessionStorage.getItem('nur-ok')===st().pin}catch(e){if(set)window.__nurok=st().pin;return window.__nurok===st().pin}}
function checkLock(){if(!st().pin||unlocked()||$('.lock'))return;const o=document.createElement('div');o.className='lock';
 o.innerHTML='<form class="card gold"><p class="ar basmala" lang="ar" style="margin:0">نُور</p><p class="mut small" style="margin:0">Enter your PIN</p><input type="password" inputmode="numeric" autocomplete="current-password" aria-label="PIN" required><button class="btn">Unlock</button><p class="small" style="color:var(--red);margin:0;min-height:1.2em"></p></form>';
 document.body.append(o);const i=o.querySelector('input');i.focus();
 o.querySelector('form').addEventListener('submit',async e=>{e.preventDefault();if(await hash(i.value)===st().pin){unlocked(true);o.remove()}else{o.querySelector('p:last-child').textContent='Wrong PIN';i.value=''}})}

/* ---------------- start ---------------- */
(async()=>{
 applyLoaded(await idb.get('state'));
 await Promise.all([Sync.load(),Backup.load(),Notify.load(),Reader.load(),Q.load(),QT.load()]);QA.rep=st().qrep===0?0:(num(st().qrep)||1);QA.left=QA.rep;
 setNav(navOpen);FT.load();route();checkLock();Notify.plan();await Sync.run();seedOnce();render();
 try{matchMedia('(prefers-color-scheme: dark)').addEventListener('change',()=>render())}catch(e){}
 if(navigator.storage&&navigator.storage.persist)navigator.storage.persist().catch(()=>{});
 setInterval(()=>{if(!typing()&&(ui.view==='home'||ui.view==='prayer'))render()},60000);
})();
}
