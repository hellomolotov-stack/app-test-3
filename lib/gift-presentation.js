// The original gift link and claim stay with Apps Script. Only the wrapping is stored here.
const isPlan = value => value === 'season' || value === 'permanent';
const isCode = value => typeof value === 'string' && /^[a-z0-9]{8,64}$/.test(value);
const isInvoice = value => (typeof value === 'string' || Number.isSafeInteger(value)) && /^[1-9]\d{0,19}$/.test(value);
const holidayStart = Date.parse('2026-12-01T00:00:00+03:00');
const holidayEnd = Date.parse('2027-01-11T00:00:00+03:00');

function presentation({ design, name = '', note = '' }) {
    if (design !== 'letter' && design !== 'ribbon') return null;
    if (typeof name !== 'string' || name.length > 22 || /[\r\n]/.test(name)) return null;
    if (typeof note !== 'string' || note.length > 120) return null;
    return { design, name: name.trim(), note: note.trim() };
}

async function save(uid, body, res, { DB, read, getAccessToken }) {
    const { inv, plan } = body;
    const fields = presentation(body);
    if (!isInvoice(inv) || Object.hasOwn(body, 'code') || !isPlan(plan) || !fields) {
        return res.status(400).json({ error: 'invalid gift' });
    }
    const token = await getAccessToken();
    const payment = await read(`pending_payments/${inv}`, token);
    if (payment?.card_type !== 'gift' || String(payment.user_id) !== uid || payment.gift_card_type !== plan ||
        payment.completed !== false || payment.gift_code) {
        return res.status(409).json({ error: 'gift unavailable' });
    }

    // Create once. Retrying a timed-out request with exactly the same data is safe.
    const path = `giftPresentation/${inv}`;
    const record = { ownerId: uid, plan, ...fields };
    const response = await fetch(`${DB}/${path}.json`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'If-Match': 'null_etag' },
        body: JSON.stringify({ ...record, savedAt: Date.now() }),
        signal: AbortSignal.timeout(6000),
    });
    if (response.status === 412) {
        const existing = await read(path, token);
        if (!Object.keys(record).every(key => record[key] === existing?.[key])) {
            return res.status(409).json({ error: 'gift unavailable' });
        }
    } else if (!response.ok) {
        throw new Error('gift write failed');
    }
    return res.status(200).json({ ok: true });
}

async function load(uid, body, res, { read, getAccessToken }) {
    const byCode = Object.hasOwn(body, 'code');
    if (byCode === Object.hasOwn(body, 'inv') || !(byCode ? isCode(body.code) : isInvoice(body.inv))) {
        return res.status(400).json({ error: 'invalid gift' });
    }
    const token = await getAccessToken();
    const empty = () => res.status(200).json({ presentation: null });

    // Only the sender can look up an invoice. A gift link works for its holder until
    // redemption, then only for the sender and the recipient who claimed it.
    const byLink = byCode ? await read(`gifts/${body.code}`, token) : null;
    const inv = byCode ? byLink?.inv_id : body.inv;
    if (!isInvoice(inv)) return empty();
    const payment = await read(`pending_payments/${inv}`, token);
    if (payment?.card_type !== 'gift' || payment.completed !== true || !isPlan(payment.gift_card_type) ||
        !isCode(payment.gift_code)) return empty();
    const owner = String(payment.user_id || '');
    if (!owner || (byCode ? payment.gift_code !== body.code : owner !== uid)) return empty();

    const gift = byLink || await read(`gifts/${payment.gift_code}`, token);
    if (!gift || String(gift.inv_id) !== String(inv) || String(gift.from_id) !== owner ||
        gift.gift_card_type !== payment.gift_card_type) return empty();
    if (gift.claimed_by && owner !== uid && String(gift.claimed_by) !== uid) return empty();

    const record = await read(`giftPresentation/${inv}`, token);
    if (record?.ownerId !== owner || record.plan !== payment.gift_card_type) return empty();
    const fields = presentation(record);
    if (!fields) return empty();
    // A delayed return from checkout or reopening a gift must not change its wrapping.
    const newYear = record.savedAt >= holidayStart && record.savedAt < holidayEnd ? 2027 : null;
    return res.status(200).json({ presentation: { ...fields, newYear } });
}

module.exports = async function giftPresentation(user, body, res, db) {
    try {
        const action = body.action === 'gift_save' ? save : load;
        return await action(String(user.id), body, res, db);
    } catch {
        // Database errors can contain a personal link or invoice. Do not log them.
        return res.status(502).json({ error: 'gift service unavailable' });
    }
};
