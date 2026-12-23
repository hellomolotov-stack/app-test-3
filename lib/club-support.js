'use strict';
const crypto = require('node:crypto');
const second = () => Math.floor(Date.now() / 1000);
const valid = id => /^[1-9]\d{0,15}$/.test(String(id));

async function forward(s, user, key, text, via) {
    const uid = String(user.id);
    if (!valid(uid) || !/^\d{13,16}$/.test(key) || !text || text.length > 3400) throw new Error('invalid question');
    const path = 'support_messages/' + uid + '/' + key;
    const ticket = 'clubBot/tickets/' + uid + '/' + key;
    const msg = { from: 'user', ts: second(), first_name: user.first_name || '', username: user.username || '',
        text, via, forwarded: false };
    if (!await s.claim(ticket, { at: second(), state: 'saving' })) {
        return (await s.read(ticket))?.state === 'sent';
    }
    await s.put(path, msg);
    await s.patch(ticket, { state: 'sending' });
    return deliver(s, uid, key, msg);
}

async function deliver(s, uid, key, msg) {
    const path = 'support_messages/' + uid + '/' + key;
    const ticket = 'clubBot/tickets/' + uid + '/' + key;
    const label = [msg.first_name, msg.username ? '@' + msg.username : ''].filter(Boolean).join(' ') || uid;
    const date = new Date(msg.ts * 1000).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' });
    const header = '💬 ' + label.slice(0, 150) + (msg.via === 'bot' ? ' из бота' : ' из приложения');
    const body = header + '\n' + date + '\n\n' + msg.text + '\n\n↩ ответь на это сообщение, чтобы написать человеку';
    const sent = await s.send(s.admin, body);
    if (!Number.isSafeInteger(sent?.message_id)) throw new Error('delivery not confirmed');
    await s.patch('', {
        ['clubBot/replies/' + sent.message_id]: { uid, key },
        [path + '/forwarded']: true,
        [ticket + '/state']: 'sent',
        [ticket + '/message']: sent.message_id
    });
    return true;
}

async function appSupport(s, user, body, res) {
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    if (!text || text.length > 3400 || !valid(user.id) || typeof body.requestId !== 'string' || !/^[0-9a-f]{32}$/.test(body.requestId || '')) {
        return res.status(400).json({ ok: false });
    }
    try {
        // Requests with the same ID share a server timestamp, including a retry after a lost response.
        const base = 'clubBot/requests/' + user.id + '/';
        const path = base + body.requestId;
        let key = await s.read(path);
        if (!key) {
            const slot = 'clubBot/rate/' + user.id + '/' + Math.floor(Date.now() / 3000);
            if (!await s.claim(slot, true)) return res.status(429).json({ ok: false });
            key = String(Date.now()) + String(crypto.randomInt(100, 1000));
            if (!await s.claim(path, key)) key = await s.read(path);
        }
        const ok = await forward(s, user, key, text, 'app');
        return res.status(ok ? 200 : 503).json({ ok });
    } catch { return res.status(503).json({ ok: false }); }
}

// Only an explicit owner command may replay a missed question. Never send an
// automatic reply to the participant or infer the recipient from quoted text.
async function pending(s) {
    const all = await s.read('support_messages') || {};
    const rows = [];
    for (const [uid, thread] of Object.entries(all)) {
        if (!valid(uid)) continue;
        for (const [key, msg] of Object.entries(thread || {})) {
            if (/^\d{13,16}$/.test(key) && msg?.from === 'user' && !msg.forwarded &&
                typeof msg.text === 'string' && msg.text.length <= 3400 && Number.isFinite(msg.ts)) {
                rows.push({ uid, key, msg });
            }
        }
    }
    return rows;
}

async function inbox(s) {
    const rows = await pending(s);
    let count = 0;
    for (const { uid, key, msg } of rows.slice(0, 5)) {
        const ticket = 'clubBot/tickets/' + uid + '/' + key;
        const old = await s.db(ticket);
        if (old.value?.state === 'sent' || (old.value && second() - old.value.at < 120)) continue;
        if (!old.etag || !await s.db(ticket, 'PUT', { at: second(), state: 'sending' }, old.etag)) continue;
        await deliver(s, uid, key, msg);
        count++;
    }
    await s.send(s.admin, 'вопросов без отметки о доставке на момент проверки — ' + rows.length + '\nпередано сейчас — ' + count);
}

async function reply(s, message) {
    const id = message.reply_to_message?.message_id;
    if (String(message.from.id) !== s.admin || !Number.isSafeInteger(id)) return;
    const ref = await s.read('clubBot/replies/' + id);
    if (!valid(ref?.uid)) return s.send(s.admin, 'это сообщение не связано с вопросом, ответ никому не отправлен');
    const key = String(Date.now());
    const path = 'support_messages/' + ref.uid + '/' + key;
    const text = message.text;
    if (!text || text.length > 3900) return s.send(s.admin, 'раздели ответ на несколько коротких сообщений');
    await s.put(path, { from: 'admin', text, ts: second(), notified: false, read_by_user: false });
    let delivered = false;
    try {
        await s.send(ref.uid, '💬 ответ организаторов\n\n' + text + '\n\nможно ответить прямо здесь');
        delivered = true;
    } catch { /* saved to the in-app conversation */ }
    if (delivered) await s.patch(path, { notified: true, via_bot: true });
    await s.send(s.admin, delivered ? 'ответ отправлен в Telegram и сохранён в приложении' :
        'ответ сохранён в приложении, доставку в Telegram подтвердить не удалось');
}

module.exports = { forward, appSupport, pending, inbox, reply };
