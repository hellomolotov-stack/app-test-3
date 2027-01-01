const assert = require('node:assert/strict');
const { createHmac } = require('node:crypto');

const bot = '123:book-test';
process.env.TELEGRAM_BOT_TOKEN = bot;
let tokens = 0;
require.cache[require.resolve('../api/club-content')] = {
    exports: { getAccessToken: async () => `fixture-${++tokens}` },
};
const me = require('../api/me');
const params = new URLSearchParams({
    auth_date: String(Math.floor(Date.now() / 1000)),
    user: JSON.stringify({ id: 42 }),
});
const data = [...params].map(([key, value]) => `${key}=${value}`).sort().join('\n');
const secret = createHmac('sha256', 'WebAppData').update(bot).digest();
params.set('hash', createHmac('sha256', secret).update(data).digest('hex'));

const chapter = {
    questions: Array.from({ length: 5 }, (_, i) => `вопрос ${i + 1}?`),
    pages: Array.from({ length: 5 }, (_, i) => `<p>тест ${i + 1}</p>`),
};
let member = null;
let content = null;
const reads = [];
global.fetch = async (url, opts) => {
    const path = new URL(url).pathname;
    reads.push([path, opts.method || 'GET', opts.headers.Authorization]);
    const record = path === '/members/42.json' ? member : content;
    if (record instanceof Error) throw record;
    return { ok: true, json: async () => record };
};

async function call(code, initData = params.toString()) {
    reads.length = 0;
    tokens = 0;
    const res = {
        headers: {},
        setHeader(key, value) { this.headers[key] = value; },
        status(value) { this.code = value; return this; },
        json(value) { this.body = value; },
    };
    const body = { action: 'research_book', initData, userId: 99, card: { status: 'active' }, cached: true, path: 'other' };
    await me({ method: 'POST', body }, res);
    assert.equal(res.headers['Cache-Control'], 'no-store');
    assert.equal(res.code, code);
    assert.equal(tokens, code === 401 ? 0 : 1);
    const expected = code === 401 ? [] : [['/members/42.json', 'GET', 'Bearer fixture-1']];
    if (code === 200 || (code === 503 && !(member instanceof Error))) {
        expected.push(['/researchBooks/2026/support.json', 'GET', 'Bearer fixture-1']);
    }
    assert.deepEqual(reads, expected);
    if (code === 200) assert.deepEqual(res.body, chapter);
    if (code === 403) assert.deepEqual(res.body, { error: 'card required' });
    if (code === 503) assert.deepEqual(res.body, { error: 'book unavailable' });
}

(async () => {
    await call(401, 'invalid');
    await call(403); // Гость получает отказ даже при отсутствии текста на сервере.
    member = { user_id: '42' };
    await call(503);
    content = { ...chapter, extra: 'server-only' };
    await call(200);
    member = null;
    await call(403);
    for (const record of [{}, { user_id: 99 }, { user_id: 42, active: false },
        ...['inactive', 'blocked', 'revoked'].map(status => ({ user_id: 42, status }))]) {
        member = record;
        await call(403);
    }
    member = new Error('private database error');
    await call(503);
    member = { user_id: 42 };
    await call(200);
    for (const invalid of [
        new Error('private content error'), 'broken', null,
        { ...chapter, questions: chapter.questions.slice(1) },
        { ...chapter, pages: [...chapter.pages, 'extra'] },
        { ...chapter, questions: [false, ...chapter.questions.slice(1)] },
        { ...chapter, pages: ['   ', ...chapter.pages.slice(1)] },
    ]) {
        content = invalid;
        await call(503);
    }
    console.log('Research book passed: signed user, active card, revocation, private content and failures');
})().catch(error => { console.error(error); process.exitCode = 1; });
