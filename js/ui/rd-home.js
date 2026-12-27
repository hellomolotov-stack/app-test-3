import { mountNextHike } from './next-hike.js';
import { setUiCopy } from './copy-editor.js';
import { openPhotoStoryFor, photoBannerHtml } from './post-hike-story-banner.js';
// Верх новой главной (редизайн, пока только для html.rd):
// шапка с маленькой картой, «свежее в клубе», карточка ближайшего события с теми, кто идёт.
// Всё ниже (связи, календарь, саммари, погода, цифры) – прежние блоки в новых стилях.
import { boardingPassHtml, mountBoardingPassProfile } from './rd-hike-ticket.js';
import { state } from '../state.js';
import { haptic, openLink, parseLinks } from '../utils.js';
import { log } from '../api.js';
import { isInactiveHike, isUpcomingHike, moscowDateKey } from '../hike-timing.js';
import { capacityFor, isPostponed, fetchGoingFromServer, showBottomSheet, snapshotHikeMap, hikeMapTrackGeometry, nextTeaser, isWaitlisted, toggleTeaserNotify } from './calendar.js';
import { renderPriv } from './privileges.js';
import { isV2 } from '../redesign.js';
import { openCardSheet } from './card-sheet.js';
import { setRdGlow } from '../redesign.js';
import { bookingNotOpen, opensPhrase, bookingOpensAt } from '../booking-opens.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const WEEKDAYS = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];
const WD_SHORT = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
const GRADS = [['#F6B26B', '#E06666'], ['#6FA8DC', '#3D85C6'], ['#93C47D', '#38761D'], ['#C27BA0', '#741B47'], ['#FFD966', '#BF9000'], ['#8E7CC3', '#351C75']];
const yes = v => v === true || String(v).toLowerCase() === 'yes';
const plural = (n, a, b, c) => { const x = n % 10, y = n % 100; return x === 1 && y !== 11 ? a : x >= 2 && x <= 4 && (y < 12 || y > 14) ? b : c; };
const firstName = n => String(n || '').trim().split(/\s+/)[0] || 'участник';
const dayDiff = date => Math.round((Date.parse(date + 'T12:00:00Z') - Date.parse(moscowDateKey() + 'T12:00:00Z')) / 86400000);

function eventKind(h) {
    if (isPostponed(h)) return 'rain';
    if (yes(h.city)) return 'city';
    if (yes(h.woman)) return 'woman';
    return 'hike';
}

function whenLabel(h) {
    const d = dayDiff(h.date);
    const t = h.start_time ? ` · ${h.start_time}` : '';
    if (d === 0) return h.start_time ? `сегодня в ${h.start_time}` : 'сегодня';
    if (d === 1) return h.start_time ? `завтра в ${h.start_time}` : 'завтра';
    if (d > 1 && d < 7) return `через ${d} ${plural(d, 'день', 'дня', 'дней')}${t}`;
    const dt = new Date(h.date + 'T12:00:00');
    return `${WD_SHORT[dt.getDay()]}, ${dt.getDate()} ${MONTHS[dt.getMonth()]}${t}`;
}

function nextEvent() {
    const list = state.hikesWithTitle || [];
    for (let i = 0; i < list.length; i++) {
        const h = list[i];
        if (!yes(h.cancelled) && !yes(h.book_club) && isUpcomingHike(h)) return { hike: h, index: i };
    }
    return null;
}

// ---------- «свежее в клубе» ----------
const SEEN_KEY = 'rdSeenStories';
function seenSet() { try { return new Set(JSON.parse(localStorage.getItem(SEEN_KEY) || '[]')); } catch (e) { return new Set(); } }
function markSeen(key) {
    try { const s = seenSet(); s.add(key); localStorage.setItem(SEEN_KEY, JSON.stringify([...s].slice(-200))); } catch (e) {}
}

const ICONS = {
    news: '<path d="M12 3l1.8 4.6L18.5 9l-4.7 1.5L12 15l-1.8-4.5L5.5 9l4.7-1.4z"/>',
    letter: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
    report: '<rect x="3" y="6" width="18" height="14" rx="3"/><circle cx="12" cy="13" r="3.5"/><path d="M8 6l1.5-2h5L16 6"/>',
    talk: '<path d="M4 5h16v11H8l-4 4z"/><path d="M8 9h8M8 12h5"/>',
};
const STORY_BG = { news: 'linear-gradient(135deg,#3B4A12,#1A200A)', letter: 'linear-gradient(135deg,#F3E3C3,#C9A66B)', report: 'linear-gradient(135deg,#3E5A6E,#1B2A36)', talk: 'linear-gradient(135deg,#3A2A55,#1A1524)' };
const STORY_FG = { news: '#D9FD19', letter: '#5A3E14', report: '#CFE3F0', talk: '#C7B8E6' };

// подпись под кружком – начало новости до тире или первые слова
function storyLabel(text) {
    const t = String(text || '').replace(/^(в приложении|теперь|сделали|добавили|запустили)\s+/i, '').split(/\s[–—-]\s|[,.:]/)[0].trim();
    const words = t.split(/\s+/).slice(0, 4).join(' ');
    return words.length > 26 ? words.slice(0, 25) + '…' : words || 'новое';
}

function buildStories() {
    const today = moscowDateKey();
    const out = [];
    const recent = d => d && dayDiff(String(d).slice(0, 10)) >= -21 && String(d).slice(0, 10) <= today;
    (state.updates || []).filter(u => recent(u.date)).sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 2)
        .forEach(u => out.push({ key: 'u:' + u.date + ':' + String(u.update).slice(0, 24), kind: 'news', label: storyLabel(u.update), text: u.update, date: u.date }));
    // последний прошедший хайк: письмо и отчёт
    const past = (state.hikesWithTitle || []).filter(h => h.date < today && !yes(h.city) && !isInactiveHike(h)).sort((a, b) => b.date.localeCompare(a.date))[0];
    if (past && /^https?:\/\//.test(String(past.letter_link || ''))) out.push({ key: 'l:' + past.date, kind: 'letter', label: 'письмо Макса', link: past.letter_link, date: past.date });
    if (past && /^https?:\/\//.test(String(past.report_link || ''))) out.push({ key: 'r:' + past.date, kind: 'report', label: 'отчёт: ' + String(past.title).replace(/^хайк (на|по|в)\s+/i, ''), link: past.report_link, date: past.date });
    const sums = [...(state.mastermindSummaries || [])].filter(s => s && s.link).sort((a, b) => String(b.date).localeCompare(String(a.date)));
    if (sums[0]) out.push({ key: 's:' + sums[0].date, kind: 'talk', label: 'саммари', link: sums[0].link, date: sums[0].date, text: sums[0].title });
    return out;
}

function storiesHtml(stories) {
    if (!stories.length) return '';
    const seen = seenSet();
    const unread = stories.filter(s => !seen.has(s.key)).length;
    return `
        <div class="rd-fresh">
            <div class="rd-fresh-head"><span data-app-copy="copy_4599b891886252d0bd8c">свежее в клубе</span>${unread ? `<b>${unread}</b>` : ''}</div>
            <div class="rd-stories">
                ${stories.map((s, i) => `
                    <button type="button" class="rd-story${seen.has(s.key) ? '' : ' is-new'}" data-story="${i}">
                        <span class="rd-story-ring"><span class="rd-story-pic" style="background:${STORY_BG[s.kind]};color:${STORY_FG[s.kind]}">
                            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[s.kind]}</svg>
                        </span></span>
                        <span class="rd-story-label">${esc(s.label)}</span>
                    </button>`).join('')}
            </div>
        </div>`;
}

function openStory(s) {
    haptic();
    markSeen(s.key);
    log('rd: свежее', state.userCard.status !== 'active', state.user, { kind: s.kind });
    if (s.link) { openLink(s.link, s.label, state.userCard.status !== 'active'); return; }
    const ov = document.createElement('div');
    ov.className = 'rd-story-overlay';
    const dt = new Date(String(s.date).slice(0, 10) + 'T12:00:00');
    ov.innerHTML = `<div class="rd-story-card" role="dialog" aria-label="${esc(s.label)}">
        <span class="rd-story-date">${dt.getDate()} ${MONTHS[dt.getMonth()]}</span>
        <p>${parseLinks(esc(s.text), state.userCard.status !== 'active')}</p>
        <button data-app-copy="copy_f32f7a6f6e1b2914fb7e" type="button" class="rd-story-close">понятно</button></div>`;
    ov.addEventListener('click', e => { if (e.target === ov || e.target.closest('.rd-story-close')) ov.remove(); });
    document.body.appendChild(ov);
}

// ---------- карточка ближайшего события ----------
const MON3S = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
// «сегодня в 19:00» / «завтра в 19:00» / «в пн, 16 ноября, в 19:00»; подписан – «напишем в бота …»
function annWhen(date, on) {
    const at = bookingOpensAt(date);
    if (!at) return '';
    const m = new Date(at + 3 * 3600000), hm = `${String(m.getUTCHours()).padStart(2, '0')}:${String(m.getUTCMinutes()).padStart(2, '0')}`;
    const day = m.toISOString().slice(0, 10), today = new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10);
    const tomorrow = new Date(Date.now() + 27 * 3600000).toISOString().slice(0, 10);
    const when = day === today ? `сегодня в ${hm}` : day === tomorrow ? `завтра в ${hm}` : esc(opensPhrase(date));
    return on ? `напишем в бота <b>${when}</b>, когда откроем запись` : `запись откроется <b>${when}</b>`;
}
function heroHtml(ev) {
    if (!ev) return '';
    const h = ev.hike;
    if (bookingNotOpen(h.date)) {
        // анонс (16.11 – компактная строка): дата хайка слева, название и время открытия записи, тумблер «напомнить в бота».
        // Нажатие на всю строку = тумблер (лист ожидания), детали до открытия записи не открываются
        const on = isWaitlisted(h.date);
        const d = new Date(h.date + 'T12:00:00');
        return `
        <button type="button" class="rd-annrow${on ? ' is-on' : ''}" id="rdHero" data-index="${ev.index}" aria-pressed="${on}">
            <span class="ar-date"><b>${d.getDate()}</b><small>${MON3S[d.getMonth()]}, ${['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'][d.getDay()]}</small></span>
            <span class="ar-tx"><span data-app-copy="copy_7be49ec0932ca83d94b1" class="ar-tag">анонс</span><span class="ar-title">${esc(h.title)}</span><span class="ar-when">${annWhen(h.date, on)}</span></span>
            <span class="ar-sw"><i class="ar-k"></i><span>${on ? 'напомним' : 'напомнить<br>в бота'}</span></span>
        </button>`;
    }
    const kind = eventKind(h);
    const booked = state.hikeBookingStatus?.[ev.index] === true;
    if (booked && (kind === 'hike' || kind === 'woman')) {
        return `<div class="rd-pass" id="rdHero">${boardingPassHtml(h, esc)}${otherBookingHtml(ev)}</div>`;
    }
    const tags = (Array.isArray(h.tags) ? h.tags : []).slice(0, 4);
    // обложка – наше фото с этого маршрута (assets/teaser), не схема трека; маршрута нет в фото – любой пейзаж клуба
    const img = `assets/teaser/${heroPhotoFor(h.title)}.webp`;
    return `
        <div class="rd-hero is-${kind}" id="rdHero" data-index="${ev.index}">
            <div class="rd-hero-cover" id="rdHeroCover">
                ${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : ''}
                <span class="rd-hero-when"><i></i>${esc(whenLabel(h))}</span>
                ${booked && isV2() ? '<span data-app-copy="copy_9b631d2cbe727405242a" class="rd-ok">✓ ты записан</span>' : ''}
            </div>
            <div class="rd-hero-body">
                <span class="rd-hero-title">${esc(h.title)}</span>
                ${tags.length ? `<div class="rd-tags">${tags.map(t => `<span>${esc(t)}</span>`).join('')}</div>` : ''}
                <div class="rd-going" id="rdGoing"><span data-app-copy="copy_bea0e89a5cf5e188b069" class="rd-going-wait">смотрю, кто идёт…</span></div>
                ${booked && isV2() ? ticketHtml(ev) : `<button type="button" class="rd-cta" id="rdHeroCta">${booked ? 'ты идёшь · детали' : 'открыть хайк'}</button>`}
            </div>
        </div>`;
}

// записан (классика v2): блок хайка = билет – действия из «моих записей», бокс к хайку, «ещё запись»
function otherBookings(ev) {
    const t = new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
    return (state.hikesWithTitle || []).map((h, i) => ({ h, i }))
        .filter(({ h, i }) => i !== ev.index && state.hikeBookingStatus?.[i] === true && h.date >= t && !isInactiveHike(h))
        .sort((a, b) => a.h.date.localeCompare(b.h.date));
}
function ticketHtml(ev) {
    const h = ev.hike;
    const city = yes(h.city) || yes(h.book_club);
    // 16.11: «твой билет» – снова открыть экран «ты в деле» (чат, что взять, точка сбора, телефон)
    const d = new Date(h.date + 'T12:00:00');
    const ticket = city ? '' : `<button type="button" class="rd-ticket" data-ticket="${h.date}"><span class="rd-tk-ck">✓</span><span class="rd-tk-tx"><b><span data-app-copy="copy_9cfc2f1a32124457829d">твой билет</span> · ${['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'][d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]}</b><small data-app-copy="copy_013d1e6a5d7314f2fb57">что взять, точка сбора, чат хайка</small></span><span class="rd-tk-go">›</span></button>`;
    return ticket + otherBookingHtml(ev);
}

function otherBookingHtml(ev) {
    const more = otherBookings(ev)[0];
    if (!more) return '';
    const md = new Date(more.h.date + 'T12:00:00');
    return `<button type="button" class="rd-more" data-more="${more.i}"><span data-app-copy="copy_48f512ddc31e77314b28">ещё запись</span><b>${md.getDate()} ${MONTHS[md.getMonth()]} · ${esc(more.h.title)} ›</b></button>`;
}

function avatarHtml(p, i) {
    const g = GRADS[i % GRADS.length];
    const photo = String(p.photoUrl || '');
    return `<span class="rd-av" style="background:linear-gradient(135deg,${g[0]},${g[1]})">${photo ? `<img src="${esc(photo)}" alt="" onerror="this.remove()">` : ''}${esc(firstName(p.name)[0] || '?').toUpperCase()}</span>`;
}

function agoLabel(ts) {
    const h = Math.max(1, Math.floor((Date.now() - Number(ts)) / 3600000));
    if (h < 24) return `${h} ч назад`;
    const d = Math.floor(h / 24);
    return d === 1 ? 'вчера' : `${d} ${plural(d, 'день', 'дня', 'дней')} назад`;
}

function fillGoing(ev, list) {
    const box = document.getElementById('rdGoing');
    if (!box) return;
    const h = ev.hike;
    const me = String(state.user?.id || '');
    const people = (Array.isArray(list) ? list : []).filter(p => p && p.userId);
    // записан сам, а список ещё старый (кэш сервера, только что записался) – «будь первым» не показываем
    const booked = state.hikeBookingStatus?.[ev.index] === true || state._userRegs?.[h.date] === true;
    if (booked && me && !people.some(p => String(p.userId) === me)) {
        people.unshift({ userId: me, name: [state.user?.first_name, state.user?.last_name].filter(Boolean).join(' '), photoUrl: state.user?.photo_url || '', timestamp: Date.now() });
    }
    const cap = capacityFor(h);
    const n = people.length;
    const left = Math.max(0, cap - n);
    const others = people.filter(p => String(p.userId) !== me);
    const names = others.slice(0, 2).map(p => esc(firstName(p.name)));
    const rest = others.length - names.length;
    const latest = others.slice().sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))[0];
    const showSeats = !yes(h.city) || Number(h.capacity) > 0;
    box.innerHTML = n ? `
        <div class="rd-going-row">
            <span class="rd-avs">${others.slice(0, 4).map(avatarHtml).join('')}</span>
            <span class="rd-going-text">${names.length ? `<b>${names.join(', ')}</b>` : ''}${rest > 0 ? `<br><span>и ещё ${rest} ${plural(rest, 'идёт', 'идут', 'идут')}</span>` : names.length ? '<br><span data-app-copy="copy_426b0275881de6d2bc48">уже идут</span>' : ''}</span>
            ${showSeats ? `<span class="rd-going-n">${n} / ${cap}</span>` : ''}
        </div>
        ${latest?.timestamp ? `<div class="rd-live"><i></i>новая запись: ${esc(latest.name)} · ${agoLabel(latest.timestamp)}</div>` : ''}
        ${showSeats ? `<div class="rd-seats"><span style="width:${Math.min(100, Math.round(n / cap * 100))}%"></span></div><div class="rd-seats-note">${left ? `осталось ${left} ${plural(left, 'место', 'места', 'мест')}` : 'мест нет – можно в лист ожидания'}</div>` : ''}`
        : `<div class="rd-live"><i></i>запись открыта – будь первым</div>`;
}

function mountCover(h) {
    const cover = document.getElementById('rdHeroCover');
    if (!cover || cover.querySelector('img')) return;
    // 3D-рельеф маршрута тем же снимком, что и для сторис; без трека – остаётся градиент
    setTimeout(() => {
        snapshotHikeMap(h, { width: 390, height: 230, ratio: 2, colorful: true }).then(canvas => {
            if (!canvas || !cover.isConnected) return;
            canvas.className = 'rd-hero-map';
            cover.prepend(canvas);
        }).catch(() => {});
    }, 700);
}

// ---------- сборка ----------
function greetingNameSuffix() {
    const name = String(window.Telegram?.WebApp?.initDataUnsafe?.user?.first_name ?? state.user?.first_name ?? '').trim();
    return name ? `, ${name}` : '';
}

window.addEventListener('club:telegram-ready', () => {
    const name = document.querySelector('#mainContent .rd-hello-name');
    if (name) name.textContent = greetingNameSuffix();
});

export function rdHomeTopHtml({ stories = true, teaser = false, mini = true, hero = true, between = '' } = {}) {
    const user = state.user;
    const now = new Date();
    const owner = state.userCard.status === 'active';
    const cardImg = owner && state.userCard.cardUrl ? state.userCard.cardUrl : 'assets/card-front.jpg';
    const ev = nextEvent();
    setRdGlow(ev ? eventKind(ev.hike) : 'hike');
    const storyBanner = hero ? photoBannerHtml(hike => hikeMapTrackGeometry(hike).segments.length > 0) : '';
    return `
        <div class="rd-head">
            <div class="rd-head-text">
                <span class="rd-date">${WEEKDAYS[now.getDay()]}, ${now.getDate()} ${MONTHS[now.getMonth()]}</span>
                <span class="rd-hello"><span data-app-copy="copy_e58f1e8c55fa105bdd3f">привет</span><span class="rd-hello-name">${esc(greetingNameSuffix())}</span></span>
            </div>
            ${mini ? '' : '<!--'}<button type="button" class="rd-mini-card${owner ? '' : ' is-guest'}" id="rdMiniCard" aria-label="${owner ? 'моя карта интеллигента' : 'карта интеллигента'}">
                ${owner ? `<img src="${esc(cardImg)}" alt="">
                <span>${Number(state.userCard.hikes || 0)}</span>`
                : `<span class="rd-mc"><img class="mc-grey" src="assets/card-grey.png" alt=""><i class="mb" style="background-image:url('assets/card-front.jpg')"></i><i class="g1" style="background-image:url('assets/card-front.jpg')"></i><i class="g2" style="background-image:url('assets/card-front.jpg')"></i><i class="g3"></i></span><span class="rd-q">?</span>`}
            </button>${mini ? '' : '-->'}
        </div>
        ${stories ? `<div id="clubStoriesHost">${storiesHtml(buildStories())}</div>` : '<div id="clubStoriesHost"></div>'}
        ${between}
        ${!ev ? storyBanner : ''}
        ${!hero ? '' : ev ? heroHtml(ev) : (teaser ? teaserHtml() : '')}
        ${ev ? storyBanner : ''}`;
}

// классический дизайн v2: только шапка с мини-картой и ближайший хайк (без «свежего» и свечения)
export function v2HomeTopHtml() { return rdHomeTopHtml({ stories: false, teaser: true }); }
// гость в v2: в углу мини-карта с глитчем (нажатие – слайдер покупки), большого блока с картой на главной нет
export function v2GuestTopHtml(cardHtml = '') { return rdHomeTopHtml({ stories: false, teaser: true, between: cardHtml }); }

// хайка с названием пока нет – компактная плашка «готовим хайк» с тумблером.
// Тумблер – постоянная подписка (localStorage hikeAlertsOn): пока включён, человек подписан на открытие записи
// каждой будущей даты-заглушки (тот же лист ожидания hike_waitlist, бот пишет при публикации хайка).
const ALERTS_KEY = 'hikeAlertsOn';
const MON3 = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
function alertsOn() { try { return localStorage.getItem(ALERTS_KEY) === '1'; } catch (e) { return false; } }
window.addEventListener('club:waitlist-updated', ({ detail }) => {
    const button = document.getElementById('v2TeaserBtn');
    if (!button || button.dataset.date !== detail.date) return;
    button.classList.toggle('is-on', detail.on);
    button.setAttribute('aria-checked', String(detail.on));
    const subtitle = document.getElementById('v2TgSub');
    if (subtitle) setUiCopy(subtitle, detail.on ? ["copy_15882e59b2a52e113075", 'сообщим, когда откроется запись'] : ["copy_39c0e81f1df68ef649cb", 'включи, чтобы узнать об открытии записи']);
    try { localStorage.setItem(ALERTS_KEY, detail.on ? '1' : '0'); } catch (e) {}
});
// пейзажи с хайков клуба без людей (assets/teaser, отобраны из «Хайкинг интеллигенция фото»); при каждом заходе – новое
const TEASER_PHOTOS = [
    ['ayudag-1', 'на Аю-Даг'], ['ayudag-2', 'на Аю-Даг'], ['ayudag-3', 'на Аю-Даг'],
    ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => [`demerdzhi-${n}`, 'на Демерджи']),
    ['eklizi-1', 'на Эклизи-Бурун'], ['eklizi-3', 'на Эклизи-Бурун'], ['eklizi-5', 'на Эклизи-Бурун'],
    ['kant-1', 'на Кант'],
    ...[1, 2, 3, 4].map(n => [`krestovaya-${n}`, 'на Крестовую гору']),
    ['tsarskaya-1', 'по Царской тропе'], ['tsarskaya-2', 'по Царской тропе'], ['tsarskaya-4', 'по Царской тропе'],
];
const ROUTE_KEYS = [['ayudag', /аю.?даг/i], ['demerdzhi', /демерд/i], ['eklizi', /эклизи|чатыр/i], ['kant', /кант/i], ['krestovaya', /крестов/i], ['tsarskaya', /царск/i]];
const heroPhotos = {};
export function heroPhotoFor(title, { matchedOnly = false } = {}) {
    const key = (ROUTE_KEYS.find(([, re]) => re.test(String(title || ''))) || [])[0];
    if (matchedOnly && !key) return null;
    if (heroPhotos[title]) return heroPhotos[title];
    const pool = TEASER_PHOTOS.map(([f]) => f).filter(f => !key || f.startsWith(key + '-'));
    return (heroPhotos[title] = pool[Math.floor(Math.random() * pool.length)]);
}
let teaserPhoto = null; // одна картинка на заход – перерисовки главной её не меняют
function pickTeaserPhoto() {
    if (teaserPhoto) return teaserPhoto;
    let last = '';
    try { last = localStorage.getItem('teaserPhotoLast') || ''; } catch (e) {}
    const pool = TEASER_PHOTOS.filter(([f]) => f !== last);
    teaserPhoto = pool[Math.floor(Math.random() * pool.length)];
    try { localStorage.setItem('teaserPhotoLast', teaserPhoto[0]); } catch (e) {}
    return teaserPhoto;
}

const researchRelease = Date.parse('2026-12-31T12:00:00+03:00');
const researchUnits = [
    ['день', 'дня', 'дней'], ['час', 'часа', 'часов'],
    ['минута', 'минуты', 'минут'], ['секунда', 'секунды', 'секунд'],
];

function researchBannerHtml() {
    return `
        <section class="research-release" aria-label="исследование «Человеческий опыт 2026»">
            <div class="research-sky">
                <div class="research-heading">до выхода исследования<time datetime="2026-12-31T12:00:00+03:00" aria-label="31 декабря в 12:00 по Москве">31 декабря</time></div>
                <div class="research-clock" role="timer" aria-live="off">
                    ${researchUnits.map(() => '<span><b></b><small></small></span>').join('')}
                </div>
            </div>
            <button type="button" class="research-access">
                <img src="assets/card-front.jpg" alt="">
                <span>исследование доступно<br><b>с картой интеллигента</b></span>
                <svg width="10" height="16" viewBox="0 0 10 16" fill="none" aria-hidden="true"><path d="m2 2 6 6-6 6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
            </button>
        </section>`;
}

let researchTimer;
function wireResearchBanner() {
    clearTimeout(researchTimer);
    const banner = document.querySelector('.research-release');
    if (!banner) return;
    banner.querySelector('.research-access').addEventListener('click', () => {
        haptic();
        if (state.userCard.status === 'active') renderPriv();
        else openCardSheet({ source: 'баннер исследования' });
    });
    const cells = banner.querySelectorAll('.research-clock span');
    function tick() {
        if (!banner.isConnected) return;
        const left = researchRelease - Date.now();
        if (left <= 0) {
            banner.remove();
            return;
        }
        const seconds = Math.ceil(left / 1000);
        const values = [Math.floor(seconds / 86400), Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60, seconds % 60];
        cells.forEach((cell, i) => {
            const digits = String(values[i]).padStart(2, '0');
            if (cell.firstElementChild.textContent === digits) return;
            cell.firstElementChild.textContent = digits;
            cell.lastElementChild.textContent = plural(values[i], ...researchUnits[i]);
        });
        researchTimer = setTimeout(tick, left % 1000 || 1000);
    }
    tick();
}

function teaserHtml() {
    // До конца года не возвращаем заглушку про подготовку хайка после отсчёта.
    const now = Date.now();
    if (now >= Date.parse('2026-12-27T00:00:00+03:00') && now < Date.parse('2027-01-01T00:00:00+03:00')) {
        return now < researchRelease ? researchBannerHtml() : '';
    }
    const t = nextTeaser();
    if (!t) return '';
    const d = new Date(t.date + 'T12:00:00');
    const on = isWaitlisted(t.date);
    const [file, where] = pickTeaserPhoto();
    return `
        <div class="card-container v2-tg" id="v2Teaser">
            <div class="v2-tg-photo" style="background-image:url('assets/teaser/${file}.webp')"><span>фото с хайка ${esc(where)}</span></div>
            <div class="v2-tg-row">
                <div class="v2-tg-date">${t.nextMonth ? '<b>🔔</b>' : `<b>${d.getDate()}</b><small>${MON3[d.getMonth()]}</small>`}</div>
                <div class="v2-tg-text">${t.nextMonth ? '<b>следующий хайк</b>' : '<b data-app-copy="copy_60179cfdda820f4c56a3">готовим хайк</b>'}<span id="v2TgSub" data-app-copy="${on ? 'copy_15882e59b2a52e113075' : 'copy_39c0e81f1df68ef649cb'}">${on ? 'сообщим, когда откроется запись' : 'включи, чтобы узнать об открытии записи'}</span></div>
                <button type="button" class="v2-tg-sw${on ? ' is-on' : ''}" id="v2TeaserBtn" data-date="${t.date}" role="switch" aria-checked="${on}" aria-label="уведомлять об открытии записи"></button>
            </div>
        </div>`;
}

let storyBannerExpiryTimer;
export function wireRdHomeTop() {
    wireResearchBanner();
    clearTimeout(storyBannerExpiryTimer);
    const storyBanner = document.querySelector('.post-hike-story-banner');
    if (storyBanner) {
        const expiresIn = Number(storyBanner.dataset.storyExpires) - Date.now();
        storyBannerExpiryTimer = setTimeout(() => storyBanner.remove(), Math.max(0, expiresIn));
        const hike = state.hikesWithTitle.find(item => item.date === storyBanner.dataset.storyHike);
        if (hike) {
            const input = storyBanner.querySelector('input');
            storyBanner.querySelector('.post-story-pick').addEventListener('click', () => input.click());
            storyBanner.querySelector('.post-story-phone').addEventListener('click', () => openPhotoStoryFor(hike));
            input.addEventListener('change', () => {
                const file = input.files[0];
                input.value = '';
                if (file) openPhotoStoryFor(hike, file);
            });
            import('./post-hike-story.js').then(({ photoStoryExample }) => photoStoryExample(hike)).then(url => {
                if (storyBanner.isConnected) storyBanner.querySelector('img').src = url;
            }).catch(() => {});
        }
    }
    // сторис клуба (js/ui/club-stories.js) заменяют «свежее в клубе», когда есть опубликованные
    const csHost = document.getElementById('clubStoriesHost');
    if (csHost) import('./club-stories.js').then(m => m.mountClubStories(csHost)).catch(e => console.error(e));
    const svHost = document.getElementById('surveyHost');
    if (svHost) import('./survey.js').then(m => m.mountSurveyBanner(svHost)).catch(e => console.error(e));
    const owner = state.userCard.status === 'active';
    const ev = nextEvent();
    document.getElementById('rdMiniCard')?.addEventListener('click', () => {
        haptic();
        log('rd: мини-карта', !owner, state.user);
        if (owner) renderPriv();
        else openCardSheet({ source: 'главная (новый дизайн)', hikeDate: ev?.hike.date, hikeTitle: ev?.hike.title });
    });
    const stories = buildStories();
    document.querySelectorAll('.rd-story').forEach(btn => btn.addEventListener('click', () => {
        const s = stories[Number(btn.dataset.story)];
        if (!s) return;
        btn.classList.remove('is-new');
        openStory(s);
    }));
    const tb = document.getElementById('v2TeaserBtn');
    if (tb) {
        const date = tb.dataset.date;
        // тумблер включён, а на эту дату ещё не подписан (новая заглушка) – подписываем тихо
        if (alertsOn() && !isWaitlisted(date)) toggleTeaserNotify(date).catch(() => {});
        tb.addEventListener('click', async () => {
            if (tb.disabled) return;
            tb.disabled = true;
            haptic();
            const want = !tb.classList.contains('is-on');
            tb.classList.toggle('is-on', want); tb.setAttribute('aria-checked', want);
            setUiCopy(document.getElementById('v2TgSub'), want ? ['copy_15882e59b2a52e113075', 'сообщим, когда откроется запись'] : ['copy_39c0e81f1df68ef649cb', 'включи, чтобы узнать об открытии записи']);
            try { localStorage.setItem(ALERTS_KEY, want ? '1' : '0'); } catch (e) {}
            log(want ? 'главная: уведомления о хайках – вкл' : 'главная: уведомления о хайках – выкл', !owner, state.user, { date });
            if (isWaitlisted(date) !== want) {
                const now = await toggleTeaserNotify(date, tb).catch(() => isWaitlisted(date));
                if (now !== want) {
                    tb.classList.toggle('is-on', now); tb.setAttribute('aria-checked', now);
                    setUiCopy(document.getElementById('v2TgSub'), now ? ['copy_15882e59b2a52e113075', 'сообщим, когда откроется запись'] : ['copy_39c0e81f1df68ef649cb', 'включи, чтобы узнать об открытии записи']);
                    try { localStorage.setItem(ALERTS_KEY, now ? '1' : '0'); } catch (e) {}
                }
            }
            tb.disabled = false;
        });
    }
    if (!ev) return;
    const annRow = document.querySelector('#rdHero.rd-annrow');
    if (annRow) {
        const date = ev.hike.date;
        const paint = on => {
            annRow.classList.toggle('is-on', on); annRow.setAttribute('aria-pressed', String(on));
            annRow.querySelector('.ar-when').innerHTML = annWhen(date, on);
            annRow.querySelector('.ar-sw span').innerHTML = on ? 'напомним' : 'напомнить<br>в бота';
        };
        annRow.addEventListener('click', async () => {
            if (annRow.disabled) return;
            annRow.disabled = true;
            log('rd: анонс – напомнить', !owner, state.user, { date });
            paint(await toggleTeaserNotify(date, annRow).catch(() => isWaitlisted(date)));
            annRow.disabled = false;
        });
        window.addEventListener('club:waitlist-updated', ({ detail }) => { if (detail.date === date && annRow.isConnected) paint(detail.on); });
        return;
    }
    const open = () => { haptic(); log('rd: ближайшее событие', !owner, state.user, { date: ev.hike.date }); showBottomSheet(ev.index); };
    const cta = document.getElementById('rdHeroCta');
    cta?.addEventListener('click', open);
    if (cta && state.user?.id && window.Telegram?.WebApp?.initData &&
        !state.hikeBookingStatus?.[ev.index] && state.pendingInvite?.date !== ev.hike.date &&
        !cta.parentElement.querySelector('.next-hike-toggle')) {
        mountNextHike(cta.parentElement, ev.hike.date);
    }
    // записан: вся карточка открывает шторку хайка (кроме билета и «ещё запись»)
    const heroEl = document.getElementById('rdHero');
    heroEl?.querySelector('.rd-ticket, .rd-pass-open')?.addEventListener('click', e => {
        e.stopPropagation(); haptic();
        const date = e.currentTarget.dataset.ticket || ev.hike.date;
        const fromBoardingPass = e.currentTarget.classList.contains('rd-pass-open');
        import('./calendar.js').then(m => m.openHikeTicket(date, { fromBoardingPass })).catch(() => {});
    });
    if (heroEl && heroEl.querySelector('.rd-ok')) heroEl.addEventListener('click', e => {
        if (e.target.closest('.rd-more, .rd-ticket')) return;
        open();
    });
    document.querySelector('#rdHero .rd-more')?.addEventListener('click', e => { haptic(); showBottomSheet(Number(e.currentTarget.dataset.more)); });
    document.getElementById('rdHeroCover')?.addEventListener('click', open);
    if (heroEl?.classList.contains('rd-pass')) {
        const map = heroEl.querySelector('.rd-pass-meeting[data-map]');
        map?.addEventListener('click', () => openLink(map.dataset.map, 'точка сбора из билета', !owner));
        mountBoardingPassProfile(heroEl, ev.hike);
        return;
    }
    // список «кто идёт» – мимо кэша сервера: после записи или переноса хайка кэш минуту показывал пустоту
    const d = ev.hike.date;
    fetchGoingFromServer([d], true)
        .then(g => (g && Array.isArray(g[d]) ? g[d] : fetchGoingFromServer([d]).then(([list]) => list)))
        .then(list => fillGoing(ev, list)).catch(() => fillGoing(ev, []));
}
