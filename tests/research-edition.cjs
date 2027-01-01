const assert = require('node:assert/strict');
const book = require('../lib/research-book');
const edition = require('../lib/research-edition');
const five = Array.from({ length: 5 }, (_, i) => 'example' + i);
const support = { questions: five, pages: five, privateField: 42 };
let addition = Array.from({ length: 14 }, () => support);
let member = null;
const paths = [];
const services = {
    expanded: true, getAccessToken: async () => 'fixture',
    async read(path) {
        paths.push(path);
        if (path === 'members/31') return member;
        if (path === 'researchBooks/2026/support') return support;
        throw new Error('unexpected path');
    },
};
function response() {
    return { status(n) { this.code = n; return this; }, json(value) { this.value = value; } };
}
async function request(code) {
    paths.length = 0;
    const res = response();
    await book({ id: 31 }, res, services);
    assert.equal(res.code, code);
    if (code !== 200) assert.equal(res.value.addition, undefined);
    return res.value;
}
(async () => {
    process.env.VERCEL_ENV = 'production';
    const res = response();
    await edition.install({ proof: 'a'.repeat(64), text: 'wrong' }, res, services);
    assert.equal(res.code, 403);
    await assert.rejects(edition.readEdition(async () => 'wrong revision', 'fixture'));
    let reads = 0;
    edition.readEdition = async () => { reads++; return addition; };
    await request(403);
    assert.deepEqual(paths, ['members/31']);
    assert.equal(reads, 0);
    member = { user_id: 31 };
    const chapters = (await request(200)).addition;
    assert.equal(chapters.length, 14);
    assert.equal(reads, 1);
    assert.deepEqual(chapters[13], { questions: five, pages: five });
    member.active = false;
    await request(403);
    assert.equal(reads, 1);
    member.active = true;
    addition[11] = { questions: five, pages: [] };
    await request(503);
    addition = [];
    await request(503);
    console.log('Research edition: incremental release, guest, active and revoked access, invalid data passed');
})().catch(err => { console.error(err); process.exitCode = 1; });
