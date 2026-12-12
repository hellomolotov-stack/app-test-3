import { meCall } from '../net.js';

const bell = '<svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 10a7 7 0 0 1 14 0c0 5 2 6 2 7H3c0-1 2-2 2-7M10 21h4"/></svg>';

function notice(text) {
    document.querySelector('.next-hike-notice')?.remove();
    const el = document.createElement('div');
    el.className = 'next-hike-notice';
    el.setAttribute('role', 'status');
    el.textContent = text;
    document.body.append(el);
    setTimeout(() => el.remove(), 4500);
}

export function mountNextHike(panel, date, previous) {
    if (previous?.dataset.date === date) {
        panel.append(previous);
        return;
    }
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'next-hike-toggle';
    button.dataset.date = date;
    panel.append(button);
    let status = '', error = false;

    function render() {
        const on = status === 'notify';
        button.innerHTML = error ? 'повторить проверку напоминания' : on ? '✓ напоминание включено'
            : status === 'sent' ? '✓ напоминание отправлено' : bell + 'пойду в следующий раз';
        button.setAttribute('aria-pressed', String(on));
        button.setAttribute('aria-label', error || status === 'sent' ? button.textContent :
            on ? 'отключить напоминание' : 'пойду в следующий раз, напомнить об открытии записи');
        button.disabled = !error && status === 'sent';
    }

    async function sync(choice) {
        button.disabled = true;
        button.setAttribute('aria-busy', 'true');
        try {
            const result = await meCall('next_hike', { date, choice }, 12000);
            status = result.status;
            error = false;
            if (choice !== undefined && button.isConnected) {
                notice(status === 'notify'
                    ? 'сообщим в Телеграм, когда откроется запись на следующий хайк'
                    : 'напоминание отключено');
            }
        } catch {
            error = true;
            if (choice !== undefined && button.isConnected) notice('не удалось подтвердить изменение');
        } finally {
            button.removeAttribute('aria-busy');
            render();
        }
    }

    button.onclick = () => sync(error ? undefined : status === 'notify' ? null : 'notify');
    render();
    sync();
}
