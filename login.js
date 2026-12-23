const api='https://mpeteeaomdjapddlkuhf.supabase.co',apikey='sb_publishable_FJmgiD_oBAwqeNgespSJ_w_Bt2iiAqC',digest='784e99cf2921a0457959e52cbd118707b4c1adcfc4983506de58caf0ef56025c',objectPath='nur-owner-v1/'+digest+'.bin';
(async()=>{
const form=document.getElementById('enterNur'), message=form.querySelector('output'), button=form.querySelector('button');
const params=new URLSearchParams(location.hash.slice(1));
const recovery=params.get('type')==='recovery'&&!!params.get('access_token');
const expired=params.has('error')||params.has('error_code');
if(expired||params.has('access_token'))history.replaceState(null,'',location.pathname);
const KEEP='nur-session',BUNDLE='nur-bundle';
let token,refresh,expiresAt=0,timer,channel,closing=false,keep=false,opened=false,uid='',email='';
const headers=()=>({apikey,Authorization:'Bearer '+token});
const object=api+'/storage/v1/object/authenticated/'+objectPath;
const store={get(){try{return JSON.parse(localStorage.getItem(KEEP)||'null')}catch{return null}},set(v){try{localStorage.setItem(KEEP,JSON.stringify(v))}catch{}},clear(){try{localStorage.removeItem(KEEP)}catch{}}};
async function forget(){store.clear();try{if('caches' in window)await caches.delete(BUNDLE)}catch{}}
function show(){if(!closing)document.documentElement.style.visibility=''}
async function end(broadcast=true,wipe=true){
 if(closing)return;
 closing=true;clearTimeout(timer);
 document.documentElement.style.visibility='hidden';
 if(broadcast)channel?.postMessage('lock');
 sessionStorage.removeItem('nur-ok');
 if(wipe)await forget();
 if(token)try{await fetch(api+'/auth/v1/logout?scope=local',{method:'POST',headers:headers(),signal:AbortSignal.timeout(3500)})}catch{}
 location.reload();
}
function who(t){try{const p=JSON.parse(atob(String(t).split('.')[1].replace(/-/g,'+').replace(/_/g,'/')));uid=p.sub||uid;email=p.email||email}catch{}}
function took(auth){
 token=auth.access_token;who(token);
 if(auth.refresh_token)refresh=auth.refresh_token;
 expiresAt=Date.now()+Math.min(3600,Number(auth.expires_in)||3600)*1000;
 if(keep&&refresh)store.set({r:refresh});
}
// Returns 'ok', 'denied' (the session is no longer valid) or 'offline' (could not reach Supabase).
async function renew(){
 if(keep){const s=store.get();if(s&&s.r)refresh=s.r}// another tab may have renewed already
 if(!refresh)return 'denied';
 try{
 const r=await fetch(api+'/auth/v1/token?grant_type=refresh_token',{method:'POST',headers:{apikey,'Content-Type':'application/json'},body:JSON.stringify({refresh_token:refresh}),signal:AbortSignal.timeout(15000)});
 if(r.status===400||r.status===401||r.status===403)return 'denied';
 if(!r.ok)return 'offline';
 took(await r.json());schedule();return 'ok';
 }catch{return 'offline'}
}
function schedule(){
 clearTimeout(timer);
 if(!refresh){timer=setTimeout(()=>end(false,false),Math.max(0,expiresAt-Date.now()));return}
 timer=setTimeout(async()=>{const s=await renew();if(s==='denied')end(false);else if(s==='offline')timer=setTimeout(schedule,60000)},Math.max(30000,expiresAt-Date.now()-120000));
}
async function verify(){
 if(closing||!opened)return;
 if(!token||Date.now()>=expiresAt-60000){
 if(!refresh){if(token)return end(false,false);return show()}
 const s=await renew();
 if(s==='denied')return end(false);
 if(s==='offline')return show();
 }
 try{
 const r=await fetch(object,{method:'GET',headers:{...headers(),Range:'bytes=0-0'},cache:'no-store',signal:AbortSignal.timeout(8000)});
 if(r.status===401||r.status===403||r.status===400){if(refresh&&await renew()==='ok')return show();return end(false)}
 }catch{}
 show();
}
async function cached(){
 try{if(!('caches' in window))return null;const c=await caches.open(BUNDLE);const m=await c.match('./'+digest+'.bin');return m?await m.arrayBuffer():null}catch{return null}
}
async function remember(bytes){
 if(!keep||!refresh)return;
 try{if(!('caches' in window))return;await caches.delete(BUNDLE);const c=await caches.open(BUNDLE);await c.put('./'+digest+'.bin',new Response(bytes))}catch{}
}
const sha=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
async function bundle(){
 const saved=await cached();
 if(saved&&await sha(saved)===digest)return saved;
 if(!token)throw Error('Nur needs the internet to open the first time on this device.');
 const r=await fetch(object,{headers:headers(),cache:'no-store',signal:AbortSignal.timeout(45000)});
 if(!r.ok)throw Error('This account cannot open the private daybook. Check access with the owner.');
 const bytes=await r.arrayBuffer();
 if(await sha(bytes)!==digest)throw Error('The private file did not pass verification.');
 await remember(bytes);
 return bytes;
}
async function open(bytes){
 const files=JSON.parse(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text());
 if('BroadcastChannel' in window){channel=new BroadcastChannel('nur-owner-access');channel.onmessage=()=>end(false)}
 schedule();
 setInterval(verify,60000);
 addEventListener('online',verify);
 addEventListener('pagehide',()=>document.documentElement.style.visibility='hidden');
 addEventListener('pageshow',e=>{if(e.persisted)verify()});
 document.addEventListener('visibilitychange',()=>{if(document.hidden)document.documentElement.style.visibility='hidden';else verify()});
 opened=true;
 // The app's sync uses this same sign-in, so data follows the account to every device.
 window.nurAuth={uid:()=>uid,email:()=>email,async token(){if(!token||Date.now()>=expiresAt-60000){const s=await renew();if(s==='denied'){end(false);throw Error('Please sign in again')}if(!token)throw Error('Offline')}return token}};
 document.body.innerHTML=files.body;
 window.nurFiles=files;
 document.getElementById('leaveNur').onclick=()=>end();
 for(const name of ['content.js','countries.js','app.js']){
 const script=document.createElement('script');script.textContent=files[name];document.body.append(script);script.remove();
 }
}
if('serviceWorker' in navigator){
 for(const reg of await navigator.serviceWorker.getRegistrations())if(reg.scope===new URL('./',location.href).href)await reg.unregister();
}
if('caches' in window)for(const k of await caches.keys())if(/^nur-v[0-9]/.test(k))await caches.delete(k);
const login=form.querySelector('#emailNur'),pw=form.querySelector('#pwNur');
login.type='text';login.autocapitalize='none';login.spellcheck=false;login.parentElement.firstChild.textContent='Username or email';
const forgot=!recovery&&new URLSearchParams(location.search).get("password")==="forgot";
const change=recovery||new URLSearchParams(location.search).get('password')==='change';
const link=document.createElement('a');
link.href=change||forgot?'./':'?password=change';
link.textContent=change||forgot?'Back to sign in':'Change password';
link.style.cssText='display:block;text-align:center;color:#164b39;margin-top:12px';
form.append(link);
if(change){
 form.querySelector('h1').textContent='Change password';
 pw.parentElement.firstChild.textContent='Current password';
 button.insertAdjacentHTML('beforebegin','<label>New password<input type="password" autocomplete="new-password" id="newNur" required minlength="8"></label><label>Confirm new password<input type="password" autocomplete="new-password" id="repeatNur" required minlength="8"></label><p style="font-size:14px">This changes your Nur sign-in and sync password. Your encryption passphrase stays the same.</p>');
 button.textContent='Save new password';
}
if(recovery){
 login.parentElement.remove();pw.parentElement.remove();
 form.querySelector('h1').textContent='Reset your password';
}else if(forgot){
 form.querySelector('h1').textContent='Reset your password';
 login.type='email';login.parentElement.firstChild.textContent='Registered email';
 pw.parentElement.remove();button.textContent='Send reset link';
}else if(!change){
 button.insertAdjacentHTML('beforebegin','<label style="display:flex;gap:10px;align-items:center;font-weight:400;margin:0 0 8px"><input type="checkbox" id="keepNur" checked style="width:auto;margin:0">Keep me signed in on this device</label>');
 const reset=link.cloneNode();reset.href='?password=forgot';reset.textContent='Forgot password?';form.append(reset);
}
form.onsubmit=async event=>{
 event.preventDefault();
 if(button.disabled)return;
 button.disabled=true;
 message.textContent='Checking access…';
 try{
 if(change&&form.querySelector('#newNur').value!==form.querySelector('#repeatNur').value)throw Error('New passwords do not match.');
 if(forgot){
 const sent=await fetch(api+'/auth/v1/recover',{method:'POST',headers:{apikey,'Content-Type':'application/json'},body:JSON.stringify({email:login.value.trim()}),signal:AbortSignal.timeout(20000)});
 if(!sent.ok)throw Error(sent.status===429?'Please wait before requesting another link.':'Could not send a reset email. Please try again.');
 message.textContent='If the email is registered, check your inbox and spam folder for a reset link.';return;
 }
 if(recovery){
 token=params.get('access_token');
 const check=await fetch(api+'/auth/v1/user',{headers:headers(),cache:'no-store'});
 if(!check.ok||(await check.json()).id!=='bc1eeec0-c12c-47c4-894c-1b2119172581')throw Error('Invalid or expired link. Request a new reset email.');
 }else{
 const name=login.value.trim(),isNur=name.toLowerCase()==='nur';
 if(!isNur&&!name.includes('@'))throw Error('Enter Nur or your account email.');
 keep=!change&&!!form.querySelector('#keepNur')?.checked;
 const secret=pw.value;
 const response=await fetch(api+(isNur?'/functions/v1/nur-admin-login':'/auth/v1/token?grant_type=password'),{method:'POST',headers:{apikey,'Content-Type':'application/json'},body:JSON.stringify({...(isNur?{username:'admin'}:{email:name}),password:secret}),signal:AbortSignal.timeout(20000)});
 document.getElementById('pwNur').value='';
 if(!response.ok)throw Error(response.status===429?'Too many attempts. Try again later.':'Sign-in failed. Check your username and password.');
 took(await response.json());
 // The "Nur" username returns no long-lived session, so get one with the account's own email to stay signed in.
 if(keep&&!refresh&&isNur){try{if(!email){const u=await fetch(api+'/auth/v1/user',{headers:headers(),cache:'no-store',signal:AbortSignal.timeout(15000)});if(u.ok)email=(await u.json()).email||''}
 if(email){const again=await fetch(api+'/auth/v1/token?grant_type=password',{method:'POST',headers:{apikey,'Content-Type':'application/json'},body:JSON.stringify({email,password:secret}),signal:AbortSignal.timeout(20000)});if(again.ok)took(await again.json())}}catch{}}
 if(!change){
 const r=await fetch(object,{method:'GET',headers:{...headers(),Range:'bytes=0-0'},cache:'no-store',signal:AbortSignal.timeout(20000)});
 if(!r.ok)throw Error('This account cannot open the private daybook. Check access with the owner.');
 }
 }
 if(change){
 const result=await fetch(api+'/auth/v1/user',{method:'PUT',headers:{...headers(),'Content-Type':'application/json'},body:JSON.stringify({password:form.querySelector('#newNur').value}),signal:AbortSignal.timeout(20000)});
 form.reset();
 if(!result.ok){const why=await result.json().catch(()=>({}));throw Error(why.code==='weak_password'?'Supabase requires a stronger password.':'Password could not be changed. Choose a different password and try again.');}
 await fetch(api+'/auth/v1/logout?scope=local',{method:'POST',headers:headers(),signal:AbortSignal.timeout(4000)}).catch(()=>{});
 await forget();
 token=null;refresh=null;form.replaceChildren();message.textContent='Password changed. Sign in with your new password.';form.append(message,link);return;
 }
 message.textContent='Opening Nur…';
 await open(await bundle());
 }catch(error){
 if(token&&!recovery){fetch(api+'/auth/v1/logout?scope=local',{method:'POST',headers:headers()}).catch(()=>{});token=null;refresh=null;store.clear()}
 message.textContent=error.name==='Error'?error.message:'Could not open Nur. Check your connection and try again.';
 button.disabled=false;
 }
};
// Reopen a kept session without asking for the password again.
const saved=!change&&!forgot&&!recovery&&store.get();
if(saved&&saved.r){
 keep=true;refresh=saved.r;message.textContent='Opening Nur…';
 const s=await renew();
 if(s==='ok'||s==='offline'){
 try{
 if(s==='offline'){const b=await cached();if(!b||await sha(b)!==digest)throw Error('offline');await open(b);return}
 await open(await bundle());return;
 }catch(e){
 message.textContent=s==='offline'?'You are offline. Connect to the internet and reload to open Nur.':(e.name==='Error'&&e.message!=='offline'?e.message:'Could not open Nur. Please sign in.');
 button.disabled=false;return;
 }
 }
 await forget();refresh=null;
 message.textContent='Please sign in again.';button.disabled=false;return;
}
message.textContent=expired?'This link is invalid or expired. Select Forgot password to request a new one.':'';button.disabled=false;
})().catch(()=>{document.querySelector('#entry output').textContent='Please enable browser storage and reload.'});
