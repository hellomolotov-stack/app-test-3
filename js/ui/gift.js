import { giftArt, setGiftName } from './gift-art.js';
import { readWrapping, showWrapping } from './gift-wrap.js';
import { setUiCopy } from './copy-editor.js';
// js/ui/gift.js – подарок: карта интеллигента другу.
// Даритель оплачивает подарочную карту в шторке карты (openCardSheet({ gift: true })) и возвращается
// по startapp=giftpaid_<invId>: здесь он получает ссылку-подарок startapp=gift_<код> и отправляет её.
// Получатель открывает ссылку, видит «Имя дарит тебе карту» и принимает подарок (giftClaim) –
// заявка уходит организаторам, карту выпускают как обычно. Проверки – на сервере (handleGift).
import { state } from '../state.js';
import { haptic, tg, showConfetti } from '../utils.js';
import { log, inviteApi as serverCall } from '../api.js';

const CARD_IMG = 'assets/card-front.jpg';
const esc = v => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function openSheet() {
    document.querySelector('.inv-overlay')?.remove();
    const overlay = document.createElement('div');
    overlay.className = 'inv-overlay';
    overlay.innerHTML = `<div class="inv-sheet"><div class="inv-grab cs-grab"></div><div data-app-copy="copy_20f0518f26f032a2a3b2" class="inv-loading">открываем подарок…</div></div>`;
    document.body.appendChild(overlay);
    requestAnimationFrame(() => overlay.classList.add('is-on'));
    const close = () => { overlay.classList.remove('is-on'); setTimeout(() => overlay.remove(), 300); };
    overlay.addEventListener('click', e => { if (e.target === overlay || e.target.closest('.inv-grab')) close(); });
    const web = window.Telegram?.WebApp;
    const top = (web?.safeAreaInset?.top || 0) + (web?.contentSafeAreaInset?.top || 0);
    overlay.querySelector('.inv-sheet').style.maxHeight = `calc(100% - ${Math.max(60, top + 24)}px - env(safe-area-inset-bottom, 0px))`;
    return { overlay, sheet: overlay.querySelector('.inv-sheet'), close };
}

function shareGift(link) {
    const text = 'у меня для тебя подарок. открой, когда будет минутка 🤍';
    const url = `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(text)}`;
    if (tg?.openTelegramLink) tg.openTelegramLink(url); else window.open(url, '_blank');
}

// ==================== ДАРИТЕЛЬ: ПОСЛЕ ОПЛАТЫ ====================
export async function openGiftPaidScreen(inv) {
    log('подарок: вернулся после оплаты', false, state.user);
    const { sheet, close } = openSheet();
    // ResultURL от Robokassa может прийти чуть позже возврата – ждём ссылку до ~20 секунд
    let res = null;
    for (let i = 0; i < 10; i++) {
        if (!sheet.isConnected) return;
        try {
            res = await serverCall('giftStatus', { inv });
            if (res.ready) break;
        } catch (e) { res = { error: e.message }; break; }
        await new Promise(r => setTimeout(r, 2000));
    }
    if (!res || res.error || !res.ready) {
        sheet.innerHTML = `<div class="inv-grab cs-grab"></div><div class="inv-scroll">
            <div data-app-copy="copy_8001511fe17d23f5d522" class="inv-emoji">🎁</div>
            <h2 data-app-copy="copy_f1f99d9db3b0eea630d2">оплату подарка обрабатываем</h2>
            <p data-app-copy="copy_56b2e21b7e2c413cf27f" class="inv-sub">обычно это занимает меньше минуты. ссылка-подарок придёт тебе в бот, как только оплата подтвердится</p>
            <button data-app-copy="copy_a5f34365dc313fc483f7" class="btn btn-outline inv-wide" data-close>хорошо</button></div>`;
        sheet.querySelector('[data-close]').addEventListener('click', close);
        return;
    }
    // A ready link must never wait on the decorative preview.
    if (!sheet.isConnected) return;
    if (!res.claimed) showConfetti();
    sheet.innerHTML = `<div class="inv-grab cs-grab"></div><div class="inv-scroll">
        <div class="gift-card"><img src="${CARD_IMG}" alt="карта интеллигента"></div>
        <h2 data-app-copy="copy_1c18a53be71c29d1611b">подарок готов!</h2>
        <p class="inv-sub">${res.gift_card_type === 'season' ? 'годовая карта – действует год с момента оплаты' : 'бессрочная карта – без продлений'}</p>
        <p class="inv-sub">${res.claimed ? `🤍 подарок уже принят${res.claimed_name ? ` – ${esc(res.claimed_name)}` : ''}` : 'отправь ссылку лично. по ней можно принять подарок один раз'}</p>
        <div class="gift-link-box"><span>${esc(res.link)}</span></div>
        <button data-app-copy="copy_c3c0b8c1c36e1e47e1ef" class="btn btn-yellow inv-wide" data-share>отправить подарок</button>
        <button data-app-copy="copy_c55bcf6fa15b33e3731c" class="btn btn-outline inv-wide" data-copy>скопировать ссылку</button>
        <div data-app-copy="copy_2b38334d87692e2b3bb4" class="inv-note">ссылка также придёт тебе в бот, чтобы не потерялась</div></div>`;
    readWrapping({ inv }).then(fields => {
        if (!fields || !sheet.isConnected) return;
        const image = sheet.querySelector('.gift-card');
        image.className = 'gw-paid';
        image.innerHTML = giftArt(fields.design, fields.newYear);
        setGiftName(image, fields.name);
        sheet.classList.add('gw-receive');
    }).catch(() => {});  // Still allow sending and copying when artwork is slow or unavailable.
    if (res.claimed) {
        sheet.querySelectorAll('.gift-link-box,[data-share],[data-copy],.inv-note').forEach(el => el.remove());
        return;
    }
    sheet.querySelector('[data-share]').addEventListener('click', () => { haptic(); log('подарок: открыл отправку', false, state.user); shareGift(res.link); });
    sheet.querySelector('[data-copy]').addEventListener('click', async e => {
        haptic();
        const button = e.currentTarget;
        try { await navigator.clipboard.writeText(res.link); button.textContent = 'скопировано ✓'; }
        catch (err) { button.textContent = 'не получилось – выдели ссылку выше'; }
    });
}

// Only the visuals are shared with real gifts. No invoice, code, gift API or claim handler.
export function openGiftPreview(design) {
    if (design !== 'letter' && design !== 'ribbon') return;
    const display = () => {
        const { overlay, sheet, close } = openSheet();
        overlay.dataset.giftDemo = '';
        sheet.classList.add('gw-receive');
        sheet.innerHTML = '<div class="inv-grab cs-grab"></div><div class="gw-demo-label">предпросмотр · тестовый подарок</div><div class="gw-view"></div>';
        const fields = {
            design, newYear: 2027,
            name: Array.from((state.user?.first_name || '').trim()).slice(0, 22).join(''),
            note: 'Давай в этом году чаще встречать рассветы в горах. Первый чай с меня!'
        };
        showWrapping(sheet.querySelector('.gw-view'), fields, 'Саша', 'season', {
            onOpen(actions) {
                actions.innerHTML = '<button type="button" class="btn btn-yellow inv-wide gw-main" data-demo-accept>принять подарок</button>';
                actions.querySelector('[data-demo-accept]').onclick = () => {
                    haptic();
                    actions.innerHTML = '<div class="inv-msg" role="status" data-demo-done>это пример. карта не выпущена, деньги не списаны</div><button type="button" class="btn btn-outline inv-wide" data-close>закрыть</button>';
                    actions.querySelector('[data-close]').onclick = close;
                };
            }
        });
    };
    const root = document.documentElement;
    if (!document.getElementById('initial-loader') || root.classList.contains('app-ready')) return display();
    const observer = new MutationObserver(() => {
        if (!root.classList.contains('app-ready')) return;
        observer.disconnect();
        display();
    });
    observer.observe(root, { attributes: true, attributeFilter: ['class'] });
}

// ==================== ПОЛУЧАТЕЛЬ ====================
export async function openGiftReceiveScreen(code) {
    log('подарок: открыл подарок', state.userCard?.status !== 'active', state.user);
    const { sheet, close } = openSheet();
    let info;
    const wrapping = readWrapping({ code }).catch(() => undefined);
    try {
        info = await serverCall('giftInfo', { code });
    } catch (e) {
        sheet.innerHTML = `<div class="inv-grab cs-grab"></div><div class="inv-scroll"><div data-app-copy="copy_a37be5c0eac4bb43fc39" class="inv-msg">подарок не найден – возможно, ссылка скопировалась не целиком</div><button data-app-copy="copy_f7838dbabbd5b03ecc56" class="btn btn-outline inv-wide" data-close>закрыть</button></div>`;
        sheet.querySelector('[data-close]').addEventListener('click', close);
        return;
    }
    const fields = await wrapping;
    if (!sheet.isConnected) return;
    if (fields === undefined) {
        sheet.innerHTML = `<div class="inv-grab cs-grab"></div><div class="inv-scroll">
            <div class="inv-msg">не удалось загрузить поздравление</div>
            <button class="btn btn-yellow inv-wide" data-retry>попробовать ещё раз</button>
            <button class="btn btn-outline inv-wide" data-skip>открыть без оформления</button></div>`;
        sheet.querySelector('[data-retry]').onclick = () => openGiftReceiveScreen(code);
        sheet.querySelector('[data-skip]').onclick = () => renderGift(sheet, close, code, info, null);
        return;
    }
    renderGift(sheet, close, code, info, fields);
}

function renderGift(sheet, close, code, info, fields) {
    const name = esc(info.from_name || 'член клуба');
    let action;
    if (info.self) action = `<div data-app-copy="copy_25b0c9ce9a3314786729" class="inv-msg">это твой подарок – отправь ссылку тому, кому даришь карту</div>`;
    else if (info.claimed_by_me) action = `<div data-app-copy="copy_483e8cccda2ecd9048b4" class="inv-msg is-ok">🤍 подарок уже твой – организатор свяжется с тобой, чтобы выпустить карту</div>`;
    else if (info.claimed) action = `<div data-app-copy="copy_1a53e70910028bc087f0" class="inv-msg">этот подарок уже принял другой человек</div>`;
    else if (info.has_card) action = `<div data-app-copy="copy_0569f0f4c405c881d739" class="inv-msg">у тебя уже есть карта интеллигента 🤍 подарок лучше передать тому, у кого её ещё нет</div>`;
    else action = `<button data-app-copy="copy_fb06631ff98435056a4f" class="btn btn-yellow inv-wide" data-claim>принять подарок</button>`;

    if (fields && (!info.claimed || info.claimed_by_me || info.self)) {
        sheet.classList.add('gw-receive');
        sheet.innerHTML = '<div class="inv-grab cs-grab"></div><div class="gw-view"></div>';
        showWrapping(sheet.querySelector('.gw-view'), fields, info.from_name, info.gift_card_type, {
            onOpen(actions) {
                actions.innerHTML = action;
                actions.querySelector('[data-claim]')?.classList.add('gw-main');
                wireClaim(sheet, actions, close, code, () => {
                    info.claimed_by_me = true;
                    renderGift(sheet, close, code, info, fields);
                });
            }
        });
        return;
    }
    // Legacy links and links with a status message can still be used without gift metadata.
    sheet.innerHTML = `<div class="inv-grab cs-grab"></div><div class="inv-scroll">
        <div class="gift-card"><img src="${CARD_IMG}" alt="карта интеллигента"></div>
        <h2><span>${name}</span> дарит тебе карту интеллигента</h2>
        <p class="inv-sub">${info.gift_card_type === 'season' ? 'годовая' : 'бессрочная'} карта главного хайкинг-клуба большой Ялты: все хайки клуба, закрытые события и люди, с которыми хочется идти дальше</p>
        <button type="button" class="inv-card-link" data-what>что даёт карта <span>›</span></button>
        <div class="inv-action">${action}</div></div>`;
    if (!info.self && !info.claimed && !info.has_card) showConfetti();

    sheet.querySelector('[data-what]').addEventListener('click', () => {
        haptic();
        import('./card-sheet.js').then(m => m.openCardSheet({ source: 'подарок' }));
    });
    wireClaim(sheet, sheet.querySelector('.inv-action'), close, code);
}

function wireClaim(sheet, actions, close, code, reread) {
    const claimBtn = actions.querySelector('[data-claim]');
    claimBtn?.addEventListener('click', async () => {
        if (claimBtn.dataset.busy) return;
        claimBtn.dataset.busy = '1';
        const replay = sheet.querySelector('.gw-link');
        if (replay) replay.disabled = true;
        haptic();
        setUiCopy(claimBtn, ["copy_34799fbaf63847dcefc4", 'принимаем…']);
        try {
            await serverCall('giftClaim', { code });
            log('подарок: принял', true, state.user);
            showConfetti();
            if (!sheet.isConnected) return;
            if (replay && reread) {
                replay.disabled = false;
                replay.textContent = 'перечитать поздравление';
                replay.onclick = reread;
            }
            actions.innerHTML = `
                <div data-app-copy="copy_db309363ec523011a4c1" class="inv-msg is-ok">🎉 карта твоя!</div>
                <p data-app-copy="copy_36f5866435896777514f" class="inv-sub">организатор свяжется с тобой, чтобы выпустить карту. а пока загляни в календарь – там ближайшие хайки</p>
                <button data-app-copy="copy_a83539dd668af2bdec24" class="btn btn-outline inv-wide" data-close>отлично</button>`;
            sheet.querySelector('[data-close]').addEventListener('click', close);
        } catch (e) {
            setUiCopy(claimBtn, ["copy_fb06631ff98435056a4f", 'принять подарок']);
            if (replay) replay.disabled = false;
            delete claimBtn.dataset.busy;
            alert(e.message || 'не получилось принять подарок, попробуй ещё раз');
        }
    });
}
