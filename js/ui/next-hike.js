import { meCall } from '../net.js';

const bell = '<svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 10a7 7 0 0 1 14 0c0 5 2 6 2 7H3c0-1 2-2 2-7M10 21h4"/></svg>';

export function mountNextHike(panel, date, previous) {
    const chip = panel.querySelector('.spots-counter-chip');
    const row = chip?.parentElement || document.createElement('div');
    row.className = 'next-hike-row';
    row.style.cssText = '';
    if (!chip) panel.prepend(row);
    if (previous?.dataset.date === date) {
        row.append(previous);
        panel.append(previous.details);
        return;
    }
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'next-hike-toggle';
    button.dataset.date = date;
    button.setAttribute('aria-expanded', 'false');
    const details = document.createElement('div');
    button.details = details;
    details.className = 'next-hike-details';
    details.hidden = true;
    details.setAttribute('aria-live', 'polite');
    row.append(button);
    panel.append(details);
    let status = '', busy = false, error = false;
    function action(text, task, primary = false) {
        const el = document.createElement('button');
        el.type = 'button';
        el.textContent = text;
        el.onclick = task;
        if (primary) el.className = 'next-primary';
        details.append(el);
    }
    function render() {
        button.innerHTML = status === 'notify' ? '✓ напомним' : status === 'sent' ? '✓ отправлено'
            : status === 'skip' ? '✓ в другой раз' : bell + 'в другой раз';
        button.classList.toggle('is-saved', !!status);
        details.replaceChildren();
        const p = document.createElement('p');
        details.append(p);
        if (busy) { p.textContent = 'секунду…'; return; }
        if (error) {
            p.textContent = 'не удалось проверить отметку';
            action('обновить', () => sync());
            return;
        }
        if (status === 'notify') {
            p.textContent = 'напишем один раз в Telegram, когда откроется запись на следующий хайк';
            action('отключить напоминание', () => sync('skip'));
        } else if (status === 'sent') {
            p.textContent = 'напоминание уже отправлено';
        } else {
            p.textContent = 'в этот раз не можешь? напомнить в Telegram, когда откроется запись на следующий хайк?';
            action('напомнить о записи', () => sync('notify'), true);
        }
        action(status ? (status === 'notify' ? 'убрать отметку и напоминание' : 'убрать отметку') : 'просто отметить, что не могу',
            () => sync(status ? null : 'skip'));
    }
    function toggle() {
        details.hidden = !details.hidden;
        button.setAttribute('aria-expanded', String(!details.hidden));
    }
    async function sync(choice) {
        if (busy) return;
        busy = true;
        render();
        try {
            const result = await meCall('next_hike', { date, choice }, 12000);
            status = result.status;
            error = false;
            if (choice !== undefined && !details.hidden) { toggle(); button.focus({ preventScroll: true }); }
        } catch { error = true; }
        finally { busy = false; render(); }
    }
    button.onclick = toggle;
    sync();
}
