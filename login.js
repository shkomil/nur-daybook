const api='https://mpeteeaomdjapddlkuhf.supabase.co',apikey='sb_publishable_FJmgiD_oBAwqeNgespSJ_w_Bt2iiAqC',digest='07353ce483911b92db89bfca824e82a7c70f2d31e8438a311656c19b796bfee8',objectPath='nur-owner-v1/'+digest+'.bin';
(async()=>{
const form=document.getElementById('enterNur'), message=form.querySelector('output'), button=form.querySelector('button');
const params=new URLSearchParams(location.hash.slice(1));
const recovery=params.get('type')==='recovery'&&!!params.get('access_token');
const expired=params.has('error')||params.has('error_code');
if(expired||params.has('access_token'))history.replaceState(null,'',location.pathname);
let token,deadline,channel,closing=false;
const headers=()=>({apikey,Authorization:'Bearer '+token});
const object=api+'/storage/v1/object/authenticated/'+objectPath;
async function end(broadcast=true){
 if(closing)return;
 closing=true;
 document.documentElement.style.visibility='hidden';
 if(broadcast)channel?.postMessage('lock');
 sessionStorage.removeItem('nur-ok');
 try{await fetch(api+'/auth/v1/logout?scope=local',{method:'POST',headers:headers(),signal:AbortSignal.timeout(3500)})}catch{}
 location.reload();
}
async function verify(){
 if(!token||closing)return;
 try{
 if(Date.now()>=deadline)return end(false);
 const r=await fetch(object,{method:'GET',headers:{...headers(),Range:'bytes=0-0'},cache:'no-store',signal:AbortSignal.timeout(8000)});
 if(!r.ok)return end(false);
 if(!closing)document.documentElement.style.visibility='';
 }catch{end(false)}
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
 button.insertAdjacentHTML('beforebegin','<label>New password<input type="password" autocomplete="new-password" id="newNur" required></label><label>Confirm new password<input type="password" autocomplete="new-password" id="repeatNur" required></label><p style="font-size:14px">This changes your Nur sign-in and sync password. Your encryption passphrase stays the same.</p>');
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
 let r;
 if(recovery){
 token=params.get('access_token');
 const check=await fetch(api+'/auth/v1/user',{headers:headers(),cache:'no-store'});
 if(!check.ok||(await check.json()).id!=='bc1eeec0-c12c-47c4-894c-1b2119172581')throw Error('Invalid or expired link. Request a new reset email.');
 }else{
 const name=login.value.trim(),isNur=name.toLowerCase()==='nur';
 if(!isNur&&!name.includes('@'))throw Error('Enter Nur or your account email.');
 const response=await fetch(api+(isNur?'/functions/v1/nur-admin-login':'/auth/v1/token?grant_type=password'),{method:'POST',headers:{apikey,'Content-Type':'application/json'},body:JSON.stringify({...(isNur?{username:'admin'}:{email:name}),password:pw.value}),signal:AbortSignal.timeout(20000)});
 document.getElementById('pwNur').value='';
 if(!response.ok)throw Error(response.status===429?'Too many attempts. Try again later.':'Sign-in failed. Check your username and password.');
 const auth=await response.json();
 token=auth.access_token;
 deadline=Date.now()+Math.min(3600,Number(auth.expires_in)||3600)*1000;
 r=await fetch(object,{headers:headers(),cache:'no-store',signal:AbortSignal.timeout(45000)});
 if(!r.ok)throw Error('This account cannot open the private daybook. Check access with the owner.');
 }
 if(change){
 const result=await fetch(api+'/auth/v1/user',{method:'PUT',headers:{...headers(),'Content-Type':'application/json'},body:JSON.stringify({password:form.querySelector('#newNur').value}),signal:AbortSignal.timeout(20000)});
 form.reset();
 if(!result.ok){const why=await result.json().catch(()=>({}));throw Error(why.code==='weak_password'?'Supabase requires a stronger password.':'Password could not be changed. Choose a different password and try again.');}
 await fetch(api+'/auth/v1/logout?scope=local',{method:'POST',headers:headers(),signal:AbortSignal.timeout(4000)}).catch(()=>{});
 token=null;form.replaceChildren();message.textContent='Password changed. Sign in with your new password.';form.append(message,link);return;
 }
 const bytes=await r.arrayBuffer();
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
 if(hash!==digest)throw Error('The private file did not pass verification.');
 const files=JSON.parse(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text());
 if('BroadcastChannel' in window){channel=new BroadcastChannel('nur-owner-access');channel.onmessage=()=>end(false)}
 setTimeout(()=>end(false),Math.max(0,deadline-Date.now()));
 setInterval(verify,60000);
 addEventListener('pagehide',()=>document.documentElement.style.visibility='hidden');
 addEventListener('pageshow',e=>{if(e.persisted)verify()});
 document.addEventListener('visibilitychange',()=>{if(document.hidden)document.documentElement.style.visibility='hidden';else verify()});
 document.body.innerHTML=files.body;
 window.nurFiles=files;
 document.getElementById('leaveNur').onclick=()=>end();
 for(const name of ['content.js','countries.js','app.js']){
 const script=document.createElement('script');script.textContent=files[name];document.body.append(script);script.remove();
 }
 }catch(error){
 if(token&&!recovery){fetch(api+'/auth/v1/logout?scope=local',{method:'POST',headers:headers()}).catch(()=>{});token=null}
 message.textContent=error.name==='Error'?error.message:'Could not open Nur. Check your connection and try again.';
 button.disabled=false;
 }
};
message.textContent=expired?'This link is invalid or expired. Select Forgot password to request a new one.':'';button.disabled=false;
})().catch(()=>{document.querySelector('#entry output').textContent='Please enable browser storage and reload.'});
