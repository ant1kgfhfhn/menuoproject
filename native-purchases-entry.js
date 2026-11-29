import { NativePurchases, PURCHASE_TYPE } from "@capgo/native-purchases";

const PRODUCT_IDS = ["menuo_pro", "menuo_business"];
const BASE_PLANS = ["monthly", "yearly"];

function getSupabase() {
  return window.MENUO_SUPABASE || null;
}

async function accountToken(userId) {
  const bytes = new TextEncoder().encode(String(userId));
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(hash)].map((value) => value.toString(16).padStart(2, "0")).join("");
}

async function verifyTransaction(transaction) {
  const purchaseToken = transaction?.purchaseToken || transaction?.transactionId;
  if (!purchaseToken) throw new Error("Google Play не вернул токен покупки. Попробуйте восстановить покупки.");
  const sb = getSupabase();
  if (!sb) throw new Error("Supabase ещё загружается. Повторите попытку.");
  const { data, error } = await sb.functions.invoke("google-play-verify", {
    body: { purchaseToken, packageName: "com.menuo.qr" },
  });
  if (error) throw error;
  if (!data?.verified || !data?.entitled) throw new Error(data?.error || "Google Play не подтвердил активную подписку.");
  return data;
}

async function initialize() {
  const { isBillingSupported } = await NativePurchases.isBillingSupported();
  if (!isBillingSupported) throw new Error("Google Play Billing недоступен на этом устройстве.");
  const { products } = await NativePurchases.getProducts({
    productIdentifiers: PRODUCT_IDS,
    productType: PURCHASE_TYPE.SUBS,
  });
  if (!products?.length) throw new Error("Google Play пока не вернул тарифы MENUO. Проверьте, что приложение установлено из Internal testing.");
  return products;
}

async function purchase(plan, period) {
  if (!PRODUCT_IDS.includes(plan === "business" ? "menuo_business" : "menuo_pro")) {
    throw new Error("Неизвестный тариф MENUO.");
  }
  if (!BASE_PLANS.includes(period)) throw new Error("Неизвестный период оплаты.");
  const sb = getSupabase();
  if (!sb) throw new Error("Supabase ещё загружается.");
  const { data: { user }, error } = await sb.auth.getUser();
  if (error || !user) throw new Error("Войдите в аккаунт MENUO перед покупкой.");
  const productIdentifier = plan === "business" ? "menuo_business" : "menuo_pro";
  const transaction = await NativePurchases.purchaseProduct({
    productIdentifier,
    planIdentifier: period,
    productType: PURCHASE_TYPE.SUBS,
    appAccountToken: await accountToken(user.id),
  });
  return await verifyTransaction(transaction);
}

async function restore() {
  await NativePurchases.restorePurchases();
  const { purchases } = await NativePurchases.getPurchases({ productType: PURCHASE_TYPE.SUBS });
  const matching = (purchases || []).filter((item) => PRODUCT_IDS.includes(item.productIdentifier));
  const results = [];
  for (const item of matching) results.push(await verifyTransaction(item));
  return results;
}

async function manage() {
  return await NativePurchases.manageSubscriptions();
}

window.MENUO_NATIVE_BILLING = { initialize, purchase, restore, manage };
