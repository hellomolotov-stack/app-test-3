// Сторис клуба на главной (кружки под приветствием). Firebase clubStories/<id>:
// { id, type, title, text, image, button: { label, action }, status: 'draft'|'published'|'hidden',
//   source: 'manual'|'auto', created_at, published_at, expires_at, pinned, views: { <uid>: ts } }
// Типы: member (новый член клуба – картинка = карта), badges (значки за хайк), summary (саммари мастермайнда),
// letter (письмо Макса), app (новое в приложении), event (событие), custom (свой).
// Автоматические сторис (новый владелец карты, саммари, письмо) публикуются,
// когда админ открывает вкладку «📸 сторис»; вручную созданные можно сохранять черновиками.
const DB = 'https://hiking-club-app-b6c7c-default-rtdb.europe-west1.firebasedatabase.app';
const TYPES = ['member', 'badges', 'summary', 'letter', 'app', 'event', 'custom'];
const DAY = 86400000;
const AUTO_WINDOW = 7 * DAY;

async function rd(path, token) {
    const r = await fetch(`${DB}/${path}.json`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error(`${path} ${r.status}`);
    return r.json();
}
async function wr(path, token, value, method = 'PUT') {
    const r = await fetch(`${DB}/${path}.json`, {
        method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(value), signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) throw new Error(`write ${path} ${r.status}`);
}

const clean = (v, max) => String(v ?? '').replace(/[\u0000-\u0008]/g, '').trim().slice(0, max);
const plain = md => String(md || '').replace(/[#>*_`~\[\]]/g, '').replace(/\(https?:[^)]*\)/g, '').replace(/\s+/g, ' ').trim();

function validAction(a) {
    a = String(a || '');
    if (['', 'hike', 'card', 'badges', 'calendar', 'circle', 'hof'].includes(a)) return a;
    if (/^mm:[A-Za-z0-9_]{1,80}$/.test(a)) return a;
    if (/^letter:https:\/\/t\.me\/(?:c\/)?[A-Za-z0-9_]+\/\d{1,12}$/.test(a)) return a;
    if (/^url:https:\/\/\S{3,500}$/.test(a)) return a;
    return '';
}

// дата события сторис (хайк, встреча, оплата карты) – по ней сортируем; публикация в любом порядке её не меняет
const memberCardImage = value => String(value || '').trim();
const dateOf = s => Number(s.event_at) || Number(s.published_at) || Number(s.created_at) || 0;

function publicView(s, uid = '') {
    return {
        id: s.id, type: s.type, title: s.title, text: s.text || '', image: s.image || '', visual: s.visual || '', tag: s.tag || '', thumb: s.thumb || '',
        button: s.type === 'member' ? { label: 'узнать о карте', action: 'card' } : s.button && s.button.action ? s.button : null,
        date: dateOf(s), pinned: !!s.pinned,
        seen: !!(uid && s.views && s.views[uid]),
    };
}

// для приложения: все опубликованные, закреплённые – первыми, дальше свежие
// автоматические сторис (новый владелец карты, саммари, письмо) создаёт autoScan. Раньше он запускался
// только из админки – теперь и при запросе ленты, не чаще раза в 10 минут на экземпляр функции
let lastScan = 0;
async function storiesFor(token, uid, { all: everything = false } = {}) {
    if (Date.now() - lastScan > 10 * 60000) {
        lastScan = Date.now();
        try { await Promise.race([autoScan(token), new Promise(r => setTimeout(r, 4000))]); } catch (e) { console.error('stories autoScan:', e.message); }
    }
    const all = (await rd('clubStories', token)) || {};
    const published = Object.values(all)
        .filter(s => s && s.status === 'published' && (s.type !== 'member' || memberCardImage(s.image)))
        .sort((a, b) => (everything ? 0 : (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0)) || dateOf(b) - dateOf(a));
    return (everything ? published.slice(0, 300) : published).map(s => publicView(s, uid));
}

async function markView(token, id, uid) {
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(String(id))) return;
    const s = await rd(`clubStories/${id}/status`, token);
    if (s !== 'published') return;
    await wr(`clubStories/${id}/views/${uid}`, token, Date.now());
}

function latestLetterStory(hikes, now = Date.now()) {
    const today = new Date(now + 3 * 3600000).toISOString().slice(0, 10);
    const latest = Object.entries(hikes || {}).filter(([date, h]) => /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= today
        && h && validAction(`letter:${String(h.letter_link || '').trim()}`)).sort(([a], [b]) => b.localeCompare(a))[0];
    if (!latest) return null;
    const [date, h] = latest;
    const route = String(h.title || '').replace(/^хайк\s+(?:на|по|в)\s+/i, '').trim();
    const text = plain(h.letter_text);
    return {
        id: `auto_letter_${date}`, type: 'letter', title: clean(`письмо с хайка${route ? ' · ' + route : ''}`, 120),
        text: text.length > 240 ? text.slice(0, 239).replace(/\s\S*$/, '') + '…' : text,
        image: '', button: { label: 'читать письмо Макса', action: `letter:${String(h.letter_link).trim()}` },
        event_at: Date.parse(date + 'T18:00:00+03:00'),
    };
}

// ---------- автоматические сторис ----------
async function autoScan(token) {
    const now = Date.now();
    const [existing, pays, notes, hikes] = await Promise.all([
        rd('clubStories', token).then(v => v || {}),
        rd('pending_payments', token).then(v => v || {}).catch(() => ({})),
        rd('mmNotes', token).then(v => v || {}).catch(() => ({})),
        rd('hikes', token).then(v => v || {}).catch(() => ({})),
    ]);
    const add = {};
    const refresh = {};
    // автоматические сторис выходят сразу; expires_at сохраняется как настройка срока
    const put = (id, s) => { if (!existing[id] && !add[id]) add[id] = { id, source: 'auto', status: 'published', created_at: now, published_at: now, expires_at: now + AUTO_WINDOW, ...s }; };
    if (process.env.VERCEL_ENV === 'production') {
        put('st_club_survey', {
            type: 'app', visual: 'survey', tag: 'опрос',
            title: 'что тебе важно\nв клубе?',
            text: 'ответь на несколько вопросов и получи этот значок',
            image: 'assets/survey-badge.webp',
            button: { label: 'к опросу', action: 'url:https://t.me/yaltahiking_bot?startapp=survey' },
        });
    }
    const letter = latestLetterStory(hikes, now);
    if (letter) put(letter.id, letter);

    // Оплата запускает ожидание, персональное изображение разрешает публикацию.
    const cardCandidates = new Map();
    for (const payment of Object.values(pays)) {
        if (!payment?.completed || !['permanent', 'season', 'offer'].includes(payment.card_type)) continue;
        const uid = String(payment.user_id || '');
        if (!/^\d+$/.test(uid) || !(Number(payment.ts) * 1000 > now - AUTO_WINDOW)) continue;
        if (Number(payment.ts) > Number(cardCandidates.get(uid)?.ts || 0)) cardCandidates.set(uid, payment);
    }
    for (const [id, story] of Object.entries(existing)) {
        const uid = /^auto_card_(\d+)$/.exec(id)?.[1];
        if (uid && story?.source === 'auto' && story.type === 'member' &&
            (story.awaiting_card_image || (story.status === 'published' && !memberCardImage(story.image))) &&
            !cardCandidates.has(uid)) cardCandidates.set(uid, null);
    }
    for (const [uid, payment] of cardCandidates) {
        const id = `auto_card_${uid}`;
        const old = existing[id];
        if (old && (old.source !== 'auto' || old.type !== 'member' || old.status === 'hidden' ||
            (!old.awaiting_card_image && (old.status !== 'published' || memberCardImage(old.image))))) continue;
        const member = await rd(`members/${uid}`, token).catch(() => null);
        if (!member?.user_id) continue;
        const image = memberCardImage(member.card_image_url);
        if (old) {
            if (!image) continue;
            refresh[`${id}/image`] = image;
            if (old.status === 'draft') {
                refresh[`${id}/status`] = 'published';
                refresh[`${id}/published_at`] = now;
            }
            if (old.awaiting_card_image) refresh[`${id}/awaiting_card_image`] = null;
            continue;
        }
        const name = String(member.user_name || payment.first_name || '').trim().split(/\s+/)[0] || 'новый интеллигент';
        put(id, {
            type: 'member', title: `${name} – новый член клуба`,
            text: 'встречайте нового владельца карты интеллигента. увидитесь на ближайшем хайке – скажите привет 👋',
            image, button: { label: 'узнать о карте', action: 'card' }, event_at: Number(payment.ts) * 1000,
            ...(image ? {} : { status: 'draft', published_at: null, expires_at: null, awaiting_card_image: true }),
        });
    }

    // саммари мастермайнда: опубликовано за 7 дней
    // (по дате самой встречи: updatedAt меняется, когда воскресная задача перевыкладывает всё разом)
    const mskToday = new Date(now + 3 * 3600000).toISOString().slice(0, 10);
    const since = new Date(now + 3 * 3600000 - 14 * DAY).toISOString().slice(0, 10);
    Object.values(notes).filter(n => n && n.id && n.body && n.date >= since && n.date <= mskToday).forEach(n => {
        let t = plain(n.body);
        const q = t.search(/запрос\s/i);
        if (q >= 0) t = t.slice(q + 7).trim();
        const id = `auto_mm_${n.id}`;
        const story = {
            type: 'summary', title: n.title || 'саммари мастермайнда',
            text: t.length > 220 ? t.slice(0, 219).replace(/\s\S*$/, '') + '…' : t,
            image: '', button: { label: 'читать саммари', action: `mm:${n.id}` }, event_at: Date.parse(n.date + 'T12:00:00+03:00'),
        };
        const old = existing[id];
        if (old?.source === 'auto' && old.type === 'summary' && !old.updated_by) {
            for (const field of ['title', 'text']) {
                if (old[field] !== story[field]) refresh[`${id}/${field}`] = story[field];
            }
        } else {
            put(id, story);
        }
    });

    if (Object.keys(add).length || Object.keys(refresh).length) {
        await wr('clubStories', token, { ...add, ...refresh }, 'PATCH');
    }
    return Object.keys(add).length;
}

// ---------- админка ----------
async function adminList(token) {
    let created = 0;
    try { created = await autoScan(token); } catch (e) { console.error('stories autoScan:', e.message); }
    const all = (await rd('clubStories', token)) || {};
    const now = Date.now();
    const list = Object.values(all).filter(s => s && s.id && s.status !== 'hidden')
        .map(s => ({ ...publicView(s), status: s.status, source: s.source, days: s.expires_at ? Math.max(0, Math.ceil((s.expires_at - now) / DAY)) : 0,
            expired: s.status === 'published' && !s.pinned && s.expires_at && s.expires_at <= now, views: Object.keys(s.views || {}).length }))
        .sort((a, b) => (a.status === 'draft' ? 0 : 1) - (b.status === 'draft' ? 0 : 1) || (b.date || 0) - (a.date || 0));

    return { stories: list, created };
}

async function adminSave(token, input, adminId) {
    const id = input.id ? String(input.id) : 'st_' + Date.now().toString(36);
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(id)) throw new Error('плохой id');
    const old = (await rd(`clubStories/${id}`, token)) || {};
    if (input.op === 'hide') { if (old.id) await wr(`clubStories/${id}/status`, token, 'hidden'); return { id }; }
    const type = TYPES.includes(input.type) ? input.type : 'custom';
    const title = clean(input.title, 120);
    if (!title) throw new Error('напиши заголовок');
    let image = clean(input.image, 600);
    if (image && !/^(https:\/\/|\/?assets\/)/.test(image)) throw new Error('картинка – ссылка https:// или файл из assets/');
    const action = validAction(input.button && input.button.action);
    const days = Math.min(60, Math.max(1, Number(input.days) || 7));
    const now = Date.now();
    const publish = input.op === 'publish' || (old.status === 'published' && input.op !== 'draft');
    if (publish && type === 'member') {
        const memberUid = /^auto_card_(\d+)$/.exec(id)?.[1];
        if (memberUid) {
            const member = await rd(`members/${memberUid}`, token);
            image = memberCardImage(member?.card_image_url);
        }
        if (!image) throw new Error('сначала присвой изображение карты участнику');
    }
    const story = {
        ...old, id, type, title, text: clean(input.text, 600), image,
        button: action ? { label: clean(input.button.label, 40) || 'подробнее', action } : null,
        pinned: !!input.pinned, source: old.source || 'manual', created_at: old.created_at || now,
        status: publish ? 'published' : 'draft',
        awaiting_card_image: null,
        published_at: publish ? (old.published_at || now) : null,
        expires_at: publish ? (old.published_at || now) + days * DAY : null,
        event_at: /^\d{4}-\d{2}-\d{2}$/.test(String(input.event_date || '')) ? Date.parse(input.event_date + 'T12:00:00+03:00') : (old.event_at || null),
        updated_at: now, updated_by: String(adminId),
    };
    await wr(`clubStories/${id}`, token, story);
    return { id };
}

module.exports = { storiesFor, markView, adminList, adminSave, autoScan, latestLetterStory };
