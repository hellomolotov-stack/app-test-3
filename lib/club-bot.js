'use strict';
const crypto = require('node:crypto');
const { hookKey, services, control, HOOK } = require('./club-bot-store');
const { dialog } = require('./club-dialog');
const { pending } = require('./club-support');
const same = (given, expected) => typeof given === 'string' && expected && Buffer.byteLength(given) === Buffer.byteLength(expected)
    && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected));

async function monitor(s) {
    const [info, rows, issues] = await Promise.all([s.telegram('getWebhookInfo'), pending(s), s.read('clubBot/issues')]);
    const day = new Date().toISOString().slice(0,10);
    const alerts = [];
    if (info.url !== HOOK) alerts.push('нет подключения к обработчику клуба');
    if (info.pending_update_count > 0) alerts.push('в очереди Telegram — ' + info.pending_update_count);
    if (info.last_error_date * 1000 > Date.now() - 86400000) alerts.push('Telegram сообщил об ошибке доставки за сутки');
    if (issues) alerts.push('требуют проверки — ' + Object.keys(issues).length);
    if (rows.length) alerts.push('вопросов без пересылки — ' + rows.length + ', проверь /inbox');
    if (alerts.length && await s.claim('clubBot/alerts/' + day, Date.now())) {
        await s.send(s.admin, '⚠️ проверка бота\n' + alerts.join('\n'));
    }
    await s.put('clubBot/lastCheck', { at: Date.now(), issues: alerts.length });
}

async function processUpdate(s, update) {
    const query = update.callback_query;
    const msg = query ? query.message : update.message;
    const user = query ? query.from : msg?.from;
    if (!Number.isSafeInteger(update.update_id) || !user?.id || msg?.chat?.type !== 'private' || msg.chat.id !== user.id || user.is_bot) return;
    const since = await s.read('clubBot/activeSince');
    if (!since) throw new Error('inactive');
    const path = 'clubBot/updates/' + update.update_id;
    if (!await s.claim(path, { at: Date.now(), state: 'processing' })) return;
    try {
        // No historical replies, subscriptions, cash operations or broadcasts on activation.
        const old = !query && msg.date < since;
        const probe = String(user.id) === s.admin && ['/start', '/stats'].includes(msg.text)
            && msg.date > Date.now()/1000 - 3600;
        if ((old && !probe) || (query && msg.date < since && Date.now()/1000 - since < 60)) {
            await s.patch('', { [path + '/state']: 'held', ['clubBot/issues/' + update.update_id]: { reason: 'held', update } });
            return;
        }
        await dialog(s, update);
        await s.patch(path, { state: 'done', finished: Date.now() });
    } catch (e) {
        // Preserve failed updates for manual inspection. Never repeat an uncertain send.
        await s.patch('', { [path + '/state']: 'failed', ['clubBot/issues/' + update.update_id]: { reason: 'failed', update } });
        throw e;
    }
}
async function handle(req, res, token, access, admin) {
    res.setHeader('Cache-Control', 'no-store');
    if (process.env.VERCEL_ENV !== 'production' || !token || !admin) return res.status(404).end();
    const s = services(token, access, admin);
    try {
        if (req.query.club === 'monitor' && req.method === 'GET') {
            const key = process.env.CRON_SECRET;
            if (!key || !same(req.headers.authorization, 'Bearer ' + key)) return res.status(401).end();
            await monitor(s);
        } else if (req.method === 'POST' && req.query.club === 'control') {
            const result = await control(s, token, req.body?.nonce || '');
            return result ? res.status(200).json(result) : res.status(403).end();
        } else if (req.method === 'POST' && req.query.club === 'webhook') {
            if (!same(req.headers['x-telegram-bot-api-secret-token'], hookKey(token))) return res.status(403).end();
            await processUpdate(s, req.body || {});
        } else return res.status(405).end();
        return res.status(200).json({ ok: true });
    } catch { return res.status(503).json({ ok: false }); }
}
module.exports = { handle, processUpdate, monitor };
