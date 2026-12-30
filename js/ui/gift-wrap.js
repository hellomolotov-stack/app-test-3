import { meCall } from '../net.js';
import { haptic } from '../utils.js';
import { giftArt, holidayYear, setGiftName, wireUnwrap } from './gift-art.js';

const titleForGift = plan => (plan === 'season' ? 'годовая' : 'бессрочная') + ' карта интеллигента';

export function composerHtml(season, permanent) {
    return `<div class="gw-editor">
        <button type="button" class="gw-sample" data-view aria-label="посмотреть подарок"></button>
        <div class="gw-designs" role="group" aria-label="упаковка">
            <button type="button" data-design="letter" aria-pressed="true">конверт</button>
            <button type="button" data-design="ribbon" aria-pressed="false">лента</button>
        </div>
        <div class="gw-fields">
            <label>кому<input name="giftName" autocomplete="off" maxlength="22" aria-label="имя получателя" placeholder="имя"></label>
            <textarea name="giftNote" maxlength="120" rows="2" aria-label="поздравление" placeholder="напиши пару слов"></textarea>
        </div>
        <button type="button" data-preview class="gw-link"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M2 12Q6 4 12 4T22 12Q18 20 12 20T2 12Z"/><circle cx="12" cy="12" r="3.5"/></svg>как увидит получатель</button>
        <div class="cs-plans">
            <button type="button" class="cs-plan is-on" aria-pressed="true" data-plan="season"><small>на год</small><b>${season}</b></button>
            <button type="button" class="cs-plan" aria-pressed="false" data-plan="permanent"><small>навсегда</small><b>${permanent}</b></button>
        </div>
        <p class="gw-hint">после оплаты получишь ссылку. подарок для тех, у кого ещё нет карты</p>
    </div>`;
}

export function mountComposer(sheet, sender, initialDesign = 'letter') {
    const editor = sheet.querySelector('.gw-editor');
    const sample = editor.querySelector('[data-view]');
    const name = editor.querySelector('[name="giftName"]');
    const note = editor.querySelector('[name="giftNote"]');
    let design = initialDesign === 'ribbon' ? 'ribbon' : 'letter';
    const current = () => ({ design, name: name.value.trim(), note: note.value.trim() });
    const paint = () => {
        sample.innerHTML = giftArt(design);
        setGiftName(sample, name.value);
        sheet.dataset.pack = design;
        editor.querySelectorAll('[data-design]').forEach(b => b.setAttribute('aria-pressed', b.dataset.design === design));
    };
    editor.querySelectorAll('[data-design]').forEach(b => b.onclick = () => {
        if (design === b.dataset.design) return;
        design = b.dataset.design;
        haptic();
        paint();
    });
    name.oninput = () => setGiftName(sample, name.value);
    const preview = editor.querySelector('[data-preview]');
    sample.onclick = preview.onclick = () => {
        haptic();
        const view = document.createElement('div');
        view.className = 'gw-view';
        sheet.classList.add('gw-preview');
        sheet.append(view);
        const plan = editor.querySelector('.cs-plan.is-on').dataset.plan;
        const back = () => {
            view.remove();
            sheet.classList.remove('gw-preview');
            preview.focus({ preventScroll: true });
        };
        showWrapping(view, { ...current(), newYear: holidayYear() }, sender, plan, { back });
    };
    paint();
    return current;
}

// Saving is mandatory before opening the payment URL. Neither the link, Telegram
// share text nor Robokassa's payload carries the personal greeting.
export async function saveWrapping(payment, fields, plan) {
    const id = new URL(payment.url).searchParams.get('InvId');
    const inv = String(payment.inv_id || id || '');
    if (!inv || (id && id !== inv)) throw new Error('gift invoice mismatch');
    const result = await meCall('gift_save', { inv, ...fields, plan }, 15000);
    if (result?.ok !== true) throw new Error('gift not saved');
}

export async function readWrapping(lookup) {
    const result = await meCall('gift_read', lookup, 10000);
    if (!result || !Object.hasOwn(result, 'presentation')) throw new Error('gift unavailable');
    return result.presentation;
}

// Preview and receipt use the same rendering. Only the receipt has a claim handler.
export function showWrapping(view, fields, sender, plan, { back, onOpen }) {
    const { design, name, note, newYear } = fields;
    const title = newYear === 2027 ? 'с Новым годом!' : 'это тебе!';
    const action = design === 'letter' ? 'достать карту' : 'развязать ленту';
    view.classList.remove('gw-open');
    view.innerHTML = `<button type="button" class="gw-object" aria-label="${action}">${giftArt(design, newYear)}</button>
        <div class="gw-body">
            <div class="gw-from"></div><h2></h2><p class="gw-message"></p>
            <div class="gw-action"><button type="button" class="btn btn-yellow gw-main" data-unwrap>${action}</button></div>
            ${back ? '<button type="button" class="gw-link" data-back>к оформлению</button>' : ''}
        </div>`;
    view.scrollTop = 0;
    const area = view.querySelector('.gw-object');
    const heading = view.querySelector('h2');
    const message = view.querySelector('.gw-message');
    const actions = view.querySelector('.gw-action');
    setGiftName(area, name);
    view.querySelector('.gw-from').textContent = 'дарит ' + (sender || 'член клуба');
    heading.textContent = (name ? name + ', ' : '') + title;
    message.textContent = note || titleForGift(plan);
    if (back) view.querySelector('[data-back]').onclick = back;
    const reveal = () => {
        if (area.disabled) return;
        area.disabled = true;
        view.querySelector('[data-unwrap]').disabled = true;
        view.classList.add('gw-open');
        haptic();
        // Do not turn a double tap on the wrapping into claiming a gift.
        setTimeout(() => {
            if (!view.isConnected || !area.isConnected) return;
            heading.textContent = titleForGift(plan);
            message.textContent = 'хайки клуба без покупки билетов, встречи в городе и маршруты для самостоятельных хайков';
            if (back) {
                const button = view.querySelector('[data-back]');
                button.className = 'btn btn-yellow gw-main';
                actions.replaceChildren(button);
            } else {
                onOpen(actions);
            }
            const replay = document.createElement('button');
            replay.type = 'button';
            replay.className = 'gw-link';
            replay.textContent = 'открыть ещё раз';
            replay.onclick = () => showWrapping(view, fields, sender, plan, { back, onOpen });
            actions.after(replay);
            view.scrollTop = 0;
        }, 670);
    };
    wireUnwrap(area, reveal);
    view.querySelector('[data-unwrap]').onclick = reveal;
}
