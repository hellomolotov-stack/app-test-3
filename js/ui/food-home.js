// «продукты домой, на хайкинг и в зал»: блок в «привилегиях» – магазин «Жить здорово» (−10% по карте интеллигента).
// Всем владельцам карты (09.11): шапка, поиск, разделы сайта, счётчик экономии по карте. Нажатия логируются.
import { haptic, openLink } from '../utils.js';
import { state } from '../state.js';
import { log } from '../api.js';
import { fetchWithTimeout } from '../net.js';

const SHOP = 'https://dietcakes.ru/';
// разделы магазина (адреса с сайта, 09.11.2026)
const TILES = [
    ['🍬', 'без сахара', 'proteinovye-bez-sahara', 1],
    ['💊', 'БАДы', 'bady-i-dobavki', 1],
    ['🍱', 'готовая еда', 'gotovaya-eda'],
    ['🍫', 'перекусы', 'poleznyj-perekus'],
    ['🥤', 'напитки', 'napitki'],
    ['❄️', 'заморозка', 'morozhenoe-i-zamorozka'],
    ['🌱', 'растительное', 'rastitelnye-produkty'],
    ['🌾', 'без глютена', 'bez-glyutena'],
];

// блок «продукты домой, на хайкинг и в зал» – всем владельцам карты (09.11)
export function foodHomeEnabled() {
    return state.userCard?.status === 'active';
}
// Один предварительный запрос, затем новый билет для каждого перехода.
let cardRequest;
function prefetchCardToken() {
    if (state.userCard?.status !== 'active') return Promise.resolve(null);
    if (cardRequest && Date.now() - cardRequest.started < 240000) return cardRequest.promise;
    const request = { started: Date.now() };
    request.promise = fetchWithTimeout('/api/dc-loyalty', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'app_shop_card', initData: window.Telegram?.WebApp?.initData || '' }) })
        .then(r => r.ok ? r.json() : null)
        .then(data => data?.ticket || /start=(dc1_\d{1,16}_[A-Za-z0-9_-]{28})$/.exec(data?.url || '')?.[1] || null)
        .catch(() => null)
        .then(token => { if (!token && cardRequest === request) cardRequest = undefined; return token; });
    cardRequest = request;
    return request.promise;
}

async function openShop(path, params, action) {
    const pending = prefetchCardToken();
    if (cardRequest?.promise === pending) cardRequest = undefined;
    let timer;
    const card = await Promise.race([pending, new Promise(resolve => { timer = setTimeout(resolve, 2500); })]);
    clearTimeout(timer);
    // Telegram can discard the fragment on a direct external link.
    const query = new URLSearchParams({ p: path, ...params, utm_source: 'intelligentsia', utm_medium: 'app', utm_campaign: 'food_home' });
    if (card) query.set('c', card);
    openLink(`https://app-test-3-delta.vercel.app/assets/dc/go.html?${query}`, action, false);
}

const rub = n => `${Math.round(n).toLocaleString('ru-RU')} ₽`;
// шкала экономии без подписей: ступени 1 000 / 3 000 / 5 000 / 10 000 …, дошёл – новый круг
const STEPS = [1000, 3000, 5000, 10000, 20000, 50000];
function stepFill(sum) {
    let prev = 0;
    for (const s of STEPS) { if (sum < s) return (sum - prev) / (s - prev); prev = s; }
    return 1;
}

export function foodHomeHtml() {
    if (!foodHomeEnabled()) return '';
    return `<div class="fh2" id="fhBlock">
        <div class="fh2-head">
            <span data-app-copy="copy_1a5c562068fdcded56b3" class="fh2-tag">интеллигенция × жить здорово</span><span class="fh2-pct">−10%</span>
            <h3 data-app-copy="copy_80ee38486c3d239b1811">продукты домой, на хайкинг и в зал</h3>
            <p data-app-copy="copy_5e797e7d825cee447003">полезная еда, перекусы и БАДы со скидкой по карте</p>
        </div>
        <div class="fh2-in">
            <form class="fh2-search" id="fhSearch"><input data-app-copy-placeholder="copy_67e2086e2130104e3b91" type="search" id="fhQuery" placeholder="найди: творог, протеин, хлеб…" enterkeyhint="search" autocomplete="off" aria-label="найти продукт"><button type="submit" aria-label="найти">›</button></form>
            <div class="fh2-tiles">${TILES.map(([e, t, slug, hl]) => `<button type="button" class="fh2-tile${hl ? ' hl' : ''}" data-cat="${slug}" data-name="${t}"><i>${e}</i>${t}</button>`).join('')}</div>
            <div class="fh2-sav" id="fhSav" hidden><div class="fh2-sh"><span data-app-copy="copy_aca951da3505ed58e18f">сэкономил с картой</span><b id="fhSum">0 ₽</b></div><small data-app-copy="copy_8ef7efaef1a7a9d4b7d2">за твои заказы продуктов и хайкинг боксов</small><div class="fh2-bar"><u id="fhBar"></u></div></div>
            <button type="button" class="fh2-go" id="fhGo">открыть магазин</button>
        </div>
    </div>`;
}

export function bindFoodHome(root = document) {
    const block = root.querySelector('#fhBlock');
    if (!block) return;
    prefetchCardToken();
    log('еда домой: показал блок', false, state.user);
    block.querySelectorAll('.fh2-tile').forEach(btn => btn.addEventListener('click', () => {
        haptic();
        openShop(`product-category/${btn.dataset.cat}/`, {}, `еда домой: категория «${btn.dataset.name}»`);
    }));
    block.querySelector('#fhSearch')?.addEventListener('submit', e => {
        e.preventDefault();
        const text = block.querySelector('#fhQuery').value.trim().slice(0, 60);
        if (!text) return;
        haptic();
        openShop('', { s: text, post_type: 'product' }, `еда домой: поиск «${text}»`);
    });
    block.querySelector('#fhGo')?.addEventListener('click', () => { haptic(); openShop('', {}, 'еда домой: открыть магазин'); });
    // экономия по карте – с сервера (журнал кассы + заказы хайкинг боксов)
    fetchWithTimeout('/api/me', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'food_savings', initData: window.Telegram?.WebApp?.initData || '' }) })
        .then(r => r.ok ? r.json() : null)
        .then(d => {
            const sum = Number(d?.saved) || 0;
            const box = block.querySelector('#fhSav');
            if (!box || !block.isConnected) return;
            box.hidden = false;
            block.querySelector('#fhSum').textContent = rub(sum);
            const bar = block.querySelector('#fhBar');
            requestAnimationFrame(() => requestAnimationFrame(() => { bar.style.width = `${Math.max(4, Math.round(stepFill(sum) * 100))}%`; }));
        }).catch(() => {});
}
