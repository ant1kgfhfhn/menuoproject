/* MENUO production authentication: Supabase Auth, email/password, recovery and OAuth. */
(function(){
  'use strict';
  const PROD_SITE='https://menuo-qr.com/';
  const SITE=/^(localhost|127\.0\.0\.1)$/.test(location.hostname)?location.origin+location.pathname:PROD_SITE;
  function sb(){return window.MENUO_SUPABASE||null}
  function localState(){try{return typeof state!=='undefined'?state:null}catch(_){return null}}
  function saveLocal(){try{if(typeof save==='function')save()}catch(_){} }
  function notice(msg){const e=document.getElementById('authError');if(e){e.textContent=msg;e.classList.remove('hidden')}}
  function clearNotice(){const e=document.getElementById('authError');if(e){e.textContent='';e.classList.add('hidden')}}
  function localUserByEmail(email){const s=localState();return s?.users?.find(u=>String(u.email||'').toLowerCase()===String(email||'').toLowerCase())||null}
  function syncLocalUser(su){const s=localState();if(!s||!su)return;s.users=(s.users||[]).map(x=>{if(x&&x.passwordHash)delete x.passwordHash;return x});const meta=su.user_metadata||{};let u=s.users?.find(x=>x.id===su.id)||localUserByEmail(su.email);const oldId=u?.id;if(!u){u={id:su.id,firstName:String(meta.first_name||meta.firstName||meta.name||'').split(' ')[0]||'Пользователь',lastName:String(meta.last_name||meta.lastName||meta.name||'').split(' ').slice(1).join(' '),email:su.email||'',plan:'FREE'};s.users=s.users||[];s.users.push(u)}else{u.id=su.id;u.email=su.email||u.email;u.firstName=u.firstName||meta.first_name||meta.firstName||'Пользователь';u.lastName=u.lastName||meta.last_name||meta.lastName||'';u.plan=u.plan||'FREE';if(oldId&&oldId!==su.id){(s.restaurants||[]).forEach(r=>{if(r.ownerId===oldId)r.ownerId=su.id});if(s.session===oldId)s.session=su.id}}s.session=su.id;saveLocal()}
  async function hydrateProfile(su){try{const c=sb();if(!c||!su)return;const q=await c.from('profiles').select('full_name,first_name,last_name,phone,avatar_url,settings,locale').eq('id',su.id).maybeSingle();if(q.error)throw q.error;const p=q.data;const s=localState();const u=s?.users?.find(x=>x.id===su.id);if(u){if(p?.first_name)u.firstName=p.first_name;else if(p?.full_name){const parts=String(p.full_name).trim().split(/\s+/);u.firstName=parts.shift()||u.firstName;u.lastName=parts.join(' ')||u.lastName}if(p?.last_name)u.lastName=p.last_name;if(p?.phone!==undefined)u.phone=p.phone||'';if(p?.avatar_url!==undefined)u.avatarUrl=p.avatar_url||'';u.settings={theme:'light',showTips:true,productEmails:false,...(p?.settings&&typeof p.settings==='object'?p.settings:{})};{const hasLocalLanguageChoice=localStorage.getItem('menuo-language-explicit-v1')==='1';const supportedLocales=['en','de','ru','uk','tr','pl','es','fr','it','pt','ro','ar'];const profileLocale=String(p?.locale||'').trim().toLowerCase();if(!hasLocalLanguageChoice)s.language=supportedLocales.includes(profileLocale)?profileLocale:'en';else if(!supportedLocales.includes(String(s.language||'').trim().toLowerCase()))s.language='en';else s.language=String(s.language).trim().toLowerCase()}saveLocal();document.documentElement.lang=s.language||'en';document.documentElement.dir=s.language==='ar'?'rtl':'ltr';if(typeof window.updateGlobalLanguageButton==='function')window.updateGlobalLanguageButton();if(typeof window.updateNav==='function')window.updateNav();if(typeof window.translateApplicationUI==='function')window.translateApplicationUI(s.language||'en')}}catch(e){console.warn('MENUO hydrate profile failed',e)} }
  async function persistTermsMetadata(client){
 try{
  const acceptedAt=sessionStorage.getItem('menuo:termsAcceptedAt');
  if(!acceptedAt||!client)return;
  const {data:{user},error}=await client.auth.getUser();if(error||!user)return;
  const updated=await client.auth.updateUser({data:{...user.user_metadata,terms_accepted_at:acceptedAt,terms_version:'2026-10-23'}});
  if(updated.error)return;
  try{sessionStorage.removeItem('menuo:termsAcceptedAt')}catch(_){}
 }catch(e){console.warn('MENUO terms acceptance metadata could not be synced',e)}
}
async function ensureSession(){const c=sb();if(!c)return null;const {data:{session}}=await c.auth.getSession();if(session?.user){syncLocalUser(session.user);await hydrateProfile(session.user);await persistTermsMetadata(c)}return session}
  function addSocialButtons(){const submit=document.getElementById('authSubmit');if(!submit||document.getElementById('menuoSocial'))return;const box=document.createElement('div');box.id='menuoSocial';box.innerHTML=`<div style="display:flex;align-items:center;gap:10px;margin:18px 0;color:#69756e;font-size:12px"><span style="height:1px;background:#e3e9e5;flex:1"></span><span>или</span><span style="height:1px;background:#e3e9e5;flex:1"></span></div><div style="display:grid;grid-template-columns:1fr;gap:9px"><button type="button" id="menuoGoogle" class="secondary" style="width:100%">G&nbsp; Продолжить с Google</button></div><button type="button" id="menuoMagic" class="textbtn" style="display:block;margin:13px auto 0">Получить ссылку на email</button>`;submit.insertAdjacentElement('afterend',box);box.querySelector('#menuoGoogle').onclick=()=>oauth('google');box.querySelector('#menuoMagic').onclick=magicLink}
  let pendingNativeAuthUrl=null;
  const handledNativeAuthUrls=new Set();
  const processingNativeAuthUrls=new Set();
  function isNativeAndroid(){
    const cap=window.Capacitor;
    // build-mobile.mjs sets this flag only in the packaged Android app.
    return window.MENUO_MOBILE_APP===true ||
      !!(cap?.isNativePlatform?.()&&cap?.getPlatform?.()==='android');
  }
  function nativePlugin(name){
    const cap=window.Capacitor;
    if(cap?.Plugins?.[name])return cap.Plugins[name];
    try{if(typeof cap?.registerPlugin==='function')return cap.registerPlugin(name)}catch(e){console.warn('MENUO native plugin registration failed: '+name,e)}
    return window[name]||null;
  }
  async function handleNativeAuthUrl(rawUrl){
    try{
      const url=new URL(rawUrl);
      if(url.protocol!=='com.menuo.qr:'||url.hostname!=='auth'||url.pathname!=='/callback')return false;
      if(handledNativeAuthUrls.has(rawUrl)||processingNativeAuthUrls.has(rawUrl))return true;
      let after=url.searchParams.get('after');
      if(!after){
        try{after=localStorage.getItem('menuo-native-oauth-after')||sessionStorage.getItem('menuo-native-oauth-after')}catch(_){}
      }
      if(['owner','home','subscription'].includes(after))window.__MENUO_AUTH_AFTER=after;
      const error=url.searchParams.get('error_description')||url.searchParams.get('error');
      if(error){handledNativeAuthUrls.add(rawUrl);notice(error);return true}
      const code=url.searchParams.get('code');
      if(!code){notice('Не удалось завершить вход через Google. Попробуйте ещё раз.');return true}
      const c=sb();
      if(!c){pendingNativeAuthUrl=rawUrl;return true}
      processingNativeAuthUrls.add(rawUrl);
      let exchangeError=null;
      try{
        const result=await c.auth.exchangeCodeForSession(code);
        exchangeError=result.error||null;
      }finally{processingNativeAuthUrls.delete(rawUrl)}
      if(exchangeError){console.error('MENUO OAuth code exchange failed',exchangeError);notice('Google подтвердил вход, но MENUO не смогла завершить авторизацию: '+(exchangeError.message||'ошибка обмена кода')+'. Закройте окно входа и попробуйте ещё раз.');return true}
      handledNativeAuthUrls.add(rawUrl);
      // Android brings MainActivity to the foreground when the custom-scheme
      // callback is opened. Do not call Browser.close() here: Capacitor Browser
      // 8.0.5 can relaunch the previous Custom Tab URL during this transition.
      const session=await ensureSession();
      if(session?.user){
        try{if(typeof window.MENUO_HYDRATE==='function')await window.MENUO_HYDRATE()}catch(e){console.error('MENUO cloud data hydration after OAuth failed',e)}
        try{localStorage.removeItem('menuo-native-oauth-after');sessionStorage.removeItem('menuo-native-oauth-after')}catch(_){}
        finishAuth();
      }
      return true;
    }catch(e){console.error('MENUO native OAuth callback failed',e);notice('Не удалось вернуть вход в приложение: '+(e?.message||'ошибка обработки ссылки')) ;return false}
  }
  async function setupNativeOAuth(){
    if(!isNativeAndroid())return;
    const app=nativePlugin('App');
    if(!app?.addListener){console.error('MENUO OAuth: Capacitor App plugin is unavailable');return}
    await app.addListener('appUrlOpen',async({url})=>{
      console.info('MENUO OAuth: Android appUrlOpen received',url);
      try{await handleNativeAuthUrl(url)}catch(e){console.error('MENUO OAuth deep-link handler failed',e);notice('Ошибка возврата из Google: '+(e?.message||'неизвестная ошибка'))}
    });
    await app.addListener('appStateChange',async({isActive})=>{
      if(!isActive)return;
      try{
        const launch=await app.getLaunchUrl?.();
        if(launch?.url)await handleNativeAuthUrl(launch.url);
      }catch(e){console.warn('MENUO OAuth resume check failed',e)}
    });
    try{
      const launch=await app.getLaunchUrl?.();
      if(launch?.url)await handleNativeAuthUrl(launch.url);
    }catch(e){console.warn('MENUO launch URL check failed',e)}
  }
  async function oauth(provider){
 if(!document.getElementById('acceptTerms')?.checked)return notice('Для входа через Google, если создаётся новый аккаунт, сначала прими условия использования и ознакомься с политикой конфиденциальности.');
 try{sessionStorage.setItem('menuo:termsAcceptedAt',new Date().toISOString())}catch(_){}
 const c=sb();if(!c)return notice('Система авторизации ещё загружается. Попробуйте через секунду.');
 const after=window.__MENUO_AUTH_AFTER||'home';
 const native=isNativeAndroid();
 if(native&&(!nativePlugin('App')?.addListener||!nativePlugin('Browser')?.open)){
   return notice('Не удалось запустить безопасный вход в приложении: не загружены компоненты Android. Перезапустите MENUO и попробуйте снова.');
 }
 const redirectTo=native?'com.menuo.qr://auth/callback':SITE+'?oauth=1&after='+encodeURIComponent(after);
 if(native){
   // Keep the callback URL byte-for-byte identical to the Supabase allow-list entry.
   // Carry the destination locally instead of adding a query string that can make
   // Supabase reject redirect_to and silently fall back to the website Site URL.
   try{localStorage.setItem('menuo-native-oauth-after',after);sessionStorage.setItem('menuo-native-oauth-after',after)}catch(_){}
 }
 const options={redirectTo};
 if(native)options.skipBrowserRedirect=true;
 if(provider==='google')options.scopes='https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/userinfo.profile';
 const buttons=[document.getElementById('menuoGoogle'),document.getElementById('menuoApple')].filter(Boolean);buttons.forEach(b=>{b.disabled=true;b.dataset.oldText=b.textContent;b.textContent='Открываем…'});
 const {data,error}=await c.auth.signInWithOAuth({provider,options});
 if(error){buttons.forEach(b=>{b.disabled=false;b.textContent=b.dataset.oldText||b.textContent});
   if(error.code==='provider_disabled'||/provider is not enabled/i.test(error.message||''))return notice(`Вход через ${provider==='google'?'Google':'Apple'} пока не включён в Supabase. Нужно включить провайдер и добавить его Client ID/Secret.`);
   return notice(error.message||'Не удалось открыть вход.')
 }
 if(native){
   const browser=nativePlugin('Browser');
   if(!data?.url||!browser?.open){buttons.forEach(b=>{b.disabled=false;b.textContent=b.dataset.oldText||b.textContent});return notice('Не удалось открыть браузер авторизации в приложении.')}
   try{
     // Supabase must return to the Android custom scheme, never to the public website.
     // Enforce redirect_to on the final authorize URL as a guard against SDK/config regressions.
     const authorizeUrl=new URL(data.url);
     authorizeUrl.searchParams.set('redirect_to',redirectTo);
     const actualRedirect=authorizeUrl.searchParams.get('redirect_to');
     if(actualRedirect!==redirectTo)throw new Error('Неверный адрес возврата Google: '+actualRedirect);
     console.info('MENUO OAuth: opening Google with native redirect',actualRedirect);
     await browser.open({url:authorizeUrl.toString()});
   }catch(e){
     console.error('MENUO OAuth could not launch native redirect',e);
     buttons.forEach(b=>{b.disabled=false;b.textContent=b.dataset.oldText||b.textContent});
     notice(e.message||'Не удалось открыть браузер авторизации.');
   }
 }
}
  async function magicLink(){clearNotice();if(!document.getElementById('acceptTerms')?.checked)return notice('Для входа по email-ссылке, если создаётся новый аккаунт, прими условия использования и ознакомься с политикой конфиденциальности.');const email=document.getElementById('authEmail').value.trim().toLowerCase();try{sessionStorage.setItem('menuo:termsAcceptedAt',new Date().toISOString())}catch(_){}if(!/^\S+@\S+\.\S+$/.test(email))return notice('Сначала укажите email.');const c=sb();if(!c)return notice('Система авторизации ещё загружается.');const {error}=await c.auth.signInWithOtp({email,options:{emailRedirectTo:SITE,data:{terms_accepted_at: new Date().toISOString(),terms_version:'2026-10-23'}}});if(error){if(error.code==='over_email_send_rate_limit'||/rate limit/i.test(error.message||''))return notice('Письма временно ограничены Supabase. Подождите до 1 часа или подключите собственный SMTP для MENUO.');return notice(error.message)}notice('Ссылка для входа отправлена на email. Проверьте почту и папку «Спам».')}
  async function submit(){clearNotice();const c=sb();if(!c)return notice('Система авторизации ещё загружается.');const email=document.getElementById('authEmail').value.trim().toLowerCase();const pass=document.getElementById('authPassword').value;if(!/^\S+@\S+\.\S+$/.test(email))return notice('Введите корректный email.');if(pass.length<8)return notice('Пароль должен содержать минимум 8 символов.');const mode=window.__MENUO_AUTH_MODE||'login';const b=document.getElementById('authSubmit');b.disabled=true;try{let result;if(mode==='register'){const first=document.getElementById('firstName').value.trim(),last=document.getElementById('lastName').value.trim(),confirm=document.getElementById('confirmPassword').value;if(!document.getElementById('acceptTerms')?.checked)throw new Error('Для создания аккаунта прими условия использования и ознакомься с политикой конфиденциальности.');if(!first||!last)throw new Error('Введите имя и фамилию.');if(pass!==confirm)throw new Error('Пароли не совпадают.');const termsAcceptedAt=new Date().toISOString();try{sessionStorage.setItem('menuo:termsAcceptedAt',termsAcceptedAt)}catch(_){}result=await c.auth.signUp({email,password:pass,options:{data:{first_name:first,last_name:last,terms_accepted_at:termsAcceptedAt,terms_version:'2026-10-23'},emailRedirectTo:SITE}});if(result.error)throw result.error;if(result.data.session?.user){syncLocalUser(result.data.session.user);await hydrateProfile(result.data.session.user);return finishAuth()}notice('Аккаунт создан. Подтвердите email по ссылке из письма, затем войдите.')}else{result=await c.auth.signInWithPassword({email,password:pass});if(result.error)throw result.error;syncLocalUser(result.data.user);await hydrateProfile(result.data.user);finishAuth()}}catch(e){notice(e.message||'Не удалось выполнить вход.')}finally{b.disabled=false}}
  function finishAuth(){const after=window.__MENUO_AUTH_AFTER||'home';window.__MENUO_AUTH_AFTER='home';if(after==='owner')show('owner');else if(after==='subscription')show('subscription');else show('home')}
  async function reset(){const n=document.getElementById('resetNotice');n.classList.add('hidden');const email=document.getElementById('resetEmail').value.trim().toLowerCase();if(!/^\S+@\S+\.\S+$/.test(email)){n.textContent='Введите корректный email.';n.classList.remove('hidden');return}const c=sb();if(!c){n.textContent='Система авторизации ещё загружается.';n.classList.remove('hidden');return}const b=document.querySelector('#resetNotice')?.parentElement?.querySelector('button.primary');if(b){b.disabled=true;b.dataset.originalText=b.textContent;b.textContent='Подождите…'}try{const {error}=await c.auth.resetPasswordForEmail(email,{redirectTo:SITE+'?auth=recovery'});if(error){if(error.code==='over_email_send_rate_limit'||/rate limit/i.test(error.message||''))n.textContent='Supabase временно ограничил отправку писем. Это не ошибка вашего аккаунта. Подождите до 1 часа. Для production MENUO лучше подключить собственный SMTP — тогда лимит 2 письма/час встроенного сервиса не будет узким местом.';else n.textContent=error.message}else n.textContent='Если такой аккаунт существует, письмо для сброса пароля отправлено. Проверьте почту и «Спам».';n.classList.remove('hidden')}finally{if(b){b.disabled=false;b.textContent=b.dataset.originalText||'Получить код'}}}
  function recoveryScreen(){let el=document.getElementById('menuoRecovery');if(el)return;el=document.createElement('section');el.id='menuoRecovery';el.className='screen';el.innerHTML=`<div class="top"><button class="back" id="menuoRecoveryBack">‹</button><div class="brand">Новый пароль</div><span></span></div><div class="hero" style="padding-top:3vh"><div class="eyebrow">Восстановление</div><h1 class="section-title">Придумайте новый пароль</h1><p class="lead">Минимум 8 символов. После сохранения вы снова сможете войти в MENUO.</p><div id="menuoRecoveryError" class="notice error hidden"></div><div class="field"><label>Новый пароль</label><input id="menuoNewPassword" type="password" minlength="8" autocomplete="new-password"></div><div class="field"><label>Повторите пароль</label><input id="menuoNewPassword2" type="password" minlength="8" autocomplete="new-password"></div><button class="primary" id="menuoRecoverySave">Сохранить новый пароль</button></div>`;document.getElementById('app').appendChild(el);el.querySelector('#menuoRecoveryBack').onclick=()=>show('home');el.querySelector('#menuoRecoverySave').onclick=async()=>{const a=el.querySelector('#menuoNewPassword').value,b=el.querySelector('#menuoNewPassword2').value,e=el.querySelector('#menuoRecoveryError');e.classList.add('hidden');if(a.length<8){e.textContent='Пароль должен содержать минимум 8 символов.';e.classList.remove('hidden');return}if(a!==b){e.textContent='Пароли не совпадают.';e.classList.remove('hidden');return}const {error}=await sb().auth.updateUser({password:a});if(error){e.textContent=error.message;e.classList.remove('hidden');return}alert('Пароль изменён.');history.replaceState({},'',SITE);await ensureSession();finishAuth()};show('menuoRecovery')}
  function patch(){
 const params=new URLSearchParams(location.search);
 if(params.get('oauth')==='1'){
   const after=params.get('after');
   if(after==='owner'||after==='home'||after==='subscription')window.__MENUO_AUTH_AFTER=after;
   history.replaceState({},'',SITE);
   // Restore the intended destination only after Supabase has hydrated the OAuth session.
   setTimeout(async()=>{const session=await ensureSession();if(session?.user)finishAuth()},700);
 }
 const oldOpenAuth=window.openAuth;window.openAuth=function(mode='login',after='home'){window.__MENUO_AUTH_MODE=mode;window.__MENUO_AUTH_AFTER=after;if(typeof oldOpenAuth==='function')oldOpenAuth(mode,after);else show('auth');addSocialButtons()};window.submitAuth=submit;window.resetPassword=reset;window.openOwner=async function(){const s=await ensureSession();if(s?.user){try{if(typeof window.MENUO_HYDRATE==='function')await window.MENUO_HYDRATE()}catch(e){console.warn('MENUO owner hydration failed',e)}show('owner');return}window.openAuth('login','owner')};window.openProfile=async function(){const s=await ensureSession();if(s?.user){show('userProfile');return}window.openAuth('login','home')};window.openSubscription=async function(){const s=await ensureSession();if(s?.user){show('subscription');return}window.openAuth('login','home')};window.logout=async function(){const c=sb();if(c)await c.auth.signOut();const s=localState();if(s){s.session=null;s.activeRestaurantId=null;(s.users||[]).forEach(u=>{if(u&&u.passwordHash)delete u.passwordHash});saveLocal()}show('home',{skipHistory:true})};const c=sb();if(c){c.auth.onAuthStateChange(async(event,session)=>{if(session?.user){syncLocalUser(session.user);if(event!=='INITIAL_SESSION')await hydrateProfile(session.user);setTimeout(()=>persistTermsMetadata(c),0)}if(event==='PASSWORD_RECOVERY')recoveryScreen()});ensureSession()}if(new URLSearchParams(location.search).get('auth')==='recovery')setTimeout(()=>{if(sb())recoveryScreen()},500)}
  setupNativeOAuth().catch(e=>console.error('MENUO native OAuth listener setup failed',e));
  const timer=setInterval(()=>{if(sb()){clearInterval(timer);patch();if(pendingNativeAuthUrl){const url=pendingNativeAuthUrl;pendingNativeAuthUrl=null;handleNativeAuthUrl(url).catch(e=>{console.error('MENUO queued OAuth callback failed',e);notice('Не удалось завершить вход: '+(e?.message||'ошибка обработки ссылки'))})}}},50);setTimeout(()=>{if(!sb())clearInterval(timer)},60000)
})();
