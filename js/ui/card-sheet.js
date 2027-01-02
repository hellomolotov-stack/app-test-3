import { composerHtml, mountComposer, saveWrapping } from './gift-wrap.js';
import { setUiCopy } from './copy-editor.js';
// js/ui/card-sheet.js – шторка «карта интеллигента»: карта крутится в 3D, что внутри,
// партнёры, клуб в цифрах и выбор карты. Открывается кнопкой «узнать» на главной.
import { rememberCardPayment } from './payment-return.js';
import { cardScratchHtml, mountCardScratch } from './card-scratch.js';
import { isV2 } from '../redesign.js';
import { requireAdmission } from './admission.js';
import { isAdmissionPilot } from '../admission.js';
import { state } from '../state.js';
import { haptic, openLink, tg } from '../utils.js';
import { log, initPayment, getCardOffer, paymentErrorText } from '../api.js';

// Карту можно оплатить частями: Сплит включён на странице оплаты Robokassa вместе с Яндекс Пэй.
// Значок – официальный, с split.yandex.ru (перекрашивать нельзя), текст – наш, под тёмный фон.
export const SPLIT_NOTE = '<div class="split-note"><img src="assets/split.png" alt="" width="16" height="16">можно частями в Яндекс Сплит</div>';

const CARD_IMG = 'assets/card-front.jpg';
const TICKET_PRICE = 1200;
const PERMANENT_PRICE = 15000;
// спецпредложение после хайка (рассылка «новичкам»): бессрочная за 5 500 вместо 15 000
const OFFER_PRICE = 5500;

const esc = t => String(t || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const rub = n => `${Number(n).toLocaleString('ru-RU')} ₽`;

function researchIntro(research, season, permanent) {
    const meeting = research.kind === 'mastermind';
    const read = '<div class="cs-ben"><div><b>читать исследование</b><span>все 16 наблюдений и упражнения к ним</span></div></div>';
    const talk = '<div class="cs-ben"><div><b>обсудить свой вопрос</b><span>предложить тему для мастермайнда и читать конспекты встреч</span></div></div>';
    return `
        <div class="cs-research-intro">
            <h2 id="csResearchTitle">${meeting ? 'прийти со своим вопросом' : esc(research.title || 'продолжить исследование')}</h2>
            ${meeting ? '<p>дату обсудим с организаторами в чате. сам вопрос можно задать уже на встрече</p>' : ''}
            <h3>карта интеллигента</h3>
            ${meeting ? talk + read : read + talk}
            <div class="cs-ben"><div><b>ходить с нами</b><span>клубные хайки без покупки билета</span></div></div>
        </div>
        <div class="cs-plans" role="group" aria-label="срок действия карты">
            <button type="button" class="cs-plan is-on" data-plan="season" aria-pressed="true">
                <small>на год</small><b>${rub(season)}</b>
            </button>
            <button type="button" class="cs-plan" data-plan="permanent" aria-pressed="false">
                <small>навсегда</small><b>${rub(permanent)}</b>
            </button>
        </div>
        <details class="cs-more"><summary>подробнее о карте</summary>
        <p class="cs-note">годовая карта действует год с момента оплаты, бессрочная не требует продления</p>`;
}

function partnersHtml() {
    // «на утро : на вечер» пока прячем – по ней непонятно, что за скидка
    const list = (state.guestPrivileges?.city || state.privileges?.city || []).filter(p => p && p.title && !/на утро|deep\s*black/i.test(p.title));
    if (!list.length) return '';
    // «-10% по карте интеллигента» → «−10%», «+1000 бонусов …» → «+1000 бонусов»
    const perk = d => {
        const m = String(d || '').match(/[-−+]\s?\d+\s?(%|бонус[а-яё]*)/i);
        return m ? m[0].replace('-', '−').replace(/\s+/g, ' ') : '';
    };
    const shortName = t => String(t).replace(/^(магазин оригинальной обуви|экипировочный центр|технологичная хайкинг-одежда|кофейня|тематическое кафе|косметика и парфюмерия|конный клуб|маникюрный салон|барбершоп)\s+/i, '');
    const chips = list.slice(0, 9).map(p => `<span>${esc(shortName(p.title))}${perk(p.description) ? ` <b>${esc(perk(p.description))}</b>` : ''}</span>`).join('');
    const more = list.length > 9 ? `<span>+${list.length - 9}</span>` : '';
    return `<div data-app-copy="copy_109d5c406973117fa56d" class="cs-sec">скидки партнёров в Ялте и онлайне</div><div class="cs-parts">${chips}${more}</div>`;
}

// «уже 20+ владельцев карты» – с настоящими аватарками участников, если они загружены
function membersHtml() {
    const count = state.popupConfig?.membersText || '20+';
    const faces = Object.values(state.profiles || {}).filter(p => p && p.avatarUrl).slice(0, 4)
        .map(p => `<img src="${esc(p.avatarUrl)}" alt="" onerror="this.remove()">`).join('');
    const dots = faces || '<i></i><i></i><i></i>';
    return `<div class="cs-members"><span class="cs-faces">${dots}</span>уже ${esc(count)} владельцев карты</div>`;
}

function statsHtml() {
    const m = state.metrics || {};
    const items = [[m.hikes, 'хайков'], [m.kilometers, 'км вместе'], [m.meetings, 'встреч']].filter(([v]) => v);
    if (!items.length) return '';
    return `<div data-app-copy="homeMetrics" class="cs-sec">клуб в цифрах</div><div class="cs-stats">${items.map(([v, l]) => `<div><b>${esc(v)}</b><span>${l}</span></div>`).join('')}</div>`;
}

// 3D: карта сама слегка покачивается, а под пальцем наклоняется за ним
function wireTilt(stage, card) {
    let raf = null;
    const set = (rx, ry) => { card.style.transform = `rotateX(${rx}deg) rotateY(${ry}deg)`; card.style.setProperty('--shine', `${50 + ry * 3}%`); };
    const onMove = e => {
        const p = e.touches ? e.touches[0] : e;
        const r = stage.getBoundingClientRect();
        const x = (p.clientX - r.left) / r.width - 0.5;
        const y = (p.clientY - r.top) / r.height - 0.5;
        card.classList.add('is-held');
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(() => set(-y * 22, x * 28));
    };
    const onEnd = () => { card.classList.remove('is-held'); card.style.transform = ''; };
    stage.addEventListener('pointermove', onMove);
    stage.addEventListener('touchmove', onMove, { passive: true });
    stage.addEventListener('pointerleave', onEnd);
    stage.addEventListener('touchend', onEnd);
}

// gift: true – после оплаты выбранной карты дарителю приходит ссылка-подарок
export function openCardSheet({ source = 'главная', hikeDate = '', hikeTitle = '', gift = false, giftDesign, allowTicket = true, cityEvent = false, research } = {}) {
    const fromReader = !gift && !cityEvent && (research?.kind === 'mastermind' || research?.kind === 'reading');
    let offerTimer = null;
    haptic();
    log(gift ? 'подарок: открыл шторку' : 'карта: что внутри', !gift, state.user, { cardSource: source, hike_date: hikeDate });
    const previous = document.querySelector('.cs-overlay');
    if (previous?.matches('.is-research')) previous.querySelector('.cs-grab')?.click();
    previous?.remove();

    const season = gift ? 5500 : state.popupConfig?.seasonCardPrice || 5500;
    const permanent = gift ? PERMANENT_PRICE : state.popupConfig?.permanentCardPrice || PERMANENT_PRICE;
    const isReturning = !isAdmissionPilot() && Object.keys(state._userRegs || {}).some(d => state._userRegs[d] === true && new Date(d) < new Date(new Date().toDateString()));

    // гость сдвинул «буду» на городском событии: вместо общего заголовка – приглашение на это событие
    const ev = cityEvent ? (state.hikesWithTitle || []).find(h => h.date === hikeDate) : null;
    const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
    const evDay = ev ? `${Number(ev.date.slice(8))} ${MONTHS[Number(ev.date.slice(5, 7)) - 1]}${ev.start_time ? ' · ' + ev.start_time : ''}` : '';
    const escT = t => String(t || '').replace(/&/g, '&amp;').replace(/</g, '&lt;');
    const cityHtml = ev ? `
                <div class="cs-city">
                    <div class="cs-city-k">${escT(ev.emoji || '🏙️')} ${evDay}</div>
                    <h2 data-app-copy="copy_544653fc0dd739395ee6">в городе мы собираемся своими</h2>
                    <p data-app-copy="copy_aa587a73fd09eed4e04b">так за столом остаются те, с кем хочется говорить дольше, чем длится вечер. карта интеллигента – твой вход на такие встречи и на все хайки сезона</p>
                    <div class="cs-city-ev"><i>${escT(ev.emoji || '🏙️')}</i><div><b>${escT(ev.title)}</b><small>${Number(ev.capacity) > 0 ? `${Number(ev.capacity)} мест · ` : ''}запишем сразу после оплаты</small></div></div>
                </div>` : '';
    const buyLabel = (price, isPermanent) => {
        if (fromReader) return `оформить ${isPermanent ? 'навсегда' : 'на год'} за ${rub(price)}`;
        return cityEvent ? `хочу с вами · ${rub(price)}` : isPermanent ? `купить навсегда · ${rub(price)}` : `купить на год · ${rub(price)}`;
    };

    // гость в новом интерфейсе: карта в слайдере под защитным покрытием – его можно стереть пальцем
    const scratch = !gift && !fromReader && state.userCard?.status !== 'active' && isV2();
    const overlay = document.createElement('div');
    overlay.className = `cs-overlay${gift ? ' gw-composer' : ''}${cityEvent ? ' is-city' : ''}${fromReader ? ' is-research' : ''}`;
    const reader = document.querySelector('.mmr-overlay');
    if (reader) overlay.style.zIndex = String(Math.max(2100, Number(getComputedStyle(reader).zIndex) || 0) + 10);
    overlay.innerHTML = `
        <div class="cs-sheet">
            ${fromReader ? '<button type="button" class="cs-grab" aria-label="закрыть и вернуться к исследованию"></button>' : '<div class="cs-grab"></div>'}
            <div class="cs-scroll">
                ${cityHtml}
                ${fromReader ? researchIntro(research, season, permanent)
                    : gift ? composerHtml(rub(season), rub(permanent)) + '<details class="gw-benefits"><summary>что даёт карта</summary><p class="gw-hint">годовая карта действует год с момента оплаты, бессрочная — без продлений</p>' : `
                <div class="cs-hero${ev ? ' is-under-city' : ''}">
                    <div class="cs-stage"><div class="cs-card${scratch ? ' cs-scratch' : ''}">${scratch ? cardScratchHtml() : `<img src="${CARD_IMG}" alt="карта члена клуба хайкинг интеллигенции">`}</div></div>
                    <h2>${ev ? 'карта интеллигента' : 'интеллигентное окружение'}</h2>
                    <div data-app-copy="copy_404c32361a1405373eeb" class="cs-club">в главном хайкинг-клубе большой Ялты</div>
                    ${ev ? `<p>карта интеллигента – это все хайки клуба, закрытые события и люди, с которыми хочется идти дальше</p>` : ''}
                    ${membersHtml()}
                </div>

                ${ev ? '' : '<div data-app-copy="copy_335dfc582ce43aef8b2a" class="cs-why">🌱 клуб растёт вместе с владельцами карты. всё новое, от маршрутов до этого приложения, появляется благодаря их поддержке</div>'}
                `}
                <div data-app-copy="copy_e4be10bf5d1518297751" class="cs-sec">что внутри</div>
                <div class="cs-ben"><div data-app-copy="copy_fcdffa450af74915bce1" class="cs-e">🥾</div><div><b data-app-copy="copy_f6dcce2136fd03ea3d03">хайки без оплаты билетов</b><span data-app-copy="copy_b6a1b5d59b1f3ffa92b3">записывайся без покупки билета, даже если места закончились. можешь взять с собой +1 на хайк, если он ещё не ходил с нами</span></div></div>
                <div class="cs-ben"><div data-app-copy="copy_98422d5d50dd96dfa720" class="cs-e">🧭</div><div><b data-app-copy="copy_90d8c13eb0d68be2ed94">соло хайкинг</b><span data-app-copy="copy_70ff9d0825517314521f">все маршруты клуба и наш опыт для самостоятельных хайков: где начать, как пройти и что учесть</span></div></div>
                <div class="cs-ben"><div data-app-copy="copy_d6c1f600929824f71d36" class="cs-e">🏷️</div><div><b data-app-copy="copy_1269503f029d228385a1">привилегии в городе и онлайне</b><span data-app-copy="copy_407e9a68242bdbc9c36c">особые условия для членов клуба в лучших местах и магазинах города</span></div></div>
                <div class="cs-ben"><div data-app-copy="copy_18018b0acb3f00af268d" class="cs-e">🍕</div><div><b data-app-copy="copy_30055787ce4c55203b72">встречи клуба в городе</b><span data-app-copy="copy_c9d47ad57ed5e20e4fc6">новые заведения, домашние пироги, кино под открытым небом и пикники летом</span></div></div>
                <div class="cs-ben"><div data-app-copy="copy_bf0e823c81b87c5de796" class="cs-e">🧠</div><div><b data-app-copy="copy_c37766886f53dd57d499">мастермайнды на вершинах</b><span data-app-copy="copy_583746d137f8db4f5a19">получи доступ ко всем саммари и забронируй свой запрос</span></div></div>
                <div class="cs-ben"><div data-app-copy="copy_174d66d52666a7d3127e" class="cs-e">🫆</div><div><b data-app-copy="copy_8464299e3432d51d85b0">профили членов клуба</b><span data-app-copy="copy_7193111f8f278c2a192e">знакомься сразу со всеми в приложении, узнавай о профессиях, увлечениях и с кем обсудить свою идею</span></div></div>
                <div class="cs-ben"><div data-app-copy="copy_9fc96994301719e129f9" class="cs-e">🛡️</div><div><b data-app-copy="copy_9f67678ac653429e95c2">свободный интернет</b><span data-app-copy="copy_f2f104313a3ee5f855a1">доступ к Telegram и всему интернету. создаём тебе личный профиль трёх букв для обхода ограничений</span></div></div>
                <div class="cs-ben"><div data-app-copy="copy_a6296025843caf7069a8" class="cs-e">🎟️</div><div><div class="cs-ben-head"><b data-app-copy="copy_1c3372a6b4c412d4fee7">пропуска в заповедник</b><span data-app-copy="copy_d3369540205a9418a6aa" class="cs-hit cs-ben-plan">бессрочная карта</span></div><span data-app-copy="copy_9868d9cbf36d0eda50cb">тебе больше не нужно покупать пропуска в заповедник</span></div></div>

                ${partnersHtml()}
                ${statsHtml()}

                ${gift || fromReader ? '</details>' : `
                <div data-app-copy="copy_5ebc2aa99a9411db2fc2" class="cs-sec">выбери карту</div>
                <div class="cs-plans">
                    <button type="button" class="cs-plan is-on" data-plan="permanent">
                        <span data-app-copy="copy_5be9c50029ff85dcde24" class="cs-hit">навсегда</span>
                        <small data-app-copy="copy_d3bce29ed968011207b6">бессрочная</small>
                        <b>${rub(permanent)}</b>
                        <span data-app-copy="copy_d3c7e467bd69323e8818">один раз – и клуб твой без продлений</span>
                    </button>
                    <button type="button" class="cs-plan" data-plan="season">
                        <small data-app-copy="copy_fe91896ae3681ef8b036">на год</small>
                        <b>${rub(season)}</b>
                        <span data-app-copy="copy_9545a05f604dd913e379">действует год с момента оплаты</span>
                    </button>
                </div>
                `}
                ${gift ? '' : `<button type="button" class="cs-support" id="csSupport">${fromReader
                    ? 'отправить запрос на зачёт билета'
                    : 'оплачивал билет и не успел сходить? напиши нам – зачтём его в стоимость карты'}</button>`}
            </div>
            <div class="cs-bar">
                <button type="button" class="btn btn-yellow cs-buy" id="csBuy">${gift ? `оформить за ${rub(season)}` : fromReader ? buyLabel(season, false) : buyLabel(permanent, true)}</button>
                ${gift || fromReader ? '' : `<button type="button" class="btn cs-buy cs-buy-season" id="csBuySeason">купить на год · ${rub(season)}</button>`}
                ${ev ? '<div data-app-copy="copy_a7aa1ad0d347a09d321d" class="cs-city-note">после оплаты ты сразу в списке гостей</div>' : ''}
                ${isReturning || gift || !allowTicket || cityEvent || fromReader ? '' : `<button type="button" class="cs-ticket" id="csTicket">сначала схожу по билету · ${rub(TICKET_PRICE)}</button>`}
                ${SPLIT_NOTE}
            </div>
        </div>`;
    // верх шторки – ниже кнопок Telegram «Закрыть» и «•••» (в полноэкранном режиме они поверх приложения)
    const tgw = window.Telegram?.WebApp;
    const inset = (tgw?.safeAreaInset?.top || 0) + (tgw?.contentSafeAreaInset?.top || 0);
    const sheet = overlay.querySelector('.cs-sheet');
    const previousFocus = fromReader ? document.activeElement : null;
    const researchReader = fromReader ? document.querySelector('.research-reader') : null;
    const previousInert = researchReader?.inert;
    const previousOverflow = document.body.style.overflow;
    sheet.style.height = `calc(100% - ${inset ? inset + 24 : 50}px - env(safe-area-inset-bottom, 0px))`;
    if (gift) sheet.style.maxHeight = sheet.style.height;
    document.body.appendChild(overlay);
    // The research sheet keeps the bar in the flex layout, outside the scrolling text.
    const bar = overlay.querySelector('.cs-bar');
    const scroll = overlay.querySelector('.cs-scroll');
    const reserveSpace = () => { scroll.style.paddingBottom = (bar.offsetHeight + 12) + 'px'; };
    if (!fromReader) reserveSpace();
    const observer = !fromReader && typeof ResizeObserver === 'function' ? new ResizeObserver(reserveSpace) : null;
    observer?.observe(bar);
    document.body.style.overflow = 'hidden';
    let closed = false;
    requestAnimationFrame(() => { if (!closed) overlay.classList.add('is-on'); });
    const giftFields = gift ? mountComposer(sheet, [state.user?.first_name, state.user?.last_name].filter(Boolean).join(' '), giftDesign) : null;
    if (!gift && !fromReader) wireTilt(overlay.querySelector('.cs-stage'), overlay.querySelector('.cs-card'));
    if (scratch) requestAnimationFrame(() => mountCardScratch(overlay.querySelector('.cs-card'), {
        onEnough: () => window.dispatchEvent(new CustomEvent('club:act', { detail: { type: 'card_scratched' } })),
    }));

    const act = (type, d = {}) => window.dispatchEvent(new CustomEvent('club:act', { detail: { type, ...d } }));
    const openedAt = Date.now();
    let bought = false;
    act('card_sheet_open');
    const close = () => {
        if (closed) return;
        closed = true;
        observer?.disconnect();
        clearInterval(offerTimer);
        act('card_sheet_close', { bought, ms: Date.now() - openedAt });
        overlay.classList.remove('is-on');
        // Под покупкой может оставаться коллекция или читалка: фон не разблокируем.
        if (fromReader) {
            overlay.inert = true;
            if (researchReader) researchReader.inert = previousInert;
            document.body.style.overflow = previousOverflow;
            if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
        } else if (!document.querySelector('.acol-overlay, .mmr-overlay')) document.body.style.overflow = '';
        setTimeout(() => overlay.remove(), 300);
    };
    overlay.addEventListener('click', e => { if (e.target === overlay) close(); });

    // свайп вниз – общий для всех шторок (sheet-drag.js), тап по ручке тоже закрывает
    const handle = overlay.querySelector('.cs-grab');
    handle.addEventListener('click', close);

    let plan = gift || fromReader ? 'season' : 'permanent';
    let selectedPrice = plan === 'season' ? season : permanent;
    const buyBtn = overlay.querySelector('#csBuy');
    if (fromReader) {
        sheet.setAttribute('role', 'dialog');
        sheet.setAttribute('aria-modal', 'true');
        sheet.setAttribute('aria-labelledby', 'csResearchTitle');
        buyBtn.setAttribute('aria-live', 'polite');
        handle.focus({ preventScroll: true });
        if (researchReader) researchReader.inert = true;
        sheet.addEventListener('keydown', e => {
            if (e.key === 'Escape') { e.preventDefault(); close(); }
            if (e.key !== 'Tab') return;
            if (e.shiftKey && e.target === handle) { e.preventDefault(); buyBtn.focus(); }
            if (!e.shiftKey && e.target === buyBtn) { e.preventDefault(); handle.focus(); }
        });
    }
    overlay.querySelectorAll('.cs-plan').forEach(btn => btn.addEventListener('click', () => {
        if (buyBtn.dataset.busy) return;
        haptic();
        plan = btn.dataset.plan;
        selectedPrice = plan === 'permanent' ? permanent : season;
        overlay.querySelectorAll('.cs-plan').forEach(b => b.classList.toggle('is-on', b === btn));
        // В исследовании и у подарка одно действие для выбранного тарифа.
        if (gift || fromReader) {
            buyBtn.textContent = fromReader ? buyLabel(selectedPrice, plan === 'permanent') : `оформить за ${rub(selectedPrice)}`;
            overlay.querySelectorAll('.cs-plan').forEach(b => b.setAttribute('aria-pressed', b === btn));
        }
        else { plan = 'permanent'; selectedPrice = permanent; }
    }));

    const seasonBtn = overlay.querySelector('#csBuySeason');
    const pay = async (btn, planChoice, price) => {
        if (buyBtn.dataset.busy || seasonBtn?.dataset.busy) return;
        plan = planChoice;
        selectedPrice = price;
        const buyBtn_ = btn;
        buyBtn_.dataset.busy = '1';
        if (!await requireAdmission({ hikeDate, hikeTitle })) {
            delete buyBtn_.dataset.busy;
            return;
        }
        if (closed || (gift && !overlay.classList.contains('is-on'))) return;
        const wrapping = giftFields?.();
        if (gift) scroll.inert = true;
        act('card_buy');
        haptic();
        const label = buyBtn_.innerHTML;
        setUiCopy(buyBtn_, ["copy_25d2b3d11d96bf71537e", 'открываем оплату…']);
        log(gift ? 'подарок: клик оплатить' : (plan === 'permanent' ? 'клик бессрочная карта' : 'клик сезонная карта'), !gift, state.user, { cardSource: 'шторка карты', hike_date: hikeDate });
        try {
            const payment = await initPayment({
                userId: state.user?.id,
                firstName: state.user?.first_name,
                lastName: state.user?.last_name,
                username: state.user?.username,
                hikeDate: gift ? '' : hikeDate, hikeTitle: gift ? '' : hikeTitle,
                cardType: gift ? 'gift' : plan,
                giftCardType: gift ? plan : undefined,
                expectedAmount: selectedPrice
            });
            const { url } = payment;
            if (fromReader && closed) return;
            if (gift) {
                if (!overlay.classList.contains('is-on')) return;
                await saveWrapping(payment, wrapping, plan);
                if (!overlay.classList.contains('is-on')) return;
            } else {
                // Передаём только цель возврата. Личные записи остаются в читалке.
                const target = fromReader ? (research.kind === 'mastermind' ? 'mastermind' : research.chapter) : undefined;
                rememberCardPayment({ hikeDate, hikeTitle, plan, research: target });
            }
            openLink(url, gift ? 'оплата подарочной карты' : plan === 'offer' ? 'оплата карты по спецпредложению' : (plan === 'permanent' ? 'оплата бессрочной карты' : 'оплата сезонной карты'), true);
            bought = true;
            close();
        } catch (err) {
            if (gift) {
                scroll.inert = false;
                if (!overlay.classList.contains('is-on')) return;
            } else console.error('initPayment error:', err);
            buyBtn_.innerHTML = label;
            delete buyBtn_.dataset.busy;
            alert(paymentErrorText(err, gift ? 'не удалось подготовить подарок. оплата не открывалась, попробуй ещё раз' : 'Не удалось открыть оплату. Проверь соединение и попробуй ещё раз.'));
        }
    };
    buyBtn.addEventListener('click', () => {
        if (gift || fromReader || plan === 'offer') return pay(buyBtn, plan, selectedPrice);
        return pay(buyBtn, 'permanent', permanent);
    });
    seasonBtn?.addEventListener('click', () => pay(seasonBtn, 'season', season));

    // личное спецпредложение: показываем, только если сервер подтвердил его для этого человека
    if (!gift && state.userCard?.status !== 'active') {
        getCardOffer().then(offer => {
            if (!offer?.active || closed || !document.body.contains(overlay) || buyBtn.dataset.busy) return;
            const offerAnchor = overlay.querySelector(fromReader ? '.cs-research-intro' : '.cs-members');
            const price = offer.price || OFFER_PRICE, full = offer.full_price || permanent;
            const left = () => {
                const ms = offer.expires_at * 1000 - Date.now();
                if (ms <= 0) return null;
                const m = Math.floor(ms / 60000), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60);
                return d ? `${d} дн. ${h} ч` : (h ? `${h} ч ${m % 60} мин` : `${m % 60} мин`);
            };
            if (!left()) return;
            if (offer.kind === 'circle') {
                // приглашение в близкий круг: без таймера и «спецпредложения» – засчитанные билеты и личная цена
                log('карта: показали приглашение в круг', true, state.user, { source });
                const n = Number(offer.tickets_count) || 0, a = n % 10, b = n % 100;
                const tw = `${n} ${a === 1 && b !== 11 ? 'билет' : a >= 2 && a <= 4 && (b < 12 || b > 14) ? 'билета' : 'билетов'}`;
                offerAnchor?.insertAdjacentHTML('afterend', `
                <div class="cs-circle">
                    <div data-app-copy="copy_ecdb74343caa9f4c74b8" class="cs-circle-tag">🤝 приглашение в близкий круг</div>
                    <p data-app-copy="copy_8da7763628d5c3219d47">мы рады знакомству с тобой и хотим видеть тебя в нашем близком кругу. поэтому засчитываем все твои билеты в карту: хайки с нами должны быть для тебя свободными, без билетов</p>
                    ${n ? `<div class="cs-circle-sum">твои ${tw} – <b>${rub(offer.tickets_sum)}</b> – уже учтены</div>` : ''}
                </div>`);
                const plans = overlay.querySelector('.cs-plans');
                if (plans) plans.outerHTML = `<div class="cs-plans is-offer"><div class="cs-plan is-on"><small data-app-copy="copy_5aadb72f9106b9e165b0">бессрочная · с учётом билетов</small><b><s>${rub(full)}</s> ${rub(price)}</b><span data-app-copy="copy_d3c7e467bd69323e8818">один раз – и клуб твой без продлений</span></div></div>`;
                overlay.querySelector('.cs-note')?.remove();
                plan = 'offer';
                selectedPrice = price;
                buyBtn.textContent = fromReader ? buyLabel(price, true) : `купить за ${rub(price)}`;
                seasonBtn?.remove();
                return;
            }
            log('карта: показали спецпредложение', true, state.user, { source });
            offerAnchor?.insertAdjacentHTML('afterend', `
                <div class="cs-offer">
                    <div data-app-copy="copy_a1e4d63635fd74a08702" class="cs-offer-tag">🎁 спецпредложение для тебя</div>
                    <div class="cs-offer-price"><b>${rub(price)}</b> <s>${rub(full)}</s></div>
                    <div data-app-copy="copy_c562efce545b6602b617" class="cs-offer-sub">бессрочная карта для тех, кто уже ходил с нами</div>
                    <div class="cs-offer-time">осталось <span id="csOfferLeft">${left()}</span></div>
                </div>`);
            const plans = overlay.querySelector('.cs-plans');
            if (plans) plans.outerHTML = `<div class="cs-plans is-offer"><div class="cs-plan is-on"><span class="cs-hit">−${rub(full - price)}</span><small data-app-copy="copy_71abf793c0579e9db2cb">бессрочная · спецпредложение</small><b><s>${rub(full)}</s> ${rub(price)}</b><span>действует ещё <span class="cs-left2">${left()}</span></span></div></div>`;
            overlay.querySelector('.cs-note')?.remove();
            plan = 'offer';
            selectedPrice = price;
            buyBtn.textContent = fromReader ? buyLabel(price, true) : `купить за ${rub(price)}`;
            seasonBtn?.remove();
            offerTimer = setInterval(() => {
                const l = left();
                if (!l) { clearInterval(offerTimer); return; }
                overlay.querySelectorAll('#csOfferLeft, .cs-left2').forEach(el => { el.textContent = l; });
            }, 30000);
        });
    }

    overlay.querySelector('#csTicket')?.addEventListener('click', async () => {
        haptic();
        log('карта: сначала по билету', true, state.user);
        close();
        const { showBottomSheet } = await import('./calendar.js');
        const i = (state.hikesWithTitle || []).findIndex(h => h.date === hikeDate);
        if (i !== -1) setTimeout(() => showBottomSheet(i), 320);
    });
    overlay.querySelector('#csSupport')?.addEventListener('click', async event => {
        const button = event.currentTarget;
        if (button.dataset.busy) return;
        button.dataset.busy = '1';
        button.disabled = true;
        haptic();
        log('карта: зачесть билет', true, state.user, { cardSource: 'шторка карты', hike_date: hikeDate });
        try {
            const { openOnboardingChat } = await import('./onboarding-chat.js');
            await openOnboardingChat(null, null, false, {
                initialSupportMessage: 'Привет, хочу учесть стоимость билета при оформлении карты'
            });
        } catch (err) {
            console.error('ticket credit chat error:', err);
            alert('Не удалось открыть чат. Попробуй ещё раз');
        } finally {
            delete button.dataset.busy;
            button.disabled = false;
        }
    });

    tg?.HapticFeedback?.impactOccurred?.('light');
}
