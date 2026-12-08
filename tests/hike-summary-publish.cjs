const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { ADMIN_IDS } = require('../api/tg-auth');
const handler = require('../api/club-content');
const { notesFor, publishNotes } = require('../lib/mm-notes');

const day = '2024-12-06';
const link = 'https://example.test/summary';
const draft = '# мастермайнд: тема\n\n## запрос\n\n' + 'текст для теста '.repeat(60);
const prevFetch = global.fetch;
const testToken = 'offline-test-bot';
let hike = { title: 'хайк по тропе', summary_title: 'тема', summary_link: link };
let notes = {};
let writes = 0;
const key = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' });
process.env.TELEGRAM_BOT_TOKEN = testToken;
process.env.FIREBASE_SERVICE_ACCOUNT = JSON.stringify({ private_key: key, client_email: 'test@example.test' });
global.fetch = async (url, opts = {}) => {
    if (url === 'https://oauth2.googleapis.com/token') return Response.json({ access_token: 'offline-access' });
    assert.equal(opts.headers.Authorization, 'Bearer offline-access');
    if (url.endsWith(`/hikes/${day}.json`)) return Response.json(hike);
    assert.ok(url.endsWith('/mmNotes.json'));
    if (!opts.method) return Response.json(notes, { headers: { etag: '"test-revision"' } });
    assert.equal(opts.method, 'PUT');
    assert.equal(opts.headers['If-Match'], '"test-revision"');
    writes++;
    notes = JSON.parse(opts.body);
    return Response.json(notes);
};

function signed(userId) {
    const values = { auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id: userId }) };
    const hmac = crypto.createHmac('sha256', 'WebAppData').update(testToken).digest();
    const hash = crypto.createHmac('sha256', hmac).update(Object.entries(values).map(([k, v]) => k + '=' + v).join('\n')).digest('hex');
    return new URLSearchParams({ ...values, hash }).toString();
}
async function call(initData, extra) {
    const response = { setHeader() {}, status(code) { this.code = code; return this; }, json(value) { this.value = value; return this; } };
    await handler({ method: 'POST', headers: {}, body: { action: 'publishHikeSummary', initData, date: day, expectedSource: link, markdown: draft, ...extra } }, response);
    return response;
}
(async () => {
    const admin = signed(ADMIN_IDS[0]);
    assert.equal((await call('')).code, 401);
    assert.equal((await call(signed(1001))).code, 403);
    assert.equal((await call(admin, { date: '2024-02-31' })).code, 400);
    assert.equal((await call(admin, { expectedSource: 'https://example.test/old' })).code, 409);
    hike.cancelled = true;
    assert.equal((await call(admin)).code, 409);
    assert.equal(writes, 0);
    delete hike.cancelled;
    const result = await call(admin);
    assert.equal(result.code, 200);
    assert.ok(result.value.ok);
    const id = result.value.id;
    assert.equal(notes[id].body, draft.trim());
    assert.equal(notes[id].title, hike.summary_title);
    assert.equal(hike.summary_link, link);
    assert.equal(notes[id].sourceUrl, undefined);
    assert.equal((await notesFor('offline-access', false))[0].locked, true);
    assert.ok((await notesFor('offline-access', false))[0].body.length < draft.length);
    assert.equal((await notesFor('offline-access', true))[0].id, id);
    assert.equal(await publishNotes('offline-access', [{ id: 'alternate', date: day, body: 'old article' }]), 0);
    const update = await call(admin, { markdown: '# мастермайнд: новый текст' });
    assert.equal(update.value.id, id);
    assert.equal(Object.keys(notes).length, 1);
    console.log('Hike summary: admin, completed hike, source check, locked preview, update and sync protection PASS');
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => { global.fetch = prevFetch; });
