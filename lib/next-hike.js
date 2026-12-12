const { isClubHike } = require('./hike-completion');
const { isAdminUser, ADMIN_IDS } = require('../api/tg-auth');
const message = require('./booking-open-message');
const DB = 'https://hiking-club-app-b6c7c-default-rtdb.europe-west1.firebasedatabase.app';
const valid = date => typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date);
const today = () => new Date(Date.now() + 10800000).toISOString().slice(0, 10);

function database(token) {
    return async (path, value, match) => {
        const headers = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
        if (match) headers['if-match'] = match;
        if (value === undefined && path.startsWith('nextHike/')) headers['X-Firebase-ETag'] = 'true';
        const response = await fetch(DB + '/' + path + '.json', {
            method: value === undefined ? 'GET' : 'PUT', headers,
            body: JSON.stringify(value), signal: AbortSignal.timeout(7000)
        });
        if (!response.ok) throw new Error('next hike database ' + response.status);
        return { data: await response.json(), tag: response.headers.get('etag') };
    };
}

function openDates(hikes, times, after) {
    return Object.keys(hikes || {}).filter(d => valid(d) && d > after && d >= today() &&
        isClubHike(hikes[d]) && (!times?.[d] || Date.parse(times[d]) <= Date.now())).sort();
}

async function handle(user, body, res) {
    const { date, choice, action } = body;
    if (!valid(date) || ![undefined, null, 'skip', 'notify'].includes(choice)) return res.status(400).json({ error: 'invalid response' });
    if (action === 'next_hike_list' && String(user.id) !== ADMIN_IDS[0]) return res.status(403).json({ error: 'private' });
    if (action === 'next_hike_open' && !isAdminUser(user)) return res.status(403).json({ error: 'private' });
    try {
        const db = database(await require('../api/club-content').getAccessToken());
        const read = path => db(path).then(r => r.data);
        if (action === 'next_hike_open') {
            await dispatch(db, date);
            return res.json({ ok: true });
        }
        if (action === 'next_hike_list') {
            const [answers, people] = await Promise.all([read('nextHike'), read('hikeParticipants/' + date)]);
            const rows = [];
            for (const [id, byDate] of Object.entries(answers || {})) {
                const a = byDate[date];
                if (a && !people?.[id]?.timestamp) rows.push({ id, name: a.name, username: a.username, notify: a.notify, sent: !!a.sent });
            }
            return res.json({ rows });
        }
        const path = 'nextHike/' + user.id + '/' + date;
        let answer;
        if (choice === undefined) answer = await read(path);
        else if (choice === null) await db(path, null);
        else {
            const [hikes, times, booked] = await Promise.all([read('hikes'), read('booking_opens'), read('hikeParticipants/' + date + '/' + user.id)]);
            if (date < today() || !isClubHike(hikes?.[date]) || booked?.timestamp || Date.parse(times?.[date]) > Date.now())
                return res.status(409).json({ error: 'unavailable' });
            answer = { name: user.first_name || '', username: user.username || '', at: Date.now(), notify: choice === 'notify' };
            if (answer.notify) answer.alreadyOpen = openDates(hikes, times, date);
            await db(path, answer);
        }
        return res.json({ status: !answer ? '' : answer.sent ? 'sent' : answer.notify ? 'notify' : 'skip' });
    } catch (e) {
        console.error('next hike', e.name);
        return res.status(502).json({ error: 'unavailable' });
    }
}

// One conditional write per person claims all matching requests together, including simultaneous openings.
async function dispatch(db, onlyDate) {
    const read = path => db(path).then(r => r.data);
    const answers = await read('nextHike');
    const pending = a => a?.notify && !a.sent && (!a.claim || Date.now() - a.claim > 300000);
    const ids = Object.keys(answers || {}).filter(id => /^\d+$/.test(id) && Object.values(answers[id]).some(pending));
    if (!ids.length) return;
    const [hikes, times] = await Promise.all([read('hikes'), read('booking_opens')]);
    const dates = openDates(hikes, times, '');
    const target = (source, a) => pending(a) && dates.find(d => d > source && !a.alreadyOpen?.includes(d));
    const relevant = ids.filter(id => Object.entries(answers[id]).some(([source, a]) => {
        const d = target(source, a);
        return d && (!onlyDate || d === onlyDate);
    }));
    const cache = new Map();
    const cached = path => {
        if (!cache.has(path)) cache.set(path, read(path));
        return cache.get(path);
    };
    async function deliver(id) {
        const path = 'nextHike/' + id;
        const { data, tag } = await db(path);
        if (!data || !tag) return;
        const groups = {};
        for (const [source, a] of Object.entries(data)) {
            const d = target(source, a);
            if (!d || (onlyDate && d !== onlyDate)) continue;
            const people = await cached('hikeParticipants/' + source);
            if (people?.[id]?.timestamp) continue;
            (groups[d] ||= []).push(a);
        }
        if (!Object.keys(groups).length) return;
        const claim = Date.now();
        for (const rows of Object.values(groups)) for (const a of rows) a.claim = claim;
        await db(path, data, tag);
        for (const [date, rows] of Object.entries(groups)) {
            const [people, list] = await Promise.all([cached('hikeParticipants/' + date), cached('hike_waitlist/' + date)]);
            const existing = list?.[id];
            const booked = !!people?.[id]?.timestamp;
            let done = booked || !!existing?.notified_at;
            // Scheduled date subscriptions are delivered by openBooking itself.
            if (!done && !(existing && times?.[date])) {
                const text = message.render('', { name: rows[0].name, date, title: hikes[date].title, startTime: hikes[date].start_time });
                const result = await fetch('https://api.telegram.org/bot' + process.env.TELEGRAM_BOT_TOKEN + '/sendMessage', {
                    method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(8000),
                    body: JSON.stringify({ chat_id: id, text, parse_mode: 'HTML', reply_markup: message.button(date) })
                });
                done = (await result.json()).ok;
            }
            if (!done) continue;
            // Never restore a cancelled subscription or overwrite a newer choice.
            const fresh = await db(path);
            if (!fresh.tag || !fresh.data) continue;
            for (const [source, a] of Object.entries(fresh.data)) {
                if (a.claim === claim && dates.find(d => d > source && !a.alreadyOpen?.includes(d)) === date) {
                    if (booked) a.notify = false;
                    else a.sent = date;
                    delete a.claim;
                }
            }
            await db(path, fresh.data, fresh.tag);
        }
    }
    for (let i = 0; i < relevant.length; i += 5) {
        await Promise.all(relevant.slice(i, i + 5).map(id => deliver(id).catch(e => console.error('next hike delivery', e.name))));
    }
}

module.exports = { handle, dispatch, database, openDates };
