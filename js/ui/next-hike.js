import { state } from '../state.js';
import { meCall } from '../net.js';

const bell = '<svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 10a7 7 0 0 1 14 0c0 5 2 6 2 7H3c0-1 2-2 2-7M10 21h4"/></svg>';

function notice(title, description = '', failed = false) {
    document.querySelector('.next-hike-notice')?.remove();
    const el = document.createElement('div');
    el.className = 'next-hike-notice';
    el.setAttribute('role', 'status');
    const icon = document.createElement('i');
    icon.setAttribute('aria-hidden', 'true');
    icon.innerHTML = failed ? '!' : '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 4 4 10-10"/></svg>';
    const copy = document.createElement('div');
    const heading = document.createElement('b');
    heading.textContent = title;
    copy.append(heading);
    if (description) {
        const detail = document.createElement('small');
        detail.textContent = description;
        copy.append(detail);
    }
    el.append(icon, copy);
    document.body.append(el);
    setTimeout(() => el.remove(), 4500);
}

// A single request drives both controls, even if the home screen remounts during a save.
const pending = new Set();
const controls = new WeakMap();

async function sync(key, date, choice) {
    if (pending.has(key)) return;
    const paint = value => {
        let visible = false;
        for (const button of document.querySelectorAll('.next-hike-toggle')) {
            const control = controls.get(button);
            if (control?.key !== key) continue;
            control.render(value);
            visible = true;
        }
        return visible;
    };
    pending.add(key);
    paint({ busy: true });
    try {
        const { status } = await meCall('next_hike', { date, choice }, 12000);
        const visible = paint({ status });
        if (choice !== undefined && visible) {
            if (status === 'notify') notice('напоминание включено', 'напишем в Телеграм, когда откроется запись на следующий хайк');
            else notice('напоминание отключено');
        }
    } catch {
        if (paint({ error: true }) && choice !== undefined) notice('не удалось подтвердить изменение', '', true);
    } finally {
        pending.delete(key);
    }
}

export function mountNextHike(panel, date, previous) {
    const key = state.user.id + '/' + date;
    if (previous && controls.get(previous)?.key === key) {
        panel.append(previous);
        return;
    }
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'next-hike-toggle';
    button.dataset.date = date;
    panel.append(button);
    let status = '', error = false;

    function render(value) {
        button.disabled = !!value.busy;
        button.setAttribute('aria-busy', String(!!value.busy));
        if (value.busy && button.hasChildNodes()) return;
        status = value.status || '';
        error = !!value.error;
        const on = status === 'notify';
        button.innerHTML = error ? 'повторить проверку напоминания' : on ? '✓ напоминание включено'
            : status === 'sent' ? '✓ напоминание отправлено' : bell + 'пойду в следующий раз';
        button.setAttribute('aria-pressed', String(on));
        button.setAttribute('aria-label', error || status === 'sent' ? button.textContent :
            on ? 'отключить напоминание' : 'пойду в следующий раз, напомнить об открытии записи');
        button.disabled = !!value.busy || status === 'sent';
    }

    controls.set(button, { key, render });
    button.onclick = () => sync(key, date, error ? undefined : status === 'notify' ? null : 'notify');
    render({ busy: true });
    sync(key, date);
}
