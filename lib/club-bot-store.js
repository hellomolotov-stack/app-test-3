'use strict';
const crypto = require('node:crypto');
const DB = 'https://hiking-club-app-b6c7c-default-rtdb.europe-west1.firebasedatabase.app';
const BASE = 'https://app-test-3-delta.vercel.app';
const HOOK = BASE + '/api/tg-auth?club=webhook';
const hash = s => crypto.createHash('sha256').update(s).digest('hex');
const hookKey = token => crypto.createHmac('sha256', token).update('club-bot-webhook-v1').digest('hex');

function services(token, access, admin, request = fetch) {
    async function db(path, method = 'GET', value, match) {
        const headers = { Authorization: 'Bearer ' + await access(), 'Content-Type': 'application/json' };
        if (match) headers['if-match'] = match;
        if (method === 'GET') headers['X-Firebase-ETag'] = 'true';
        const r = await request(DB + '/' + path + '.json', {
            headers, method, body: JSON.stringify(value), signal: AbortSignal.timeout(6000)
        });
        if (r.status === 412) return null;
        if (!r.ok) throw new Error('database unavailable');
        return { value: await r.json(), etag: r.headers.get('etag') };
    }
    async function telegram(method, params = {}) {
        const multipart = params instanceof FormData;
        const r = await request('https://api.telegram.org/bot' + token + '/' + method, {
            method: 'POST', headers: multipart ? {} : { 'Content-Type': 'application/json' },
            body: multipart ? params : JSON.stringify(params), signal: AbortSignal.timeout(7000)
        });
        const result = await r.json();
        if (!r.ok || !result.ok) throw Object.assign(new Error('telegram rejected'), { code: result.error_code || r.status });
        return result.result;
    }
    return {
        admin, db, telegram,
        async sendQr(uid, url) {
            const qr = require('../assets/vendor/qrcode-generator')(0, 'M');
            qr.addData(url);
            qr.make();
            const gif = Buffer.from(qr.createDataURL(9).split(',')[1], 'base64');
            const data = new FormData();
            data.append('chat_id', uid);
            data.append('document', new Blob([gif], { type: 'image/gif' }), 'card.gif');
            data.append('caption', 'покажи QR кассиру магазина');
            return telegram('sendDocument', data);
        },
        read: async path => (await db(path)).value,
        put: (path, value) => db(path, 'PUT', value),
        patch: (path, value) => db(path, 'PATCH', value),
        claim: async (path, value) => !!await db(path, 'PUT', value, 'null_etag'),
        send: (chat_id, text, reply_markup) => telegram('sendMessage', {
            chat_id, text, reply_markup, link_preview_options: { is_disabled: true }
        })
    };
}

// The operator grants one action in a server-only database path. No arbitrary
// destination, bot token, Telegram method or message can be supplied by HTTP.
async function control(s, token, nonce) {
    if (typeof nonce !== 'string' || !/^[a-f0-9]{64}$/.test(nonce)) return null;
    const path = 'clubBot/control/' + hash(nonce);
    const { value, etag } = await s.db(path);
    if (!etag || !value || !['inspect', 'activate', 'disable'].includes(value.action) ||
        !Number.isSafeInteger(value.expires) || value.expires < Date.now() || value.expires > Date.now() + 120000) return null;
    if (!await s.db(path, 'PUT', null, etag)) return null;
    const me = await s.telegram('getMe');
    const info = await s.telegram('getWebhookInfo');
    const ours = info.url === HOOK;
    const result = { username: me.username, botId: me.id, cronConfigured: !!process.env.CRON_SECRET, target: !info.url ? 'none' : ours ? 'club' : 'other',
        pending: info.pending_update_count, lastError: info.last_error_date || null };
    if (value.action === 'inspect') {
        const env = process.env;
        result.cashier = { mode: env.DC_LOYALTY_MODE || 'off',
            configured: env.DC_CASHIER_BOT_KEY?.length >= 32 && env.DC_CARD_SIGNING_KEY?.length >= 32 };
        if (result.cashier.configured) {
            const staff = await require('./club-cashier').call(s.admin, 'staff_ids').catch(() => null);
            result.cashier.staffReadable = !!staff;
        }
        return result;
    }
    if (!me.is_bot || !['yaltahiking_bot', 'yaltahiking_app'].includes(me.username) ||
        String(me.id) !== String(value.botId) || (info.url && !ours)) return { ...result, refused: true };
    if (value.action === 'disable') {
        if (ours) await s.telegram('deleteWebhook', { drop_pending_updates: false });
        return { ...result, disabled: ours };
    }
    if (!ours) {
        if (info.pending_update_count !== value.pending) return { ...result, refused: true };
        await s.put('clubBot/activeSince', Math.floor(Date.now() / 1000));
    }
    // Reapplying the same target also refreshes the webhook secret after token rotation.
    await s.telegram('setWebhook', { url: HOOK, secret_token: hookKey(token),
        allowed_updates: ['message', 'callback_query'], max_connections: 1, drop_pending_updates: false });
    const check = await s.telegram('getWebhookInfo');
    return { ...result, active: check.url === HOOK, pending: check.pending_update_count };
}

module.exports = { services, control, hookKey, HOOK };
