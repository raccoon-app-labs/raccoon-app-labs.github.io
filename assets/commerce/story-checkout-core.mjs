export const API_BASE = 'https://reserve.volshebnye-istorii.ru';
export const LEGAL_BASE = 'https://neonwallkicker.ru/apps/magical-stories/legal';
export const PROVIDERS = Object.freeze([
  {id:'robokassa', name:'Robokassa', available:true},
  {id:'lava', name:'Lava.top', available:false}
]);

export class ShopError extends Error {
  constructor(code, status = 0) { super(code); this.code = code; this.status = status; }
}

export function catalogTitle(raw) {
  return String(raw).replace(/\{m:([^|}]+)\|[^}]+\}/g, '$1')
    .replace(/\{[^}]*\}/g, '').replace(/\s+/g, ' ').trim();
}

export function validateOffer(value) {
  const quarterly = value?.billingPeriod === 'P3M';
  if (!value || value.currency !== 'RUB' || !Number.isSafeInteger(value.amount) || value.amount <= 0 ||
      !Number.isSafeInteger(value.bookAmount) || (!quarterly && value.bookAmount <= 0) ||
      typeof value.termsVersion !== 'string' || !value.termsVersion || typeof value.autoRenew !== 'boolean' ||
      !Array.isArray(value.bookStoryIds) || value.bookStoryIds.some(id => !Number.isSafeInteger(id) || id <= 0)) {
    throw new ShopError('offer_unavailable');
  }
  if (quarterly && (value.autoRenew || value.bookAmount !== 0 || value.bookStoryIds.length ||
      value.amount < 50000 || value.amount > 5300000 || value.pricingVersion !== 'first_purchase_v1')) {
    throw new ShopError('offer_unavailable');
  }
  if (value.autoRenew && (!Number.isSafeInteger(value.renewalAmount) || value.renewalAmount <= 0 ||
      typeof value.autoRenewConsentVersion !== 'string' || !value.autoRenewConsentVersion ||
      typeof value.autoRenewConsentText !== 'string' || !value.autoRenewConsentText.trim() ||
      typeof value.autoRenewConsentTextEn !== 'string' || !value.autoRenewConsentTextEn.trim() ||
      value.billingPeriod !== 'P1M')) throw new ShopError('offer_unavailable');
  return value;
}

export function billingDateTime(timestamp, timeZone = 'Europe/Moscow', locale = 'ru-RU') {
  if (!Number.isSafeInteger(timestamp) || timestamp <= 0) return '';
  try {
    return `${new Intl.DateTimeFormat(locale, {year:'numeric',month:'long',day:'numeric',hour:'2-digit',minute:'2-digit',
      hourCycle:'h23',timeZone,timeZoneName:'longOffset'}).format(timestamp)} (${timeZone})`;
  } catch { return ''; }
}

export function legalDocumentUrl(raw, fallback) {
  try {
    const url = new URL(raw);
    if (url.protocol === 'https:' && !url.username && !url.password && !url.port) return url.href;
  } catch { /* Older offers use the published app legal documents. */ }
  return `${LEGAL_BASE}/${fallback}`;
}

export function purchasableStories(catalog, offer, covers = {}) {
  if (!Array.isArray(catalog?.stories)) throw new ShopError('catalog_unavailable');
  const eligible = new Set(offer.bookStoryIds);
  const seen = new Set();
  return catalog.stories.filter(story => {
    if (!eligible.has(story.id) || seen.has(story.id) || story.free !== false || story.hidden === true ||
        typeof story.title !== 'string' || !story.title.trim()) return false;
    seen.add(story.id); return true;
  }).map(story => {
    const path = covers[String(story.id)];
    return {...story, title:catalogTitle(story.title), cover:typeof path === 'string' && /^assets\/covers\/[a-zA-Z0-9_./-]+\.webp$/.test(path) &&
      !path.includes('..') ? `${API_BASE}/v1/assets/${path}` : ''};
  });
}

export function purchaseRequest(product, story, offer, accepted, provider = 'robokassa') {
  validateOffer(offer);
  if (provider !== 'robokassa' || offer.paymentProvider !== provider || !offer.available) throw new ShopError('sales_unavailable');
  if (!accepted) throw new ShopError('consent_required');
  const pricing = offer.pricingVersion === 'first_purchase_v1' ? {pricingVersion:offer.pricingVersion} : {};
  if (product === 'book') {
    if (!story || !offer.bookStoryIds.includes(story.id)) throw new ShopError('story_not_for_sale');
    return {path:`/api/books/${story.id}/create`, body:{termsVersion:offer.termsVersion, amount:offer.bookAmount, termsAccepted:true, ...pricing}};
  }
  if (product !== 'premium') throw new ShopError('invalid_product');
  return {path:'/api/subscription/create', body:{termsVersion:offer.termsVersion, amount:offer.amount,
    ...pricing, ...(offer.billingPeriod === 'P3M' ? {billingPeriod:'P3M'} : {}),
    autoRenewConsent:offer.autoRenew && accepted, ...(offer.autoRenew ? {
      autoRenewConsentVersion:offer.autoRenewConsentVersion, renewalAmount:offer.renewalAmount
    } : {})}};
}

export function confirmationUrl(raw) {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return '';
    if (url.origin === API_BASE && /^\/api\/payments\/robokassa\/start\/[a-zA-Z0-9-]+$/.test(url.pathname)) return url.href;
    if (url.hostname === 'auth.robokassa.ru' && /^\/Merchant\//i.test(url.pathname)) return url.href;
  } catch { /* An absent or malformed URL must never become a payment link. */ }
  return '';
}

export function createApi({fetcher = globalThis.fetch, getSession, setSession, deviceId}) {
  let refresh;
  async function request(path, {method = 'GET', body, authenticated = false, retry = true, networkRetries = 1} = {}) {
    const session = getSession();
    if (authenticated && !session?.accessToken) throw new ShopError('login_required', 401);
    let response;
    try {
      response = await fetcher((globalThis.location?.origin === 'https://neonwallkicker.ru' ? '/services/stories' : API_BASE) + path, {
        method, mode:'cors', credentials:'omit', cache:'no-store', referrerPolicy:'no-referrer',
        headers:{...(body ? {'Content-Type':'application/json'} : {}), ...(authenticated ? {Authorization:`Bearer ${session.accessToken}`} : {})},
        ...(body ? {body:JSON.stringify(body)} : {}), signal:AbortSignal.timeout(25000)
      });
    } catch {
      if (method === 'GET' && networkRetries > 0) return request(path, {method, body, authenticated, retry, networkRetries:networkRetries - 1});
      throw new ShopError(method === 'POST' && path.includes('/create') ? 'payment_uncertain' : 'network_error');
    }
    const data = await response.json().catch(() => ({}));
    if (response.status === 401 && authenticated && retry && session.refreshToken) {
      if (getSession()?.accessToken !== session.accessToken) return request(path, {method, body, authenticated, retry:false});
      if (!refresh) {
        const latest = getSession();
        const requestId = latest.refreshRequestId || crypto.randomUUID();
        setSession({...latest, refreshRequestId:requestId});
        refresh = request('/api/auth/refresh', {method:'POST', body:{refreshToken:latest.refreshToken, requestId, deviceId, deviceName:'Магазин · браузер'}})
          .then(value => { setSession(value); return value; }).catch(error => {
            if (error.status === 401 || error.status === 400) setSession(null);
            throw error;
          }).finally(() => { refresh = null; });
      }
      await refresh;
      return request(path, {method, body, authenticated, retry:false});
    }
    if (!response.ok) throw new ShopError(data.error || data.message || data.reason || `http_${response.status}`, response.status);
    return data;
  }
  return request;
}
