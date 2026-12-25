// ScholarTips subscription Worker - single-file bundle for Cloudflare dashboard deploy
// ScholarTips subscription core: pure logic, no I/O. Tested by test/core.test.js.
const CONSENT_VERSION = '2026-12-23-v1';
function validEmail(e){return typeof e==='string'&&e.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e.trim());}
function normEmail(e){return String(e||'').trim().toLowerCase();}
function cleanPrefs(p={}){
  const channels=['email','push','both'].includes(p.channel)?p.channel:'email';
  const time=/^([01]\d|2[0-3]):[0-5]\d$/.test(p.time||'')?p.time:'08:00';
  let tz='Asia/Kabul'; try{Intl.DateTimeFormat('en',{timeZone:p.timezone});tz=p.timezone;}catch(e){}
  return {channel:channels,frequency:['daily','weekly','monthly'].includes(p.frequency)?p.frequency:(p.frequency==='near_deadline'?'monthly':'daily'),time,timezone:tz,lang:p.lang==='en'?'en':'fa',
    onlySuitable:p.onlySuitable!==false,
    profile:{citizenship:String(p.profile?.citizenship||'AF').slice(0,3).toUpperCase(),
      residence:String(p.profile?.residence||'AF').slice(0,3).toUpperCase(),
      level:['bachelor','master','phd'].includes(p.profile?.level)?p.profile.level:'',
      field:String(p.profile?.field||'general').slice(0,40),
      destinations:Array.isArray(p.profile?.destinations)?p.profile.destinations.slice(0,12).map(x=>String(x).slice(0,60)):[],
      funding:['any','full','tuition_stipend'].includes(p.profile?.funding)?p.profile.funding:'any'}};
}
function eligibilityOf(item,profile){
  const e=item.eligibility||{};const c=profile.citizenship;
  if(Array.isArray(e.excludedCitizenships)&&e.excludedCitizenships.includes(c))return 'ineligible';
  if(Array.isArray(e.citizenships))return e.citizenships.includes(c)?'eligible':'ineligible';
  if(e.citizenships==='all')return 'eligible';
  if(c==='AF'&&item.afghanStatus==='explicit')return 'eligible';
  return 'check';
}
function itemLevels(item){
  if(item.eligibility?.levels?.length)return item.eligibility.levels;
  return item.degree==='both'?['bachelor','master']:[item.degree].filter(Boolean);
}
function scoreItem(item,profile,now=new Date()){
  const el=eligibilityOf(item,profile);let score=0;
  if(el==='eligible')score+=40;else if(el==='check')score+=14;else return{score:0,eligibility:el};
  if(profile.level&&itemLevels(item).includes(profile.level))score+=25;
  const tags=item.eligibility?.fieldTags||[];
  if(profile.field&&profile.field!=='general'&&(tags.includes(profile.field)||tags.includes('general')))score+=12;
  if(item.fundingLevel==='full')score+=12;else if((item.covers||[]).includes('stipend'))score+=8;
  if(item.status==='open')score+=8;else if(item.status==='soon')score+=5;
  if(profile.destinations?.length&&profile.destinations.some(d=>
    String(item.countryEn||'').toLowerCase().includes(String(d).toLowerCase())))score+=8;
  const lv=item.lastVerified?new Date(item.lastVerified):null;
  const isNew=!!lv&&(now-lv)>=0&&(now-lv)<=7*864e5;
  return{score:Math.min(98,score),eligibility:el,isNew};
}
function buildDigest(items,prefs,{now=new Date(),sentSlugs=new Set(),limit=5}={}){
  const profile=prefs.profile;
  let rows=items.filter(it=>it.status!=='closed'&&it.url&&!sentSlugs.has(it.slug))
    .map(it=>({item:it,...scoreItem(it,profile,now)}))
    .filter(r=>r.eligibility!=='ineligible');
  const days=prefs.frequency==='monthly'?31:prefs.frequency==='weekly'?7:2;
  rows=rows.filter(r=>{const a=new Date(r.item.addedAt||r.item.lastVerified||'');return !isNaN(a)&&(now-a)>=0&&(now-a)<=days*864e5;});
  if(prefs.onlySuitable)rows=rows.filter(r=>r.score>=55&&(!profile.level||itemLevels(r.item).includes(profile.level)));
  // Prefer not-yet-sent, then new, then score, then nearest deadline.
  rows.sort((a,b)=>(b.isNew-a.isNew)||(b.score-a.score)
    ||String(a.item.deadline||'9999').localeCompare(String(b.item.deadline||'9999')));
  return rows.slice(0,limit);
}
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function digestContent(rows,prefs,{unsubscribeUrl='',date=new Date()}={}){
  const en=prefs.lang==='en';const day=date.toISOString().slice(0,10);
  const freqFa={daily:'روزانه',weekly:'هفتگی',monthly:'ماهانه'}[prefs.frequency]||'روزانه';
  const freqEn={daily:'daily',weekly:'weekly',monthly:'monthly'}[prefs.frequency]||'daily';
  const subject=en?`Your ${freqEn} ScholarTips digest — ${rows.length} suitable ${rows.length===1?'opportunity':'opportunities'} for you`
                  :`خلاصه ${freqFa} اسکالر‌تیپس — ${rows.length} فرصت مناسب برای شما`;
  const hello=en?'Hello dear friend,':'سلام دوست عزیز،';
  const intro=en?`We searched the newest scholarships for your profile and found ${rows.length} suitable ${rows.length===1?'opportunity':'opportunities'} for you. Take a look — one of them may be the door you have been waiting for.`
                 :`تازه‌ترین بورسیه‌ها را برای پروفایل شما بررسی کردیم و ${rows.length} فرصت مناسب برای‌تان پیدا شد. نگاهی بیندازید؛ شاید یکی از همین‌ها همان دری باشد که منتظرش بودید.`;
  const closing=en?'We are with you on this journey. Keep going — your future is worth it.'
                   :'در این مسیر کنار شما هستیم. ادامه بدهید؛ آینده شما ارزشش را دارد.';
  const sign=en?'With warm wishes,\nScholarTips':'با آرزوی موفقیت،\nاسکالر‌تیپس';
  const lines=rows.map((r,i)=>{const it=r.item;
    return `${i+1}. ${en?(it.nameEn||it.nameFa):(it.nameFa||it.nameEn)} — ${en?(it.countryEn||it.countryFa):(it.countryFa||it.countryEn)} · ${r.score}% ${en?'match':'تناسب'}${r.isNew?(en?' · new':' · تازه'):''}\n${en?'Deadline: ':'مهلت: '}${(en?it.deadlineTextEn:it.deadlineText)||it.deadline||(en?'on official page':'در صفحه رسمی')}\n${it.url}`;});
  const text=[hello,'',intro,'',...(lines.length?lines:[en?'No new suitable opportunity this time.':'این بار فرصت مناسب تازه‌ای پیدا نشد.']),'',
    en?'See all opportunities in the app: https://raw.githubusercontent.com/sultani1993/scholartips-app/main/ScholarTips.apk'
      :'دیدن همه فرصت‌ها در اپ: https://raw.githubusercontent.com/sultani1993/scholartips-app/main/ScholarTips.apk',
    '',closing,'',sign,
    unsubscribeUrl?(en?`Unsubscribe: ${unsubscribeUrl}`:`لغو اشتراک: ${unsubscribeUrl}`):''].join('\n\n');
  const html=`<!doctype html><html lang="${en?'en':'fa'}" dir="${en?'ltr':'rtl'}"><body style="font-family:Tahoma,Arial,sans-serif;color:#163b4e;background:#f4f8f9;margin:0;padding:24px 12px">`
    +`<div style="max-width:640px;margin:auto;background:#ffffff;border-radius:20px;padding:28px 24px;border-top:6px solid #ef5b26">`
    +`<div style="font-size:22px;font-weight:800;color:#10364c">ScholarTips <span style="color:#ef5b26">·</span> اسکالر‌تیپس</div>`
    +`<h2 style="color:#10364c;margin:18px 0 8px">${esc(subject)}</h2>`
    +`<p style="line-height:1.9">${esc(hello)}</p><p style="line-height:1.9">${esc(intro)}</p>`
    +rows.map(r=>{const it=r.item;return `<div style="border:1px solid #dfe6e6;border-inline-start:4px solid #ef5b26;border-radius:12px;padding:14px;margin:12px 0;line-height:1.8">`
      +`<b>${esc(en?(it.nameEn||it.nameFa):(it.nameFa||it.nameEn))}</b> — ${esc(en?(it.countryEn||it.countryFa):(it.countryFa||it.countryEn))} · ${r.score}% ${en?'match':'تناسب'}`
      +`<div>${en?'Deadline: ':'مهلت: '}${esc((en?it.deadlineTextEn:it.deadlineText)||it.deadline||'')}</div>`
      +`<a href="${esc(it.url)}" style="color:#075f98;font-weight:700">${en?'Official link':'لینک رسمی'}</a></div>`;}).join('')
    +`<p style="text-align:center;margin:22px 0"><a href="https://raw.githubusercontent.com/sultani1993/scholartips-app/main/ScholarTips.apk" style="display:inline-block;background:#075f98;color:#fff;padding:12px 22px;border-radius:12px;text-decoration:none;font-weight:700">${en?'See all opportunities in the app':'دیدن همه فرصت‌ها در اپ'}</a></p>`
    +`<p style="line-height:1.9">${esc(closing)}</p>`
    +`<p style="line-height:1.9">${esc(sign).replace('\n','<br>')}</p>`
    +(unsubscribeUrl?`<p style="font-size:13px;color:#6b7f8a"><a href="${esc(unsubscribeUrl)}" style="color:#6b7f8a">${en?'Unsubscribe':'لغو اشتراک'}</a> · scholartips.eu</p>`:`<p style="font-size:13px;color:#6b7f8a">scholartips.eu</p>`)
    +`</div></body></html>`;
  const pushTitle=en?'Suitable opportunities for you':'فرصت‌های مناسب برای شما';
  const pushBody=rows.length?`${rows.length} ${en?'suitable opportunities; best:':'فرصت مناسب؛ بهترین:'} ${en?(rows[0].item.nameEn||rows[0].item.nameFa):(rows[0].item.nameFa||rows[0].item.nameEn)} (${rows[0].score}%) — ScholarTips`
                            :(en?'No new suitable opportunity this time. — ScholarTips':'این بار فرصت مناسب تازه‌ای نیست. — اسکالر‌تیپس');
  return{subject,text,html,pushTitle,pushBody,day};
}
function localParts(date,timezone){
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(date);
  const g=t=>parts.find(p=>p.type===t)?.value;
  return{day:`${g('year')}-${g('month')}-${g('day')}`,time:`${g('hour')}:${g('minute')}`};
}
function isDue(prefs,now,lastSentDay){
  const lp=localParts(now,prefs.timezone);
  if(lp.day===lastSentDay||lp.time<prefs.time)return null;
  if(prefs.frequency==='weekly'&&lastSentDay&&(new Date(lp.day)-new Date(lastSentDay))<7*864e5)return null;
  if(prefs.frequency==='monthly'&&lastSentDay){
    const last=new Date(lastSentDay+'T00:00:00Z');
    const next=new Date(Date.UTC(last.getUTCFullYear(),last.getUTCMonth()+1,last.getUTCDate()));
    if(new Date(lp.day+'T00:00:00Z')<next)return null;}
  return lp.day;
}
async function sha256Hex(s){
  const buf=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s));
  return[...new Uint8Array(buf)].map(b=>b.toString(16).padStart(2,'0')).join('');
}
function newToken(){const a=new Uint8Array(32);crypto.getRandomValues(a);
  return[...a].map(b=>b.toString(16).padStart(2,'0')).join('');}
// Brevo transactional email + Firebase Cloud Messaging HTTP v1 adapters.
// Both return {ok, skipped?, status?, detail?}; never throw on provider errors.
async function sendBrevoEmail(env,{to,subject,text,html},fetchFn=fetch){
  if(!env.BREVO_API_KEY||!env.SENDER_EMAIL)return{ok:false,skipped:true,detail:'brevo_not_configured'};
  try{
    const r=await fetchFn('https://api.brevo.com/v3/smtp/email',{method:'POST',
      headers:{'api-key':env.BREVO_API_KEY,'content-type':'application/json',accept:'application/json'},
      body:JSON.stringify({sender:{name:env.SENDER_NAME||'ScholarTips',email:env.SENDER_EMAIL},
        to:[{email:to}],subject,textContent:text,htmlContent:html})});
    return{ok:r.ok,status:r.status,detail:r.ok?'sent':(await r.text()).slice(0,300)};
  }catch(e){return{ok:false,detail:String(e).slice(0,300)};}
}
const b64url=buf=>btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const b64urlStr=s=>b64url(new TextEncoder().encode(s));
async function fcmAccessToken(env,fetchFn=fetch,now=new Date()){
  if(!env.FCM_SERVICE_ACCOUNT_JSON)return null;
  let sa;try{sa=JSON.parse(env.FCM_SERVICE_ACCOUNT_JSON);}catch(e){return null;}
  if(!sa.client_email||!sa.private_key||!sa.project_id)return null;
  const iat=Math.floor(now.getTime()/1000);
  const head=b64urlStr(JSON.stringify({alg:'RS256',typ:'JWT'}));
  const claim=b64urlStr(JSON.stringify({iss:sa.client_email,sub:sa.client_email,
    aud:'https://oauth2.googleapis.com/token',iat,exp:iat+3600,
    scope:'https://www.googleapis.com/auth/firebase.messaging'}));
  const pem=sa.private_key.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g,'');
  const der=Uint8Array.from(atob(pem),c=>c.charCodeAt(0));
  const key=await crypto.subtle.importKey('pkcs8',der,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['sign']);
  const sig=await crypto.subtle.sign('RSASSA-PKCS1-v1_5',key,new TextEncoder().encode(`${head}.${claim}`));
  const jwt=`${head}.${claim}.${b64url(sig)}`;
  const r=await fetchFn('https://oauth2.googleapis.com/token',{method:'POST',
    headers:{'content-type':'application/x-www-form-urlencoded'},
    body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion:jwt})});
  if(!r.ok)return null;
  const j=await r.json();return{token:j.access_token,projectId:sa.project_id};
}
async function sendFcmPush(env,{deviceToken,title,body,data={}},fetchFn=fetch){
  if(!env.FCM_SERVICE_ACCOUNT_JSON)return{ok:false,skipped:true,detail:'fcm_not_configured'};
  try{
    const auth=await fcmAccessToken(env,fetchFn);
    if(!auth)return{ok:false,detail:'fcm_auth_failed'};
    const r=await fetchFn(`https://fcm.googleapis.com/v1/projects/${auth.projectId}/messages:send`,
      {method:'POST',headers:{authorization:`Bearer ${auth.token}`,'content-type':'application/json'},
       body:JSON.stringify({message:{token:deviceToken,notification:{title,body},
         data:Object.fromEntries(Object.entries(data).map(([k,v])=>[k,String(v)])),
         android:{priority:'normal',notification:{channel_id:'scholartips_daily'}}}})});
    return{ok:r.ok,status:r.status,detail:r.ok?'sent':(await r.text()).slice(0,300)};
  }catch(e){return{ok:false,detail:String(e).slice(0,300)};}
}
// ScholarTips subscription backend — Cloudflare Worker + D1.
// Routes: GET /health, POST /subscribe, GET /confirm?token=, GET /unsubscribe?token=,
// POST /unsubscribe, GET/POST /preferences?token=, POST /push-token, POST /run-daily (admin).
// Cron: hourly; sends each confirmed subscriber their digest at/after their local time, once/day.

const json=(o,status=200)=>new Response(JSON.stringify(o),{status,headers:{'content-type':'application/json','access-control-allow-origin':'*'}});
const page=(title,body)=>new Response(`<!doctype html><html lang="fa" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font-family:Tahoma,Arial,sans-serif;color:#163b4e;max-width:560px;margin:40px auto;padding:20px"><h2 style="color:#10364c">${title}</h2><p>${body}</p><p><a href="https://scholartips.eu">scholartips.eu</a></p></body></html>`,
  {headers:{'content-type':'text/html; charset=utf-8'}});
const nowIso=()=>new Date().toISOString();
const base=env=>(env.PUBLIC_BASE_URL||'').replace(/\/$/,'');

async function byManageToken(env,token){
  if(!token)return null;const h=await sha256Hex(token);
  return env.DB.prepare('SELECT * FROM subscribers WHERE manage_token_hash=? OR unsubscribe_token_hash=?').bind(h,h).first();
}
async function handleSubscribe(req,env,deps={}){
  const sendEmail=deps.sendEmail||sendBrevoEmail;
  let body;try{body=await req.json();}catch(e){return json({ok:false,error:'bad_json'},400);}
  const email=normEmail(body.email);
  if(!validEmail(email))return json({ok:false,error:'invalid_email'},400);
  if(body.consent!==true)return json({ok:false,error:'consent_required',consentVersion:CONSENT_VERSION},400);
  const prefs=cleanPrefs(body.prefs||{});
  const confirmToken=newToken(),manageToken=newToken();
  const id=crypto.randomUUID(),t=nowIso();
  const expires=new Date(Date.now()+48*3600e3).toISOString();
  await env.DB.prepare(`INSERT INTO subscribers
    (id,email,status,prefs_json,confirm_token_hash,confirm_expires_at,manage_token_hash,consent_version,consent_at,created_at,updated_at)
    VALUES (?,?, 'pending', ?,?,?,?,?,?,?,?)
    ON CONFLICT(email) DO UPDATE SET status='pending',prefs_json=excluded.prefs_json,
      confirm_token_hash=excluded.confirm_token_hash,confirm_expires_at=excluded.confirm_expires_at,
      manage_token_hash=excluded.manage_token_hash,consent_version=excluded.consent_version,
      consent_at=excluded.consent_at,unsubscribed_at=NULL,updated_at=excluded.updated_at`)
    .bind(id,email,JSON.stringify(prefs),await sha256Hex(confirmToken),expires,
      await sha256Hex(manageToken),CONSENT_VERSION,t,t,t).run();
  const confirmUrl=`${base(env)}/confirm?token=${confirmToken}`;
  const en=prefs.lang==='en';
  const freqFa={daily:'هر روز',weekly:'هر هفته',monthly:'هر ماه'}[prefs.frequency]||'هر روز';
  const freqEn={daily:'every day',weekly:'every week',monthly:'every month'}[prefs.frequency]||'every day';
  const mail=await sendEmail(env,{to:email,
    subject:en?'Welcome to ScholarTips — please confirm your subscription':'به اسکالر‌تیپس خوش آمدید — اشتراک‌تان را تایید کنید',
    text:en?`Hello dear friend,\n\nWelcome to ScholarTips! You asked to receive suitable scholarship opportunities ${freqEn}, chosen for your profile.\n\nPlease tap the link below to confirm your subscription:\n${confirmUrl}\n\nAfter confirmation, we will send you up to 5 suitable opportunities with match percentage, deadline and official link. If nothing suitable is found, we will not disturb you.\n\nIf you did not request this, simply ignore this email.\n\nWith warm wishes,\nScholarTips`
            :`سلام دوست عزیز،\n\nبه اسکالر‌تیپس خوش آمدید! شما خواسته‌اید فرصت‌های مناسب بورسیه را ${freqFa} و بر اساس پروفایل‌تان دریافت کنید.\n\nلطفا برای تایید اشتراک روی لینک زیر بزنید:\n${confirmUrl}\n\nبعد از تایید، حداکثر ۵ فرصت مناسب با درصد تناسب، مهلت و لینک رسمی برای‌تان می‌فرستیم. اگر فرصت مناسبی پیدا نشود، مزاحم‌تان نمی‌شویم.\n\nاگر شما این درخواست را نداده‌اید، این ایمیل را نادیده بگیرید.\n\nبا آرزوی موفقیت،\nاسکالر‌تیپس`,
    html:`<!doctype html><html lang="${en?'en':'fa'}" dir="${en?'ltr':'rtl'}"><body style="font-family:Tahoma,Arial,sans-serif;color:#163b4e;background:#f4f8f9;margin:0;padding:24px 12px"><div style="max-width:600px;margin:auto;background:#ffffff;border-radius:20px;padding:28px 24px;border-top:6px solid #ef5b26">`
      +`<div style="font-size:22px;font-weight:800;color:#10364c">ScholarTips <span style="color:#ef5b26">·</span> اسکالر‌تیپس</div>`
      +`<h2 style="color:#10364c">${en?'Welcome, dear friend':'خوش آمدید، دوست عزیز'}</h2>`
      +`<p style="line-height:1.9">${en?`You asked to receive suitable scholarship opportunities <b>${freqEn}</b>, chosen for your profile. Please confirm your subscription with the button below.`
                                     :`شما خواسته‌اید فرصت‌های مناسب بورسیه را <b>${freqFa}</b> و بر اساس پروفایل‌تان دریافت کنید. لطفا با دکمه زیر اشتراک‌تان را تایید کنید.`}</p>`
      +`<p style="text-align:center;margin:24px 0"><a href="${confirmUrl}" style="display:inline-block;background:#075f98;color:#fff;padding:13px 26px;border-radius:12px;text-decoration:none;font-weight:700">${en?'Confirm my subscription':'تایید اشتراک من'}</a></p>`
      +`<p style="line-height:1.9">${en?'After confirmation, we will send you up to 5 suitable opportunities with match percentage, deadline and official link. If nothing suitable is found, we will not disturb you.'
                                     :'بعد از تایید، حداکثر ۵ فرصت مناسب با درصد تناسب، مهلت و لینک رسمی برای‌تان می‌فرستیم. اگر فرصت مناسبی پیدا نشود، مزاحم‌تان نمی‌شویم.'}</p>`
      +`<p style="line-height:1.9">${en?'With warm wishes,<br><b>ScholarTips</b>':'با آرزوی موفقیت،<br><b>اسکالر‌تیپس</b>'}</p>`
      +`<p style="font-size:13px;color:#6b7f8a">${en?'If you did not request this, ignore this email.':'اگر شما این درخواست را نداده‌اید، این ایمیل را نادیده بگیرید.'} · scholartips.eu</p>`
      +`</div></body></html>`});
  // manageToken returned once to the app so it can save preferences / register push later.
  return json({ok:true,status:'pending_confirmation',emailSent:!!mail.ok,
    emailSkipped:!!mail.skipped,manageToken,consentVersion:CONSENT_VERSION});
}
async function handleConfirm(url,env){
  const token=url.searchParams.get('token')||'';const h=await sha256Hex(token);
  const row=await env.DB.prepare('SELECT * FROM subscribers WHERE confirm_token_hash=?').bind(h).first();
  if(!row||row.status!=='pending'||(row.confirm_expires_at&&row.confirm_expires_at<nowIso()))
    return page('لینک معتبر نیست','این لینک تایید منقضی شده یا قبلاً استفاده شده است. از اپ دوباره درخواست اشتراک بدهید.');
  await env.DB.prepare("UPDATE subscribers SET status='confirmed',confirmed_at=?,confirm_token_hash=NULL,updated_at=? WHERE id=?")
    .bind(nowIso(),nowIso(),row.id).run();
  return page('اشتراک شما تایید شد ✅','خوش آمدید دوست عزیز! از این پس خلاصه فرصت‌های مناسب پروفایل شما طبق تنظیمات‌تان ارسال می‌شود. لغو اشتراک در هر ایمیل و در اپ ممکن است.<br><br>با آرزوی موفقیت،<br><b>اسکالر‌تیپس</b>');
}
async function handleUnsubscribe(req,url,env){
  let token=url.searchParams.get('token')||'';
  if(req.method==='POST'){try{token=(await req.json()).token||token;}catch(e){}}
  const row=await byManageToken(env,token);
  if(!row)return req.method==='POST'?json({ok:false,error:'not_found'},404)
                                     :page('لینک معتبر نیست','اشتراکی با این لینک پیدا نشد.');
  await env.DB.prepare("UPDATE subscribers SET status='unsubscribed',unsubscribed_at=?,updated_at=? WHERE id=?")
    .bind(nowIso(),nowIso(),row.id).run();
  await env.DB.prepare('DELETE FROM push_tokens WHERE subscriber_id=?').bind(row.id).run();
  return req.method==='POST'?json({ok:true,status:'unsubscribed'})
                             :page('اشتراک لغو شد','اشتراک شما لغو شد و دیگر خلاصه‌ای برای‌تان ارسال نمی‌شود. هر وقت خواستید، در اپ دوباره فعالش کنید.<br><br>با آرزوی موفقیت،<br><b>اسکالر‌تیپس</b>');
}
async function handlePreferences(req,url,env){
  const row=await byManageToken(env,url.searchParams.get('token')||'');
  if(!row)return json({ok:false,error:'not_found'},404);
  if(req.method==='GET')return json({ok:true,status:row.status,prefs:JSON.parse(row.prefs_json)});
  let body;try{body=await req.json();}catch(e){return json({ok:false,error:'bad_json'},400);}
  const prefs=cleanPrefs(body.prefs||body);
  await env.DB.prepare('UPDATE subscribers SET prefs_json=?,updated_at=? WHERE id=?')
    .bind(JSON.stringify(prefs),nowIso(),row.id).run();
  return json({ok:true,prefs});
}
async function handlePushToken(req,env){
  let body;try{body=await req.json();}catch(e){return json({ok:false,error:'bad_json'},400);}
  const row=await byManageToken(env,body.token||'');
  if(!row)return json({ok:false,error:'not_found'},404);
  const deviceToken=String(body.deviceToken||'');
  if(deviceToken.length<20)return json({ok:false,error:'invalid_device_token'},400);
  await env.DB.prepare(`INSERT INTO push_tokens (device_token,subscriber_id,platform,created_at,updated_at)
    VALUES (?,?,?,?,?) ON CONFLICT(device_token) DO UPDATE SET subscriber_id=excluded.subscriber_id,updated_at=excluded.updated_at`)
    .bind(deviceToken,row.id,String(body.platform||'android').slice(0,20),nowIso(),nowIso()).run();
  return json({ok:true});
}
async function runDaily(env,deps={}){
  const fetchFn=deps.fetchFn||fetch,sendEmail=deps.sendEmail||sendBrevoEmail,sendPush=deps.sendPush||sendFcmPush;
  const now=deps.now||new Date();
  const feedUrl=env.FEED_URL||'https://raw.githubusercontent.com/sultani1993/scholartips-app/main/feed.json';
  const feed=await (await fetchFn(feedUrl)).json();
  const items=feed.items||[];
  const {results:subscribers}=await env.DB.prepare("SELECT * FROM subscribers WHERE status='confirmed'").all();
  let sent=0,skipped=0,failed=0;
  for(const row of subscribers){
    const prefs=cleanPrefs(JSON.parse(row.prefs_json));
    const day=isDue(prefs,now,row.last_sent_day);
    if(!day){skipped++;continue;}
    const {results:log}=await env.DB.prepare('SELECT slugs_json FROM sent_log WHERE subscriber_id=?').bind(row.id).all();
    const sentSlugs=new Set(log.flatMap(l=>JSON.parse(l.slugs_json)));
    const rows=buildDigest(items,prefs,{now,sentSlugs});
    if(!rows.length){skipped++;continue;} // approved: send nothing when no suitable new item
    const unsubscribeToken=newToken();
    await env.DB.prepare('UPDATE subscribers SET unsubscribe_token_hash=? WHERE id=?')
      .bind(await sha256Hex(unsubscribeToken),row.id).run();
    const content=digestContent(rows,prefs,{unsubscribeUrl:`${base(env)}/unsubscribe?token=${unsubscribeToken}`,date:now});
    const slugs=rows.map(r=>r.item.slug);
    let anyOk=false;
    if(prefs.channel==='email'||prefs.channel==='both'){
      const r=await sendEmail(env,{to:row.email,subject:content.subject,text:content.text,html:content.html});
      await env.DB.prepare('INSERT OR IGNORE INTO sent_log (subscriber_id,day,channel,slugs_json,ok,detail,created_at) VALUES (?,?,?,?,?,?,?)')
        .bind(row.id,day,'email',JSON.stringify(slugs),r.ok?1:0,r.detail||'',nowIso()).run();
      anyOk=anyOk||r.ok;if(!r.ok&&!r.skipped)failed++;
    }
    if(prefs.channel==='push'||prefs.channel==='both'){
      const {results:tokens}=await env.DB.prepare('SELECT device_token FROM push_tokens WHERE subscriber_id=?').bind(row.id).all();
      let pushOk=false,detail=tokens.length?'':'no_device_token';
      for(const t of tokens){
        const r=await sendPush(env,{deviceToken:t.device_token,title:content.pushTitle,body:content.pushBody,data:{day}});
        pushOk=pushOk||r.ok;detail=r.detail||detail;
      }
      await env.DB.prepare('INSERT OR IGNORE INTO sent_log (subscriber_id,day,channel,slugs_json,ok,detail,created_at) VALUES (?,?,?,?,?,?,?)')
        .bind(row.id,day,'push',JSON.stringify(slugs),pushOk?1:0,detail,nowIso()).run();
      anyOk=anyOk||pushOk;
    }
    if(anyOk){sent++;await env.DB.prepare('UPDATE subscribers SET last_sent_day=?,updated_at=? WHERE id=?')
      .bind(day,nowIso(),row.id).run();}
  }
  return{ok:true,subscribers:subscribers.length,sent,skipped,failed};
}
export default {
  async fetch(req,env){
    const url=new URL(req.url);
    if(req.method==='OPTIONS')return new Response(null,{headers:{'access-control-allow-origin':'*','access-control-allow-headers':'content-type,authorization','access-control-allow-methods':'GET,POST,OPTIONS'}});
    if(url.pathname==='/health')return json({ok:true,service:'scholartips-subscription',
      emailConfigured:!!(env.BREVO_API_KEY&&env.SENDER_EMAIL),pushConfigured:!!env.FCM_SERVICE_ACCOUNT_JSON});
    if(url.pathname==='/subscribe'&&req.method==='POST')return handleSubscribe(req,env);
    if(url.pathname==='/confirm')return handleConfirm(url,env);
    if(url.pathname==='/unsubscribe')return handleUnsubscribe(req,url,env);
    if(url.pathname==='/preferences')return handlePreferences(req,url,env);
    if(url.pathname==='/push-token'&&req.method==='POST')return handlePushToken(req,env);
    if(url.pathname==='/run-daily'&&req.method==='POST'){
      if(!env.ADMIN_TOKEN||req.headers.get('authorization')!==`Bearer ${env.ADMIN_TOKEN}`)
        return json({ok:false,error:'unauthorized'},401);
      return json(await runDaily(env));
    }
    return json({ok:false,error:'not_found'},404);
  },
  async scheduled(event,env,ctx){ctx.waitUntil(runDaily(env));}
};
