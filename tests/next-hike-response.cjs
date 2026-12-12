const assert = require('node:assert/strict');
const { dispatch, openDates, handle } = require('../lib/next-hike');
const source = '2099-01-01', date = '2099-01-05';
const hike = { title: 'маршрут' };
const hikes = {
    [source]: hike, '2099-01-02': { ...hike, city: 'yes' }, '2099-01-03': { ...hike, cancelled: true },
    '2099-01-04': hike, [date]: hike, '2099-01-06': { ...hike, book_club: true }
};
const booking_opens = { [date]: '2098-12-01T10:00:00Z' };
assert.deepEqual(openDates(hikes, booking_opens, source), ['2099-01-04']);
const answers = {};
for (let i = 1; i <= 6; i++) answers[i] = { [source]: { notify: i !== 2, alreadyOpen: ['2099-01-04'] } };
answers[6][source].notify = false;
answers[1]['2099-01-02'] = { ...answers[1][source] };
const data = { nextHike: answers, hikes, booking_opens,
    ['hikeParticipants/' + source]: { 3: { timestamp: 1 } },
    ['hikeParticipants/' + date]: { 4: { timestamp: 1 } },
    ['hike_waitlist/' + date]: { 5: { notified_at: 1 } } };
async function db(path, value, tag) {
    const id = path.split('/')[1];
    if (path.startsWith('nextHike/')) {
        if (value) {
            assert.equal(tag, JSON.stringify(answers[id]));
            answers[id] = structuredClone(value);
        }
        return { data: structuredClone(answers[id]), tag: JSON.stringify(answers[id]) };
    }
    return { data: structuredClone(data[path]) };
}
const sent = [];
global.fetch = async (url, opts) => {
    sent.push(JSON.parse(opts.body));
    return Response.json({ ok: true });
};
(async () => {
    await handle({ id: 1 }, { date, action: 'next_hike_list' }, { status(n) { assert.equal(n, 403); return this; }, json() {} });
    await dispatch(db);
    assert.equal(sent.length, 0);
    booking_opens[date] = '2020-01-01T00:00:00Z';
    await dispatch(db, date);
    await dispatch(db);
    assert.deepEqual(sent.map(m => m.chat_id), ['1']);
    assert.ok(sent[0].reply_markup.inline_keyboard[0][0].url.endsWith('hike_' + date));
    assert.equal(answers[1][source].sent, date);
    assert.equal(answers[5][source].sent, date);
    const club = require.resolve('../api/club-content');
    require.cache[club] = { loaded: true, exports: { getAccessToken: async () => 'test' } };
    const storage = { hikes, booking_opens };
    global.fetch = async (url, opts) => {
        const key = new URL(url).pathname.slice(1, -5);
        if (opts.method === 'PUT') storage[key] = JSON.parse(opts.body);
        return Response.json(storage[key] || null);
    };
    const { ADMIN_IDS } = require('../api/tg-auth');
    storage.nextHike = answers;
    storage['hikeParticipants/' + source] = data['hikeParticipants/' + source];
    const query = { action: 'next_hike_list', date: source };
    const { rows } = await handle({ id: ADMIN_IDS[0] }, query, { json: obj => obj });
    assert.deepEqual(rows.map(row => row.id), ['1', '2', '4', '5', '6']);
    assert.equal(rows[0].sent, true);
    assert.equal(rows[1].notify, false);
    await handle({ id: ADMIN_IDS[1] }, query, { status(n) { assert.equal(n, 403); return this; }, json() {} });
    const call = choice => handle({ id: 8 }, { date: source, action: 'next_hike', choice }, { json: obj => obj.status });
    assert.equal(await call('skip'), 'skip');
    assert.equal(await call('notify'), 'notify');
    assert.equal(await call(), 'notify');
    assert.deepEqual(storage['nextHike/8/' + source].alreadyOpen, ['2099-01-04', date]);
    assert.equal(await call(null), '');
    assert.equal(await call(), '');
    console.log('next hike: private, one message, scheduled opening, existing subscriptions and bookings excluded');
})().catch(e => { console.error(e); process.exitCode = 1; });
