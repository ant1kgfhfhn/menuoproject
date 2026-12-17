/* MENUO visitor runtime: reliable iOS/Android QR scanner + public menu. */
(function(){
  'use strict';

  function esc(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
  function stop(){
    try{window.__MENUO_SCAN_CONTROLS?.stop()}catch(_){}
    window.__MENUO_SCAN_CONTROLS=null;
    try{window.__MENUO_SCAN_STREAM?.getTracks().forEach(t=>t.stop())}catch(_){}
    window.__MENUO_SCAN_STREAM=null;
    try{window.__MENUO_SCAN_READER?.reset()}catch(_){}
    window.__MENUO_SCAN_READER=null;
    const v=document.getElementById('scannerVideo');
    if(v?.srcObject){
      try{v.srcObject.getTracks().forEach(t=>t.stop())}catch(_){}
      v.srcObject=null;
    }
  }

  function ensureScanner(){
    let s=document.getElementById('scanner');
    if(s)return s;
    s=document.createElement('section');
    s.id='scanner';
    s.className='screen hidden';
    s.innerHTML='<div class="top"><button class="back" id="menuoScannerBack">‹</button><div class="brand">Сканировать QR</div><span style="width:40px"></span></div><div class="scan"><div class="camera"><video id="scannerVideo" playsinline muted autoplay></video><div class="frame"></div></div><div class="scan-status" id="scanStatus">Нажмите «Запустить камеру»</div><button class="secondary" id="menuoScannerRetry">Запустить камеру</button></div><div class="notice" id="scannerHelp">Разрешите доступ к камере. Для MENUO можно сканировать QR прямо камерой телефона.</div>';
    document.getElementById('app')?.appendChild(s);
    s.querySelector('#menuoScannerBack').onclick=()=>{stop();show('home')};
    s.querySelector('#menuoScannerRetry').onclick=start;
    return s;
  }

  function loadZXing(){
    if(window.ZXingBrowser?.BrowserQRCodeReader)return Promise.resolve(window.ZXingBrowser);
    return new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.src='https://unpkg.com/@zxing/browser@0.2.1';
      script.async=true;script.dataset.menuoZxing='1';
      script.onload=()=>window.ZXingBrowser?.BrowserQRCodeReader?resolve(window.ZXingBrowser):reject(new Error('zxing-global-missing'));
      script.onerror=()=>reject(new Error('zxing-load-failed'));
      document.head.appendChild(script);
    });
  }

  async function start(){
    const s=ensureScanner();
    document.querySelectorAll('.screen').forEach(el=>el.classList.add('hidden'));
    s.classList.remove('hidden');
    window.scrollTo({top:0,behavior:'instant'});
    stop();

    const status=s.querySelector('#scanStatus');
    const video=s.querySelector('#scannerVideo');
    status.textContent='Запрашиваем доступ к камере…';

    let stream;
    try{
      if(!window.isSecureContext)throw new Error('secure-context');
      if(!navigator.mediaDevices?.getUserMedia)throw new Error('camera-unsupported');
      stream=await navigator.mediaDevices.getUserMedia({
        video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}},
        audio:false
      });
      video.srcObject=stream;
      await video.play();
      window.__MENUO_SCAN_STREAM=stream;
      status.textContent='Камера включена. Загружаем сканер…';
    }catch(e){
      console.error('MENUO camera error',e);
      const errorName=String(e?.name||'');
      const isNativeAndroid=!!(window.Capacitor?.isNativePlatform?.()&&window.Capacitor?.getPlatform?.()==='android');
      let message;
      if(e.message==='secure-context'){
        message='Для камеры нужен защищённый контекст. Закройте приложение и откройте MENUO заново.';
      }else if(e.message==='camera-unsupported'){
        message='Не удалось получить доступ к камере в этом WebView. Обновите Android System WebView и Chrome.';
      }else if(errorName==='NotAllowedError'||errorName==='PermissionDeniedError'){
        message=isNativeAndroid
          ?'Android запретил доступ к камере. Откройте Настройки телефона → Приложения → MENUO → Разрешения → Камера → Разрешить, затем перезапустите приложение.'
          :'Разрешите доступ к камере для браузера в настройках Android и попробуйте снова.';
      }else if(errorName==='NotFoundError'||errorName==='DevicesNotFoundError'){
        message='Камера не найдена. Проверьте, что камера телефона работает и не занята другим приложением.';
      }else if(errorName==='NotReadableError'||errorName==='TrackStartError'){
        message='Камера занята другим приложением. Закройте приложения, использующие камеру, и попробуйте снова.';
      }else if(errorName==='OverconstrainedError'){
        message='Не удалось выбрать заднюю камеру. Попробуйте запустить сканер ещё раз.';
      }else{
        message='Не удалось включить камеру ('+(errorName||'ошибка доступа')+'). Проверьте разрешение камеры для MENUO в настройках приложения или браузера.';
      }
      status.textContent=message;
      const help=s.querySelector('#scannerHelp');
      if(help)help.textContent=message;
      return;
    }

    try{
      const ZX=await loadZXing();
      const reader=new ZX.BrowserQRCodeReader();
      window.__MENUO_SCAN_READER=reader;
      const controls=await reader.decodeFromStream(stream,video,(result)=>{
        if(!result)return;
        const raw=result.getText();
        stop();
        openScanResult(raw);
      });
      window.__MENUO_SCAN_CONTROLS=controls;
      status.textContent='Наведите заднюю камеру на QR-код MENUO';
    }catch(e){
      console.error('MENUO decoder error',e);
      status.textContent='Камера работает, но не удалось загрузить QR-сканер. Нажмите «Запустить камеру» ещё раз.';
      try{stream?.getTracks().forEach(t=>t.stop())}catch(_){}
      window.__MENUO_SCAN_STREAM=null;
      return;
    }
  }

  function openScanResult(raw){
    try{
      const u=new URL(raw,location.href);
      const token=u.searchParams.get('menu');
      if(token){
        renderPublic(token);
        return;
      }
      if(/^https?:\/\//i.test(raw)){
        if(u.origin===location.origin){location.href=u.toString();return}
        window.open(u.toString(),'_blank','noopener');
        return;
      }
      alert('Это не ссылка MENUO.');
    }catch(_){alert('QR-код не распознан как ссылка.')}
  }

  async function getPublicMenu(token){
    if(window.MENUO_SUPABASE){
      const q=await window.MENUO_SUPABASE.rpc('get_public_menu',{p_token:token});
      if(q.data)return q.data;
      console.warn('MENUO RPC failed, trying anonymous REST fallback',q.error);
    }
    const res=await fetch('https://vizmqgmefbgcggyfzdkj.supabase.co/rest/v1/rpc/get_public_menu',{
      method:'POST',
      headers:{
        'Content-Type':'application/json',
        'Accept':'application/json',
        'apikey':'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZpem1xZ21lZmJnY2dneWZ6ZGtqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODkwNjQxNTMsImV4cCI6MjEwNDY0MDE1M30.N3FDs_qVjj-awV7pheL8I8eXTMQf0gUJV0c6de2eK-o',
        'Authorization':'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZpem1xZ21lZmJnY2dneWZ6ZGtqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODkwNjQxNTMsImV4cCI6MjEwNDY0MDE1M30.N3FDs_qVjj-awV7pheL8I8eXTMQf0gUJV0c6de2eK-o'
      },
      body:JSON.stringify({p_token:token})
    });
    if(!res.ok)throw new Error('public-menu-http-'+res.status);
    return await res.json();
  }

  async function translateText(text,from,to){
    const value=String(text??'').trim();
    if(!value||!to||String(from||'').toLowerCase()===String(to||'').toLowerCase())return text;
    const query=value.slice(0,450);
    const clean=result=>{
      const translated=String(result||'').trim();
      if(!translated||translated.toLowerCase()===value.toLowerCase())return '';
      if(/invalid source language|langpair=|almost all languages supported/i.test(translated))return '';
      return translated;
    };
    // Prefer the restaurant's configured source locale, then retry with auto-detection.
    const sources=[String(from||'').toLowerCase(), 'auto'].filter((item,index,array)=>item&&array.indexOf(item)===index);
    for(const source of sources){
      const cacheKey='menuo:t:v3:'+source+':'+to+':'+value;
      try{const cached=localStorage.getItem(cacheKey);if(cached){const valid=clean(cached);if(valid)return valid;localStorage.removeItem(cacheKey)}}catch(_){}
      try{
        const url='https://translate.googleapis.com/translate_a/single?client=gtx&sl='+encodeURIComponent(source)+'&tl='+encodeURIComponent(to)+'&dt=t&q='+encodeURIComponent(query);
        const res=await fetch(url,{headers:{Accept:'application/json'}});
        if(!res.ok)throw new Error('google-translation-http-'+res.status);
        const data=await res.json();
        const translated=clean(Array.isArray(data?.[0])?data[0].map(part=>part?.[0]||'').join(''):'');
        if(translated){try{localStorage.setItem(cacheKey,translated)}catch(_){}return translated}
      }catch(e){console.warn('MENUO menu translation failed',source,to,e)}
    }
    const source=String(from||'').toLowerCase();
    if(source&&source!=='auto'){
      try{
        const url='https://api.mymemory.translated.net/get?q='+encodeURIComponent(query)+'&langpair='+encodeURIComponent(source+'|'+to);
        const res=await fetch(url,{headers:{Accept:'application/json'}});
        if(!res.ok)throw new Error('fallback-translation-http-'+res.status);
        const data=await res.json();
        const translated=clean(data?.responseData?.translatedText);
        if(translated)return translated;
      }catch(e){console.warn('MENUO fallback menu translation failed',source,to,e)}
    }
    return text;
  }

  async function translateMenu(data,lang){
    if(!data)return data;
    const result=JSON.parse(JSON.stringify(data));
    const from=String(result.restaurant?.default_locale||'en').toLowerCase().split('-')[0];
    const to=String(lang||'en').toLowerCase().split('-')[0];
    if(from===to)return result;
    const jobs=[];
    const tr=(obj,key)=>{if(obj?.[key])jobs.push(translateText(obj[key],from,to).then(v=>obj[key]=v))};
    tr(result.restaurant,'name');tr(result.restaurant,'description');tr(result.restaurant,'address');
    if(result.restaurant?.hours&&typeof result.restaurant.hours==='object')tr(result.restaurant.hours,'display');
    (result.categories||[]).forEach(c=>tr(c,'name'));
    (result.dishes||[]).forEach(d=>{tr(d,'name');tr(d,'description');tr(d,'ingredients');tr(d,'composition')});
    (result.promotions||[]).forEach(p=>{tr(p,'title');tr(p,'description')});
    await Promise.all(jobs);
    return result;
  }


  const CART_TEXT={
    ru:{cart:'Корзина',add:'В заказ',empty:'Корзина пока пустая',newOrder:'Новый заказ',order:'Заказ',name:'Название заказа',total:'Итого',allTotal:'Общая сумма',remove:'Удалить',deleteOrder:'Удалить заказ',deleteAll:'Удалить все заказы',confirmDelete:'Удалить этот заказ?',confirmDeleteAll:'Удалить все заказы и блюда из корзины?',close:'Закрыть',items:'поз.',added:'Добавлено',minus:'Уменьшить',plus:'Увеличить',noOrders:'Создайте первый заказ',addHint:'Добавляйте блюда в выбранный заказ',currency:'Сумма'},
    en:{cart:'Your orders',add:'Add to order',empty:'Your cart is empty',newOrder:'New order',order:'Order',name:'Order name',total:'Total',allTotal:'Grand total',remove:'Remove',deleteOrder:'Delete order',deleteAll:'Delete all orders',confirmDelete:'Delete this order?',confirmDeleteAll:'Delete all orders and items from the cart?',close:'Close',items:'items',added:'Added',minus:'Decrease',plus:'Increase',noOrders:'Create your first order',addHint:'Add dishes to the selected order',currency:'Amount'},
    de:{cart:'Warenkorb',add:'Zum Auftrag',empty:'Dein Warenkorb ist leer',newOrder:'Neuer Auftrag',order:'Auftrag',name:'Auftragsname',total:'Summe',allTotal:'Gesamtsumme',remove:'Entfernen',deleteOrder:'Auftrag löschen',deleteAll:'Alle Aufträge löschen',confirmDelete:'Diesen Auftrag löschen?',confirmDeleteAll:'Alle Aufträge und Artikel im Warenkorb löschen?',close:'Schließen',items:'Artikel',added:'Hinzugefügt',minus:'Verringern',plus:'Erhöhen',noOrders:'Erstelle deinen ersten Auftrag',addHint:'Füge Gerichte zum ausgewählten Auftrag hinzu',currency:'Betrag'},
    uk:{cart:'Кошик',add:'До замовлення',empty:'Кошик порожній',newOrder:'Нове замовлення',order:'Замовлення',name:'Назва замовлення',total:'Разом',allTotal:'Загальна сума',remove:'Видалити',close:'Закрити',items:'шт.',added:'Додано',minus:'Зменшити',plus:'Збільшити',noOrders:'Створіть перше замовлення',addHint:'Додавайте страви до вибраного замовлення',currency:'Сума',deleteOrder:'Видалити замовлення',deleteAll:'Видалити всі замовлення',confirmDelete:'Видалити це замовлення?',confirmDeleteAll:'Видалити всі замовлення та страви з кошика?'},
    pl:{cart:'Koszyk',add:'Dodaj do zamówienia',empty:'Koszyk jest pusty',newOrder:'Nowe zamówienie',order:'Zamówienie',name:'Nazwa zamówienia',total:'Razem',allTotal:'Łącznie',remove:'Usuń',close:'Zamknij',items:'szt.',added:'Dodano',minus:'Zmniejsz',plus:'Zwiększ',noOrders:'Utwórz pierwsze zamówienie',addHint:'Dodawaj dania do wybranego zamówienia',currency:'Kwota',deleteOrder:'Usuń zamówienie',deleteAll:'Usuń wszystkie zamówienia',confirmDelete:'Usunąć to zamówienie?',confirmDeleteAll:'Usunąć wszystkie zamówienia i produkty z koszyka?'},
    tr:{cart:'Sepet',add:'Siparişe ekle',empty:'Sepetiniz boş',newOrder:'Yeni sipariş',order:'Sipariş',name:'Sipariş adı',total:'Toplam',allTotal:'Genel toplam',remove:'Sil',close:'Kapat',items:'ürün',added:'Eklendi',minus:'Azalt',plus:'Artır',noOrders:'İlk siparişinizi oluşturun',addHint:'Yemekleri seçili siparişe ekleyin',currency:'Tutar',deleteOrder:'Siparişi sil',deleteAll:'Tüm siparişleri sil',confirmDelete:'Bu sipariş silinsin mi?',confirmDeleteAll:'Tüm siparişler ve sepet ürünleri silinsin mi?'},
    es:{cart:'Carrito',add:'Añadir al pedido',empty:'Tu carrito está vacío',newOrder:'Nuevo pedido',order:'Pedido',name:'Nombre del pedido',total:'Total',allTotal:'Total general',remove:'Eliminar',close:'Cerrar',items:'artículos',added:'Añadido',minus:'Reducir',plus:'Aumentar',noOrders:'Crea tu primer pedido',addHint:'Añade platos al pedido seleccionado',currency:'Importe',deleteOrder:'Eliminar pedido',deleteAll:'Eliminar todos los pedidos',confirmDelete:'¿Eliminar este pedido?',confirmDeleteAll:'¿Eliminar todos los pedidos y artículos del carrito?'},
    fr:{cart:'Panier',add:'Ajouter à la commande',empty:'Votre panier est vide',newOrder:'Nouvelle commande',order:'Commande',name:'Nom de la commande',total:'Total',allTotal:'Total général',remove:'Supprimer',close:'Fermer',items:'articles',added:'Ajouté',minus:'Diminuer',plus:'Augmenter',noOrders:'Créez votre première commande',addHint:'Ajoutez des plats à la commande sélectionnée',currency:'Montant',deleteOrder:'Supprimer la commande',deleteAll:'Supprimer toutes les commandes',confirmDelete:'Supprimer cette commande ?',confirmDeleteAll:'Supprimer toutes les commandes et les articles du panier ?'},
    it:{cart:'Carrello',add:'Aggiungi all’ordine',empty:'Il carrello è vuoto',newOrder:'Nuovo ordine',order:'Ordine',name:'Nome ordine',total:'Totale',allTotal:'Totale generale',remove:'Rimuovi',close:'Chiudi',items:'articoli',added:'Aggiunto',minus:'Riduci',plus:'Aumenta',noOrders:'Crea il tuo primo ordine',addHint:'Aggiungi piatti all’ordine selezionato',currency:'Importo',deleteOrder:'Elimina ordine',deleteAll:'Elimina tutti gli ordini',confirmDelete:'Eliminare questo ordine?',confirmDeleteAll:'Eliminare tutti gli ordini e gli articoli nel carrello?'},
    pt:{cart:'Carrinho',add:'Adicionar ao pedido',empty:'O carrinho está vazio',newOrder:'Novo pedido',order:'Pedido',name:'Nome do pedido',total:'Total',allTotal:'Total geral',remove:'Remover',close:'Fechar',items:'itens',added:'Adicionado',minus:'Diminuir',plus:'Aumentar',noOrders:'Crie o seu primeiro pedido',addHint:'Adicione pratos ao pedido selecionado',currency:'Valor',deleteOrder:'Eliminar pedido',deleteAll:'Eliminar todos os pedidos',confirmDelete:'Eliminar este pedido?',confirmDeleteAll:'Eliminar todos os pedidos e itens do carrinho?'},
    ro:{cart:'Coș',add:'Adaugă la comandă',empty:'Coșul este gol',newOrder:'Comandă nouă',order:'Comandă',name:'Numele comenzii',total:'Total',allTotal:'Total general',remove:'Șterge',close:'Închide',items:'articole',added:'Adăugat',minus:'Micșorează',plus:'Mărește',noOrders:'Creează prima comandă',addHint:'Adaugă preparate la comanda selectată',currency:'Sumă',deleteOrder:'Șterge comanda',deleteAll:'Șterge toate comenzile',confirmDelete:'Ștergi această comandă?',confirmDeleteAll:'Ștergi toate comenzile și articolele din coș?'},
    ar:{cart:'السلة',add:'أضف إلى الطلب',empty:'السلة فارغة',newOrder:'طلب جديد',order:'طلب',name:'اسم الطلب',total:'الإجمالي',allTotal:'الإجمالي الكلي',remove:'حذف',close:'إغلاق',items:'عناصر',added:'تمت الإضافة',minus:'تقليل',plus:'زيادة',noOrders:'أنشئ طلبك الأول',addHint:'أضف الأطباق إلى الطلب المحدد',currency:'المبلغ',deleteOrder:'حذف الطلب',deleteAll:'حذف جميع الطلبات',confirmDelete:'هل تريد حذف هذا الطلب؟',confirmDeleteAll:'هل تريد حذف جميع الطلبات والعناصر من السلة؟'}
  };
  function installCart(host,token,restaurant,dishes,lang,priceHtml){
    const t=CART_TEXT[lang]||CART_TEXT.en,key='menuo:cart:v1:'+String(token),money=c=>{const code=(restaurant.currency||'EUR').toUpperCase();return (Number(c||0)/100).toLocaleString(lang+'-'+(lang==='en'?'US':'DE'),{minimumFractionDigits:2,maximumFractionDigits:2})+' '+code};
    let cart;try{cart=JSON.parse(localStorage.getItem(key)||'null')}catch(_){cart=null}
    if(!cart||!Array.isArray(cart.orders))cart={orders:[{id:'o1',name:t.order+' 1',items:[]}],activeOrderId:'o1'};
    if(!cart.orders.length)cart.orders=[{id:'o1',name:t.order+' 1',items:[]}];
    cart.activeOrderId=cart.orders.some(o=>o.id===cart.activeOrderId)?cart.activeOrderId:cart.orders[0].id;
    const save=()=>{try{localStorage.setItem(key,JSON.stringify(cart))}catch(e){console.warn('MENUO cart storage failed',e)}};
    const active=()=>cart.orders.find(o=>o.id===cart.activeOrderId)||cart.orders[0];
    const cents=d=>{const base=Math.max(0,Number(d.price_cents||0)),cut=Number(d.discount_percent)>0?Math.round(base*Number(d.discount_percent)/100):Number(d.discount_cents)>0?Number(d.discount_cents):0;return Math.max(0,base-Math.min(base,cut))};
    const total=o=>o.items.reduce((sum,line)=>{const d=dishes.find(x=>String(x.id)===String(line.dishId));return sum+(d?cents(d)*Math.max(0,Number(line.qty)||0):0)},0);
    const count=()=>cart.orders.reduce((s,o)=>s+o.items.reduce((a,x)=>a+Math.max(0,Number(x.qty)||0),0),0);
    const styles=document.createElement('style');styles.id='menuoCartStyles';styles.textContent='.menuo-cart-fab{position:fixed;z-index:90;left:50%;transform:translateX(-50%);bottom:calc(76px + env(safe-area-inset-bottom));width:min(480px,calc(100% - 28px));border:0;border-radius:16px;background:#1b6b4e;color:white;padding:14px 18px;font-weight:850;box-shadow:0 10px 28px #17201c30;display:flex;justify-content:space-between;align-items:center}.menuo-cart-backdrop{position:fixed;inset:0;z-index:200;background:#10191488;display:flex;align-items:flex-end;justify-content:center;padding:12px}.menuo-cart-panel{width:min(520px,100%);max-height:88dvh;overflow:auto;background:#fffdfa;color:#17201c;border-radius:22px;padding:18px;box-shadow:0 20px 70px #0004}.menuo-cart-head{display:flex;justify-content:space-between;align-items:center;gap:12px}.menuo-cart-head h2{margin:0}.menuo-cart-orders{display:flex;gap:7px;overflow:auto;padding:12px 0}.menuo-cart-tab{border:0;border-radius:999px;padding:9px 13px;background:#eef2ef;color:#53645b;font-weight:800;white-space:nowrap}.menuo-cart-tab.active{background:#ddf4e9;color:#1b6b4e}.menuo-cart-tab-wrap{display:inline-flex;align-items:center;flex:none;border-radius:999px;background:#eef2ef}.menuo-cart-tab-wrap .menuo-cart-tab{border-radius:999px 0 0 999px}.menuo-cart-delete-order{border:0;border-radius:0 999px 999px 0;background:transparent;color:#a33;padding:8px 10px;font-weight:900}.menuo-cart-delete-all{width:100%;border:1px solid #e8caca;background:#fff7f7;color:#a33;border-radius:12px;padding:11px;font-weight:800;margin:0 0 12px}.menuo-cart-line{display:flex;gap:10px;align-items:center;padding:12px 0;border-bottom:1px solid #e3e9e5}.menuo-cart-line img{width:54px;height:54px;object-fit:cover;border-radius:12px}.menuo-cart-line-main{flex:1;min-width:0}.menuo-cart-line-main b{display:block}.menuo-cart-qty{display:flex;align-items:center;gap:8px}.menuo-cart-qty button,.menuo-cart-remove,.menuo-cart-close{border:0;border-radius:10px;background:#eef2ef;padding:7px 10px;font-weight:850;color:#1b6b4e}.menuo-cart-total{display:flex;justify-content:space-between;font-weight:900;padding:12px 0}.menuo-cart-new{width:100%;border:1px dashed #9bb9a7;background:#f7fbf8;color:#1b6b4e;border-radius:13px;padding:12px;font-weight:850;margin:10px 0}.menuo-cart-empty{padding:18px 4px;color:#69756e;text-align:center}.menuo-add-btn{border:0;border-radius:10px;background:#ddf4e9;color:#1b6b4e;padding:8px 11px;font-weight:850;margin:7px 0 4px}.menuo-cart-order-total{margin-left:auto;font-size:12px;color:#1b6b4e;font-weight:850}';document.head.appendChild(styles);
    const fab=document.createElement('button');fab.className='menuo-cart-fab';fab.type='button';fab.innerHTML='<span>'+esc(t.cart)+' · <span id="menuoCartCount">0</span></span><span id="menuoCartFabTotal"></span>';host.appendChild(fab);
    const backdrop=document.createElement('div');backdrop.className='menuo-cart-backdrop';backdrop.style.display='none';backdrop.innerHTML='<div class="menuo-cart-panel" role="dialog" aria-modal="true"><div class="menuo-cart-head"><h2>'+esc(t.cart)+'</h2><button class="menuo-cart-close" type="button">'+esc(t.close)+'</button></div><div class="menuo-cart-orders" id="menuoCartOrders"></div><button class="menuo-cart-delete-all" type="button" id="menuoCartDeleteAll">'+esc(t.deleteAll)+'</button><button class="menuo-cart-new" type="button" id="menuoCartNew">＋ '+esc(t.newOrder)+'</button><div id="menuoCartLines"></div><div class="menuo-cart-total"><span>'+esc(t.total)+'</span><span id="menuoCartActiveTotal"></span></div><div class="menuo-cart-total" style="border-top:1px solid #e3e9e5"><span>'+esc(t.allTotal)+'</span><span id="menuoCartGrandTotal"></span></div></div>';document.body.appendChild(backdrop);
    const draw=()=>{const n=count(),grand=cart.orders.reduce((s,o)=>s+total(o),0);fab.querySelector('#menuoCartCount').textContent=n;fab.querySelector('#menuoCartFabTotal').textContent=money(grand);const tabs=backdrop.querySelector('#menuoCartOrders');tabs.innerHTML=cart.orders.map(o=>'<span class="menuo-cart-tab-wrap"><button class="menuo-cart-tab '+(o.id===cart.activeOrderId?'active':'')+'" data-order="'+esc(o.id)+'">'+esc(o.name)+' · '+money(total(o))+'</button><button type="button" class="menuo-cart-delete-order" data-delete-order="'+esc(o.id)+'" aria-label="'+esc(t.deleteOrder)+'" title="'+esc(t.deleteOrder)+'">×</button></span>').join('');const o=active();const lines=backdrop.querySelector('#menuoCartLines');lines.innerHTML=o.items.length?o.items.map(line=>{const d=dishes.find(x=>String(x.id)===String(line.dishId));if(!d)return '';return '<div class="menuo-cart-line">'+(d.image_url?'<img src="'+esc(d.image_url)+'" alt="">':'')+'<div class="menuo-cart-line-main"><b>'+esc(d.name)+'</b><small>'+money(cents(d))+' × '+Number(line.qty)+'</small></div><div class="menuo-cart-qty"><button data-qty="-1" data-dish="'+esc(d.id)+'" aria-label="'+esc(t.minus)+'">−</button><b>'+Number(line.qty)+'</b><button data-qty="1" data-dish="'+esc(d.id)+'" aria-label="'+esc(t.plus)+'">＋</button></div><button class="menuo-cart-remove" data-remove="'+esc(d.id)+'" aria-label="'+esc(t.remove)+'">×</button></div>'}).join(''):'<div class="menuo-cart-empty">'+esc(t.empty)+'<br>'+esc(t.addHint)+'</div>';backdrop.querySelector('#menuoCartActiveTotal').textContent=money(total(o));backdrop.querySelector('#menuoCartGrandTotal').textContent=money(grand);save()};
    const open=()=>{draw();backdrop.style.display='flex'};fab.addEventListener('click',open);backdrop.querySelector('.menuo-cart-close').onclick=()=>backdrop.style.display='none';backdrop.addEventListener('click',e=>{if(e.target===backdrop)backdrop.style.display='none'});backdrop.querySelector('#menuoCartNew').onclick=()=>{const n=cart.orders.length+1,name=prompt(t.name+':',t.order+' '+n);if(name===null)return;const id='o'+Date.now().toString(36)+Math.random().toString(36).slice(2,6);cart.orders.push({id,name:name.trim()||t.order+' '+n,items:[]});cart.activeOrderId=id;draw()};backdrop.addEventListener('click',e=>{const deleteAll=e.target.closest('#menuoCartDeleteAll');if(deleteAll){if(!confirm(t.confirmDeleteAll))return;cart.orders=[{id:'o'+Date.now().toString(36),name:t.order+' 1',items:[]}];cart.activeOrderId=cart.orders[0].id;draw();return}const deleteOrder=e.target.closest('[data-delete-order]');if(deleteOrder){const id=deleteOrder.dataset.deleteOrder;if(!confirm(t.confirmDelete))return;cart.orders=cart.orders.filter(o=>o.id!==id);if(!cart.orders.length)cart.orders=[{id:'o'+Date.now().toString(36),name:t.order+' 1',items:[]}];if(!cart.orders.some(o=>o.id===cart.activeOrderId))cart.activeOrderId=cart.orders[0].id;draw();return}const tab=e.target.closest('[data-order]');if(tab){cart.activeOrderId=tab.dataset.order;draw();return}const qty=e.target.closest('[data-qty]');if(qty){const line=active().items.find(x=>String(x.dishId)===qty.dataset.dish);if(line){line.qty+=Number(qty.dataset.qty);if(line.qty<=0)active().items=active().items.filter(x=>x!==line)}draw();return}const remove=e.target.closest('[data-remove]');if(remove){active().items=active().items.filter(x=>String(x.dishId)!==remove.dataset.remove);draw()}});
    const add=(id)=>{const d=dishes.find(x=>String(x.id)===String(id));if(!d)return;const o=active();let line=o.items.find(x=>String(x.dishId)===String(id));if(line)line.qty++;else o.items.push({dishId:id,qty:1});draw();fab.animate?.([{transform:'translateX(-50%) scale(1)'},{transform:'translateX(-50%) scale(1.025)'},{transform:'translateX(-50%) scale(1)'}],{duration:180});};
    host.addEventListener('click',e=>{const b=e.target.closest('[data-cart-add]');if(!b)return;e.preventDefault();e.stopPropagation();add(b.dataset.cartAdd)});
    const modal=document.getElementById('menuoDishModal');if(modal){const price=document.getElementById('menuoDishModalPrice');if(price){const button=document.createElement('button');button.className='menuo-add-btn';button.type='button';button.textContent=t.add;button.id='menuoModalAddToCart';price.insertAdjacentElement('afterend',button);button.onclick=()=>{const d=window.__MENUO_CURRENT_DISH;if(d)add(d.id)}}}
    window.__MENUO_ADD_TO_CART=add;window.__MENUO_CART={getState:()=>JSON.parse(JSON.stringify(cart)),getTotal:o=>total(o||active())};draw();
  }
  async function renderPublic(tokenOverride){
    const token=String(tokenOverride||new URLSearchParams(location.search).get('menu')||'').trim();
    if(!token)return;
    const host=document.getElementById('public');
    if(!host)return;
    document.querySelectorAll('.screen').forEach(el=>el.classList.add('hidden'));
    host.classList.remove('hidden');
    host.innerHTML='<div class="hero"><div class="eyebrow">MENUO</div><h1 class="section-title">Загружаем меню…</h1><p class="lead">Получаем актуальные данные ресторана.</p></div>';

    try{
      let data=null,lastError=null;
      for(let attempt=0;attempt<2&&!data;attempt++){
        try{data=await getPublicMenu(token)}catch(e){lastError=e}
        if(!data&&attempt===0)await new Promise(r=>setTimeout(r,500));
      }
      if(!data)throw lastError||new Error('empty-public-menu');

      const requestedLang=(typeof state!=='undefined'&&state?.language)||'en';
      const r0=data.restaurant||{};
      const restaurantPlan=String(r0.plan_id||'free').trim().toLowerCase();
      // Translation entitlement belongs to the restaurant owner (PRO/BUSINESS), not to the guest.
      // Visitors can translate any published PRO/BUSINESS menu without having a paid MENUO account.
      const restaurantSupportsVisitorTranslation=restaurantPlan==='pro'||restaurantPlan==='business';
      const lang=restaurantSupportsVisitorTranslation?requestedLang:(String(r0.default_locale||'en').toLowerCase().split('-')[0]||'ru');
      if(restaurantSupportsVisitorTranslation)data=await translateMenu(data,lang);
      const r=data.restaurant||{},cats=data.categories||[],dishes=data.dishes||[],promotions=Array.isArray(data.promotions)?data.promotions:[];
      const byCat=new Map(cats.map(c=>[String(c.id),c.name]));
      const labels={ru:['Все','Цифровое меню MENUO'],de:['Alle','Digitales MENUO-Menü'],en:['All','MENUO digital menu'],uk:['Усі','Цифрове меню MENUO'],tr:['Tümü','MENUO dijital menü'],pl:['Wszystkie','Cyfrowe menu MENUO'],es:['Todos','Menú digital de MENUO'],fr:['Tous','Menu numérique MENUO'],it:['Tutti','Menu digitale MENUO'],pt:['Todos','Menu digital MENUO'],ro:['Toate','Meniu digital MENUO'],ar:['الكل','قائمة MENUO الرقمية']}[lang]||['Все','Цифровое меню MENUO'];

      host.innerHTML='<div class="public-hero"><div class="top" style="margin-bottom:0"><div class="rest-logo" style="overflow:hidden;padding:0">'+(r.logo_url||r.logoUrl?'<img src="'+esc(r.logo_url||r.logoUrl)+'" alt="'+esc(r.name||'Restaurant')+'" style="width:100%;height:100%;object-fit:cover;display:block" onerror="this.remove();this.parentElement.textContent=\''+esc((r.name||'M').slice(0,1).toUpperCase())+'\'">':esc((r.name||'M').slice(0,1).toUpperCase()))+'</div>'+'<button class="language-globe-button" id="publicLanguageButton" type="button" data-no-translate translate="no" aria-label="Choose language" title="Choose language" onclick="toggleLanguages(event)"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="7.5"/><path d="M3 10.5h15M10.5 3a12 12 0 0 1 0 15M10.5 3a12 12 0 0 0 0 15M18 16l3 3-3 3"/></svg></button>'+'</div><h1>'+esc(r.name||'MENUO')+'</h1><p>'+esc([r.address,r.phone].filter(Boolean).join(' · ')||labels[1])+'</p></div><div id="menuoPublicPromotions"></div><div class="category-row" id="menuoPublicCategories"></div><h2 class="section-title">'+esc(labels[1].split('MENUO')[0].trim()||'Наше меню')+'</h2><p class="sub">'+esc(r.description||'')+'</p><div id="menuoPublicItems"></div>'+'<div id="menuoDishModal" class="dish-modal hidden" role="dialog" aria-modal="true" aria-hidden="true" onclick="window.__MENUO_CLOSE_DISH(event)"><div class="dish-modal-card"><button class="dish-modal-close" type="button" aria-label="Close" onclick="window.__MENUO_CLOSE_DISH()">×</button><div id="menuoDishModalPhoto" class="dish-modal-photo">🍽️</div><h2 id="menuoDishModalName"></h2><p id="menuoDishModalDescription"></p><div id="menuoDishModalAllergens"></div><div id="menuoDishModalPrice" class="dish-modal-price"></div></div></div>';

      const catHost=host.querySelector('#menuoPublicCategories');
      const items=host.querySelector('#menuoPublicItems');
      const all=document.createElement('button');all.className='chip active';all.textContent=labels[0];catHost.appendChild(all);

      const allergenLabels={
        ru:{gluten:'Злаки с глютеном',crustaceans:'Ракообразные',eggs:'Яйца',fish:'Рыба',peanuts:'Арахис',soybeans:'Соя',milk:'Молоко',nuts:'Орехи',celery:'Сельдерей',mustard:'Горчица',sesame:'Кунжут',sulphites:'Диоксид серы и сульфиты',lupin:'Люпин',molluscs:'Моллюски'},
        de:{gluten:'Glutenhaltiges Getreide',crustaceans:'Krebstiere',eggs:'Eier',fish:'Fisch',peanuts:'Erdnüsse',soybeans:'Soja',milk:'Milch',nuts:'Schalenfrüchte',celery:'Sellerie',mustard:'Senf',sesame:'Sesam',sulphites:'Schwefeldioxid und Sulfite',lupin:'Lupinen',molluscs:'Weichtiere'},
        en:{gluten:'Cereals with gluten',crustaceans:'Crustaceans',eggs:'Eggs',fish:'Fish',peanuts:'Peanuts',soybeans:'Soybeans',milk:'Milk',nuts:'Tree nuts',celery:'Celery',mustard:'Mustard',sesame:'Sesame',sulphites:'Sulphites',lupin:'Lupin',molluscs:'Molluscs'},
        uk:{gluten:'Злаки, що містять глютен',crustaceans:'Ракоподібні',eggs:'Яйця',fish:'Риба',peanuts:'Арахіс',soybeans:'Соя',milk:'Молоко',nuts:'Горіхи',celery:'Селера',mustard:'Гірчиця',sesame:'Кунжут',sulphites:'Діоксид сірки та сульфіти',lupin:'Люпин',molluscs:'Молюски'},
        tr:{gluten:'Gluten içeren tahıllar',crustaceans:'Kabuklular',eggs:'Yumurta',fish:'Balık',peanuts:'Yer fıstığı',soybeans:'Soya',milk:'Süt',nuts:'Sert kabuklu yemişler',celery:'Kereviz',mustard:'Hardal',sesame:'Susam',sulphites:'Kükürt dioksit ve sülfitler',lupin:'Acı bakla',molluscs:'Yumuşakçalar'},
        pl:{gluten:'Zboża zawierające gluten',crustaceans:'Skorupiaki',eggs:'Jaja',fish:'Ryby',peanuts:'Orzeszki ziemne',soybeans:'Soja',milk:'Mleko',nuts:'Orzechy',celery:'Seler',mustard:'Gorczyca',sesame:'Sezam',sulphites:'Dwutlenek siarki i siarczyny',lupin:'Łubin',molluscs:'Mięczaki'},
        es:{gluten:'Cereales con gluten',crustaceans:'Crustáceos',eggs:'Huevos',fish:'Pescado',peanuts:'Cacahuetes',soybeans:'Soja',milk:'Leche',nuts:'Frutos de cáscara',celery:'Apio',mustard:'Mostaza',sesame:'Sésamo',sulphites:'Dióxido de azufre y sulfitos',lupin:'Altramuces',molluscs:'Moluscos'},
        fr:{gluten:'Céréales contenant du gluten',crustaceans:'Crustacés',eggs:'Œufs',fish:'Poisson',peanuts:'Arachides',soybeans:'Soja',milk:'Lait',nuts:'Fruits à coque',celery:'Céleri',mustard:'Moutarde',sesame:'Sésame',sulphites:'Dioxyde de soufre et sulfites',lupin:'Lupin',molluscs:'Mollusques'},
        it:{gluten:'Cereali contenenti glutine',crustaceans:'Crostacei',eggs:'Uova',fish:'Pesce',peanuts:'Arachidi',soybeans:'Soia',milk:'Latte',nuts:'Frutta a guscio',celery:'Sedano',mustard:'Senape',sesame:'Sesamo',sulphites:'Anidride solforosa e solfiti',lupin:'Lupini',molluscs:'Molluschi'},
        pt:{gluten:'Cereais que contêm glúten',crustaceans:'Crustáceos',eggs:'Ovos',fish:'Peixe',peanuts:'Amendoins',soybeans:'Soja',milk:'Leite',nuts:'Frutos de casca rija',celery:'Aipo',mustard:'Mostarda',sesame:'Sésamo',sulphites:'Dióxido de enxofre e sulfitos',lupin:'Tremoço',molluscs:'Moluscos'},
        ro:{gluten:'Cereale care conțin gluten',crustaceans:'Crustacee',eggs:'Ouă',fish:'Pește',peanuts:'Arahide',soybeans:'Soia',milk:'Lapte',nuts:'Fructe cu coajă lemnoasă',celery:'Țelină',mustard:'Muștar',sesame:'Susan',sulphites:'Dioxid de sulf și sulfiți',lupin:'Lupin',molluscs:'Moluște'},
        ar:{gluten:'حبوب تحتوي على الغلوتين',crustaceans:'القشريات',eggs:'البيض',fish:'السمك',peanuts:'الفول السوداني',soybeans:'فول الصويا',milk:'الحليب',nuts:'المكسرات',celery:'الكرفس',mustard:'الخردل',sesame:'السمسم',sulphites:'ثاني أكسيد الكبريت والكبريتيت',lupin:'الترمس',molluscs:'الرخويات'}
      };
      const translateAllergen=id=>(allergenLabels[lang]||allergenLabels.en)[id]||id;
      host.querySelector('#menuoPublicPromotions').innerHTML=promotions.length?promotions.map(p=>'<div class="promotion-row"><b>'+esc(p.title)+'</b><span class="promotion-discount">'+(p.discount_percent?'−'+Number(p.discount_percent)+'%':p.discount_cents?'−'+(Number(p.discount_cents)/100).toFixed(2)+' €':'Special offer')+'</span><div>'+esc(p.description||'')+'</div></div>').join(''):'';
      function publicDishPriceHtml(d){const base=Math.max(0,Number(d.price_cents||0)),cut=Number(d.discount_percent)>0?Math.round(base*Number(d.discount_percent)/100):Number(d.discount_cents)>0?Number(d.discount_cents):0;if(cut<=0||cut>=base)return '<div class="price">'+(base/100).toFixed(2).replace('.',',')+' '+esc(d.currency||'EUR')+'</div>';return '<div class="dish-price-stack"><span class="discount-badge">−'+Math.round(cut/base*100)+'%</span><span class="price-old">'+(base/100).toFixed(2).replace('.',',')+' '+esc(d.currency||'EUR')+'</span><span class="price-current">'+((base-cut)/100).toFixed(2).replace('.',',')+' '+esc(d.currency||'EUR')+'</span></div>'}
      function render(catId){
        const selected=catId?cats.filter(c=>String(c.id)===String(catId)):cats;
        const groups=selected.map(category=>({category,dishes:dishes.filter(d=>String(d.category_id)===String(category.id))})).filter(g=>g.dishes.length);
        const known=new Set(cats.map(c=>String(c.id)));
        const uncategorized=catId?[]:dishes.filter(d=>!known.has(String(d.category_id||'')));
        function dishCard(d){
          const allergens=Array.isArray(d.allergens)?d.allergens:[];
          const allergyTags=allergens.map(id=>'<span class="allergen-tag">'+esc(translateAllergen(id))+'</span>').join('');
          const allergyHtml=allergyTags?'<div class="allergen-heading">'+esc(({ru:'Аллергены:',de:'Allergene:',en:'Allergens:',uk:'Алергени:',tr:'Alerjenler:',pl:'Alergeny:',es:'Alérgenos:',fr:'Allergènes :',it:'Allergeni:',pt:'Alergénios:',ro:'Alergeni:',ar:'مسببات الحساسية:'}[lang]||'Allergens:'))+'</div><div class="allergen-tags">'+allergyTags+'</div>':'';
          return '<article class="dish dish-clickable '+(d.is_available?'':'unavailable')+'" role="button" tabindex="0" onclick="if(!event.target.closest(\'[data-cart-add]\'))window.__MENUO_OPEN_DISH('+Number(dishes.indexOf(d))+')" onkeydown="if((event.key===\'Enter\'||event.key===\' \')&&!event.target.closest(\'[data-cart-add]\')){event.preventDefault();window.__MENUO_OPEN_DISH('+Number(dishes.indexOf(d))+')}" ><div class="food">'+(d.image_url?'<img src="'+esc(d.image_url)+'" alt="">':'🍽️')+'</div><div class="dish-info"><h3>'+esc(d.name)+'</h3><p>'+esc(d.description||'')+'</p>'+allergyHtml+'<button type="button" class="menuo-add-btn" data-cart-add="'+esc(d.id)+'" '+(d.is_available?'':'disabled')+'>'+esc((CART_TEXT[lang]||CART_TEXT.en).add)+'</button></div>'+publicDishPriceHtml(d)+'</article>';
        }
        const sections=groups.map(g=>'<section class="dish-category-section"><h3 class="dish-category-title">'+esc(g.category.name)+'</h3>'+g.dishes.map(dishCard).join('')+'</section>');
        if(uncategorized.length)sections.push('<section class="dish-category-section"><h3 class="dish-category-title">'+esc(({ru:'Другое',de:'Sonstiges',en:'Other',uk:'Інше'}[lang]||'Other'))+'</h3>'+uncategorized.map(dishCard).join('')+'</section>');
        items.innerHTML=sections.length?sections.join(''):'<div class="empty">Меню пока пустое.</div>';
      }
      const seenCategoryNames=new Set([String(labels[0]).trim().toLocaleLowerCase()]);cats.filter(c=>{const name=String(c.name||'').trim(),key=name.toLocaleLowerCase();if(!name||seenCategoryNames.has(key))return false;seenCategoryNames.add(key);return true}).forEach(c=>{const b=document.createElement('button');b.className='chip';b.textContent=c.name;b.onclick=()=>{catHost.querySelectorAll('.chip').forEach(x=>x.classList.remove('active'));b.classList.add('active');render(c.id)};catHost.appendChild(b)});
      all.onclick=()=>{catHost.querySelectorAll('.chip').forEach(x=>x.classList.remove('active'));all.classList.add('active');render(null)};
      window.__MENUO_PUBLIC_DISHES=dishes;
      window.__MENUO_OPEN_DISH=function(index){const d=window.__MENUO_PUBLIC_DISHES?.[Number(index)];if(!d)return;window.__MENUO_CURRENT_DISH=d;const modal=document.getElementById('menuoDishModal');if(!modal)return;const photo=document.getElementById('menuoDishModalPhoto');photo.innerHTML=d.image_url?'<img src="'+esc(d.image_url)+'" alt="'+esc(d.name)+'">':'🍽️';document.getElementById('menuoDishModalName').textContent=d.name||'';document.getElementById('menuoDishModalDescription').textContent=d.description||'';document.getElementById('menuoDishModalPrice').innerHTML=publicDishPriceHtml(d);const ids=Array.isArray(d.allergens)?d.allergens:[];const names=ids.map(id=>'<span class="allergen-tag">'+esc(translateAllergen(id))+'</span>').join('');document.getElementById('menuoDishModalAllergens').innerHTML=names?'<div class="allergen-heading">'+esc(({ru:'Аллергены:',de:'Allergene:',en:'Allergens:',uk:'Алергени:',tr:'Alerjenler:',pl:'Alergeny:',es:'Alérgenos:',fr:'Allergènes :',it:'Allergeni:',pt:'Alergénios:',ro:'Alergeni:',ar:'مسببات الحساسية:'}[lang]||'Allergens:'))+'</div><div class="allergen-tags">'+names+'</div>':'';modal.classList.remove('hidden');modal.setAttribute('aria-hidden','false');document.body.style.overflow='hidden'};
      window.__MENUO_CLOSE_DISH=function(event){if(event&&event.target!==event.currentTarget)return;const modal=document.getElementById('menuoDishModal');if(!modal)return;modal.classList.add('hidden');modal.setAttribute('aria-hidden','true');document.body.style.overflow=''};
      render(null);
      installCart(host,token,r,dishes,lang,publicDishPriceHtml);
      try{await window.MENUO_SUPABASE?.from('analytics_events').insert({restaurant_id:r.id,event_type:'menu_view',metadata:{source:'public',token}})}catch(_){}
    }catch(error){
      console.error('MENUO public menu error',error,token);
      showPublicError('Не удалось загрузить меню. Проверьте QR-ссылку и попробуйте ещё раз.');
    }
  }

  function showPublicError(message){
    const host=document.getElementById('public');
    if(!host)return;
    document.querySelectorAll('.screen').forEach(el=>el.classList.add('hidden'));
    host.classList.remove('hidden');
    host.innerHTML='<div class="hero"><div class="eyebrow">MENUO</div><h1 class="section-title">Не удалось открыть меню</h1><p class="lead">'+esc(message)+'</p><button class="primary" onclick="location.href=location.pathname">На главную</button></div>';
  }

  function patch(){
    window.startScanner=start;
    window.stopScanner=stop;
    window.__MENUO_RENDER_PUBLIC=renderPublic;
    renderPublic();
  }

  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',patch);else patch();
})();