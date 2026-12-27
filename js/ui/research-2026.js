import { tg } from '../utils.js';
import { timeoutSignal } from '../net.js';
import { ensureCanMessage } from './notify-optin.js';

const bell = '<svg class="cf-research-bell" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.2 10a6.8 6.8 0 0 1 13.6 0c0 4.2 2.2 5.3 2.2 6.6 0 .7-.6 1.2-1.4 1.2H4.4c-.8 0-1.4-.5-1.4-1.2C3 15.3 5.2 14.2 5.2 10Z"/><path d="M9.7 20.5a3.1 3.1 0 0 0 4.6 0M12 3V1.8"/></svg>';

export function researchDay(i) {
    return `<span class="cf-d cf-print" data-w="${i}"><span role="img" aria-label="исследование">🔎</span></span>`;
}

export function researchCard(i) {
    return `<button type="button" class="cf-card cf-research" data-i="${i}" aria-label="исследование «Человеческий опыт 2026», сообщить о выходе">
        <span class="cf-bg"></span><span class="cf-tag">исследование</span>
        <span class="cf-tbar">${bell}<span class="cf-tlab" aria-live="polite"></span><i class="cf-sw"></i></span>
    </button>`;
}

async function subscription(initData, on) {
    const r = await fetch('/api/me', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ initData, action: 'research_2026', on }),
        signal: timeoutSignal(10000),
    });
    const result = r.ok && await r.json();
    if (typeof result.on !== 'boolean') throw new Error('research subscription unavailable');
    return result.on;
}

function message(text) {
    const el = document.createElement('div');
    el.className = 'ef-toast';
    el.setAttribute('role', 'status');
    el.textContent = text;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 3500);
}

// Повторный рендер календаря во время запроса подхватывает ту же операцию.
let current;
export function bindResearch(card) {
    const initData = tg?.initData;
    if (!current || current.initData !== initData) current = { initData, on: null };
    const session = current;
    function paint() {
        if (session !== current) return;
        const el = card.isConnected ? card : document.querySelector('.cf-research');
        if (!el) return;
        el.classList.toggle('is-on', session.on === true);
        el.disabled = !!session.busy;
        el.setAttribute('aria-busy', String(el.disabled));
        if (session.on === null) el.removeAttribute('aria-pressed');
        else el.setAttribute('aria-pressed', String(session.on));
        el.querySelector('.cf-tlab').textContent = session.busy ? 'секунду…'
            : session.on === null && initData ? 'проверить подписку'
            : session.on ? 'сообщим о выходе' : 'сообщить о выходе';
    }
    async function sync(change) {
        if (session.busy) return;
        if (!initData) return message('открой приложение в Telegram');
        session.busy = true;
        paint();
        try {
            if (change && !session.on && !(await ensureCanMessage('research_2026'))) {
                message('разреши боту присылать сообщения в Telegram');
                return;
            }
            session.on = await subscription(initData, change ? !session.on : undefined);
        } catch {
            if (change) message('не удалось сохранить подписку, попробуй ещё раз');
        } finally {
            session.busy = false;
            paint();
        }
    }
    paint();
    if (session.on === null && initData) sync(false);
    return () => sync(session.on !== null);
}
