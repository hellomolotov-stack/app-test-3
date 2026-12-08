// Саммари мастермайндов из Plaud (вкладка «Шаблон мастермайнда»), которые читаются прямо в приложении.
// Firebase mmNotes/<plaud id> = { id, date: 'YYYY-MM-DD', title, place, body (markdown), updatedAt }.
// Публикует воскресная задача на Mac (Plaud → POST /api/club-content с x-summary-secret), правки берутся из Plaud.
const DB = 'https://hiking-club-app-b6c7c-default-rtdb.europe-west1.firebasedatabase.app';
const PREVIEW = 650;

function guestPreview(body) {
    const lines = String(body).split(/\r?\n/);
    const section = lines.findIndex(line => /^##\s+(взгляды|ответы)(?:\s|$)/i.test(line));
    if (section < 0) return String(body).slice(0, PREVIEW);

    let end = section + 1;
    while (end < lines.length && !/^#{1,2}\s/.test(lines[end])) end++;
    const first = lines.slice(section + 1, end).findIndex(line => /^###\s/.test(line));
    if (first < 0) return String(body).slice(0, PREVIEW);

    const start = section + 1 + first;
    const answerLines = lines.slice(start + 1, end);
    const next = answerLines.findIndex(line => /^###\s/.test(line));
    const answer = (next < 0 ? answerLines : answerLines.slice(0, next)).join('\n').trim();
    const words = [...answer.matchAll(/\S+/g)];
    const last = words[Math.floor(words.length / 2) - 1];
    const half = last ? answer.slice(0, last.index + last[0].length) : '';
    return [...lines.slice(0, start + 1), '', half + '…'].join('\n');
}

async function readNotes(token) {
    const r = await fetch(`${DB}/mmNotes.json`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error(`mmNotes ${r.status}`);
    return Object.values((await r.json()) || {}).filter(n => n && n.id && n.body).sort((a, b) => String(b.date).localeCompare(String(a.date)));
}

// для приложения: владельцу карты – целиком, гостю – начало и locked
async function notesFor(token, full) {
    return (await readNotes(token)).map(n => ({
        id: n.id, date: n.date, title: n.title || '', place: n.place || '',
        body: full ? n.body : guestPreview(n.body), locked: !full,
    }));
}

const clean = (v, max) => String(v ?? '').slice(0, max);
async function notesRevision(token) {
    const current = await fetch(`${DB}/mmNotes.json`, {
        headers: { Authorization: `Bearer ${token}`, 'X-Firebase-ETag': 'true' }, signal: AbortSignal.timeout(8000),
    });
    if (!current.ok) throw new Error('не удалось проверить редакции саммари');
    const revision = current.headers.get('etag');
    if (!revision) throw new Error('нет версии списка саммари');
    return { existing: (await current.json()) || {}, revision };
}

async function writeNotes(token, revision, value) {
    const r = await fetch(`${DB}/mmNotes.json`, {
        method: 'PUT', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'If-Match': revision },
        body: JSON.stringify(value), signal: AbortSignal.timeout(10000),
    });
    if (r.status === 412) throw Object.assign(new Error('список саммари изменился, попробуй ещё раз'), { status: 409 });
    if (!r.ok) throw new Error('запись не удалась');
}

async function publishNotes(token, notes) {
    if (!Array.isArray(notes) || !notes.length || notes.length > 60) throw new Error('нет заметок');
    const { existing, revision } = await notesRevision(token);
    const lockedDates = new Set(Object.values(existing).filter(n => n?.editorialLocked === true && n?.hikeDate).map(n => n.hikeDate));
    const patch = {};
    for (const n of notes) {
        const id = String(n?.id || '').replace(/[^A-Za-z0-9_]/g, '');
        if (!id || !/^\d{4}-\d{2}-\d{2}$/.test(String(n.date || '')) || !String(n.body || '').trim()) throw new Error('плохая заметка ' + id);
        if (existing[id]?.editorialLocked === true || lockedDates.has(n.date)) continue;
        patch[id] = { id, date: n.date, title: clean(n.title, 200), place: clean(n.place, 120), body: clean(n.body, 60000), updatedAt: Date.now() };
    }
    if (!Object.keys(patch).length) return 0;
    await writeNotes(token, revision, { ...existing, ...patch });
    return Object.keys(patch).length;
}

async function publishHikeNote(token, hike, date, markdown) {
    const { existing, revision } = await notesRevision(token);
    const matching = Object.entries(existing).filter(([, n]) => n?.date === date);
    if (matching.length > 1) throw Object.assign(new Error('на эту дату уже есть несколько саммари'), { status: 409 });
    const id = matching[0]?.[0] || 'hike_' + date.replace(/-/g, '_');
    const previous = existing[id];
    if (previous && previous.date !== date) throw Object.assign(new Error('эта запись уже занята другим саммари'), { status: 409 });
    const title = clean(String(hike.summary_title || '').trim() || hike.title, 200);
    const place = clean(String(hike.place || hike.title || '').trim().replace(/^хайк\s+по\s+/i, ''), 120);
    const note = { id, date, title, place, body: markdown, hikeDate: date, editorialLocked: true, updatedAt: Date.now() };
    await writeNotes(token, revision, { ...existing, [id]: note });
    return { ok: true, id };
}

module.exports = { notesFor, publishNotes, publishHikeNote };
