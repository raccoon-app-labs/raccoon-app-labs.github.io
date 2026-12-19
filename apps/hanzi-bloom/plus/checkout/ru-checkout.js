'use strict';
(() => {
  const el = id => document.getElementById(id);
  const STORAGE = 'hanzi-plus-ru-web-checkout-v1';
  const APPS = ['com.enotessa.hanzi', 'com.enotessa.chinesekeys'];
  const sourceApp = new URLSearchParams(location.search).get('app') === 'keys' ? APPS[1] : APPS[0];
  const isKeys = sourceApp === APPS[1];
  document.documentElement.dataset.app = isKeys ? 'keys' : 'bloom';
  // Presentation must not break login if a browser still has older cached HTML.
  const storeLink = el('checkout-store-link'), includedLink = el('checkout-included-link');
  if (storeLink) storeLink.href = '/plus/?app=' + (isKeys ? 'keys' : 'bloom') + '&region=ru';
  if (includedLink) includedLink.href = '/plus/?app=' + (isKeys ? 'keys' : 'bloom') + '&region=ru#plus';
  if (isKeys) {
    const appIcon = el('checkout-app-icon');
    if (appIcon) appIcon.src = '/plus/assets/keys-icon-128.webp';
    const accent = document.createElement('em'); accent.textContent = 'Big discoveries.';
    el('product-title').replaceChildren(document.createTextNode('Small pieces.'), document.createElement('br'), accent);
    const panda = document.querySelector('.garden-art img');
    panda.sizes = '(max-width:760px) 160px, 390px';
    panda.srcset = '/plus/assets/keys-panda-384.webp 384w, /plus/assets/keys-panda-640.webp 640w, /plus/assets/keys-panda-960.webp 960w';
    panda.src = '/plus/assets/keys-panda-960.webp'; panda.width = 960; panda.height = 640;
  }
  const api='https://api1.hanzibloom.ru';
  const requestedPlan = new URLSearchParams(location.search).get('plan');
  let selectedPlan = ['rub_six_months','rub_year'].includes(requestedPlan) ? requestedPlan : 'rub_month';
  let state = {}, catalog = null, challenge = null, busy = false, resendAt = 0;
  let preview = null, quoteReady = false;
  let returnContract = new URLSearchParams(location.search).get('invoiceId');
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  class Failure extends Error { constructor(status) { super('Request failed'); this.status = status; } }
  const save = () => { try { sessionStorage.setItem(STORAGE, JSON.stringify(state)); } catch { throw new Failure(507); } };
  function message(text, error = false) { el('message').textContent = text; el('message').classList.toggle('error', error); }
  function expiryDescription() {
    const timestamp = Number(el('plus-description').dataset.expiresAt);
    if (!timestamp) return;
    el('plus-description').textContent = 'Until ' + new Date(timestamp * 1000).toLocaleDateString(document.documentElement.lang || 'en-GB')
      + '. Open Hanzi Bloom or Hanzi Keys, sign in to your Russian account with this email and check your Plus.';
  }
  window.addEventListener('hanzi:languagechange', expiryDescription);
  function controls() {
    for (const button of document.querySelectorAll('button:not([data-language-control])')) button.disabled = busy;
    el('send-code').disabled = busy || !catalog;
    el('pay').disabled = busy || !catalog?.plans.some(p=>p.id===selectedPlan) || !quoteReady || !state.token || !catalog?.checkoutEnabled || !el('terms').checked || !!state.requestId;
    el('retry-order').disabled=busy || !catalog?.checkoutEnabled || !el('terms').checked;
    for(const radio of document.querySelectorAll('[name=plan]'))radio.disabled=busy || !!state.requestId || catalog?.plans.find(p => p.id === radio.value)?.purchasable === false;
    el('resend').disabled = busy || Date.now() < resendAt;
  }
  function view(stage) {
    for (const name of ['email', 'code', 'account']) el(name === 'account' ? name : name + '-form').hidden = name !== stage;
    const index = {email:0, code:1, account:2}[stage];
    ['email', 'code', 'plus'].forEach((name, i) => {
      const item = el('step-' + name); item.classList.toggle('done', i < index);
      if (i === index) item.setAttribute('aria-current', 'step'); else item.removeAttribute('aria-current');
    });
    el('step-title').textContent = {email:'Where should Plus grow?', code:'Your code is on its way', account:'Welcome home'}[stage];
    el('step-description').textContent = {email:'Use the same email as your Russian account in the apps.',
      code:'Enter the six digits from your latest email.', account:'This email connects your Plus in both apps.'}[stage];
    if (stage === 'account') el('account-email').textContent = state.email;
    else { el('plus-result').hidden = true; el('order-panel').hidden = true; }
  }
  function clearReturnParameters() {
    const url = new URL(location.href);
    url.searchParams.delete('invoiceId'); url.searchParams.delete('status');
    history.replaceState(null, '', url.pathname + url.search + url.hash);
  }
  async function run(action) {
    if (busy) return;
    busy = true; controls(); message('');
    try { await action(); }
    catch (error) {
      if (error.status === 401 && state.token) {
        state = {}; try { sessionStorage.removeItem(STORAGE); } catch {}
        catalog = preview; quoteReady = false; el('terms').checked = false; view('email');paintPlan(); message('Your session expired. Sign in again with an email code.', true);
      } else message(({401:'That code is incorrect or expired. Use the code from your latest email.',
        409:'Prices or terms changed. Review them and confirm again.',
        429:'Too many attempts. Please wait a little before trying again.',
        507:'Allow session storage in this browser before continuing.',
        400:'Check your email address or six-digit code.',
        404:'Order not found. Check your account email. If you were charged, contact support.'})[error.status]
        || 'We could not confirm the result. Check your Plus again later; do not pay twice.', true);
    } finally { busy = false; controls(); }
  }
  async function call(route, data, token = state.token) {
    if (!api) throw new Failure(503);
    const headers = {Accept:'application/json', 'X-Hanzi-Region':'ru'};
    if (token) headers['X-Hanzi-Session'] = token;
    if (data !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch((location.origin === 'https://neonwallkicker.ru' ? '/services/hanzi-ru' : api) + route, {method:data === undefined ? 'GET' : 'POST', headers,
      body:data === undefined ? undefined : JSON.stringify(data), credentials:'omit', cache:'no-store',
      redirect:'error', signal:AbortSignal.timeout(30000)});
    if (!response.ok) throw new Failure(response.status);
    const result = await response.json();
    if (!result || typeof result !== 'object') throw new Failure(503);
    return result;
  }
  async function sendCode() {
    challenge = await call('/v1/auth/request-code', {email:el('email').value.trim()});
    if (typeof challenge.challengeId !== 'string' || challenge.homeRegion !== 'ru') throw new Failure(503);
    resendAt = Date.now() + 60000; el('code').value = ''; view('code'); el('code').focus();
    message('Check your inbox and spam folder.');
  }
  function orderView(order) {
    if (order.environment !== 'production') throw new Failure(503);
    state.order = order;
    save();
    document.querySelector('.ru-plans').hidden = true;
    const amount = order.amountMinor ?? state.quotedAmountMinor;
    el('order-id').textContent = [order.invoiceId ? '№ ' + order.invoiceId : '', Number.isSafeInteger(amount) ? rubles(amount) : ''].filter(Boolean).join(' · ');
    el('purchase-panel').hidden = true; el('order-panel').hidden = false;
    el('continue-payment').hidden = true; el('new-order').hidden = true;el('retry-order').hidden=order.status!=='creating';
    el('order-message').textContent = ({creating:'Checking your order. Do not pay again. Contact support if the wait continues.',
      pending:'Your order is awaiting payment. If you already paid, tap “Check my Plus” after a short wait.',
      paid:'Payment confirmed by the server. Checking your account access.',
      failed:'This order was not paid. You can make a new purchase.'})[order.status] || 'Checking your order status.';
    if (order.status === 'pending' && order.checkoutUrl) {
      const url = new URL(order.checkoutUrl);
      if (url.origin!==api || url.pathname!=='/payments/robokassa/start' || url.username || url.password || !/^[1-9]\d{0,14}$/.test(url.searchParams.get('invoice')) || !/^[0-9a-f]{64}$/.test(url.searchParams.get('token')))throw new Failure(503);
      el('continue-payment').href = url.href; el('continue-payment').hidden = false;
    }
    el('new-order').hidden = !['paid', 'failed'].includes(order.status);
  }
  async function refresh() {
    if (state.requestId) {
      try { orderView(await call('/v1/web/robokassa/lookup', {idempotencyKey:state.requestId})); }
      catch (error) { if (error.status !== 404) throw error; orderView({environment:'production', status:'creating'}); }
    } else if (returnContract && /^[1-9]\d{0,14}$/.test(returnContract)) {
      orderView(await call('/v1/web/robokassa/status', {invoiceId:returnContract}));
    }
    if (!state.order && !state.requestId) await loadPrices();
    const plus = await call('/v1/plus');
    if (plus.environment !== 'production') throw new Failure(503);
    const active = plus.active === true && plus.reviewRequired === false
      && Number.isFinite(plus.expiresAt) && plus.expiresAt * 1000 > Date.now();
    el('plus-result').hidden = false;
    el('plus-heading').textContent = active ? 'Your Plus is in bloom!' : plus.reviewRequired ? 'Support needs to check this payment' : 'Plus is not active yet';
    el('plus-description').dataset.expiresAt = active ? String(plus.expiresAt) : '';
    el('plus-description').textContent = active
      ? 'Until ' + new Date(plus.expiresAt * 1000).toLocaleDateString('en-GB')
        + '. Open Hanzi Bloom or Hanzi Keys, sign in to your Russian account with this email and check your Plus.'
      : plus.reviewRequired ? 'Contact raccoon.app.labs@gmail.com with your order number.'
      : 'Paid access appears after the payment is confirmed. Your learning progress stays with you.';
    expiryDescription();
    if (plus.reviewRequired) { el('purchase-panel').hidden = true; el('continue-payment').hidden = true; el('new-order').hidden = true; el('retry-order').hidden = true; }
    else if (!state.order && !state.requestId) el('purchase-panel').hidden = false;
    message('Account access checked.');
  }
  el('email-form').addEventListener('submit', event => { event.preventDefault(); run(sendCode); });
  el('code-form').addEventListener('submit', event => { event.preventDefault(); run(async () => {
    const session = await call('/v1/auth/verify-code', {challengeId:challenge?.challengeId, code:el('code').value.trim()});
    if (session.homeRegion !== 'ru' || typeof session.token !== 'string'
        || !(session.expiresAt * 1000 > Date.now())) throw new Failure(503);
    state = {token:session.token, expiresAt:session.expiresAt};paintPlan();
    const account = await call('/v1/me');
    if (account.homeRegion !== 'ru') throw new Failure(503);
    state.email = account.email; save(); el('code').value = ''; view('account'); await refresh();
  }); });
  el('resend').addEventListener('click', () => run(sendCode));
  el('change-email').addEventListener('click', () => { challenge = null; view('email'); el('email').focus(); message(''); });
  el('terms').addEventListener('change', controls);
  el('check-plus').addEventListener('click', () => run(refresh));
  async function loadPrices() {
    quoteReady = false;
    const fresh = await call('/v1/web/robokassa/catalog');
    if (!validCatalog(fresh)) throw new Failure(503);
    if (JSON.stringify(fresh) !== JSON.stringify(catalog)) el('terms').checked = false;
    catalog = fresh;
    quoteReady = true;
    paintPlan();
  }
  function rubles(minor) {
    return new Intl.NumberFormat(document.documentElement.lang || 'ru', {
      style:'currency', currency:'RUB', currencyDisplay:'narrowSymbol',
      minimumFractionDigits:minor % 100 ? 2 : 0, maximumFractionDigits:2
    }).format(minor / 100);
  }
  function termLabel(item, base, price) {
    const radio = document.querySelector('[name=plan][value="'+item.id+'"]');
    if (!radio) return;
    const label = radio.parentElement.querySelector('[data-half]');
    if (label) {
      const names = {"en": "Six months", "ru": "Шесть месяцев", "es": "Seis meses", "pt": "Seis meses", "fr": "Six mois", "de": "Sechs Monate", "ar": "ستة أشهر", "hi": "छह महीने", "id": "Enam bulan", "ja": "6か月", "ko": "6개월", "tr": "Altı ay"};
      label.textContent = names[document.documentElement.lang.split('-')[0]] || names.en;
    }
    const saving = base > 0 ? Math.round((base-price)*100/base) : 0;
    radio.parentElement.dataset.saving = saving > 0 ? '−'+saving+'%' : '';
  }
  function paintPlan() {
    document.querySelector('.ru-plans').hidden = !!state.order || !!state.requestId;
    if (!catalog) return;
    const available = catalog.plans.find(p => p.purchasable !== false);
    if (!state.requestPlan && available && catalog.plans.some(p=>p.id===selectedPlan) && !catalog.plans.some(p => p.id === selectedPlan && p.purchasable !== false)) {
      selectedPlan = available.id;
    }
    const plan = state.requestPlan || selectedPlan;
    for (const radio of document.querySelectorAll('[name=plan]')) {
      radio.parentElement.hidden = !catalog.plans.some(p=>p.id===radio.value);
      radio.checked = radio.value === plan;
    }
    const monthly = catalog.plans.find(p=>p.id==='rub_month');
    for (const item of catalog.plans) {
      const price = document.querySelector('[data-plan-price="'+item.id+'"]');
      if (!price) continue;
      const base = item.regularAmountMinor ?? item.baseAmountMinor ?? item.amountMinor;
      // Before sign-in show a conditional offer. Only the server quotes a signed-in account.
      const previewDiscount = !state.token && catalog.firstPurchaseDiscountPercent === 20;
      const amount = previewDiscount ? Math.round(base * 80 / 100) : item.amountMinor;
      const show = amount < base && (previewDiscount || item.discountKind === 'first_purchase' && item.discountPercent === 20);
      const regular = price.parentElement.querySelector('[data-regular]');
      const label = price.parentElement.querySelector('[data-first-label]');
      if (regular) { regular.hidden = !show; regular.textContent = rubles(base); }
      if (label) label.hidden = !show;
      price.textContent = rubles(amount);
      termLabel(item, (monthly.regularAmountMinor ?? monthly.baseAmountMinor ?? monthly.amountMinor)*item.months, base);
      if (item.id === plan) el('pay-amount').textContent = rubles(item.amountMinor);
    }
  }
  function validCatalog(config) {
    if (config.environment !== 'production' || config.homeRegion !== 'ru' || config.autoRenew !== false
        || typeof config.checkoutEnabled !== 'boolean' || config.termsVersion !== '2026-10-26-web-1'
        || !Array.isArray(config.sharedApps) || !APPS.every(app => config.sharedApps.includes(app))
        || !Array.isArray(config.plans) || ![2, 3].includes(config.plans.length)) return false;
    const valid = (id, months) => config.plans.some(p => p?.id === id && p.currency === 'RUB'
      && p.months === months && Number.isSafeInteger(p.amountMinor) && p.amountMinor > 0);
    if (!valid('rub_month', 1)) return false;
    return 1 + Number(valid('rub_six_months', 6)) + Number(valid('rub_year', 12)) === config.plans.length;
  }
  async function purchase(){
    if(!state.token || !catalog?.checkoutEnabled || !el('terms').checked || (!state.requestId && !quoteReady))return;
    const fresh=await call('/v1/web/robokassa/catalog');if(!validCatalog(fresh))throw new Failure(503);
    if(!fresh.checkoutEnabled)throw new Failure(503);
    if(!state.requestId && JSON.stringify(fresh)!==JSON.stringify(catalog)){catalog=fresh;paintPlan();el('terms').checked=false;throw new Failure(409);}
    if(state.requestTerms && state.requestTerms!==fresh.termsVersion)throw new Failure(409);
    if (!state.requestId) {
      const item = fresh.plans.find(p => p.id === selectedPlan);
      if (!item || item.purchasable === false) throw new Failure(409);
      state.quotedAmountMinor = item.amountMinor;
    }
    state.requestId ||= crypto.randomUUID();state.requestPlan ||= selectedPlan;state.requestTerms ||= fresh.termsVersion;
    save();orderView({environment:'production',status:'creating'});
    let order;
    try {
      order = await call('/v1/web/robokassa/orders', {
        planId:state.requestPlan, idempotencyKey:state.requestId, applicationId:sourceApp,
        acceptedTerms:true, termsVersion:state.requestTerms, quotedAmountMinor:state.quotedAmountMinor
      });
    } catch (error) {
      if (error.status === 409) {
        orderView({environment:'production', status:'failed'});
        el('terms').checked = false;
      }
      throw error;
    }
    orderView(order);if(order.status==='pending' && !el('continue-payment').hidden)location.assign(el('continue-payment').href);
  }
  for(const radio of document.querySelectorAll('[name=plan]'))radio.addEventListener('change',()=>{selectedPlan=radio.value;el('terms').checked=false;paintPlan();controls();});
  window.addEventListener('hanzi:languagechange',paintPlan);
  el('pay').addEventListener('click',()=>run(purchase));el('retry-order').addEventListener('click',()=>run(purchase));
  el('new-order').addEventListener('click', () => {
    if (!['paid', 'failed'].includes(state.order?.status)) return;
    delete state.requestId;delete state.requestPlan;delete state.requestTerms;delete state.quotedAmountMinor;delete state.order;
    try { save(); } catch { message('Could not save your session.', true); return; }
    clearReturnParameters(); returnContract = null; el('terms').checked = false;
    el('order-panel').hidden = true; el('purchase-panel').hidden = false; run(loadPrices);
  });
  el('logout').addEventListener('click', () => run(async () => {
    const token = state.token; state = {}; sessionStorage.removeItem(STORAGE); el('terms').checked = false;
    catalog = preview; quoteReady = false; el('terms').checked = false; view('email');paintPlan(); clearReturnParameters(); returnContract = null;
    try { await call('/v1/auth/logout', {}, token); message('You are signed out.'); }
    catch { message('Signed out on this device. The server has not yet confirmed the session ended.', true); }
  }));
  setInterval(() => {
    const remaining = Math.max(0, Math.ceil((resendAt - Date.now()) / 1000));
    el('resend').textContent = remaining ? 'New code · ' + remaining + 's' : 'New code'; controls();
  }, 1000);
  run(async () => {
    try {
      const health = await call('/health/ready');
      if (health.homeRegion !== 'ru' || health.environment !== 'production') throw new Failure(503);
      const config=await call('/v1/web/robokassa/catalog');if(!validCatalog(config))throw new Failure(503);
      preview = catalog = config; paintPlan();
      el('availability').textContent=catalog.checkoutEnabled?'Russian account':'Purchases are not open yet. You can check existing Plus access below.';
    }catch{catalog=null;el('availability').textContent='Payments are temporarily unavailable. Please try again later.';view('email');return;}
    try { const saved = JSON.parse(sessionStorage.getItem(STORAGE) || '{}');
      if (saved.token && saved.expiresAt * 1000 > Date.now()) state = saved;
      else sessionStorage.removeItem(STORAGE);
    } catch { /* Saving must succeed before any invoice request. */ }
    if (state.token) {
      const account = await call('/v1/me');
      if (account.homeRegion !== 'ru') throw new Failure(503);
      state.email = account.email; save();paintPlan(); view('account'); await refresh();
    } else view('email');
  });
})();
