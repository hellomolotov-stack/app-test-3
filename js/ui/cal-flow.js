// js/ui/cal-flow.js – календарь «витрина с перспективой» + «колёсико дат» (07.11.2026; пока только @maxmolotov).
// Карточки событий листаются вбок со снапом: центральная крупная, соседние повёрнуты в 3D и притушены.
// Под ними – лента дат событий с насечками и лаймовой «линзой» в центре, как барабан выбора времени на iPhone:
// едет вместе с карточками, её можно крутить пальцем; каждая новая дата – щелчок вибрации (selectionChanged).
// Прошедшие события – чёрно-белые, будущие без маршрута – размытая картинка и «?».
import { state } from '../state.js';
import { haptic } from '../utils.js';
import { researchCard, researchDay, bindResearch } from './research-2026.js';
import { log } from '../api.js';
import { showBottomSheet, isPostponed, isWaitlisted, toggleTeaserNotify, fetchGoingFromServer } from './calendar.js';
import { heroPhotoFor } from './rd-home.js';
import { isUpcomingHike, hikeTiming, nextHikeMonthWaitlistDate } from '../hike-timing.js';
import { nextHikeLinkActive, nextHikeLinkDate } from './next-hike-link.js';
import { bookingNotOpen } from '../booking-opens.js';
import { DECEMBER_ANNOUNCEMENT_DATE, withCalendarAnnouncement } from './calendar-announcement.js';

const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const MON3 = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const MONN = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];
const WD = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
const SPRING_MONTH = '2027-03-01'; // ключ напоминания на первый хайк марта, не дата хайка
const CELL = 46;      // ширина ячейки даты в колёсике
const esc = t => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const yes = v => v === true || ['yes', 'true'].includes(String(v).toLowerCase());
const today = () => new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10);
const dt = d => new Date(d + 'T12:00:00');
const isTeaser = h => !(h.title && h.title.trim());
const isCity = h => yes(h.city) || yes(h.book_club) || (isTeaser(h) && /🏄/.test(h.emoji || ''));
const tick = () => { try { window.Telegram?.WebApp?.HapticFeedback?.selectionChanged(); } catch (e) {} };
function paintNotify(card, on) {
    card.classList.toggle('is-on', on);
    card.setAttribute('aria-pressed', String(on));
    const label = card.querySelector('.cf-tlab');
    if (label) label.textContent = on ? (card.dataset.lon || 'сообщим об открытии') : (card.dataset.loff || 'сообщить об открытии');
}
window.addEventListener('club:waitlist-updated', ({ detail }) => {
    document.querySelectorAll('.cf-card.is-teaser[data-date], .cf-card.is-announce[data-date]').forEach(card => {
        if (card.dataset.date === detail.date) paintNotify(card, detail.on);
    });
});

// все события: из приложения (с марта 2026) + хайки до приложения (assets/past-hikes.json – только даты и названия)
let preApp = null;
function events() {
    const t = today();
    const app = withCalendarAnnouncement(state.hikesList || [], t)
        .filter(h => h && /^\d{4}-\d{2}-\d{2}$/.test(h.date) && !yes(h.cancelled))
        .filter(h => (h.date < t ? !isTeaser(h) : true));
    const have = new Set(app.map(h => h.date));
    const old = (preApp || []).filter(h => !have.has(h.date)).map(h => ({ ...h, preApp: true }));
    const all = [...old, ...app].sort((a, b) => a.date.localeCompare(b.date));
    // в конце ленты – «следующий месяц в тумане»: подписка = лист ожидания на YYYY-MM-01 (Apps Script сообщит при первом хайке месяца)
    const last = all[all.length - 1];
    const hasSpringHike = app.some(h => h.date >= SPRING_MONTH && h.date < '2027-06-01' && !isCity(h) && !isPostponed(h));
    if (t >= '2026-12-07' && t < '2027-04-01' && !hasSpringHike && !have.has(SPRING_MONTH)) {
        const spring = { date: SPRING_MONTH, nextMonth: true, spring: true };
        const position = all.findIndex(h => h.date > SPRING_MONTH);
        all.splice(position < 0 ? all.length : position, 0, spring);
    } else if (last && last.date >= t && !app.some(h => h.date === DECEMBER_ANNOUNCEMENT_DATE && h.date >= t && !isPostponed(h))) {
        all.push({ date: nextHikeMonthWaitlistDate(last.date), nextMonth: true });
    }
    return all;
}
function photo(h) {
    const v = state.hikePhotos?.[h.date];
    if (v) return `/api/hikes?photo=${h.date}&v=${v}`;
    if (isCity(h) && /^https?:|^\//.test(String(h.image || '')) && !/trek|tropa/i.test(h.image)) return h.image;
    return `assets/teaser/${heroPhotoFor(isTeaser(h) ? `?${h.date}` : h.title)}.webp`;
}
function cardHtml(h, i) {
    if (h.research) return researchCard(i);
    const t = today(), past = !h.spring && h.date < t, teaser = isTeaser(h), d = dt(h.date);
    const timing = h.date === t && !h.nextMonth && !teaser && !isCity(h) && !isPostponed(h) ? hikeTiming(h) : null;
    const completed = past || timing?.isCompletedToday;
    const wi = (state.hikesWithTitle || []).findIndex(x => x.date === h.date);
    const booked = !completed && !teaser && wi >= 0 && state.hikeBookingStatus?.[wi] === true;
    const when = `${WD[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]}${past && d.getFullYear() !== new Date().getFullYear() ? ` ${d.getFullYear()}` : ''}${h.time ? ` · ${esc(h.time)}` : ''}`;
    const tag = completed ? `<span class="cf-tag is-past">${isCity(h) ? 'завершено' : 'хайк завершён'}</span>`
        : teaser ? '<span data-app-copy="copy_2e3c54f9419b135864fe" class="cf-tag is-soon">готовим</span>'
        : booked ? '<span data-app-copy="copy_9b631d2cbe727405242a" class="cf-tag is-booked">✓ ты записан</span>'
        : timing?.isUnderway ? '<span class="cf-tag">хайк идёт</span>'
        : isCity(h) ? '<span data-app-copy="copy_eab53e5231a45007606e" class="cf-tag is-city">в городе</span>' : '<span data-app-copy="copy_72d79e96e893be8b8aaf" class="cf-tag">запись открыта</span>';
    const on = teaser && isWaitlisted(h.date);
    const cls = `cf-card${completed ? ' is-past' : ''}${teaser ? ' is-teaser' : ''}${on ? ' is-on' : ''}`;
    if (h.spring) {
        return `<button type="button" class="${cls} is-next is-spring" data-i="${i}" data-date="${h.date}" data-lon="напомним" data-loff="напомнить" aria-pressed="${!!on}"><span class="cf-bg"></span><span class="cf-q" aria-hidden="true">🌸</span><span class="cf-tag is-soon">скоро</span>
            <span class="cf-in cf-in-t"><small>весна</small><b class="cf-title">весенние хайки</b></span>
            <span class="cf-tbar"><span class="cf-tlab">${on ? 'напомним' : 'напомнить'}</span><i class="cf-sw"></i></span></button>`;
    }
    if (h.nextMonth) {
        // заглушка в конце ленты: размытая зима, снежинка, «сообщить об открытии» на весь месяц
        const m = d.getMonth(), winter = m === 11 || m <= 1;
        return `<button type="button" class="${cls} is-next" data-i="${i}" data-date="${h.date}" aria-pressed="${!!on}"><span class="cf-bg"></span><span class="cf-q">${winter ? '❄' : '?'}</span><span data-app-copy="copy_2e3c54f9419b135864fe" class="cf-tag is-soon">готовим</span>
            <span class="cf-in cf-in-t"><small>${MONN[m]}</small><b class="cf-title">${winter ? 'зимние хайки' : 'новые маршруты'}</b></span>
            <span class="cf-tbar"><span class="cf-tlab">${on ? 'сообщим об открытии' : 'сообщить об открытии'}</span><i class="cf-sw"></i></span></button>`;
    }
    const bg = '<span class="cf-bg"></span>';
    if (isPostponed(h)) {
        // Перенесённый хайк может сохранить название, но карточка ведёт к следующей дате.
        return `<button type="button" class="cf-card is-moved" data-i="${i}" data-date="${h.date}">${bg}<span class="cf-q">→</span><span data-app-copy="copy_170db65f62b035361626" class="cf-tag is-soon">перенесён</span>
            <span class="cf-in cf-in-t"><small>${when}</small></span>
            <span class="cf-tbar"><span data-app-copy="copy_6dc6d430215a201db5f5" class="cf-tlab">хайк перенесён</span></span></button>`;
    }
    if (teaser) {
        // будущий без маршрута: «?», колокольчик, строка с тумблером; подписан – карточка «загорается» лаймом
        const dated = h.date === DECEMBER_ANNOUNCEMENT_DATE;
        const label = dated ? (on ? 'напомним' : 'напомнить') : (on ? 'сообщим об открытии' : 'сообщить об открытии');
        const copy = dated ? ' data-lon="напомним" data-loff="напомнить"' : '';
        return `<button type="button" class="${cls}" data-i="${i}" data-date="${h.date}" aria-pressed="${!!on}"${copy}>${bg}<span class="cf-q">?</span>${tag}<span data-app-copy="ticketBell" class="cf-bell">🔔</span>
            <span class="cf-in cf-in-t"><small>${when}</small>${dated ? '<b class="cf-title">готовим хайк</b>' : ''}</span>
            <span class="cf-tbar"><span class="cf-tlab">${label}</span><i class="cf-sw"></i></span></button>`;
    }
    if (!completed && bookingNotOpen(h.date)) {
        // анонс без записи: фото и название видны, сверху «с 17 ноября», внизу «напомнить»; детали не открываются
        const on2 = isWaitlisted(h.date);
        return `<button type="button" class="cf-card is-announce${on2 ? ' is-on' : ''}" data-i="${i}" data-date="${h.date}" aria-pressed="${on2}">${bg}
            <span data-app-copy="copy_7be49ec0932ca83d94b1" class="cf-tag">анонс</span><span class="cf-in cf-in-t"><small>${when}</small><b class="cf-title" lang="ru">${esc(h.title)}</b></span>
            <span class="cf-tbar"><span class="cf-tlab">${on2 ? 'сообщим об открытии' : 'сообщить об открытии'}</span><i class="cf-sw"></i></span></button>`;
    }
    const sub = completed ? (h.preApp ? (h.n ? `были ${h.n}` : 'до приложения') : 'смотреть отчёт') : (booked || timing?.isUnderway) ? 'детали' : 'детали и запись';
    const title = esc(h.title)
        .replace(/(Массан)(дров)(ской)/gi, '$1&shy;$2&shy;$3')
        .replace(/(Черно)(реченск)/gi, '$1&shy;$2');
    return `<button type="button" class="${cls}" data-i="${i}" data-date="${h.date}">${bg}
        ${tag}<span class="cf-in"><small>${when}</small><b class="cf-title" lang="ru">${title}</b><span class="cf-going" data-going="${h.date}"></span><em>${sub}</em></span></button>`;
}
function wheelHtml(list) {
    const t = today();
    return `<div class="cf-wheel" aria-hidden="true"><span class="cf-lens"></span><div class="cf-wl">${list.map((h, i) => {
        if (h.research) return researchDay(i);
        const d = dt(h.date);
        if (h.spring) return `<span class="cf-d is-next" data-w="${i}"><small>весна</small><b>🌸</b></span>`;
        if (h.nextMonth) return `<span class="cf-d is-next" data-w="${i}"><small>${MON3[d.getMonth()]}</small><b data-app-copy="copy_750ed7638b575446dd33">❄</b></span>`;
        return `<span class="cf-d${h.date < t ? ' is-past' : ''}${isCity(h) ? ' is-city' : ''}" data-w="${i}"><small>${WD[d.getDay()]}</small><b>${d.getDate()}</b></span>`; }).join('')}</div></div>
        <div class="cf-mon"><span data-mp></span><b data-mc></b><span data-mn></span></div>`;
}

// Общий таймер календаря срабатывает на границах фаз и при возврате в приложение.
// При обычном возврате не перестраиваем карусель и не сбрасываем выбранную дату.
function clockPhase() {
    const date = today();
    const hike = state.hikesList?.find(h => h?.date === date && !isCity(h) && !isTeaser(h) && !isPostponed(h));
    if (!hike) return date;
    const timing = hikeTiming(hike);
    return date + (timing.isCompletedToday ? ':done' : timing.isUnderway ? ':underway' : ':open');
}
window.addEventListener('club:hike-clock', () => {
    const container = document.getElementById('calendarContainer');
    if (!container?.querySelector('.cf-track') || container.dataset.clockPhase === clockPhase()) return;
    const selected = container.querySelector('.cf-d.is-on')?.dataset.w;
    renderCalFlow(container, container.querySelectorAll('.cf-card')[selected]?.dataset.date);
});

export function renderCalFlow(container, selectedDate) {
    container.dataset.clockPhase = clockPhase();
    if (preApp === null) {
        preApp = [];
        fetch('assets/past-hikes.json').then(r => (r.ok ? r.json() : [])).then(j => {
            preApp = Array.isArray(j) ? j : [];
            if (preApp.length && container.isConnected) renderCalFlow(container);
        }).catch(() => {});
    }
    const list = events();
    const t = today();
    // Отпечаток между прошедшими и будущими событиями. У исследования нет даты хайка.
    const featured = t >= '2026-12-27';
    if (featured) {
        const next = list.findIndex(h => h.date >= t && (h.date !== t || !hikeTiming(h).isCompletedToday));
        list.splice(next < 0 ? list.length : next, 0, { research: true });
    }
    if (!list.length) { container.innerHTML = ''; return; }
    // в центр – событие ПОСЛЕ того, что уже стоит наверху главной (ближайший хайк или плашка «готовим»)
    const topDate = ((state.hikesList || []).filter(h => h && h.date >= t && !yes(h.cancelled) && !yes(h.book_club) && !(yes(h.city) && !isTeaser(h)) && !isPostponed(h))
        .sort((a, b) => a.date.localeCompare(b.date))[0] || {}).date || '';
    let start = list.findIndex(h => !h.nextMonth && (topDate ? h.date > topDate : h.date >= t));
    if (start < 0) start = list.findIndex(h => !h.nextMonth && h.date >= t);
    if (start < 0) start = list.findIndex(h => h.spring);
    if (start < 0) start = list.findLastIndex(h => !h.nextMonth);
    // запись на ближайший хайк открыта, а человек на него не записан – в центре календаря именно он, а не следующее событие
    const ni = (state.hikesWithTitle || []).findIndex(h => h && !yes(h.cancelled) && !yes(h.book_club) && !isPostponed(h) && isUpcomingHike(h));
    const nh = ni >= 0 ? state.hikesWithTitle[ni] : null;
    if (nh && state.hikeBookingStatus?.[ni] !== true && !hikeTiming(nh).isClosed) {
        const at = list.findIndex(h => h.date === nh.date);
        if (at >= 0) start = at;
    }
    // Под билетом показываем именно его хайк, а не следующий анонс.
    const passDate = container.closest('#mainContent')?.querySelector('#rdHero .rd-pass-open[data-ticket]')?.dataset.ticket;
    const passIndex = passDate ? list.findIndex(h => !h.nextMonth && h.date === passDate) : -1;
    if (passIndex >= 0) start = passIndex;
    else {
        const finished = list.findIndex(h => h.date === t && !h.nextMonth && !isTeaser(h) && !isCity(h)
            && !isPostponed(h) && hikeTiming(h).isCompletedToday);
        if (finished >= 0) start = finished;
    }

    if (featured) start = list.findIndex(h => h.research);
    const linkedDate = selectedDate || nextHikeLinkDate();
    const linked = linkedDate ? list.findIndex(h => h.date === linkedDate) : -1;
    if (linked >= 0) start = linked;
    container.className = 'card-container cf-wrap';
    container.innerHTML = `
        <div class="cf-head"><b data-app-copy="copy_25c5ee9e379e5cff52f9">календарь</b><span>${list.filter(h => h.date >= t && !h.nextMonth).length} впереди</span></div>
        <div class="cf-track">${list.map(cardHtml).join('')}</div>
        ${wheelHtml(list)}`;
    const track = container.querySelector('.cf-track');
    let interacted = false;
    const markInteracted = () => { interacted = true; };
    container.addEventListener('pointerdown', markInteracted, { once: true, passive: true });
    container.addEventListener('wheel', markInteracted, { once: true, passive: true });
    const cards = [...track.children];
    const toggleResearch = featured && bindResearch(container.querySelector('.cf-research'));
    const backgrounds = cards.map(card => card.querySelector('.cf-bg'));
    const wl = container.querySelector('.cf-wl');
    const days = [...wl.children];
    const mP = container.querySelector('[data-mp]'), mC = container.querySelector('[data-mc]'), mN = container.querySelector('[data-mn]');
    const step = () => (cards[1] ? cards[1].offsetLeft - cards[0].offsetLeft : cards[0].offsetWidth);
    const posNow = () => (track.scrollLeft + track.clientWidth / 2 - (cards[0].offsetLeft + cards[0].offsetWidth / 2)) / step();
    let cur = -1;
    const update = () => {
        const raw = posNow(), pos = Number.isFinite(raw) ? Math.max(0, Math.min(list.length - 1, raw)) : Math.max(0, cur);
        cards.forEach((c, i) => {
            const k = Math.max(-1.6, Math.min(1.6, i - pos)), a = Math.min(1, Math.abs(k));
            c.style.transform = `perspective(900px) rotateY(${-k * 26}deg) scale(${1 - a * .14})`;
            c.style.opacity = String(1 - a * .4);
            c.style.zIndex = String(10 - Math.round(Math.abs(k) * 3));
        });
        wl.style.transform = `translateX(${-(pos * CELL + CELL / 2)}px)`;
        const best = Math.round(pos);
        if (best !== cur) {
            if (cur !== -1) tick();
            cur = best;
            // Загружаем обложки рядом с выбранной датой, не всю историю за один раз.
            for (let i = Math.max(0, best - 2); i <= Math.min(list.length - 1, best + 2); i++) {
                const background = backgrounds[i];
                if (list[i].research || background.style.backgroundImage) continue;
                const url = list[i].spring ? 'assets/teaser/krestovaya-1.webp'
                    : list[i].nextMonth ? 'assets/teaser/demerdzhi-3.webp' : photo(list[i]);
                background.style.backgroundImage = `url(${JSON.stringify(url)})`;
            }
            days.forEach((d, i) => d.classList.toggle('is-on', i === best));
            if (!list[best]) return;
            const m = dt(list[best].research ? t : list[best].date), mi = m.getMonth();
            mP.textContent = MON3[(mi + 11) % 12]; mC.textContent = MONN[mi]; mN.textContent = MON3[(mi + 1) % 12];
        }
    };
    let raf = 0;
    track.addEventListener('scroll', () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(update); }, { passive: true });
    const center = (i, smooth) => { const c = cards[i]; if (c) track.scrollTo({ left: c.offsetLeft - (track.clientWidth - c.offsetWidth) / 2, behavior: smooth ? 'smooth' : 'auto' }); };
    requestAnimationFrame(() => {
        center(start, false); update();
        let hinted = false; try { hinted = localStorage.getItem('cfHinted2') === '1'; } catch (e) {}
        if (!featured && !hinted && passIndex < 0) setTimeout(() => {
            if (interacted || !container.isConnected || nextHikeLinkActive()) return;
            try { localStorage.setItem('cfHinted2', '1'); } catch (e) {}
            track.scrollBy({ left: 80, behavior: 'smooth' });
            setTimeout(() => { if (!interacted && container.isConnected && !nextHikeLinkActive()) center(start, true); }, 520);
        }, 900);
    });

    // колёсико: тянешь пальцем – карусель едет (ячейка колёсика = одна карточка); тап по дате – к ней
    const wheel = container.querySelector('.cf-wheel');
    let wx = null, wStart = 0, moved = false;
    wheel.addEventListener('pointerdown', e => { wx = e.clientX; wStart = track.scrollLeft; moved = false; wheel.setPointerCapture?.(e.pointerId); track.style.scrollSnapType = 'none'; });
    wheel.addEventListener('pointermove', e => {
        if (wx === null) return;
        const dx = e.clientX - wx; if (Math.abs(dx) > 3) moved = true;
        track.scrollLeft = wStart - dx / CELL * step();
    });
    const wEnd = e => {
        if (wx === null) return;
        track.style.scrollSnapType = '';
        if (!moved) {
            const r = wheel.getBoundingClientRect();
            const target = Math.round(posNow() + (e.clientX - (r.left + r.width / 2)) / CELL);
            center(Math.max(0, Math.min(list.length - 1, target)), true);
        } else center(Math.max(0, Math.min(list.length - 1, Math.round(posNow()))), true);
        wx = null;
    };
    wheel.addEventListener('pointerup', wEnd); wheel.addEventListener('pointercancel', wEnd);

    cards.forEach((c, i) => c.addEventListener('click', async () => {
        // «хайк перенесён» не открывается – листаем календарь к следующей карточке
        if (c.classList.contains('is-moved')) { haptic(); center(Math.min(list.length - 1, i + 1), true); return; }
        if (i !== cur) { haptic(); center(i, true); return; }
        const h = list[i];
        haptic();
        if (h.research) return toggleResearch();
        log('календарь-витрина: карточка', state.userCard?.status !== 'active', state.user, { date: h.date });
        if (isTeaser(h) || c.classList.contains('is-announce')) {
            c.disabled = true;
            const on = await toggleTeaserNotify(h.date, c).catch(() => isWaitlisted(h.date));
            paintNotify(c, on);
            c.disabled = false;
            return;
        }
        if (h.preApp) return;
        const idx = (state.hikesWithTitle || []).findIndex(x => x.date === h.date);
        if (idx >= 0) showBottomSheet(idx);
    }));
    const dates = list.filter(h => h.date >= t && !isTeaser(h) && !isPostponed(h) && !h.nextMonth && !bookingNotOpen(h.date)).map(h => h.date).slice(0, 8);
    if (dates.length) fetchGoingFromServer(dates).then(lists => dates.forEach((d, k) => fillGoing(container, d, lists[k]))).catch(() => {});
}

const GRADS = [['#f6b26b', '#e06666'], ['#6fa8dc', '#3d85c6'], ['#93c47d', '#38761d'], ['#c27ba0', '#741b47'], ['#ffd966', '#bf9000']];
const first = n => String(n || '').trim().split(/\s+/)[0] || '';
function fillGoing(container, date, lst) {
    const box = container.querySelector(`[data-going="${date}"]`);
    const people = (Array.isArray(lst) ? lst : []).filter(p => p && p.userId);
    if (!box || !people.length) return;
    const av = people.slice(0, 4).map((p, i) => { const g = GRADS[i % GRADS.length];
        return `<i style="background:linear-gradient(135deg,${g[0]},${g[1]})">${p.photoUrl ? `<img src="${esc(p.photoUrl)}" alt="" onerror="this.remove()">` : esc((first(p.name)[0] || '?').toUpperCase())}</i>`; }).join('');
    const names = people.slice(0, 2).map(p => esc(first(p.name))).filter(Boolean).join(', ');
    const rest = people.length - Math.min(2, people.length);
    box.innerHTML = `<span class="cf-avs">${av}</span><span>${names}${rest > 0 ? ` +${rest}` : ''}</span>`;
}
