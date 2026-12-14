import {API_BASE, ShopError, validateOffer, purchasableStories, purchaseRequest, confirmationUrl, createApi, billingDateTime, legalDocumentUrl} from './story-checkout-core.mjs?v=e2ee896e27b0';
import {installBookCoverTilt} from './story-book-tilt.mjs?v=46e546adac41';
import {installBookPortal} from './story-book-portal.mjs?v=4842b8052bd5';

const root = document.documentElement;
const sourcePanel = document.querySelector('#stories-panel') || document.querySelector('.commerce-stories');
const standalone = document.body.hasAttribute('data-story-checkout');
if (sourcePanel || standalone) install();

function install() {
  const storageKey = 'magic-stories-shop-session-v1';
  const pendingKey = 'magic-stories-shop-payment-v1';
  const deviceKey = 'magic-stories-shop-device-v1';
  const read = key => { try { return JSON.parse(sessionStorage.getItem(key)); } catch { return null; } };
  const write = (key, value) => { try { value === null ? sessionStorage.removeItem(key) : sessionStorage.setItem(key, JSON.stringify(value)); } catch { /* Memory-only checkout still works. */ } };
  let session = read(storageKey), pending = read(pendingKey);
  const deviceId = read(deviceKey) || crypto.randomUUID(); write(deviceKey, deviceId);
  const setSession = value => { session = value; write(storageKey, value); };
  const api = createApi({getSession:() => session, setSession, deviceId});
  let offer, stories = [], selected = null, product = 'premium', step = 'choose', busy = false;
  let email = '', sentAt = 0, error = '', notice = '', catalogError = false, catalogLoaded = false;
  let manageRequested = false;
  let account = null, owned = new Set(), returnFocus, pollTimer, resendTimer, pollCount = 0, generation = 0, closing = false, renderedStep;
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches || root.dataset.motion === 'reduced';
  const language = () => window.HanziLocale?.code || root.lang || 'en';
  const ru = () => language().startsWith('ru');
  const t = (r, e) => window.HanziLocale?.translate?.(ru() ? r : e) ?? window.HanziLocale?.t?.(e) ?? (ru() ? r : e);
  const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const price = amount => new Intl.NumberFormat(language(), {style:'currency', currency:'RUB', maximumFractionDigits:2}).format(amount / 100);
  const quarterly = value => value?.billingPeriod === 'P3M';
  const euro = value => value?.displayCurrency === 'EUR' && Number.isSafeInteger(value.displayAmount) && value.displayAmount > 0
    ? '≈ ' + new Intl.NumberFormat(language(), {style:'currency',currency:'EUR'}).format(value.displayAmount / 100) : '';
  const shownPrice = value => euro(value) || price(value.amount);
  const duration = value => quarterly(value) ? t('3 месяца','3 months') : t('месяц','month');
  const title = value => quarterly(value) ? t('Premium на 3 месяца','Three months of Premium') : t('Месяц Premium','One month of Premium');
  const charge = value => quarterly(value)
    ? t('Списание в рублях','Charged in RUB') + ' · ' + price(value.amount) + '. ' + t('Курс определяет ваш банк.','Your bank sets the exchange rate.') : '';
  const readOffer = (authenticated = false, storyId = 0) => api('/api/premium/offer?pricingVersion=first_purchase_v1&storyId=' + storyId, {authenticated}).then(validateOffer);
  function useOffer(value) {
    offer = value;
    if (sourcePanel && !session) { storefront = value; localizeSource(); }
    if (quarterly(offer)) {
      product = 'premium'; selected = null; stories = []; catalogLoaded = false;
    }
  }
  const dialog = document.createElement('dialog');
  dialog.className = 'magic-checkout'; dialog.dataset.noL10n = ''; dialog.setAttribute('aria-labelledby', 'magic-checkout-title');
  document.body.append(dialog);
  const coverTilt = installBookCoverTilt(dialog);
  const bookPortal = installBookPortal({host:dialog, translate:t, escape, price, resetTilt:() => coverTilt.reset(), onContinue:() => action('continue')});

  function clearTimers() { clearTimeout(pollTimer); clearInterval(resendTimer); }
  function close() {
    if (closing) return;
    bookPortal.close({immediate:true,restoreFocus:false});
    coverTilt.reset();
    closing = true; generation++; clearTimers();
    const finish = () => { dialog.close(); root.classList.remove('magic-checkout-open'); closing = false; returnFocus?.focus({preventScroll:true}); };
    if (reduced()) finish();
    else dialog.animate([{opacity:1, transform:'translateY(0) scale(1)'}, {opacity:0, transform:'translateY(24px) scale(.97)'}], {duration:190, easing:'ease-in'}).finished.then(finish, finish);
  }
  dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
  dialog.addEventListener('click', event => { if (event.target === dialog) { const rect = dialog.getBoundingClientRect(); if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) close(); } });

  const errors = {
    network_error:['Не удалось связаться с сервером. Проверьте интернет и попробуйте ещё раз.','Could not reach the server. Check your connection and try again.'],
    offer_unavailable:['Предложение пока недоступно. Попробуйте обновить.','The offer is unavailable. Please retry.'],
    catalog_unavailable:['Не удалось загрузить книги. Попробуйте ещё раз.','Could not load the books. Please retry.'],
    sales_unavailable:['Покупки временно недоступны. Попробуйте позже.','Purchases are temporarily unavailable. Please try later.'],
    offer_changed:['Цена или условия изменились. Проверьте обновлённое предложение и подтвердите его снова.','The price or terms changed. Review the new offer and confirm again.'],
    payment_pending:['У вас уже есть незавершённая оплата. Сначала проверьте её.','You already have a pending payment. Check it first.'],
    payment_uncertain:['Сервер мог создать счёт. Нажмите «Проверить оплату», прежде чем пробовать снова.','An invoice may have been created. Check payment before trying again.'],
    already_owned:['Эта книга уже ваша. Войдите с той же почтой в приложении.','You already own this book. Sign in to the app with the same email.'],
    premium_active:['Premium уже действует. Все сказки доступны в приложении.','Premium is already active. All stories are available in the app.'],
    already_active:['Premium уже действует. Новая покупка не нужна.','Premium is already active. No new purchase is needed.'],
    story_not_for_sale:['Эта сказка сейчас недоступна для отдельной покупки. Выберите другую.','This story cannot currently be purchased separately. Choose another.'],
    consent_required:['Подтвердите условия покупки.','Please accept the purchase terms.'],
    invalid_code:['Код неверный или истёк. Проверьте письмо или запросите новый.','The code is incorrect or expired. Check the email or request a new one.'],
    login_required:['Войдите по почте, чтобы продолжить.','Sign in with your email to continue.'],
    rate_limited:['Слишком много попыток. Подождите немного и попробуйте снова.','Too many attempts. Wait a little and try again.']
  };
  function errorText() { const code = error === 'try_later' ? 'rate_limited' : error; return errors[code] ? t(...errors[code]) : t('Не удалось выполнить действие. Попробуйте ещё раз.','Something went wrong. Please try again.'); }
  function primary(label, attrs = '') { return `<button class="magic-primary" aria-busy="${busy}" ${attrs} ${busy ? 'disabled' : ''}><span>${label}</span><span aria-hidden="true">${busy ? '◌' : '↗'}</span></button>`; }
  function providers() {
    return `<fieldset class="magic-providers"><legend>${t('Через что оплатить','Payment method')}</legend><label class="magic-provider"><input type="radio" name="magic-provider" value="robokassa" checked><span class="magic-provider-mark" aria-hidden="true">R</span><span><strong>Robokassa</strong><small>${quarterly(offer) ? t('Разовый платёж в рублях','One-time RUB payment') : t('Для России','For Russia')}</small></span><span class="magic-provider-check" aria-hidden="true">✓</span></label><label class="magic-provider magic-provider-soon"><input type="radio" name="magic-provider" value="lava" disabled><span class="magic-provider-mark" aria-hidden="true">L</span><span><strong>Lava.top</strong><small>${t('Для всех','For everyone')}</small></span><span class="magic-soon">${t('Скоро','Coming soon')}</span></label></fieldset>`;
  }
  function premiumArt() {
    return `<div class="magic-orbit" aria-hidden="true"><i class="magic-orbit-ring"></i><i class="magic-orbit-ring"></i><span class="magic-orbit-star">✦</span><span class="magic-orbit-star">✧</span><span class="magic-orbit-moon">☾</span><div class="magic-orbit-book"><span>✦</span><b>MAGIC<br>STORIES</b><small>PREMIUM</small></div></div>`;
  }
  function summary() {
    return `<div class="magic-summary">${product === 'book' && selected?.cover ? `<img src="${escape(selected.cover)}" alt="" width="56" height="72">` : '<span class="magic-summary-star" aria-hidden="true">✦</span>'}<div><strong>${escape(product === 'book' ? selected?.title : title(offer))}</strong><small>${product === 'book' ? t('Ваша навсегда · один платёж','Yours forever · one payment') : quarterly(offer) ? t('Без автопродления','No automatic renewal') : offer?.autoRenew ? t('Ежемесячная подписка','Monthly subscription') : t('Календарный месяц · без автопродления','One calendar month · no automatic renewal')}</small></div><b>${offer ? product === 'book' ? price(offer.bookAmount) : shownPrice(offer) : '…'}</b></div>`;
  }
  function render({animate = false, focus = false} = {}) {
    coverTilt.reset();
    clearInterval(resendTimer);
    const stage = ({email:1, code:1, review:2, pending:2, success:2, owned:2, manage:2, cancelRenewal:2})[step] || 0;
    dialog.innerHTML = `<div class="magic-shell" data-step="${step}" lang="${language()}"><header class="magic-header"><a class="magic-shop-brand" href="/plus/?app=stories"><img src="/assets/apps/stories-icon.webp" alt="" width="34" height="34"><span>${t('Волшебные истории','Magical Stories')}<small>${t('Маленький магазин чудес','A little shop of wonders')}</small></span></a><button class="magic-close" data-action="close" aria-label="${t('Закрыть','Close')}">×</button></header><div class="magic-progress" aria-label="${t('Этапы покупки','Purchase steps')}">${[t('Выбираем чудо','Choose your magic'),t('Ваша почта','Your email'),t('Забираем с собой','Make it yours')].map((label, i) => `<span ${i === stage ? 'aria-current="step"' : ''}><b>${String(i+1).padStart(2,'0')}</b>${label}</span>`).join('')}</div><div class="magic-content">${content()}</div><p class="magic-error" role="alert" ${error ? '' : 'hidden'}>${error ? escape(errorText()) : ''}</p><footer class="magic-footer"><span aria-hidden="true">✧</span>${t('Покупка привязана к вашей почте и появится в приложении.','Your purchase is linked to your email and will appear in the app.')}<a href="mailto:raccoon.app.labs@gmail.com">${t('Помощь','Help')}</a></footer></div>`;
    coverTilt.refresh();
    if (renderedStep !== step) dialog.scrollTop = 0;
    renderedStep = step;
    const abandon = dialog.querySelector('[data-action="abandon"]'); if (abandon) abandon.hidden = !pending?.paymentId;
    dialog.querySelectorAll('[data-action]').forEach(button => button.addEventListener('click', () => action(button.dataset.action)));
    dialog.querySelectorAll('[data-product]').forEach(button => button.addEventListener('click', () => {
      if (busy || product === button.dataset.product) return;
      product = button.dataset.product; error = ''; render({animate:true});
      if (product === 'book') loadCatalog();
    }));
    dialog.querySelectorAll('[data-story-id]').forEach(button => button.addEventListener('click', () => {
      if (busy) return;
      selected = stories.find(story => story.id === Number(button.dataset.storyId));
      dialog.querySelectorAll('[data-story-id]').forEach(node => { const pressed = String(node === button); if (node.getAttribute('aria-pressed') !== pressed) node.setAttribute('aria-pressed', pressed); });
      const selection = dialog.querySelector('.magic-selection'); if (selection && selection.textContent !== selected.title) selection.textContent = selected.title;
      const next = dialog.querySelector('[data-action="open-book"]'); const unavailable = !offer?.available || offer.paymentProvider !== 'robokassa'; if (next.disabled !== unavailable) next.disabled = unavailable;
      bookPortal.open({story:selected, amount:offer.bookAmount, available:offer.available && offer.paymentProvider === 'robokassa' && !catalogError, source:button});
    }));
    dialog.querySelector('[data-book-search]')?.addEventListener('input', event => {
      coverTilt.reset();
      const query = event.target.value.trim().toLocaleLowerCase(); let count = 0;
      dialog.querySelectorAll('[data-story-id]').forEach(node => { const hidden = !node.dataset.search.includes(query); if (node.hidden !== hidden) node.hidden = hidden; if (!hidden) count++; });
      const empty = dialog.querySelector('[data-search-empty]'); if (empty.hidden !== (count !== 0)) empty.hidden = count !== 0;
    });
    dialog.querySelector('[data-email-form]')?.addEventListener('submit', event => { event.preventDefault(); email = new FormData(event.target).get('email').trim(); sendCode(); });
    dialog.querySelector('[data-code-form]')?.addEventListener('submit', event => { event.preventDefault(); confirmCode(new FormData(event.target).get('code')); });
    dialog.querySelector('[data-review-form]')?.addEventListener('submit', event => { event.preventDefault(); buy(new FormData(event.target).get('consent') === 'on'); });
    dialog.querySelector('[data-open-payment]')?.addEventListener('click', () => { pollCount = 0; schedulePoll(); });
    if (step === 'code') { updateResend(); resendTimer = setInterval(updateResend, 1000); }
    if (animate && !reduced()) dialog.querySelector('.magic-content').animate([{opacity:.15, transform:'perspective(900px) rotateY(-6deg) translateY(12px)'},{opacity:1,transform:'perspective(900px) rotateY(0) translateY(0)'}], {duration:420,easing:'cubic-bezier(.16,1,.3,1)'});
    if (focus) (dialog.querySelector('input:not([type=radio]):not([type=checkbox])') || dialog.querySelector('h1'))?.focus({preventScroll:true});
  }
  function offerLink() {
    return legalDocumentUrl(offer?.termsUrl, ru() ? 'premium-terms-ru.html' : 'premium-terms.html');
  }
  function legalLinks() {
    const documents = [
      [offer?.privacyUrl, ru() ? 'privacy-ru.html' : 'privacy.html', t('Политика конфиденциальности','Privacy policy')],
      [offer?.userAgreementUrl, ru() ? 'user-agreement-ru.html' : 'user-agreement.html', t('Пользовательское соглашение','User agreement')],
      [offer?.personalDataConsentUrl, ru() ? 'personal-data-consent-ru.html' : 'personal-data-consent.html', t('Согласие на обработку персональных данных','Personal data processing consent')]
    ];
    return `<p class="magic-caption magic-legal-links">${documents.map(([url,fallback,label]) => `<a href="${escape(legalDocumentUrl(url,fallback))}" target="_blank" rel="noopener noreferrer">${label}</a>`).join('')}</p>`;
  }
  function reviewContent() {
    const recurring = product === 'premium' && offer.autoRenew;
    const discount = (product === 'premium' ? offer.premiumDiscountPercent : offer.bookDiscountPercent) === 20
      ? '<p class="magic-notice">' + t('Скидка 20% на первую покупку учтена','20% first purchase discount applied') + '</p>' : '';
    const disclosure = recurring ? `<section class="magic-renewal-disclosure" aria-label="${t('Условия автосписаний','Automatic payment terms')}"><strong>${t('Первый платёж','First payment')} — ${price(offer.amount)}</strong><strong>${t('Далее','Then')} — ${price(offer.renewalAmount)} ${t('каждый календарный месяц','each calendar month')}</strong><p id="magic-recurring-terms">${escape(ru() ? offer.autoRenewConsentText : offer.autoRenewConsentTextEn)}</p></section>` : '';
    const consentText = recurring ? t('Я согласен на автоматические списания согласно условиям оферты','I agree to automatic charges under the offer terms') : t('Я принимаю условия разовой покупки','I accept the one-time purchase terms');
    return `<p class="magic-eyebrow">${t('ПОЧТИ В ВАШЕЙ БИБЛИОТЕКЕ','ALMOST IN YOUR LIBRARY')}</p><h1 id="magic-checkout-title" tabindex="-1">${t('Остался один шаг','Just one more step')}</h1>${summary()}${discount}${quarterly(offer) ? '<p class="magic-caption">' + charge(offer) + '</p>' : ''}<div class="magic-account"><span>✉ ${escape(session.email)}</span><button class="magic-text-button" data-action="logout">${t('Сменить','Change')}</button></div>${providers()}<form data-review-form class="magic-form">${disclosure}<label class="magic-consent"><input type="checkbox" name="consent" required ${recurring ? 'aria-describedby="magic-recurring-terms"' : ''}><span>${consentText}</span></label><p class="magic-caption"><a href="${escape(offerLink())}" target="_blank" rel="noopener noreferrer">${t('Оферта и условия оплаты','Offer and payment terms')}</a></p>${legalLinks()}${primary(`${t('Оплатить','Pay')} ${price(product === 'book' ? offer.bookAmount : offer.amount)}`)}<p class="magic-caption">${t('Оплата откроется на защищённой странице Robokassa. Данные карты здесь не вводятся.','Payment opens on Robokassa’s secure page. No card details are entered here.')}</p></form><button class="magic-text-button" data-action="choose">← ${t('Изменить выбор','Change selection')}</button>`;
  }
  function managementContent(confirmCancel) {
    const date = value => billingDateTime(value, account?.billingTimeZone || 'Europe/Moscow', language()) || t('Уточняется на сервере','Pending server confirmation');
    const end = date(account?.currentPeriodEnd);
    const renewal = account?.autoRenew === true;
    const title = confirmCancel ? t('Отключить автопродление?','Turn off automatic renewal?') : t('Управление подпиской','Manage subscription');
    const paid = account?.currentPeriodEnd > 0 ? `<p class="magic-lead">${account.premium ? t('Оплаченный доступ сохраняется до','Paid access remains available until') : t('Оплаченный период завершился','The paid period ended')} <strong>${escape(end)}</strong></p>` : `<p class="magic-lead">${t('Активной подписки пока нет.','There is no active subscription.')}</p>`;
    const next = renewal ? `<p class="magic-notice">${t('Следующее списание','Next payment')} — <strong>${price(account.renewalAmount || account.amount)}</strong><br>${escape(date(account.nextPaymentAt || account.currentPeriodEnd))}<br>${t('Период — один календарный месяц.','Period: one calendar month.')}</p>` : `<p class="magic-notice">${t('Автопродление отключено. Новые продления не начнутся.','Automatic renewal is off. No new renewals will be started.')}</p>`;
    return `<h1 id="magic-checkout-title" tabindex="-1">${title}</h1><p class="magic-caption">${escape(session?.email)}</p>${paid}${confirmCancel ? `<p class="magic-lead">${t('После отключения новые продления не начнутся. Если платёж уже передан в банк, дождитесь его результата. Ваш прогресс и озвучки сохранятся.','Turning renewal off prevents new renewals. If a payment has already been sent to the bank, wait for its result. Your progress and recordings will be kept.')}</p>${primary(t('Отключить автопродление','Turn off automatic renewal'),'data-action="confirm-cancel-renewal"')}<button class="magic-text-button" data-action="keep-renewal">${t('Оставить автопродление','Keep automatic renewal')}</button>` : `${next}${notice ? `<p class="magic-notice" role="status">${escape(t(notice,notice))}</p>` : ''}${renewal ? primary(t('Отключить автопродление','Turn off automatic renewal'),'data-action="cancel-renewal"') : ''}<button class="magic-text-button" data-action="manage">${t('Обновить статус','Refresh status')}</button><button class="magic-text-button" data-action="choose">${t('Вернуться в магазин','Back to the shop')}</button>`}`;
  }
  function content() {
    if (step === 'loading') return `<div class="magic-loading" role="status">${premiumArt()}<h1 id="magic-checkout-title" tabindex="-1">${t('Собираем немного волшебства…','Gathering a little magic…')}</h1></div>`;
    if (step === 'unavailable') return `<h1 id="magic-checkout-title" tabindex="-1">${t('Чуду нужна минутка','Magic needs a moment')}</h1><p class="magic-lead">${t('Не удалось получить актуальные условия с сервера.','We could not get the latest offer from the server.')}</p>${primary(t('Попробовать снова','Try again'),'data-action="reload"')}<button class="magic-text-button" data-action="manage">${t('Управлять подпиской','Manage subscription')}</button>`;
    if (step === 'choose' && quarterly(offer)) {
      const unavailable = !offer.available || offer.paymentProvider !== 'robokassa';
      return `<p class="magic-eyebrow">${t('ВСЯ БИБЛИОТЕКА','THE WHOLE LIBRARY')}</p>
        <h1 id="magic-checkout-title" tabindex="-1">${title(offer)}</h1>
        <div class="magic-premium-grid">${premiumArt()}<div>
          <p class="magic-lead">${t('Читайте, слушайте и записывайте сказки голосами вашей семьи.','Read, listen and record stories in your family’s voices.')}</p>
          <p class="magic-big-price">${shownPrice(offer)}<small> / ${duration(offer)}</small></p>
          <p class="magic-caption">${charge(offer)} ${t('Без автопродления.','No automatic renewal.')}</p>
        </div></div>
        ${unavailable ? '<p class="magic-notice">' + t('Оплата временно недоступна.','Payments are temporarily unavailable.') + '</p>' :
          primary(t('Продолжить','Continue'),'data-action="continue"')}
        <button class="magic-text-button" data-action="manage">${t('Мой доступ','My access')}</button>`;
    }
    if (step === 'choose') return `<p class="magic-eyebrow">${t('ИСТОРИИ, КОТОРЫЕ ОСТАЮТСЯ','STORIES THAT STAY WITH YOU')}</p><h1 id="magic-checkout-title" tabindex="-1">${t('Какое чудо выберем?','Which magic will you choose?')}</h1><div class="magic-product-tabs" aria-label="${t('Что купить','Choose a product')}"><button data-product="premium" aria-pressed="${product === 'premium'}">✦ ${t('Подписка Premium','Premium subscription')}</button><button data-product="book" aria-pressed="${product === 'book'}">♡ ${t('Книга навсегда','A book to keep')}</button></div>${product === 'premium' ? `<div class="magic-premium-grid">${premiumArt()}<div><span class="magic-eyebrow">${t('ВСЯ БИБЛИОТЕКА · ОДИН МЕСЯЦ','THE WHOLE LIBRARY · ONE MONTH')}</span><h2>${t('Больше сказок.<br>Ближе друг к другу.','More stories.<br>Closer together.')}</h2><p class="magic-lead">${t('Читайте, слушайте и записывайте сказки голосами вашей семьи.','Read, listen and record stories in your family’s voices.')}</p><ul class="magic-benefits"><li>${t('Вся библиотека сказок','The entire story library')}</li><li>${t('Без рекламы','No ads')}</li><li>${t('Ваши семейные озвучки','Your family’s narrations')}</li></ul><p class="magic-big-price">${price(offer.amount)}<small> / ${t('месяц','month')}</small></p><p class="magic-caption">${offer.autoRenew ? t('Ежемесячное продление. Можно отключить в приложении.','Renews monthly. Cancel in the app.') : t('Один платёж. Без автоматического продления.','One payment. No automatic renewal.')}</p></div></div>` : booksContent()}${product === 'premium' ? providers() : ''}${!offer.available || offer.paymentProvider !== 'robokassa' ? `<p class="magic-notice">${t('Покупки сейчас недоступны. Загляните чуть позже.','Purchases are unavailable right now. Please come back later.')}</p>` : ''}<div class="magic-bottom"><span class="magic-selection">${product === 'book' ? escape(selected?.title || t('Выберите свою сказку','Choose your story')) : t('Пусть сегодня будет сказка','Make today a story day')}</span>${primary(t('Продолжить','Continue'),`data-action="${product === 'book' ? 'open-book' : 'continue'}" ${!offer.available || offer.paymentProvider !== 'robokassa' || (product === 'book' && (!selected || catalogError)) ? 'disabled' : ''}`)}</div><button class="magic-text-button" data-action="manage">${t('Управлять подпиской','Manage subscription')}</button>`;
    if (step === 'email') return `${manageRequested ? `<p class="magic-eyebrow">${t('УПРАВЛЕНИЕ ПОДПИСКОЙ','MANAGE SUBSCRIPTION')}</p>` : summary()}<p class="magic-eyebrow">${t('ВАШ БИЛЕТ В СКАЗКУ','YOUR TICKET TO A STORY')}</p><h1 id="magic-checkout-title" tabindex="-1">${t('Куда отправим чудо?','Where shall we send the magic?')}</h1><p class="magic-lead">${t('Укажите ту же почту, что используете в приложении. Пришлём код для входа — пароль не нужен.','Use the same email as in the app. We’ll send you a sign-in code — no password needed.')}</p><form data-email-form class="magic-form"><label for="magic-email">${t('Почта','Email')}</label><input id="magic-email" name="email" type="email" autocomplete="email" maxlength="254" placeholder="you@example.com" value="${escape(email)}" required ${busy ? 'disabled' : ''}><p class="magic-caption">${t('На эту почту будут привязаны покупка и чек.','Your purchase and receipt will be linked to this email.')}</p>${primary(t('Получить код','Get a code'))}</form><button class="magic-text-button" data-action="choose">← ${t('Вернуться к выбору','Back to choosing')}</button>`;
    if (step === 'code') return `<div class="magic-envelope" aria-hidden="true">✉<span>✦</span></div><h1 id="magic-checkout-title" tabindex="-1">${t('Вам волшебное письмо','A little magic in your inbox')}</h1><p class="magic-lead">${t('Введите 6 цифр из письма на','Enter the 6-digit code sent to')} <strong>${escape(email)}</strong></p><form data-code-form class="magic-form"><label for="magic-code">${t('Код из письма','Email code')}</label><input id="magic-code" class="magic-code" name="code" type="text" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" minlength="6" maxlength="6" placeholder="······" required ${busy ? 'disabled' : ''}>${primary(t('Войти и продолжить','Sign in and continue'))}</form><div class="magic-inline-actions"><button class="magic-text-button" data-action="resend" disabled></button><button class="magic-text-button" data-action="email">${t('Другая почта','Use another email')}</button></div>`;
    if (step === 'review') return reviewContent();
    if (step === 'manage' || step === 'cancelRenewal') return managementContent(step === 'cancelRenewal');
    if (step === 'pending') {
      if (pending?.status === 'REVIEW') return `<div class="magic-payment-orb" aria-hidden="true">✧</div><h1 id="magic-checkout-title" tabindex="-1">${t('Уточняем статус оплаты','Reviewing your payment')}</h1><p class="magic-lead">${t('Сервер уточняет результат этого платежа. Не оплачивайте повторно. Если ожидание затянулось, напишите в поддержку.','The server is reviewing this payment. Please do not pay again. Contact support if it takes too long.')}</p><button class="magic-text-button" data-action="check">${t('Проверить оплату','Check payment')}</button>`;
      const url = confirmationUrl(pending?.confirmationUrl);
      return `<div class="magic-payment-orb" aria-hidden="true">✦</div><p class="magic-eyebrow">${t('ВАШЕ ЧУДО ЖДЁТ','YOUR MAGIC IS WAITING')}</p><h1 id="magic-checkout-title" tabindex="-1">${t('Продолжим в Robokassa','Continue with Robokassa')}</h1><p class="magic-lead">${t('Завершите оплату в новой вкладке. Эта страница проверит результат на сервере.','Complete payment in a new tab. This page will check the result with the server.')}</p><p class="magic-caption">${escape(session?.email)}</p>${pending?.type === 'BOOK' ? `<p class="magic-caption">${escape(stories.find(s => s.id === pending.storyId)?.title || t('Покупка книги','Book purchase'))}</p>` : ''}${url ? `<a class="magic-primary" href="${escape(url)}" target="_blank" rel="noopener noreferrer" data-open-payment><span>${t('Перейти к оплате','Open payment')}</span><span aria-hidden="true">↗</span></a>` : ''}<div class="magic-payment-status" role="status"><span class="magic-status-dot"></span>${t('Ожидаем подтверждение оплаты','Waiting for payment confirmation')}</div>${notice ? `<p class="magic-notice">${escape(t(notice,notice))}</p>` : ''}<div class="magic-inline-actions"><button class="magic-text-button" data-action="check" ${busy ? 'disabled' : ''}>${t('Проверить оплату','Check payment')}</button><button class="magic-text-button" data-action="abandon" ${busy ? 'disabled' : ''}>${t('Отменить этот счёт','Cancel this invoice')}</button></div>`;
    }
    if (step === 'success' || step === 'owned') return `<div class="magic-success-seal" aria-hidden="true"><span>✦</span>✓<span>✧</span></div><p class="magic-eyebrow">${t('ЧУДО УЖЕ ВАШЕ','THE MAGIC IS YOURS')}</p><h1 id="magic-checkout-title" tabindex="-1">${t(step === 'success' ? 'Сказка начинается!' : 'У вас уже есть доступ',step === 'success' ? 'Your story starts here!' : 'You already have access')}</h1><p class="magic-lead">${t('Откройте «Волшебные истории» и войдите с почтой','Open Magical Stories and sign in with')} <strong>${escape(session?.email)}</strong>. ${t('Покупка появится в вашей библиотеке.','Your purchase will appear in your library.')}</p><a class="magic-primary" href="com.volshebnye.istorii.payment://payment/result"><span>${t('Открыть приложение','Open the app')}</span><span aria-hidden="true">↗</span></a><button class="magic-text-button" data-action="manage">${t('Управлять подпиской','Manage subscription')}</button><button class="magic-text-button" data-action="choose">${t('Вернуться в магазин','Back to the shop')}</button>`;
    return '';
  }
  function booksContent() {
    if (!catalogLoaded && !catalogError) return `<div class="magic-shelf-loading" role="status"><i></i><i></i><i></i><span>${t('Книги спешат на полку…','The books are finding their shelves…')}</span></div>`;
    if (catalogError) return `<div class="magic-notice"><p>${t('Не удалось загрузить книги с сервера.','Could not load the books from the server.')}</p><button class="magic-text-button" data-action="catalog">${t('Попробовать ещё раз','Try again')}</button></div>`;
    return `<div class="magic-shelf-heading"><p class="magic-lead">${t('Одна история. Сколько угодно тёплых вечеров.','One story. So many cozy evenings.')} <strong>${price(offer.bookAmount)}</strong></p><label class="magic-search"><span aria-hidden="true">⌕</span><input type="search" data-book-search placeholder="${t('Найти свою сказку','Find your story')}" aria-label="${t('Поиск книг','Search books')}"></label></div><div class="magic-books">${stories.map(story => `<button class="magic-book" data-story-id="${story.id}" data-search="${escape((story.title+' '+(story.category || '')).toLocaleLowerCase())}" aria-pressed="${selected?.id === story.id}" ${owned.has(story.id) ? 'disabled' : ''}><span class="magic-book-art"><span class="magic-book-glare" aria-hidden="true"><span class="magic-book-light"></span></span>${story.cover ? `<img src="${escape(story.cover)}" alt="" width="200" height="260" loading="lazy" decoding="async">` : `<span class="magic-book-fallback" aria-hidden="true">${escape(story.emoji || '✦')}</span>`}<i aria-hidden="true">✓</i><small>${escape(story.age || '')}</small></span><strong>${escape(story.title)}</strong><span>${owned.has(story.id) ? t('Уже ваша','Already yours') : escape(story.category || t('Сказка навсегда','A story to keep'))}</span></button>`).join('')}</div><p class="magic-empty" data-search-empty ${stories.length ? 'hidden' : ''}>${t('Книг не найдено. Попробуйте другой запрос или загляните позже.','No books found. Try another search or come back later.')}</p>`;
  }
  function updateResend() {
    const button = dialog.querySelector('[data-action="resend"]'); if (!button) return;
    const seconds = Math.max(0, Math.ceil((sentAt + 60000 - Date.now())/1000));
    button.disabled = busy || seconds > 0;
    button.textContent = seconds ? `${t('Новый код через','New code in')} ${seconds} ${t('с','s')}` : t('Отправить код ещё раз','Resend code');
  }
  async function run(work) {
    if (busy) return; busy = true; error = ''; render(); const currentGeneration = generation;
    try { await work(); } catch (caught) {
      if (currentGeneration !== generation) return;
      error = caught.code || 'network_error';
      if (caught.status === 401) { setSession(null); step = 'email'; }
      if (error === 'offer_changed') { try { useOffer(await readOffer(Boolean(session), selected?.id || 0)); step = 'choose'; } catch { step = 'unavailable'; } }
      if (error === 'payment_pending' || error === 'payment_uncertain') {
        step = 'pending';
        try { if (await restorePending()) return; } catch { /* Keep the uncertainty visible; do not create another invoice automatically. */ }
      }
      if (['already_owned','premium_active','already_active'].includes(error)) { step = 'owned'; error = ''; }
    } finally { busy = false; if (currentGeneration === generation && dialog.open) render({animate:true, focus:true}); }
  }
  async function loadCatalog() {
    if (catalogLoaded || !offer || quarterly(offer)) return;
    const currentGeneration = generation; catalogError = false;
    try {
      const [catalog, covers] = await Promise.all([api('/v1/catalog/ru'), api('/v1/catalog/covers').catch(() => ({covers:{}}))]);
      if (currentGeneration !== generation || quarterly(offer)) return;
      stories = purchasableStories(catalog, offer, covers.covers); catalogLoaded = true;
    } catch { if (currentGeneration !== generation) return; catalogError = true; }
    if (step === 'choose' && dialog.open) render();
  }
  async function open(nextProduct = 'premium') {
    if (dialog.open) return;
    generation++; manageRequested = false; offer = undefined; returnFocus = document.activeElement; product = nextProduct; step = 'loading'; error = ''; notice = '';
    dialog.showModal(); root.classList.add('magic-checkout-open'); render();
    if (!reduced()) dialog.animate([{opacity:0,transform:'translateY(38px) scale(.94)'},{opacity:1,transform:'translateY(0) scale(1)'}], {duration:420,easing:'cubic-bezier(.16,1,.3,1)'});
    const currentGeneration = generation;
    try {
      const fresh = await readOffer();
      if (currentGeneration !== generation) return;
      useOffer(fresh);
      step = 'choose'; render({focus:true});
      if (product === 'book') loadCatalog();
      if (standalone && new URLSearchParams(location.search).get('manage') === '1') { action('manage'); return; }
      if (session && pending) await run(async () => { await restorePending(); });
    } catch { if (currentGeneration === generation) { step = 'unavailable'; error = 'offer_unavailable'; render(); } }
  }
  async function sendCode() {
    await run(async () => { const currentGeneration = generation; await api('/api/auth/request-code',{method:'POST',body:{email}}); if (currentGeneration !== generation) return; sentAt = Date.now(); step = 'code'; });
  }
  async function confirmCode(code) {
    await run(async () => {
      const result = await api('/api/auth/confirm-code',{method:'POST',body:{email,code,deviceId,deviceName:'Магазин · браузер'}});
      setSession(result); await reviewAccount();
    });
  }
  async function restorePending() {
    try {
      if (pending?.paymentId) {
        try {
          const saved = await api(`/api/payments/${encodeURIComponent(pending.paymentId)}`,{authenticated:true});
          if (saved.status === 'succeeded') { pending = null; write(pendingKey,null); step = 'success'; return true; }
          if (!['canceled','REFUNDED'].includes(saved.status)) {
            pending = {...pending,...saved,confirmationUrl:saved.confirmationUrl || ''}; write(pendingKey,pending); step = 'pending';
            if (saved.status !== 'REVIEW') schedulePoll();
            return true;
          }
        } catch (caught) { if (caught.code !== 'payment_not_found' && caught.status !== 404) throw caught; }
        pending = null; write(pendingKey,null);
      }
      const value = await api('/api/payments/pending',{authenticated:true});
      if (['succeeded','canceled','REFUNDED'].includes(value.status)) {
        if (value.status === 'succeeded') { pending = null; write(pendingKey,null); step = 'success'; return true; }
        pending = null; write(pendingKey,null); return false;
      }
      pending = value; write(pendingKey,value); step = 'pending'; if (value.status !== 'REVIEW') schedulePoll(); return true;
    } catch (caught) { if (caught.code === 'payment_not_found' || caught.status === 404) { pending = null; write(pendingKey,null); return false; } throw caught; }
  }
  async function reviewAccount() {
    const currentGeneration = generation;
    if (manageRequested) {
      const status = await api('/api/subscription',{authenticated:true});
      if (currentGeneration !== generation) return;
      account = status; step = 'manage'; return;
    }
    const [status, books, fresh] = await Promise.all([api('/api/subscription',{authenticated:true}),
      api('/api/books',{authenticated:true}), readOffer(true, product === 'book' ? selected?.id || 0 : 0)]);
    if (currentGeneration !== generation) return;
    const changed = quarterly(offer) !== quarterly(fresh);
    useOffer(fresh);
    account = status; owned = new Set(books.storyIds || []);
    if (changed) { step = 'choose'; error = 'offer_changed'; return; }
    if (await restorePending()) return;
    step = account.premium || (product === 'book' && owned.has(selected?.id)) ? 'owned' : 'review';
  }
  async function buy(accepted) {
    await run(async () => {
      const request = purchaseRequest(product, selected, offer, accepted);
      const value = await api(request.path,{method:'POST',body:request.body,authenticated:true});
      pending = {...value,type:product === 'book' ? 'BOOK' : 'INITIAL',storyId:selected?.id || 0}; write(pendingKey,pending);
      if (value.status === 'succeeded') { step = 'success'; pending = null; write(pendingKey,null); }
      else { step = 'pending'; schedulePoll(); }
    });
  }
  function schedulePoll() {
    clearTimeout(pollTimer);
    if (!dialog.open || step !== 'pending' || document.hidden || pollCount >= 60) return;
    pollTimer = setTimeout(() => { pollCount++; checkPayment(false); }, 5000);
  }
  async function checkPayment(manual = true) {
    if (busy) { schedulePoll(); return; }
    const check = async () => {
      const currentGeneration = generation;
      if (!pending?.paymentId) { if (!await restorePending()) { step = 'review'; notice = ''; } return; }
      const value = await api(`/api/payments/${encodeURIComponent(pending.paymentId)}`,{authenticated:true});
      if (currentGeneration !== generation) return;
      pending = {...pending,...value}; write(pendingKey,pending);
      if (value.status === 'succeeded') { step = 'success'; pending = null; write(pendingKey,null); clearTimeout(pollTimer); render({animate:true,focus:true}); }
      else if (['canceled','REFUNDED'].includes(value.status)) { pending = null; write(pendingKey,null); step = product === 'book' && !selected ? 'choose' : 'review'; error = ''; notice = ''; render(); }
      else if (value.status === 'REVIEW') { clearTimeout(pollTimer); notice = t('Сервер уточняет статус. Не оплачивайте повторно. Если ожидание затянулось, напишите в поддержку.','The server is reviewing this payment. Please do not pay again. Contact support if it takes too long.'); render(); }
      else { if (manual) notice = t('Подтверждение ещё не пришло. Если вы уже оплатили, подождите немного.','Confirmation has not arrived yet. If you paid, please wait a little.'); schedulePoll(); }
    };
    if (manual) await run(check);
    else { try { await check(); } catch { /* Background checks never overwrite a visible form or create a new payment. */ schedulePoll(); } }
  }
  function action(name) {
    if (name === 'close') return close();
    if (busy) return;
    if (name === 'open-book') {
      const button = dialog.querySelector(`[data-story-id="${selected?.id}"]`);
      if (selected && button && offer) bookPortal.open({story:selected, amount:offer.bookAmount, available:offer.available && offer.paymentProvider === 'robokassa' && !catalogError, source:button});
      return;
    }
    if (name === 'reload') { dialog.close(); root.classList.remove('magic-checkout-open'); return open(product); }
    if (name === 'catalog') { catalogError = false; render(); return loadCatalog(); }
    if (name === 'choose' && !offer) { dialog.close(); root.classList.remove('magic-checkout-open'); return open(product); }
    if (name === 'manage') {
      manageRequested = true; notice = '';
      if (session) return run(reviewAccount);
      step = 'email'; error = ''; render({animate:true,focus:true}); return;
    }
    if (name === 'cancel-renewal' && account?.autoRenew) { step = 'cancelRenewal'; render({animate:true,focus:true}); return; }
    if (name === 'keep-renewal') { step = 'manage'; render({animate:true,focus:true}); return; }
    if (name === 'confirm-cancel-renewal' && account?.autoRenew) return run(async () => {
      const currentGeneration = generation;
      const status = await api('/api/subscription/cancel',{method:'POST',body:{},authenticated:true});
      if (currentGeneration !== generation) return;
      account = status; step = 'manage';
      notice = status.pendingPayment ? t('Платёж уже передан в банк. Проверяем его результат; последующие списания отключены.','A payment was already sent to the bank. Its result is being checked; further payments are disabled.') : t('Автопродление отключено. Оплаченный доступ сохранён.','Automatic renewal is off. Your paid access has been kept.');
    });
    if (name === 'continue') { manageRequested = false; if (product === 'book' && !selected) return; return run(async () => { if (session) await reviewAccount(); else step = 'email'; }); }
    if (name === 'resend') return sendCode();
    if (name === 'check') return checkPayment();
    if (name === 'abandon' && pending?.paymentId) return run(async () => {
      const value = await api(`/api/payments/${encodeURIComponent(pending.paymentId)}/abandon`,{method:'POST',authenticated:true});
      if (value.status === 'succeeded') step = 'success'; else step = 'choose';
      pending = null; write(pendingKey,null); clearTimeout(pollTimer);
    });
    if (name === 'logout') return run(async () => {
      await api('/api/auth/logout',{method:'POST',body:{refreshToken:session.refreshToken},authenticated:true});
      setSession(null); owned = new Set(); account = null; email = ''; step = 'email'; useOffer(await readOffer());
    });
    if (name === 'choose' || name === 'email') { if (name === 'choose') manageRequested = false; step = name; error = ''; notice = ''; render({animate:true,focus:true}); if (name === 'choose' && product === 'book') loadCatalog(); }
  }
  let storefront;
  function localizeSource() {
    const abroad = quarterly(storefront);
    const set = (selector, text) => {
      const node = sourcePanel?.querySelector(selector);
      if (node) { node.dataset.noL10n = ''; node.textContent = text; }
    };
    if (sourcePanel) {
      const cards = sourcePanel.querySelectorAll('.offers-section .offer-card');
      const books = storefront?.bookStoryIds?.length > 0;
      if (cards[1]) cards[1].style.display = books ? '' : 'none';
      const grid = sourcePanel.querySelector('.offers-section .offer-grid');
      if (grid) grid.style.gridTemplateColumns = books ? '' : 'minmax(0, 1fr)';
      set('.offers-heading h2', abroad ? title(storefront) : t('Сказки для всей семьи','Stories for the whole family'));
      set('.story-hero-copy .commerce-lead', t('Читайте и слушайте сказки в приложении всей семьёй.','Read and listen to stories together in the app.'));
      set('.offer-card:first-child h3', storefront ? title(storefront) : 'Premium');
      set('.offer-card:first-child .offer-price strong', storefront ? shownPrice(storefront) : '…');
      set('.offer-card:first-child .offer-price span', storefront ? charge(storefront) || duration(storefront) : '');
      set('.offer-card:nth-child(2) .offer-price strong', books ? price(storefront.bookAmount) : '');
      set('.offer-card:nth-child(2) .offer-price span', t('Навсегда','Forever'));
      set('.commerce-detail:first-child h3', t('Срок доступа','Access period'));
      set('.commerce-detail:first-child p', abroad ? t('Три календарных месяца без автопродления.','Three calendar months without automatic renewal.')
        : t('Срок и условия продления вы увидите до оплаты.','You will see the duration and renewal terms before payment.'));
    }
    sourcePanel?.querySelectorAll('[data-story-purchase]').forEach(link => {
      link.dataset.noL10n = ''; link.querySelector('span').textContent = link.dataset.storyPurchase === 'premium' ? t('Купить Premium','Buy Premium') : t('Выбрать книгу','Choose a book');
    });
    sourcePanel?.querySelectorAll('[data-story-copy]').forEach(node => {
      node.dataset.noL10n = '';
      const copies = {
        note:t('Актуальные цены и доступные книги загружаются с сервера перед покупкой.','Current prices and available books load from the server before purchase.'),
        book:t('Выберите сказку из каталога. Она останется с вами и после окончания Premium.','Choose a story from the catalog. It stays with you even after Premium ends.'),
        how:t('Выберите подписку или книгу, войдите по почте и оплатите через Robokassa. Покупка появится в приложении с той же почтой.','Choose a subscription or a book, sign in by email and pay with Robokassa. Your purchase appears in the app with the same email.'),

        step1:t('Выберите подписку или книгу','Choose a subscription or book'),step2:t('Войдите по почте','Sign in by email'),step3:t('Оплатите через Robokassa','Pay with Robokassa'),
        where:t('После оплаты войдите в приложении с той же почтой — подписка или купленная книга появится в библиотеке.','After payment, sign in to the app with the same email. Your subscription or purchased book appears in the library.')
      };
      if (abroad) {
        copies.step1 = title(storefront);
        copies.how = t('Войдите по почте, чтобы проверить скидку на первую покупку.','Sign in to check your first purchase discount.');
        copies.where = t('После оплаты войдите в приложение с той же почтой.','After payment, sign in to the app with the same email.');
      }
      copies.settlement = t('Robokassa · списание в рублях. Доступность зависит от банка и страны выпуска карты.','Robokassa · charged in RUB. Availability depends on your bank and the country that issued the card.');
      node.textContent = copies[node.dataset.storyCopy] || node.textContent;
    });
  }
  document.addEventListener('click', event => {
    const link = event.target.closest('[data-story-purchase]'); if (!link || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault(); open(link.dataset.storyPurchase);
  });
  addEventListener('hanzi:languagechange', () => {
    localizeSource();
    if (!dialog.open) return;
    // Language changes only presentation: retain unsent email/code, search and consent.
    const fields = [...dialog.querySelectorAll('input')].map(node => ({id:node.id,name:node.name,type:node.type,value:node.value,checked:node.checked,search:node.hasAttribute('data-book-search'),focused:node===document.activeElement}));
    render();
    for (const field of fields) {
      const node = field.id ? dialog.querySelector('#'+field.id) : field.search ? dialog.querySelector('[data-book-search]') : field.name ? dialog.querySelector('input[name="'+field.name+'"]'+(field.type==='radio'?'[value="'+field.value+'"]':'')) : null;
      if (!node) continue;
      if (['checkbox','radio'].includes(field.type)) node.checked=field.checked; else node.value=field.value;
      if (field.search) node.dispatchEvent(new Event('input',{bubbles:true}));
      if (field.focused) node.focus({preventScroll:true});
    }
  });
  addEventListener('raccoon:appchange', () => { if (dialog.open && root.dataset.app !== 'stories') close(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) clearTimeout(pollTimer); else if (dialog.open && step === 'pending') checkPayment(false); });
  addEventListener('pagehide', clearTimers);
  localizeSource();
  if (sourcePanel) readOffer().then(value => { storefront = value; localizeSource(); }).catch(() => {
    // No static prices on failure. Opening the checkout always requests a fresh quote.
    localizeSource();
  });
  if (standalone) open(new URLSearchParams(location.search).get('product') === 'book' ? 'book' : 'premium');
}
