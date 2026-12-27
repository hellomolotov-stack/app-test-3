const assert = require('node:assert/strict');
process.env.TELEGRAM_BOT_TOKEN = 'test';
require('../api/tg-auth').verifyInitData = data => data === 'fixture' ? { id: 42 } : null;
require('../api/club-content').getAccessToken = async () => 'test';
const me = require('../api/me');
let entry = null, writes = 0, fail = false;
global.fetch = async (url, opts) => {
    assert.equal(new URL(url).pathname, '/research_waitlist/human_experience_2026/42.json');
    if (fail) return { ok: false, status: 500 };
    if (opts.method === 'PUT') {
        entry = JSON.parse(opts.body);
        writes++;
    }
    return { ok: true, json: async () => entry };
};
async function call(patch = {}, status = 200) {
    const res = { setHeader() {}, status(n) { this.code = n; return this; }, json(data) { this.data = data; } };
    await me({ method: 'POST', body: { initData: 'fixture', userId: 99, action: 'research_2026', ...patch } }, res);
    assert.equal(res.code, status);
    return res.data.on;
}
(async () => {
    await call({ initData: '', on: true }, 401);
    await call({ on: 'false' }, 400);
    assert.equal(await call(), false);
    assert.equal(writes, 0);
    assert.equal(await call({ on: true }), true);
    assert.deepEqual(entry, { subscribedAt: { '.sv': 'timestamp' } });
    assert.equal(await call(), true);
    fail = true;
    await call({ on: false }, 502);
    fail = false;
    assert.equal(await call(), true);
    assert.equal(await call({ on: false }), false);
    assert.equal(entry, null);
    assert.equal(writes, 2);
    console.log('Research waitlist: authenticated user only, read, subscribe, failed write and unsubscribe passed');
})().catch(e => { console.error(e); process.exitCode = 1; });
