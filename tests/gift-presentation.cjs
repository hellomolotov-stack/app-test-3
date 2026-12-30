const assert = require('node:assert/strict');

// Test the real dispatch and validation with local stand-ins for Telegram and Firebase.
process.env.TELEGRAM_BOT_TOKEN = 'fixture';
const identities = { sender: 11, friend: 22, other: 33 };
const auth = require.resolve('../api/tg-auth');
const content = require.resolve('../api/club-content');
require.cache[auth] = { loaded: true, exports: {
    verifyInitData: key => identities[key] ? { id: identities[key] } : null,
} };
require.cache[content] = { loaded: true, exports: { getAccessToken: async () => 'fixture' } };

const db = new Map();
let writes = 0, requests = 0, fail = false;
global.fetch = async (url, opts) => {
    requests++;
    const key = new URL(url).pathname.slice(1, -5);
    assert.equal(opts.headers.Authorization, 'Bearer fixture');
    if (fail) throw new Error('private database path: ' + key);
    if (opts.method === 'PUT') {
        assert.match(key, /^giftPresentation\/\d+$/);
        assert.equal(opts.headers['If-Match'], 'null_etag');
        if (db.has(key)) return { ok: false, status: 412 };
        db.set(key, JSON.parse(opts.body));
        writes++;
    }
    return Response.json(db.get(key) || null);
};
const me = require('../api/me');
async function request(initData, body, status = 200) {
    const res = {
        setHeader(name, value) { assert.equal(name, 'Cache-Control'); assert.equal(value, 'no-store'); },
        status(code) { this.code = code; return this; },
        json(result) { this.result = result; },
    };
    await me({ method: 'POST', body: { initData, ...body } }, res);
    assert.equal(res.code, status);
    return res.result;
}

(async () => {
    const inv = '9876543210', code = 'abcde345';
    const fields = { design: 'ribbon', name: 'имя', note: 'строка 1\nстрока 2' };
    const save = { action: 'gift_save', inv, plan: 'season', ...fields, savedAt: 1, newYear: null };
    const receipt = { action: 'gift_read', inv };
    const link = { action: 'gift_read', code };
    const empty = { presentation: null };
    const expected = { presentation: { ...fields, newYear: 2027 } };
    const pending = { user_id: 11, card_type: 'gift', gift_card_type: 'season', completed: false };
    const gift = { from_id: '11', inv_id: inv, gift_card_type: 'season' };
    const path = 'giftPresentation/' + inv;
    db.set('pending_payments/' + inv, pending);

    await request('', save, 401);
    await request('', link, 401);
    for (const patch of [{ design: 'glass' }, { plan: '' }, { code }, { inv: [inv] }, { inv: '../1' },
        { name: 'a'.repeat(23) }, { note: '🌲'.repeat(61) }, { name: 'a\nb' }, { note: [] }]) {
        await request('sender', { ...save, ...patch }, 400);
    }
    for (const params of [{}, { code, inv }, { code: 'abcd/123' }, { code: [code] }, { inv: null }, { inv: '/1' }]) {
        await request('friend', { action: 'gift_read', ...params }, 400);
    }
    assert.equal(requests, 0);
    await request('other', { ...save, userId: 11 }, 409);
    await request('sender', { ...save, plan: 'permanent' }, 409);
    pending.card_type = 'ticket';
    await request('sender', save, 409);
    pending.card_type = 'gift';
    assert.equal(writes, 0);

    const clock = Date.now;
    const start = Date.parse('2026-11-30T21:00:00Z'), end = Date.parse('2027-01-10T21:00:00Z');
    Date.now = () => start;
    const repeat = await Promise.all([request('sender', save), request('sender', save)]);
    assert.deepEqual(repeat, [{ ok: true }, { ok: true }]);
    Date.now = () => end;
    assert.deepEqual(await request('sender', save), { ok: true });
    assert.equal(writes, 1);
    await request('sender', { ...save, note: 'замена' }, 409);
    assert.deepEqual(db.get(path), { ...fields, ownerId: '11', plan: 'season', savedAt: start });
    assert.deepEqual(await request('sender', receipt), empty);
    db.set('gifts/' + code, gift);
    pending.gift_code = code;
    assert.deepEqual(await request('friend', link), empty);
    pending.completed = true;
    await request('sender', save, 409);

    assert.deepEqual(await request('sender', receipt), expected);
    assert.deepEqual(await request('friend', receipt), empty);
    assert.deepEqual(await request('friend', link), expected);
    gift.claimed_by = '22';
    assert.deepEqual(await request('friend', link), expected);
    assert.deepEqual(await request('other', link), empty);
    assert.deepEqual(await request('sender', link), expected);

    const original = db.get(path);
    for (const [timestamp, newYear] of [[start - 1, null], [start, 2027], [end - 1, 2027], [end, null]]) {
        original.savedAt = timestamp;
        assert.deepEqual(await request('friend', link), { presentation: { ...fields, newYear } });
    }
    for (const [record, key, value] of [[pending, 'user_id', 99], [pending, 'gift_code', 'wrong123'],
        [gift, 'inv_id', '012/3'], [gift, 'from_id', 55], [gift, 'gift_card_type', 'permanent'],
        [original, 'ownerId', '77'], [original, 'plan', 'permanent'], [original, 'design', 'unknown']]) {
        const before = record[key];
        record[key] = value;
        assert.deepEqual(await request('friend', link), empty);
        record[key] = before;
    }
    db.delete(path);
    assert.deepEqual(await request('friend', link), empty); // older gift without a saved design
    const permanent = { user_id: '11', card_type: 'gift', gift_card_type: 'permanent', completed: false };
    db.set('pending_payments/100', permanent);
    await request('sender', { action: 'gift_save', inv: 100, plan: 'permanent', design: 'letter' });
    assert.deepEqual(db.get('giftPresentation/100'), { ownerId: '11', plan: 'permanent', design: 'letter', name: '', note: '', savedAt: end });
    Date.now = clock;
    assert.equal(writes, 2);
    fail = true;
    assert.deepEqual(await request('friend', link, 502), { error: 'gift service unavailable' });
    console.log('Gift presentation: validation, immutable save, sender/recipient access, claim and legacy fallback passed');
})().catch(e => { console.error(e); process.exitCode = 1; });
