import { cp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { build } from 'esbuild';

const root = process.cwd();
const out = resolve(root, 'www');
const files = [
  'index.html',
  'favicon.svg',
  'menuo-bimi.svg',
  'impressum.html',
  'privacy.html',
  'terms.html',
  'account-deletion.html',
  'widerruf.html',
  'account-persistence-v2.js',
  'account-persistence.js',
  'account-ui-guard.js',
  'menuo-auth.js',
  'menuo-backend.js',
  'menuo-remote.js',
  'menuo-visitor-fix.js'
];

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

for (const file of files) {
  const source = resolve(root, file);
  try {
    await stat(source);
  } catch {
    throw new Error(`Required MENUO web file is missing: ${file}`);
  }
  await cp(source, resolve(out, file));
}

const indexPath = resolve(out, 'index.html');
const indexHtml = await readFile(indexPath, 'utf8');
const mobileRuntimeFlag = '<script id="menuo-native-runtime-flag">window.MENUO_MOBILE_APP = true;</script>';
const mobileNavigationStyles = `
<style id="menuo-capacitor-overrides">
[hidden]{display:none!important}
.global-nav{position:fixed!important;z-index:99999;left:0;right:0;transform:none;width:min(100%,520px);margin-left:auto;margin-right:auto;bottom:0!important;background:rgba(255,255,255,.98);backdrop-filter:blur(12px);border-top:1px solid var(--line);display:flex;justify-content:space-around;padding:10px 7px calc(14px + env(safe-area-inset-bottom));box-shadow:0 -6px 22px rgba(23,32,28,.10);min-height:64px;isolation:isolate}
</style>`;
if (!indexHtml.includes('</head>')) {
  throw new Error('MENUO index.html has no closing </head> element.');
}
const mobileBillingGuard = `
<script id="menuo-mobile-billing-guard">
(() => {
  'use strict';
  window.MENUO_MOBILE_APP = true;
  const language = String((typeof state !== 'undefined' && state?.language) || document.documentElement.lang || navigator.language || 'en').slice(0, 2).toLowerCase();
  const note = document.getElementById('menuo-mobile-billing-note') || (() => {
    const anchor = document.getElementById('subscriptionNotice');
    if (!anchor) return null;
    const el = document.createElement('div');
    el.id = 'menuo-mobile-billing-note';
    el.className = 'notice';
    el.setAttribute('role', 'status');
    anchor.insertAdjacentElement('afterend', el);
    return el;
  })();
  const messages = {
    en: 'Payments are processed securely by Google Play. Your plan is activated after Google confirms the purchase.',
    de: 'Zahlungen werden sicher über Google Play abgewickelt. Dein Tarif wird nach Bestätigung durch Google aktiviert.',
    ru: 'Оплата проходит через Google Play. Тариф активируется после подтверждения покупки Google.',
    uk: 'Оплата проходить через Google Play. Тариф активується після підтвердження покупки Google.'
  };
  if (note) { note.textContent = messages[language] || messages.en; note.hidden = false; }

  const setStatus = (message) => {
    const out = document.getElementById('promoStatus');
    if (out) out.textContent = message;
    else if (note) note.textContent = message;
  };
  window.startCheckout = async (planId) => {
    const button = document.getElementById(planId === 'pro' ? 'chooseProPlan' : 'chooseBusinessPlan');
    if (button) button.disabled = true;
    try {
      if (!window.MENUO_NATIVE_BILLING) throw new Error('Billing ещё загружается. Повторите попытку.');
      setStatus('Открываем Google Play…');
      const interval = (typeof MENUO_BILLING_INTERVAL !== 'undefined' && MENUO_BILLING_INTERVAL === 'year') ? 'yearly' : 'monthly';
      const result = await window.MENUO_NATIVE_BILLING.purchase(planId, interval);
      if (!result?.verified || !result?.entitled) throw new Error('Google Play не подтвердил подписку.');
      if (typeof window.renderSubscription === 'function') await window.renderSubscription();
      if (note) { note.textContent = 'Оплата подтверждена. Тариф ' + String(result.planId || planId).toUpperCase() + ' активирован.'; note.hidden = false; }
      setStatus('Покупка подтверждена.');
    } catch (error) {
      if (error?.code !== 'USER_CANCELED') setStatus(error?.message || 'Не удалось выполнить покупку.');
    } finally { if (button) button.disabled = false; }
  };

  const initialize = async () => {
    try {
      if (!window.MENUO_NATIVE_BILLING) throw new Error('Native billing bridge not loaded');
      const products = await window.MENUO_NATIVE_BILLING.initialize();
      const interval = window.MENUO_BILLING_INTERVAL === 'year' ? 'yearly' : 'monthly';
      for (const plan of ['pro', 'business']) {
        const productId = plan === 'pro' ? 'menuo_pro' : 'menuo_business';
        for (const [period, suffix] of [['monthly', 'month'], ['yearly', 'year']]) {
          const product = products.find((item) => item.planIdentifier === productId && item.identifier === period);
          if (product) {
            const target = document.getElementById(plan === 'pro' ? 'proPlanPrice' : 'businessPlanPrice');
            if (target && period === interval) target.textContent = product.priceString + '/' + suffix;
          }
        }
        const button = document.getElementById(plan === 'pro' ? 'chooseProPlan' : 'chooseBusinessPlan');
        if (button) { button.disabled = false; button.textContent = 'Get ' + plan.toUpperCase(); button.setAttribute('aria-disabled', 'false'); }
      }
      const restore = document.createElement('button');
      restore.type = 'button'; restore.className = 'secondary'; restore.style.marginTop = '12px';
      restore.textContent = language === 'de' ? 'Käufe wiederherstellen' : language === 'ru' ? 'Восстановить покупки' : 'Restore purchases';
      restore.onclick = async () => {
        restore.disabled = true;
        try {
          const items = await window.MENUO_NATIVE_BILLING.restore();
          if (typeof window.renderSubscription === 'function') await window.renderSubscription();
          setStatus(items.length ? 'Покупки восстановлены.' : 'Активных покупок не найдено.');
        } catch (error) { setStatus(error?.message || 'Не удалось восстановить покупки.'); }
        finally { restore.disabled = false; }
      };
      document.getElementById('subscriptionNotice')?.insertAdjacentElement('afterend', restore);
      if (note) note.textContent = messages[language] || messages.en;
    } catch (error) {
      for (const id of ['chooseProPlan', 'chooseBusinessPlan']) {
        const button = document.getElementById(id);
        if (button) { button.disabled = true; button.textContent = language === 'de' ? 'Nicht verfügbar' : language === 'ru' ? 'Загрузка тарифов…' : 'Loading plans…'; }
      }
      if (note) note.textContent = error?.message || messages.en;
    }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initialize, { once: true });
  else initialize();
})();
</script>`;

if (!indexHtml.includes('</body>')) {
  throw new Error('MENUO index.html has no closing </body> element.');
}
await build({
  entryPoints: [resolve(root, 'native-purchases-entry.js')],
  bundle: true,
  platform: 'browser',
  format: 'iife',
  target: ['es2022'],
  outfile: resolve(out, 'menuo-native-purchases.js'),
  minify: true
});
const mobileIndexHtml = indexHtml
  .replace('<head>', '<head>' + mobileRuntimeFlag + String.fromCharCode(10) + mobileNavigationStyles + String.fromCharCode(10))
  .replace('</body>', '<script src="/menuo-native-purchases.js"></script>' + String.fromCharCode(10) + mobileBillingGuard + String.fromCharCode(10) + '</body>');
await writeFile(indexPath, mobileIndexHtml, 'utf8');

console.log(`MENUO mobile web assets prepared in ${out} (${files.length} files) with native navigation styles.`);
