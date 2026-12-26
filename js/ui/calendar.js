import { mountNextHike } from './next-hike.js';
import { canAnswerHikeIntent, fillParticipantHikeIntents } from './hike-intent.js';
import { setUiCopy } from './copy-editor.js';
// js/ui/calendar.js – финальная версия (городские события: запись для владельцев карт, баннеры для гостей)
import { bookingNotOpen, opensPhrase } from '../booking-opens.js';
import { ensureSmoothDem, smoothDemTiles } from './smooth-dem.js';
import { requireAdmission } from './admission.js';
import { hikeTiming, isInactiveHike, isPostponed, isUpcomingHike, moscowDateKey, nextHikeMonthWaitlistDate } from '../hike-timing.js';
import { trackFunnel } from '../analytics.js';
import { passCodeFor } from '../pass-store.js';
import { isAdmissionPilot, admission } from '../admission.js';
import { haptic, openLink, openLetterLink, parseLinks, formatDateForDisplay, normalizeDate, mainDiv, tg, showConfetti } from '../utils.js';
import { openCardSheet } from './card-sheet.js';
import { hikingBoxEnabled, mountHikingBoxPlate, hikingBoxRowHtml, bindHikingBoxRow } from './hiking-box.js';
import { state, saveBookingStatusToLocal } from '../state.js';
import { log, updateRegistrationInSheet, initPayment, sendBookingNotification, setHikeWaitlist, markPaymentSeen, paymentErrorText } from '../api.js';
import {
    getDatabase,
    subscribeToParticipantCount,
    loadAllParticipants,
    loadAllProfiles,
    loadUserRegistrations
} from '../firebase.js';
import { renderHome } from './home.js';
import { renderProfiles } from './profiles.js';
import { renderNewcomerPage, renderGift, renderPassPage, renderGuestPrivileges } from './privileges.js';
import { renderSuggestEvent } from './suggest-event.js';
import { openOnboardingChat } from './chat-entry.js';
import { maybeAskNotifications, ensureCanMessage, needsWriteAccess } from './notify-optin.js';
import { getRouteForHikeTitle } from './personal-routes-map.js';
import { setLumenContext } from './lumen.js';
import { isRedesign, isV2 } from '../redesign.js';
import { INTELLIGENTSIA_ROUTES } from './intelligentsia-routes-data.js';
import { getIntelligentsiaRouteTrack } from './intelligentsia-routes.js';
import { routeTravelSegments } from './intelligentsia-routes-catalog.js';
import { bookHike, cancelHike, bookingErrorText } from '../registration.js';
import { rememberCardPayment } from './payment-return.js';
import { fetchServerStatus, withTimeout, fetchWithTimeout } from '../net.js';
import { ensureMapLibre } from './maplibre-loader.js';
import { withCalendarAnnouncement } from './calendar-announcement.js';
import { ensureMmNotes, mmNoteForDate, openMmReader } from './mm-reader.js';

// лимит участников хайка: столько мест показываем и после стольких запись закрывается
const HIKE_CAPACITY = 10;
// мест на событии: своё число из админки (capacity), иначе 10
export const capacityFor = h => (Number(h?.capacity) > 0 ? Number(h.capacity) : HIKE_CAPACITY);
const capacityForDate = date => capacityFor((state.hikesWithTitle || []).find(h => h.date === date));

let currentCalendarYear = new Date().getFullYear();
let currentCalendarMonth = new Date().getMonth();

function hasHikesInMonth(year, month) {
    const monthStr = `${year}-${String(month + 1).padStart(2, '0')}`;
    return state.hikesWithTitle.some(hike => hike.date.startsWith(monthStr));
}

function startSpinner(btn) {
    btn.innerHTML = '<span class="btn-spinner"></span>';
    return () => {};
}

export function renderCalendar(container) {
    // классика v2 (пока только @maxmolotov) – календарь «полоса дней» (day-strip.js)
    // витрина с перспективой (вариант Б, 06.11) – пока только @maxmolotov; остальным v2 – «события» (day-strip.js)
    if (container && isV2()) {
        scheduleHikeClock();
        import('./cal-flow.js').then(m => m.renderCalFlow(container)).catch(e => console.error(e));
        return;
    }
    if (container && isV2()) { import('./day-strip.js').then(m => m.renderDayStrip(container)).catch(e => console.error(e)); return; }
    if (isEventsFeedUser()) return renderEventsFeed(container);
    const year = currentCalendarYear,
        month = currentCalendarMonth;
    const today = new Date();
    const todayMidnight = new Date(today);
    todayMidnight.setHours(0, 0, 0, 0);
    const currentYear = today.getFullYear(),
        currentMonth = today.getMonth(),
        currentDate = today.getDate();
    const monthNames = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];
    const firstDay = new Date(year, month, 1).getDay();
    let startOffset = firstDay === 0 ? 6 : firstDay - 1;
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const weekdays = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'];
    const hasPrevMonth = hasHikesInMonth(year, month - 1);
    const hasNextMonth = hasHikesInMonth(year, month + 1);

    let calendarHtml = `
        <h2 data-app-copy="copy_25c5ee9e379e5cff52f9" class="section-title" style="margin:0 16px 16px 16px;">календарь</h2>
        <div class="calendar-item">
            <div class="calendar-header-with-legend">
                <div style="display: flex; align-items: center; justify-content: space-between; width: 100%; margin-bottom: 8px;">
                    <h3 style="margin:0;">${monthNames[month]} ${year}</h3>
                    <div style="display: flex; gap: 8px;">
                        <button class="calendar-nav-arrow" id="prevMonthBtn" ${!hasPrevMonth ? 'disabled style="opacity:0.3; pointer-events:none;"' : ''}>
                            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M15 18l-6-6 6-6"/></svg>
                        </button>
                        <button class="calendar-nav-arrow" id="nextMonthBtn" ${!hasNextMonth ? 'disabled style="opacity:0.3; pointer-events:none;"' : ''}>
                            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 18l6-6-6-6"/></svg>
                        </button>
                    </div>
                </div>
                <div class="calendar-legend" style="display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 12px;">
                    <span data-app-copy="copy_ad4dc824fc3c46e90edb" class="bottom-sheet-tag" style="background: rgba(255,255,255,0.1); color: white;">📷 отчёт</span>
                    <span data-app-copy="copy_98f79089551e206c9235" class="bottom-sheet-tag" style="background: rgba(255,255,255,0.1); color: white;">🎟️ запись</span>
                    <span data-app-copy="copy_59e6ccee40176a816ced" class="bottom-sheet-tag" style="background: rgba(255,255,255,0.1); color: white;">⛰️ готовим хайк</span>
                    <span data-app-copy="copy_f4e2a8a1f8003ccbc538" class="bottom-sheet-tag" style="background: rgba(255,255,255,0.1); color: white;">🌧️ дата перенесена</span>
                    <span data-app-copy="copy_cb78dd023299abadcdfe" class="bottom-sheet-tag" style="background: rgba(255,255,255,0.1); color: white;">🏄🏻‍♂️ готовим событие</span>
                </div>
            </div>
            <div class="weekdays">${weekdays.map(d => `<span>${d}</span>`).join('')}</div>
            <div class="calendar-grid" id="calendarGrid">
    `;

    for (let i = 0; i < startOffset; i++) calendarHtml += `<div class="calendar-day empty"></div>`;

    for (let day = 1; day <= daysInMonth; day++) {
        const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        const isToday = year === currentYear && month === currentMonth && day === currentDate;
        const hike = state.hikesData[dateStr];
        const isHikeExist = !!hike;
        const isPlaceholder = isHikeExist && (!hike.title || hike.title.trim() === '');
        const isFullHike = isHikeExist && hike.title && hike.title.trim() !== '';
        const isPast = isFullHike && new Date(dateStr) < todayMidnight;
        const isCancelled = isFullHike && hike.cancelled === true;
        const isWoman = isFullHike && hike.woman === 'yes';
        const isCity = isFullHike && (hike.city === true || hike.city === 'yes');
        const isBookClub = isFullHike && hike.book_club === true;

        let classes = 'calendar-day';
        if (isToday) classes += ' today';
        if (isFullHike) {
            classes += ' hike-day';
            if (isPast) classes += ' past';
            if (isWoman) classes += ' woman-hike';
        } else if (isPlaceholder) {
            classes += ' placeholder-day';
        }

        let innerHtml = `${day}`;
        if (isFullHike) {
            if (isPast && hasReportLink(hike))
                innerHtml += `<span data-app-copy="copy_6a8fe57e59bad9adc011" class="calendar-emoji">📷</span>`;
            else if (isPast && (hike.letter_text || hike.letter_link))
                innerHtml += `<span data-app-copy="copy_93b2d3447a7fdd7df7ce" class="calendar-emoji-letter">✉️</span>`;
            else if (hike.emoji && hike.emoji.trim() !== '')
                innerHtml += `<span class="calendar-emoji">${hike.emoji}</span>`;
            else {
                const hikeIndex = state.hikesWithTitle.findIndex(h => h.date === dateStr);
                if (!isPast && hikeIndex !== -1 && state.hikeBookingStatus[hikeIndex] === true && !isInactiveHike(hike)) {
                    innerHtml += `<span data-app-copy="copy_a6296025843caf7069a8" class="calendar-emoji">🎟️</span>`;
                    classes += ' booked-day';
                }
            }
            if (isCancelled) {
                innerHtml += `<span data-app-copy="copy_8162a3e4c7fa2a2c13fc" class="calendar-emoji">🚫</span>`;
                classes += ' cancelled-hike';
            }
        } else if (isPlaceholder) {
            if (hike.emoji && hike.emoji.trim() !== '')
                innerHtml += `<span class="calendar-emoji">${hike.emoji}</span>`;
            else
                innerHtml += `<span data-app-copy="copy_bef082c71fa56883d67e" class="calendar-emoji">💫</span>`;
        }

        let inlineStyle = '';
        if (isBookClub && isPast) {
            inlineStyle = ' style="background: rgba(255, 241, 178, 0.3) !important; color: #000000 !important; border-radius: 50%;"';
        } else if (isBookClub) {
            inlineStyle = ' style="background: #FFF1B2 !important; color: #000000 !important; border-radius: 50%;"';
        } else if (isCity && isPast) {
            inlineStyle = ' style="background: rgba(65, 181, 237, 0.3) !important; color: #000000 !important; border-radius: 50%;"';
        } else if (isCity) {
            inlineStyle = ' style="background: #41B5ED !important; color: #ffffff !important; border-radius: 50%;"';
        } else if (isToday) {
            inlineStyle = ' style="background: #ffffff !important; color: #000000 !important;"';
        }

        if (isFullHike || isPlaceholder) {
            calendarHtml += `<div class="${classes}" data-date="${dateStr}"${inlineStyle}>${innerHtml}</div>`;
        } else {
            calendarHtml += `<div class="${classes}">${day}</div>`;
        }
    }
    calendarHtml += `</div>
            <div style="display: flex; justify-content: flex-end; padding: 8px 4px 4px 4px;">
                <button class="btn-suggest-event" id="suggestEventBtn">+ предложить событие</button>
            </div>
        </div>`;
    container.innerHTML = calendarHtml;

    const prevBtn = document.getElementById('prevMonthBtn');
    const nextBtn = document.getElementById('nextMonthBtn');
    if (prevBtn)
        prevBtn.addEventListener('click', () => {
            if (hasPrevMonth) {
                currentCalendarMonth--;
                if (currentCalendarMonth < 0) {
                    currentCalendarMonth = 11;
                    currentCalendarYear--;
                }
                renderCalendar(container);
            }
        });
    if (nextBtn)
        nextBtn.addEventListener('click', () => {
            if (hasNextMonth) {
                currentCalendarMonth++;
                if (currentCalendarMonth > 11) {
                    currentCalendarMonth = 0;
                    currentCalendarYear++;
                }
                renderCalendar(container);
            }
        });

    document.querySelectorAll('.calendar-day.hike-day').forEach(el => {
        el.addEventListener('click', () => {
            const date = el.dataset.date;
            const index = state.hikesWithTitle.findIndex(h => h.date === date);
            if (index !== -1) {
                log('выбор даты', state.userCard.status !== 'active', state.user, { date });
                showBottomSheet(index);
            }
        });
    });

    bindSuggestEventButton();
}

function bindSuggestEventButton() {
    const suggestBtn = document.getElementById('suggestEventBtn');
    if (suggestBtn) {
        suggestBtn.addEventListener('click', () => {
            haptic();
            log('предложить событие', state.userCard.status !== 'active', state.user);
            const isGuest = state.userCard.status !== 'active';
            if (isGuest) {
                const overlay = document.createElement('div');
                overlay.className = 'modal-overlay';
                overlay.innerHTML = `
                    <div class="modal-content" style="max-width:360px; text-align:center;">
                        <div data-app-copy="copy_6ae1d2ee2e9592ea2e66" style="font-size:52px; margin-bottom:16px;">🔒</div>
                        <div data-app-copy="copy_26ba18fbdafa13b4aec8" class="modal-title" style="text-align:center; font-size:20px; color: var(--yellow);">события в городе</div>
                        <div data-app-copy="copy_010987405a76b8161a17" class="modal-text" style="text-align:center; margin-top:8px;">члены клуба могут предлагать свои события</div>
                        <button class="btn btn-yellow" id="closeLockBtn" style="margin-top:16px;">понятно</button>
                    </div>
                `;
                document.body.appendChild(overlay);
                overlay.addEventListener('click', (e) => { if (e.target === overlay) { haptic(); overlay.remove(); } });
                document.getElementById('closeLockBtn').addEventListener('click', () => { haptic(); overlay.remove(); });
                return;
            }
            renderSuggestEvent();
        });
    }
}

// ==================== ЛЕНТА СОБЫТИЙ (вместо сетки месяца) ====================
// Пилот: ближайший хайк крупной карточкой, полоса активности по месяцам и список
// событий выбранного месяца. Остальные пользователи видят обычный календарь.
const FEED_MONTHS_SHORT = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const FEED_MONTHS = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];
const FEED_MONTHS_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const FEED_WD = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
const FEED_WD_FULL = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];
const feedGoing = {};
let feedMonth = null;
let feedMap = null;
let feedMapEl = null;   // контейнер живой карты – переносим его в новую разметку, а не пересоздаём
let feedMapKey = '';
let feedClockContainer = null;
let hikeClockTimer = null;
let hikeClockListening = false;
const FEED_WAITLIST_KEY = 'hikeWaitlist';

// На какие даты-заглушки человек попросил сообщить об открытии записи (локально, сервер – источник рассылки).
function feedWaitlist() {
    try { return JSON.parse(localStorage.getItem(FEED_WAITLIST_KEY) || '{}') || {}; } catch (e) { return {}; }
}

function setFeedWaitlist(date, on) {
    const w = feedWaitlist();
    if (on) w[date] = true; else delete w[date];
    try { localStorage.setItem(FEED_WAITLIST_KEY, JSON.stringify(w)); } catch (e) {}
    window.dispatchEvent(new CustomEvent('club:waitlist-updated', { detail: { date, on } }));
}

export { isPostponed };
function feedTeaserLabel(h) {
    if (isPostponed(h)) return 'дата перенесена';
    return /🏄/.test(h.emoji || '') ? 'готовим событие' : 'готовим хайк';
}

function feedNotifyButton(date, compact = false) {
    const on = !!feedWaitlist()[date];
    if (compact) {
        return `<button class="ef-bell${on ? ' is-on' : ''}" data-notify="${date}" aria-label="${on ? 'не сообщать' : 'сообщить, когда откроется запись'}">${on ? '✓ сообщим' : '🔔 сообщить'}</button>`;
    }
    return on
        ? `<button class="ef-notify-on" data-notify="${date}">✓ сообщим об открытии</button>`
        : `<button class="btn btn-yellow ef-book" data-notify="${date}">🔔 сообщить мне</button>`;
}

// Лента событий включена всем (28.09.2026); старая сетка месяца остаётся в коде как запасной вариант.
function isEventsFeedUser() {
    return true;
}

function feedDate(dateStr) {
    return new Date(dateStr + 'T12:00:00');
}

function feedTodayStr() {
    return moscowDateKey();
}

// городское событие – и с названием (city), и заглушка «🏄 готовим событие»: всё оформление голубое
function feedIsCity(h) { return h.city === true || h.city === 'yes' || (!(h.title && h.title.trim()) && /🏄/.test(h.emoji || '')); }
function feedIsWoman(h) { return h.woman === 'yes'; }

function feedTags(h) {
    if (Array.isArray(h.tags)) return h.tags.filter(Boolean);
    return String(h.tags || '').split(',').map(t => t.trim()).filter(Boolean);
}

function feedKm(h) {
    const m = feedTags(h).join(' ').match(/(\d+(?:[.,]\d+)?)\s*км/);
    return m ? m[1].replace(',', '.') : '';
}

function feedPeople(n) {
    const a = n % 10, b = n % 100;
    return (a >= 2 && a <= 4 && (b < 10 || b >= 20)) ? 'человека' : 'человек';
}

function feedWhen(dateStr) {
    const days = Math.round((feedDate(dateStr) - feedDate(feedTodayStr())) / 864e5);
    if (days <= 0) return 'сегодня';
    if (days === 1) return 'завтра';
    if (days < 5) return `через ${days} дня`;
    if (days < 7) return `через ${days} дней`;
    const w = Math.round(days / 7);
    return w === 1 ? 'через неделю' : `через ${w} ${w < 5 ? 'недели' : 'недель'}`;
}

// Все события с датой: хайки с названием и будущие заглушки «готовим хайк».
// Прошедшие заглушки (переносы из-за погоды) не показываем.
function feedEvents({ includeAnnouncement = false } = {}) {
    const today = feedTodayStr();
    const hikes = Object.entries(state.hikesData || {}).map(([date, h]) => ({ ...h, date }));
    return (includeAnnouncement ? withCalendarAnnouncement(hikes, today) : hikes)
        .filter(h => /^\d{4}-\d{2}-\d{2}$/.test(h.date))
        .filter(h => (h.title && h.title.trim()) || (h.date >= today && !/🌧/.test(h.emoji || '')))
        .sort((a, b) => a.date.localeCompare(b.date));
}

function feedNearest(events) {
    return events.find(h => isUpcomingHike(h));
}

function scheduleHikeClock() {
    clearTimeout(hikeClockTimer);
    const now = Date.now();
    const today = feedTodayStr();
    const midnight = Date.parse(`${today}T00:00:00+03:00`) + 86400000;
    // В полночь пересчитаем таймер. Для карусели достаточно границ сегодняшнего дня.
    const boundaries = (state.hikesList?.length ? state.hikesList : feedEvents()).filter(h => h?.date === today).flatMap(h => {
        const timing = hikeTiming(h);
        return [timing.closeAt, timing.completedAt];
    }).filter(at => at > now);
    const next = Math.min(midnight, ...boundaries);
    hikeClockTimer = setTimeout(() => {
        if (feedClockContainer?.isConnected) renderEventsFeed(feedClockContainer);
        refreshBottomSheetIfOpen();
        window.dispatchEvent(new Event('club:hike-clock'));
        if (feedClockContainer?.isConnected || document.querySelector('#calendarContainer .cf-track, #hikeBottomSheet')) scheduleHikeClock();
    }, Math.min(2147483647, Math.max(50, next - now + 20)));
    if (!hikeClockListening) {
        hikeClockListening = true;
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState !== 'visible') return;
            if (feedClockContainer?.isConnected) renderEventsFeed(feedClockContainer);
            refreshBottomSheetIfOpen();
            window.dispatchEvent(new Event('club:hike-clock'));
            scheduleHikeClock();
        });
    }
}

function feedDateBadge(dateStr) {
    const d = feedDate(dateStr);
    return `<div class="ef-badge"><span>${FEED_WD[d.getDay()]}</span><b>${d.getDate()}</b><span>${FEED_MONTHS_SHORT[d.getMonth()]}</span></div>`;
}

function feedNearestCard(h) {
    if (!h) {
        return `<div class="ef-next ef-next-empty"><div data-app-copy="copy_deee8db7193d67c9f0b3" class="ef-next-title">⛰️ следующий хайк скоро в календаре</div><div data-app-copy="copy_73ae201b8d7aa24a49d0" class="ef-next-sub">обычно анонсируем за неделю</div></div>`;
    }
    if (isPostponed(h)) {
        const name = h.title && h.title.trim() ? feedEsc(h.title) : 'хайк';
        return `<div class="ef-next ef-next-teaser ef-rain"><div class="ef-next-row">${feedDateBadge(h.date)}<div class="ef-next-info"><div class="ef-next-title">🌧️ ${name} – дата перенесена</div><div data-app-copy="copy_00a1eca98d08ad634d35" class="ef-next-sub">погода не пускает в горы. новую дату объявим в календаре</div></div></div>${feedNotifyButton(h.date)}</div>`;
    }
    if (!h.title || !h.title.trim()) {
        const waiting = !!feedWaitlist()[h.date];
        // плашку «ты в листе ожидания» не показываем – хватает жёлтой «✓ сообщим об открытии», блок не растягивается
        const note = '';
        return `<div class="ef-next ef-next-teaser${waiting ? ' is-waiting' : ''}${feedIsCity(h) ? ' is-city' : ''}"><div class="ef-next-row">${feedDateBadge(h.date)}<div class="ef-next-info"><div class="ef-next-title">${h.emoji || '⛰️'} ${feedTeaserLabel(h)}</div><div class="ef-next-sub">${feedWhen(h.date)}. откроем запись, как только объявим ${feedIsCity(h) ? 'программу' : 'маршрут'}</div></div></div>${feedNotifyButton(h.date)}${note}</div>`;
    }
    // плашка-билет без карты: дата · название · «записаться» (открывает шторку хайка с записью)
    const d = feedDate(h.date);
    const km = feedKm(h);
    const sub = [feedWhen(h.date), h.start_time, km ? `${km} км` : ''].filter(Boolean).join(' · ');
    const registered = state._userRegs?.[h.date] === true;
    const timing = hikeTiming(h);
    const closed = timing.isClosed;
    // билет: дата | название и «когда»; ниже шкала мест (без аватарок – они долго грузятся) и кнопка
    return `<div class="ef-next ef-ticket${feedIsWoman(h) ? ' is-woman' : ''}${feedIsCity(h) ? ' is-city' : ''}" data-open="${h.date}">
        <div class="ef-tk-row">
            <div class="ef-tk-date"><b>${d.getDate()}</b><small>${FEED_MONTHS_SHORT[d.getMonth()]}, ${FEED_WD[d.getDay()]}</small></div>
            <div class="ef-tk-info">
                <div class="ef-tk-title">${String(h.title).replace(/-/g, '\u2011')}</div>
                <div class="ef-tk-sub">${sub}</div>
            </div>
        </div>
        ${closed ? `<div class="ef-tk-closed">${timing.isCompletedToday ? 'хайк завершён' : 'запись закрыта'}</div>` : `<div class="ef-tk-seats" data-seats-for="${h.date}">
            <div class="ef-tk-seats-top"><span class="ef-tk-left">&nbsp;</span><span class="ef-tk-cap"></span></div>
            <div class="ef-tk-bar"><i></i></div>
        </div>`}
        <div class="ef-tk-actions">
            ${registered
                ? `<button data-app-copy="copy_909459dba50b6aa5f64f" class="btn ef-tk-go is-in">ты записан ✓</button>`
                : closed ? '<button data-app-copy="copy_84c6b757a4e980c19948" class="btn ef-tk-go">посмотреть маршрут</button>' : `<button data-app-copy="copy_36477f30eadb4628d790" class="btn btn-yellow ef-tk-go">записаться</button>`}
        </div>
    </div>`;
}

// название в карточке-билете – всегда одной строкой: если не влезает, уменьшаем шрифт (до 12px)
function feedFitTicketTitle(container) {
    const t = container.querySelector('.ef-tk-title');
    if (!t) return;
    const fit = () => {
        t.style.fontSize = '';
        let size = parseFloat(getComputedStyle(t).fontSize);
        while (t.scrollWidth > t.clientWidth + 1 && size > 12) t.style.fontSize = `${--size}px`;
    };
    requestAnimationFrame(fit);
    document.fonts?.ready?.then(fit);
}

function feedRow(h, nearestDate = '') {
    const d = feedDate(h.date);
    const today = feedTodayStr();
    const isPast = h.date < today;
    const isCity = feedIsCity(h);
    const cancelled = h.cancelled === true;
    const isTeaser = !h.title || !h.title.trim();
    const postponed = isPostponed(h);
    const underway = !cancelled && !isTeaser && !postponed && !isCity && h.book_club !== true && hikeTiming(h).isUnderway;
    const completed = !cancelled && !isTeaser && !postponed && !isCity && h.book_club !== true && hikeTiming(h).isCompletedToday;
    const icon = postponed ? '🌧️' : isTeaser ? (h.emoji || '⛰️') : isCity ? (h.emoji || '🥂') : h.book_club === true ? '📚' : '⛰️';
    const km = feedKm(h);
    let sub = FEED_WD[d.getDay()];
    if (cancelled) sub += ' · отменили';
    else if (postponed) sub += ' · <span data-app-copy="copy_19452ce27613304ff2e6" class="ef-rain-text">дата перенесена</span>';
    else if (isTeaser) sub += ' · запись скоро откроется';
    else {
        if (isCity) sub += ' · <span data-app-copy="copy_273bcd70f77ca6fd99ef" class="ef-city">клубный вечер</span>';
        else if (km) sub += ` · ${km} км`;
        if (!isPast && h.start_time) sub += ` · ${h.start_time}`;
    }
    let action = '';
    // у прошедшего хайка одна кнопка – она открывает его шторку, где уже и отчёт, и письмо, и саммари
    if (!cancelled && isPast && hasReportLink(h)) action = `<button class="ef-report" data-report="${h.date}">📷 отчёт</button>`;
    else if (!cancelled && isPast && hasLetterLink(h)) action = `<button class="ef-report ef-letter" data-report="${h.date}">✉️ письмо</button>`;
    else if (!cancelled && !isPast && (isTeaser || postponed)) action = feedNotifyButton(h.date, true);
    // жёлтая «записаться» одна – в карточке ближайшего; в списке строка сама открывает хайк
    else if (completed) action = '<span data-app-copy="copy_f490b8690eb5a0d2289e" class="ef-near is-underway">хайк завершён</span>';
    else if (underway) action = '<span data-app-copy="copy_a372b760a8e2b69702e5" class="ef-near is-underway">уже идём</span>';
    else if (!cancelled && !isPast && h.date === nearestDate) action = `<span data-app-copy="copy_4fda854687cb2078765c" class="ef-near">ближайший хайк</span>`;
    else if (!cancelled && !isPast) action = `<span class="ef-go" aria-hidden="true">›</span>`;
    const thumbCls = `ef-thumb${isCity ? ' is-city' : ''}${feedIsWoman(h) ? ' is-woman' : ''}${cancelled ? ' is-off' : ''}${postponed ? ' is-rain' : ''}`;
    const img = h.image && !cancelled && !postponed ? ` style="background-image:url('${String(h.image).replace(/'/g, '%27')}')"` : '';
    return `<div class="ef-row${cancelled ? ' is-off' : ''}${isPast ? '' : ' is-future'}${isCity ? ' is-city' : ''}"${isTeaser ? '' : ` data-open="${h.date}"`}>
        <div class="${thumbCls}"${img}>${img ? '' : icon}<span class="ef-thumb-date">${d.getDate()} ${FEED_MONTHS_SHORT[d.getMonth()]}</span></div>
        <div class="ef-row-mid"><div class="ef-row-title">${isTeaser ? feedTeaserLabel(h) : h.title}</div><div class="ef-row-sub">${sub}<span data-going-for="${isPast && !cancelled && !postponed && !isTeaser ? h.date : ''}"></span></div></div>
        ${action}
    </div>`;
}

function feedMonthList(events) {
    const keys = events.map(h => h.date.slice(0, 7));
    if (!keys.length) return [];
    const now = feedTodayStr().slice(0, 7);
    let [y, m] = keys[0].split('-').map(Number);
    const last = [keys[keys.length - 1], now].sort().pop();
    const list = [];
    while (true) {
        const k = `${y}-${String(m).padStart(2, '0')}`;
        list.push(k);
        if (k >= last || list.length > 36) break;
        m++;
        if (m > 12) { m = 1; y++; }
    }
    return list;
}

function renderEventsFeed(container) {
    const events = feedEvents();
    const today = feedTodayStr();
    const nowMonth = today.slice(0, 7);
    const months = feedMonthList(events);
    const nearest = feedNearest(events);
    const nearestDate = nearest ? feedDate(nearest.date) : null;
    const featuredLabel = nearestDate
        ? `ближайший хайк · ${nearestDate.getDate()} ${FEED_MONTHS_GEN[nearestDate.getMonth()]}`
        : 'ближайший хайк';
    if (!feedMonth || !months.includes(feedMonth)) {
        const withPast = months.filter(k => k <= nowMonth && events.some(h => h.date.startsWith(k) && h.date < today));
        feedMonth = events.some(h => h.date.startsWith(nowMonth)) ? nowMonth : (withPast.pop() || nowMonth);
    }

    const strip = months.map(k => {
        const monthEvents = events.filter(h => h.date.startsWith(k) && !isInactiveHike(h) && h.title && h.title.trim());
        const planned = events.filter(h => h.date.startsWith(k) && h.date >= today && h.cancelled !== true);
        const segs = monthEvents.map(h => {
            const cls = feedIsCity(h) ? 'is-city' : feedIsWoman(h) ? 'is-woman' : '';
            return `<i class="${cls}${h.date >= today ? ' is-future' : ''}"></i>`;
        }).join('') + planned.filter(h => !h.title || !h.title.trim()).map(() => '<i class="is-future"></i>').join('');
        const empty = !segs;
        const cls = `ef-mcol${k === feedMonth ? ' is-on' : ''}${k > nowMonth ? ' is-future' : ''}`;
        return `<button class="${cls}" data-month="${k}"><span class="ef-mbar${empty ? ' is-empty' : ''}">${segs}</span><small>${FEED_MONTHS_SHORT[Number(k.slice(5)) - 1]}</small></button>`;
    }).join('');

    // классика v2: у владельца карты ближайший хайк – наверху главной, в календаре не дублируем
    const hideFeatured = isV2() && state.userCard.status === 'active';
    const monthEvents = events.filter(h => h.date.startsWith(feedMonth));
    const future = monthEvents.filter(h => h.date >= today);
    const past = monthEvents.filter(h => h.date < today).reverse();
    const count = monthEvents.filter(h => h.title && h.title.trim() && !isInactiveHike(h)).length;
    const monthName = FEED_MONTHS[Number(feedMonth.slice(5)) - 1];
    const countWord = count % 10 === 1 && count % 100 !== 11 ? 'событие' : (count % 10 >= 2 && count % 10 <= 4 && (count % 100 < 10 || count % 100 >= 20)) ? 'события' : 'событий';
    const listHtml = (future.length || past.length)
        ? future.map(h => feedRow(h, nearest?.date)).join('') + past.map(h => feedRow(h)).join('')
        : `<div class="ef-row-sub ef-empty-month">${feedMonth >= nowMonth ? 'планируем хайки и события' : 'в этом месяце событий не было'}</div>`;

    container.innerHTML = `
        <h2 data-app-copy="copy_25c5ee9e379e5cff52f9" class="section-title" style="margin:0 16px 16px 16px;">календарь</h2>
        <div class="calendar-item events-feed">
            ${hideFeatured ? '' : `<div class="ef-label is-soon">${featuredLabel}</div>
            ${feedNearestCard(nearest)}`}
            <div class="ef-label-row">
                <div data-app-copy="copy_eea262e193e03d09f637" class="ef-label">события клуба</div>
                <div class="ef-month-nav">
                    <button class="calendar-nav-arrow" data-month-step="-1" aria-label="предыдущий месяц" ${months.indexOf(feedMonth) <= 0 ? 'disabled' : ''}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M15 18l-6-6 6-6"/></svg></button>
                    <button class="calendar-nav-arrow" data-month-step="1" aria-label="следующий месяц" ${months.indexOf(feedMonth) >= months.length - 1 ? 'disabled' : ''}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 18l6-6-6-6"/></svg></button>
                </div>
            </div>
            <div class="ef-strip">${strip}</div>
            <div class="ef-month-title">${monthName}${count ? `: ${count} ${countWord}` : ''}</div>
            <div class="ef-list">${listHtml}</div>
        </div>
        <div class="ef-suggest"><button class="btn-suggest-event" id="suggestEventBtn">+ предложить событие</button></div>`;

    const stripEl = container.querySelector('.ef-strip');
    const onEl = stripEl && stripEl.querySelector('.ef-mcol.is-on');
    if (onEl) stripEl.scrollLeft = onEl.offsetLeft - stripEl.clientWidth / 2 + onEl.offsetWidth / 2;

    container.querySelectorAll('[data-month-step]').forEach(el => el.addEventListener('click', () => {
        const next = months[months.indexOf(feedMonth) + Number(el.dataset.monthStep)];
        if (!next) return;
        haptic();
        feedMonth = next;
        renderEventsFeed(container);
    }));
    container.querySelectorAll('.ef-mcol').forEach(el => el.addEventListener('click', () => {
        haptic();
        feedMonth = el.dataset.month;
        renderEventsFeed(container);
    }));
    container.querySelectorAll('[data-book]').forEach(el => el.addEventListener('click', e => {
        e.stopPropagation();
        haptic();
        feedOpenHike(el.dataset.book, 'записаться из ленты');
    }));
    container.querySelectorAll('[data-notify]').forEach(el => el.addEventListener('click', e => {
        e.stopPropagation();
        feedToggleNotify(el.dataset.notify, container, { trigger: el });
    }));
    container.querySelectorAll('[data-report]').forEach(el => el.addEventListener('click', e => {
        e.stopPropagation();
        haptic();
        feedOpenHike(el.dataset.report, 'отчёт из ленты → шторка хайка');
    }));
    container.querySelectorAll('[data-open]').forEach(el => el.addEventListener('click', () => {
        haptic();
        feedOpenHike(el.dataset.open, 'выбор даты');
    }));
    bindSuggestEventButton();
    feedFillGoing(container);
    feedPlaceMap(container, nearest);
    feedFitTicketTitle(container);
    feedClockContainer = container;
    scheduleHikeClock();
}

// Главная при запуске рисуется дважды (кэш, затем свежие данные), месяцы переключаются –
// карта не должна от этого сбрасываться: если хайк и трек те же, переносим живую карту в новую
// разметку; иначе освобождаем старую (WebGL-контекстов у телефона немного) и строим новую.
function feedPlaceMap(container, hike) {
    const slot = container.querySelector('[data-feed-map]');
    const track = slot && hike ? getHikeTrack(hike) : null;
    const key = track ? hike.date + '|' + JSON.stringify(track).length : '';
    if (slot && feedMap && feedMapEl && key === feedMapKey) {
        slot.replaceWith(feedMapEl);
        try { feedMap.resize(); } catch (e) {}
        return;
    }
    try { if (feedMap) feedMap.remove(); } catch (e) {}
    feedMap = null;
    feedMapEl = null;
    feedMapKey = '';
    // пока грузится живая карта – её снимок с прошлого запуска (мгновенно и без интернета)
    const snap = slot && hike ? readFeedMapSnap(hike.date) : null;
    if (snap) {
        slot.style.backgroundImage = `url(${snap})`;
        slot.style.backgroundSize = 'cover';
        slot.style.backgroundPosition = 'center';
    }
    if (!slot || !track) return;
    // жесты на карте – только для карты, слайдер открывают кнопка и текст карточки
    ['click', 'touchstart', 'pointerdown'].forEach(ev => slot.addEventListener(ev, e => e.stopPropagation()));
    feedMapEl = slot;
    feedMapKey = key;
    ensureMapLibre().then(() => {
        if (feedMapEl !== slot || feedMap) return;
        feedMap = initHikeMap(slot, track, true, true);
        saveFeedMapSnapWhenReady(feedMap, hike.date);
    }).catch(() => {});
}

// Снимок 3D-карты маршрута для сторис: невидимая карта за экраном, неподвижный кадр, ждём все тайлы.
// Возвращает canvas (width×height CSS-пикселей × ratio) или null, если трека нет или карта не успела.
const storyMapSnapshots = new Map();
export function snapshotHikeMap(hike, { width = 360, height = 640, ratio = 3, timeout = 12000, camera, colorful = false } = {}) {
    const track = hike ? getHikeTrack(hike) : null;
    if (!track) return Promise.resolve(null);
    const key = JSON.stringify([track, width, height, ratio, camera, colorful]);
    if (storyMapSnapshots.has(key)) return storyMapSnapshots.get(key);
    let complete = false;
    const snapshot = new Promise(resolve => {
        let host = null, map = null, done = false, pollTimer;
        const finish = c => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            clearTimeout(pollTimer);
            try { map && map.remove(); } catch (e) {}
            host?.remove();
            resolve(c);
        };
        const grab = (last = false) => {
            if (done) return;
            try {
                if (!map.getLayer('route-line')) return finish(null);
                const src = map.getCanvas();
                const c = document.createElement('canvas');
                c.width = src.width; c.height = src.height;
                const cx = c.getContext('2d');
                cx.drawImage(src, 0, 0);
                const px = cx.getImageData(0, 0, c.width, c.height).data;
                let sum = 0, n = 0;
                for (let i = 0; i < px.length; i += 4 * 997) { sum += px[i] + px[i + 1] + px[i + 2]; n++; }
                // кадр ещё тёмный (тайлы не догрузились) – пробуем ещё раз, пока не истечёт время
                if (!(n && sum / n >= 30)) { if (last) return finish(null); pollTimer = setTimeout(waitTiles, 400); return; }
                complete = !last;
                finish(c);
            } catch (e) { finish(null); }
        };
        // ждём, пока карта и все тайлы (спутник и рельеф) загрузятся, и снимаем свежий кадр
        const waitTiles = () => {
            if (done) return;
            if (!(map.loaded() && map.areTilesLoaded())) { pollTimer = setTimeout(waitTiles, 250); return; }
            map.once('render', () => grab());
            map.triggerRepaint();
        };
        // Лимит включает загрузку самого SDK, а не только тайлов.
        const timer = setTimeout(() => (map ? grab(true) : finish(null)), timeout);
        ensureMapLibre().then(() => {
            if (done) return;
            host = document.createElement('div');
            host.style.cssText = `position:fixed;left:0;top:0;opacity:0;width:${width}px;height:${height}px;z-index:-1;pointer-events:none;`;
            document.body.appendChild(host);
            map = initHikeMap(host, track, true, true, { still: true, pixelRatio: ratio, camera, colorful });
            map.once('still-ready', waitTiles);
        }).catch(() => finish(null));
    });
    // Только два полноразмерных кадра в памяти; неполные снимки не сохраняем.
    if (storyMapSnapshots.size >= 2) storyMapSnapshots.delete(storyMapSnapshots.keys().next().value);
    storyMapSnapshots.set(key, snapshot);
    snapshot.then(() => { if (!complete && storyMapSnapshots.get(key) === snapshot) storyMapSnapshots.delete(key); });
    return snapshot;
}

const FEED_SNAP_KEY = 'feedMapSnap:v2';

function hasFeedMapSnap(date) { return !!readFeedMapSnap(date); }

function readFeedMapSnap(key) {
    try {
        const s = JSON.parse(localStorage.getItem(FEED_SNAP_KEY) || 'null');
        return s && s.key === key ? s.img : null;
    } catch (e) { return null; }
}

// Снимок берём в момент отрисовки кадра (иначе буфер WebGL уже очищен), уменьшаем и храним один – последний.
function saveFeedMapSnapWhenReady(map, key) {
    map.once('idle', () => {
        map.once('render', () => {
            try {
                const src = map.getCanvas();
                const w = Math.min(720, src.width);
                const h = Math.round(src.height * w / src.width);
                const c = document.createElement('canvas');
                c.width = w; c.height = h;
                const cx = c.getContext('2d');
                cx.drawImage(src, 0, 0, w, h);
                // пустой (чёрный) кадр не сохраняем – иначе вместо карты показали бы тёмный прямоугольник
                const px = cx.getImageData(0, 0, w, h).data;
                let sum = 0, n = 0;
                for (let i = 0; i < px.length; i += 4 * 97) { sum += px[i] + px[i + 1] + px[i + 2]; n++; }
                if (!n || sum / n < 45) return;
                localStorage.setItem(FEED_SNAP_KEY, JSON.stringify({ key, img: c.toDataURL('image/jpeg', 0.72) }));
            } catch (e) {}
        });
        map.triggerRepaint();
    });
}

// «Сообщить, когда откроется запись»: нужно разрешение боту писать, затем подписка на сервере.
const waitlistPending = new Map();
function feedToggleNotify(date, container, options = {}) {
    if (waitlistPending.has(date)) return waitlistPending.get(date);
    const request = changeFeedNotify(date, container, options).finally(() => waitlistPending.delete(date));
    waitlistPending.set(date, request);
    return request;
}
async function changeFeedNotify(date, container, { silentOff = false, trigger } = {}) {
    setWaitlistHint(trigger, false);
    haptic();
    const on = !feedWaitlist()[date];
    if (!on && !silentOff && !(await feedConfirm('Больше не сообщать об открытии записи?'))) return;
    if (on && !(await ensureCanMessage('waitlist'))) {
        setWaitlistHint(trigger, true);
        return;
    }
    setFeedWaitlist(date, on);
    renderEventsFeed(container);
    try {
        await setHikeWaitlist(date, on);
        log(on ? 'лист ожидания: подписался' : 'лист ожидания: отписался', state.userCard.status !== 'active', state.user, { date });
        if (!on && silentOff) feedToast('ок, не будем сообщать');
    } catch (err) {
        setFeedWaitlist(date, !on);
        renderEventsFeed(container);
        feedToast('не получилось, попробуйте ещё раз');
    }
}

function feedConfirm(text) {
    return new Promise(resolve => {
        if (tg?.showConfirm) {
            try { tg.showConfirm(text, ok => resolve(!!ok)); return; } catch (e) {}
        }
        resolve(window.confirm(text));
    });
}

const FEED_MONTHS_PREP = ['январе', 'феврале', 'марте', 'апреле', 'мае', 'июне', 'июле', 'августе', 'сентябре', 'октябре', 'ноябре', 'декабре'];
const FEED_WD_ACC = ['в воскресенье', 'в понедельник', 'во вторник', 'в среду', 'в четверг', 'в пятницу', 'в субботу'];

// Подтверждение подписки: стеклянная карточка сверху, как пуш. Сама уходит через 4 с, есть «отменить».
function feedNotifyToast(date, container) {
    document.querySelector('.ef-push')?.remove();
    const d = feedDate(date);
    const hike = (state.hikesList || []).find(h => h.date === date);
    const what = hike && /🏄/.test(hike.emoji || '') ? 'событие' : 'хайк';
    const tgw = window.Telegram?.WebApp;
    const inset = (tgw?.safeAreaInset?.top || 0) + (tgw?.contentSafeAreaInset?.top || 0);
    const el = document.createElement('div');
    el.className = 'ef-push';
    el.style.top = (inset ? inset + 8 : 12) + 'px';
    el.innerHTML = `
        <div data-app-copy="ticketBell" class="ef-push-ic">🔔</div>
        <div class="ef-push-text">${bookingNotOpen(date) ? `<b data-app-copy="copy_98d100c571db2d5db9fa">ты в списке первых</b><span>напишем в бота ${opensPhrase(date, { full: false })}</span>` : `<b data-app-copy="copy_c7095a05fe1ffe329b85">сообщим об открытии</b><span>${hike ? `запись на ${what} ${FEED_WD_ACC[d.getDay()]}, ${d.getDate()} ${FEED_MONTHS_GEN[d.getMonth()]}` : `запись на хайки в ${FEED_MONTHS_PREP[d.getMonth()]}`} · напишем в бота</span>`}</div>
        <button data-app-copy="copy_bf5ddc74cddcc2fd780d" type="button" class="ef-push-undo" data-log-label="лист ожидания: отменить из уведомления">отменить</button>
        <div class="ef-push-bar"></div>`;
    document.body.appendChild(el);
    requestAnimationFrame(() => el.classList.add('is-on'));
    let timer = null;
    const hide = () => { clearTimeout(timer); el.classList.remove('is-on'); setTimeout(() => el.remove(), 300); };
    timer = setTimeout(hide, 4000);
    el.querySelector('.ef-push-undo').addEventListener('click', e => {
        e.stopPropagation();
        hide();
        if (feedWaitlist()[date]) feedToggleNotify(date, container, { silentOff: true });
    });
    el.addEventListener('click', hide);
}

// Пришёл по рассылке «освободилось место», а его уже заняли: лаймовая плашка сверху, висит до нажатия.
function spotTakenBanner(hike) {
    document.querySelector('.spot-taken')?.remove();
    const tgw = window.Telegram?.WebApp;
    const inset = (tgw?.safeAreaInset?.top || 0) + (tgw?.contentSafeAreaInset?.top || 0);
    const el = document.createElement('div');
    el.className = 'spot-taken';
    el.style.top = (inset ? inset + 8 : 12) + 'px';
    el.innerHTML = `
        <b data-app-copy="copy_ec71ed9f25c46ae20943">упс! место уже заняли 🙈</b>
        <span data-app-copy="copy_f6e95dfdc71acd0dd079">кто-то успел раньше тебя. но места иногда освобождаются – напиши нам, если очень хочешь пойти</span>
        <div class="spot-taken-btns">
            <button data-app-copy="copy_6d5fbbe2e81ba12d863b" type="button" class="spot-taken-write" data-log-label="место заняли: напиши нам">напиши нам</button>
            <button data-app-copy="copy_5185496a2606881d3091" type="button" class="spot-taken-ok" data-log-label="место заняли: ок">ок</button>
        </div>`;
    document.body.appendChild(el);
    requestAnimationFrame(() => el.classList.add('is-on'));
    log('место заняли: баннер из рассылки', true, state.user, { hike_date: hike.date });
    const hide = () => { el.classList.remove('is-on'); setTimeout(() => el.remove(), 300); };
    el.querySelector('.spot-taken-ok').addEventListener('click', () => { haptic(); hide(); });
    el.querySelector('.spot-taken-write').addEventListener('click', () => {
        haptic(); hide();
        openLink('https://t.me/hellointelligent', 'место заняли: написать организатору', true);
    });
}

function feedToast(text) {
    const el = document.createElement('div');
    el.className = 'ef-toast';
    el.textContent = text;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 3200);
}

function setWaitlistHint(trigger, visible) {
    if (!trigger?.isConnected) return;
    if (trigger.nextElementSibling?.classList.contains('waitlist-permission-hint')) {
        trigger.nextElementSibling.remove();
    }
    if (!visible) return;

    const hint = document.createElement('span');
    hint.className = 'waitlist-permission-hint';
    hint.setAttribute('role', 'status');
    trigger.after(hint);
    const link = document.createElement('a');
    link.href = 'https://t.me/yaltahiking_bot';
    link.textContent = 'открой бота';
    link.addEventListener('click', event => {
        event.preventDefault();
        event.stopPropagation();
        openLink(link.href, 'лист ожидания: открыть бота', state.userCard.status !== 'active', state.user);
    });
    hint.append('если окно не появилось, ', link, ', отправь /start и попробуй снова');
}

function feedOpenHike(date, logName) {
    const index = state.hikesWithTitle.findIndex(h => h.date === date);
    if (index !== -1) {
        log(logName, state.userCard.status !== 'active', state.user, { date });
        showBottomSheet(index);
        return;
    }
    // Заглушка «готовим хайк»: слайдера ещё нет, объясняем когда откроется запись.
    const d = feedDate(date);
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.innerHTML = `
        <div class="modal-content" style="max-width:360px; text-align:center;">
            <div data-app-copy="copy_b22b1bfbafe804f0d17a" style="font-size:52px; margin-bottom:12px;">⛰️</div>
            <div class="modal-title" style="text-align:center; font-size:20px; color: var(--yellow);">${FEED_WD_FULL[d.getDay()]}, ${d.getDate()} ${FEED_MONTHS_GEN[d.getMonth()]}</div>
            <div data-app-copy="copy_047c73a97dae0fae9d4b" class="modal-text" style="text-align:center; margin-top:8px;">маршрут ещё готовим. запись откроется здесь, как только объявим хайк</div>
            <button class="btn btn-yellow" id="feedTeaserOk" style="margin-top:16px;">понятно</button>
        </div>`;
    document.body.appendChild(overlay);
    log('записаться на готовящийся хайк', state.userCard.status !== 'active', state.user, { date });
    const close = () => { haptic(); overlay.remove(); };
    overlay.addEventListener('click', e => { if (e.target === overlay) close(); });
    overlay.querySelector('#feedTeaserOk').addEventListener('click', close);
}

// Счётчики «идут N» / «N человек» подгружаем после отрисовки, чтобы лента не ждала базу.
// Кто уже идёт: в карточке ближайшего – аватарки и число (социальное доказательство),
// в строках месяца – просто «· N человек».
const feedGoingList = {};
const feedEsc = v => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function feedGoingHtml(list) {
    const n = list.length;
    if (!n) return '';
    const faces = list.slice(0, 4).map(p => p.photoUrl
        ? `<img src="${feedEsc(p.photoUrl)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">`
        : `<i>${feedEsc((p.name || '?').slice(0, 1))}</i>`).join('');
    return `<span class="ef-ava">${faces}</span><span class="ef-going-text">${n === 1 ? 'уже идёт 1' : `уже идут ${n}`}</span>`;
}

// Места на ближайшем хайке: сколько аккаунтов реально записано – из 10.
function feedSeatsWord(n) {
    const a = n % 10, b = n % 100;
    if (a === 1 && b !== 11) return 'место';
    return (a >= 2 && a <= 4 && (b < 10 || b >= 20)) ? 'места' : 'мест';
}
function feedPaintSeats(el, n) {
    const SEATS_SHOWN = capacityForDate(el.dataset.seatsFor);
    const left = SEATS_SHOWN - n;
    el.querySelector('.ef-tk-left').textContent = left > 0 ? `осталось ${left} ${feedSeatsWord(left)}` : 'мест не осталось';
    el.querySelector('.ef-tk-cap').textContent = `${n} из ${SEATS_SHOWN}`;
    el.querySelector('.ef-tk-bar i').style.width = `${Math.min(100, Math.round(n / SEATS_SHOWN * 100))}%`;
    el.classList.add('is-ready');
    // мест нет: «записаться» честно только для владельцев карты (им можно сверх мест),
    // остальным кнопка просто открывает хайк – там плашка про карту
    const go = el.closest('.ef-next')?.querySelector('.ef-tk-go:not(.is-in)');
    if (go) {
        const date = el.dataset.seatsFor || '';
        const soldOutForGuest = left <= 0 && state.userCard?.status !== 'active' && !passCodeFor(date);
        setUiCopy(go, soldOutForGuest ? ["copy_bff7cea740af8a514b6b", 'подробнее'] : ["copy_36477f30eadb4628d790", 'записаться']);
        go.classList.toggle('btn-yellow', !soldOutForGuest);
        go.classList.toggle('btn-outline', soldOutForGuest);
    }
}

// список хайков приходит раньше базы: участников спрашиваем, только когда база подключилась
function feedWhenDb() {
    return new Promise(resolve => {
        const t0 = Date.now();
        const check = () => (getDatabase() ? resolve(true) : Date.now() - t0 > 20000 ? resolve(false) : setTimeout(check, 200));
        check();
    });
}
// для ссылки сразу на хайк: участников подгружаем до открытия шторки, чтобы она открылась уже с ними
export function prefetchHikeParticipants(date, timeoutMs = 4000) {
    return Promise.race([feedLoadGoing(date).catch(() => null), new Promise(r => setTimeout(r, timeoutMs))]);
}

// Кто записан – сначала с нашего сервера (/api/going, ответ за доли секунды, кэш 10 с),
// потом уточняем живыми данными Firebase (соединение телефона с базой бывает 6–10+ с).
const feedGoingFromFb = {};      // date → true, когда пришёл ответ Firebase (он точнее серверного кэша)
const feedGoingWaiters = {};     // date → [paint] – перерисовать, когда придут свежие данные
const feedGoingVersion = {};
function feedSetGoing(date, list, fromFb) {
    if (!Array.isArray(list)) return;
    if (!fromFb && feedGoingFromFb[date]) return;
    feedGoingList[date] = list;
    feedGoing[date] = list.length;
    if (fromFb) {
        feedGoingFromFb[date] = true;
        feedGoingVersion[date] = (feedGoingVersion[date] || 0) + 1;
    }
    feedGoingWaiters[date] = (feedGoingWaiters[date] || []).filter(w => w.el.isConnected);
    feedGoingWaiters[date].forEach(w => { try { w.paint(list); } catch (e) {} });
}

function refreshFeedRegistration(date, booked) {
    const user = state.user;
    (state._userRegs ||= {})[date] = booked;
    document.getElementById('calendarContainer')?.querySelectorAll('.ef-next[data-open]').forEach(card => {
        if (card.dataset.open !== date) return;
        const button = card.querySelector('.ef-tk-go');
        if (!button) return;
        button.classList.toggle('is-in', booked);
        button.classList.toggle('btn-yellow', !booked);
        button.classList.remove('btn-outline');
        setUiCopy(button, booked ? ["copy_909459dba50b6aa5f64f", 'ты записан ✓'] : ["copy_36477f30eadb4628d790", 'записаться']);
    });
    const matchesUser = p => String(p.userId) === String(user?.id);
    if (user?.id && feedGoingList[date]) {
        const others = feedGoingList[date].filter(p => !matchesUser(p));
        feedSetGoing(date, booked ? [{ userId: user.id, name: user.first_name || '', photoUrl: user.photo_url || '', timestamp: Date.now() }, ...others] : others, true);
    }
    const version = feedGoingVersion[date] || 0;
    loadAllParticipants(date).then(list => {
        if (version !== (feedGoingVersion[date] || 0) || !Array.isArray(list)) return;
        // ResultURL may write registration and participants in separate requests.
        if (user?.id && list.some(matchesUser) !== booked) return;
        feedSetGoing(date, list, true);
    }).catch(() => {});
}
const goingServerReq = {};       // date → Promise
export function fetchGoingFromServer(dates, fresh = false) {
    const need = fresh ? dates : dates.filter(d => !goingServerReq[d]);
    if (need.length) {
        const p = fetch(`/api/going?d=${need.join(',')}${fresh ? '&fresh=1' : ''}`, { signal: AbortSignal.timeout?.(5000) })
            .then(r => (r.ok ? r.json() : null))
            .then(j => { const g = j?.going || {}; if (!fresh) need.forEach(d => feedSetGoing(d, g[d], false)); return g; })
            .catch(() => null);
        if (!fresh) need.forEach(d => { goingServerReq[d] = p.then(g => g?.[d] || null); });
        else return p;
    }
    // A cached HTTP promise can predate a confirmed registration or cancellation.
    // Prefer the newer participant list, including an empty one, even if the request raced the change.
    return Promise.all(dates.map(d => feedGoingFromFb[d] ? feedGoingList[d]
        : goingServerReq[d].then(list => feedGoingFromFb[d] ? feedGoingList[d] : list)));
}

function feedLoadGoing(date) {
    if (feedGoingList[date]) return Promise.resolve(feedGoingList[date]);
    const version = feedGoingVersion[date] || 0;
    const fromServer = fetchGoingFromServer([date]).then(([list]) => list || null);
    const fromFb = feedWhenDb().then(ok => ok ? loadAllParticipants(date) : null).then(list => {
        if (version !== (feedGoingVersion[date] || 0)) return feedGoingList[date];
        feedSetGoing(date, list, true);
        return list;
    });
    // кто первым вернёт список – тот и показан; Firebase потом сам перерисует (feedGoingWaiters)
    return new Promise(resolve => {
        let done = false;
        const take = list => { if (!done && Array.isArray(list)) { done = true; resolve(list); } };
        fromServer.then(take);
        fromFb.then(take).catch(() => {});
        Promise.allSettled([fromServer, fromFb]).then(() => { if (!done) resolve(null); });
    });
}

function feedFillGoing(container) {
    // одним запросом на сервер – все даты ленты
    const dates = [...new Set([...container.querySelectorAll('[data-seats-for], [data-going-for]')]
        .map(el => el.dataset.seatsFor || el.dataset.goingFor).filter(Boolean))];
    if (dates.length) fetchGoingFromServer(dates);
    const watch = (date, paint, el) => { (feedGoingWaiters[date] ||= []).push({ paint, el }); };
    container.querySelectorAll('[data-seats-for]').forEach(el => {
        const paint = list => feedPaintSeats(el, list.length);
        watch(el.dataset.seatsFor, paint, el);
        feedLoadGoing(el.dataset.seatsFor).then(list => { if (list) paint(list); }).catch(() => {});
    });
    container.querySelectorAll('[data-going-for]').forEach(el => {
        const date = el.dataset.goingFor;
        if (!date) return;
        const isCard = el.classList.contains('ef-going');
        const paint = list => {
            const n = list.length;
            if (isCard) el.innerHTML = feedGoingHtml(list);
            else el.textContent = n ? ` · ${n} ${feedPeople(n)}` : '';
        };
        watch(date, paint, el);
        feedLoadGoing(date).then(list => { if (list) paint(list); }).catch(() => {});
    });
}

function showLetterPopup(letterText, letterLink, isGuest) {
    const overlayPopup = document.createElement('div');
    overlayPopup.className = 'letter-popup';
    const processedText = parseLinks(letterText, isGuest);
    const chatHtml = letterLink ? `<p style="margin-top: 16px;"><a href="${letterLink}" class="dynamic-link" data-url="${letterLink}" data-guest="false" style="color: var(--yellow); text-decoration: underline;">открыть письмо в чате</a></p>` : '';
    overlayPopup.innerHTML = `
        <div class="letter-popup-content">
            <div class="letter-popup-header">
                <div data-app-copy="copy_95b8b38b079fa5add865" class="letter-popup-title">✉️ письмо Макса после хайка</div>
                <button class="letter-popup-close">&times;</button>
            </div>
            <div class="letter-popup-text">${processedText}${chatHtml}</div>
        </div>
    `;
    document.body.appendChild(overlayPopup);
    const closeBtn = overlayPopup.querySelector('.letter-popup-close');
    closeBtn.addEventListener('click', () => { haptic(); overlayPopup.remove(); });
    overlayPopup.addEventListener('click', (e) => { if (e.target === overlayPopup) { haptic(); overlayPopup.remove(); } });
}

function getPlaceWord(count) {
    const lastDigit = count % 10;
    const lastTwoDigits = count % 100;
    if (lastDigit === 1 && lastTwoDigits !== 11) return 'место';
    if (lastDigit >= 2 && lastDigit <= 4 && (lastTwoDigits < 10 || lastTwoDigits >= 20)) return 'места';
    return 'мест';
}

function applyImageBlurAndOverlay(container, shouldBlur, imageUrl, overlayImageUrl) {
    if (!container) return;
    const img = container.querySelector('#hikeMainImage');
    const overlayImg = container.querySelector('#soldOutOverlay');
    if (shouldBlur) {
        if (img) img.style.filter = 'blur(6px)';
        if (!overlayImg) {
            const newOverlay = document.createElement('img');
            newOverlay.id = 'soldOutOverlay';
            newOverlay.src = overlayImageUrl;
            newOverlay.style.cssText = 'position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); width: 80%; max-width: 300px; z-index: 10; pointer-events: none;';
            container.style.position = 'relative';
            container.appendChild(newOverlay);
        }
    } else {
        if (img) img.style.filter = '';
        if (overlayImg) overlayImg.remove();
    }
}

// Отчёт (кнопка и значок 📷) показывается только если в report_link реальная
// ссылка, а не пустое значение/заглушка/случайный текст.
// Ссылка-источник из карточки сама по себе не публикуется. Старые отдельные записи сохраняем.
const mskDay = d => { const t = new Date(d); return isNaN(t) ? String(d || '').slice(0, 10) : t.toLocaleDateString('sv-SE', { timeZone: 'Europe/Moscow' }); };
export function hikeSummary(hike) {
    if (!hike) return null;
    const note = mmNoteForDate(hike.date);
    if (note) return { id: note.id, title: note.title || hike.title };
    const item = (state.mastermindSummaries || []).find(s => s?.link && String(s.link).trim() !== String(hike.summary_link || '').trim()
        && (String(s.date).slice(0, 10) === hike.date || mskDay(s.date) === hike.date));
    return item ? { link: String(item.link).trim(), title: item.title || hike.title } : null;
}

// пиксельная заглушка вместо скрытого текста (городские события для гостей): мозаика как в тетрисе
function pixelMask(len, inline = false) {
    const words = [];
    let left = Math.max(8, Math.min(len, inline ? 24 : 220));
    while (left > 0) { const w = 3 + Math.floor(Math.random() * 7); words.push(w); left -= w + 1; }
    const blocks = words.map(w => `<i class="px-word" style="width:${w * 0.62}em"></i>`).join(' ');
    return `<span class="px-mask${inline ? ' is-inline' : ''}" aria-label="видно только владельцам карты">${blocks}</span>`
        + `<span data-app-copy="copy_3269508adf16de77e4a5" class="px-lock">🔒 видно владельцам карты</span>`;
}

function hasLetterLink(hike) {
    return /^https?:\/\//.test(String(hike?.letter_link || '').trim());
}

function hasReportLink(hike) {
    const v = (hike && hike.report_link != null ? String(hike.report_link) : '').trim();
    return /^(https?:\/\/|tg:\/\/|t\.me\/)/i.test(v);
}

// ==================== ЖИВАЯ КАРТА МАРШРУТА (трек по точкам) ====================
// Реестр хайков с треком. Карта рисуется только для дат из этого объекта,
// остальные хайки показывают обычную картинку маршрута как раньше.
const HIKE_TRACKS = {
    '2026-09-20': {
        loop: true,
        coords: [[44.75686853470501,34.34350211682109],[44.75671564555266,34.342557979247836],[44.7561958193883,34.34187133374002],[44.75552309618695,34.34187133374002],[44.754819786227934,34.3410559421995],[44.754567510024614,34.34085209431422],[44.754200560664394,34.3410452133633],[44.753864188356765,34.341173959601],[44.75366542197573,34.341195417068114],[44.75349723450035,34.34100229801906],[44.75288563952666,34.340916467330565],[44.7528244796709,34.340680432937276],[44.75280918969678,34.340380025527594],[44.752457519167926,34.33992941441309],[44.75184591311667,34.33954317631494],[44.75150952701095,34.33962900700342],[44.751066105950756,34.33984358372462],[44.750668553122786,34.33997232975733],[44.75028628819191,34.339564633987074],[44.749842857683205,34.33939297261013],[44.749277096544226,34.3395002609707],[44.74904773233198,34.33992941441309],[44.74877249406774,34.340186906478515],[44.748451381091684,34.339757753036146],[44.748344343033885,34.33919985356105],[44.74800793641019,34.33887798847926],[44.74765623648894,34.338599038741656],[44.74730453439305,34.33801968159445],[44.74695283014276,34.337933850905976],[44.74660112373802,34.337397409102984],[44.74614237301583,34.33703262867696],[44.74579066164654,34.33705408634909],[44.74542365618162,34.33750469746359],[44.74516369255799,34.33789093556174],[44.74470493035094,34.33832008900411],[44.74357330125558,34.33902819218405],[44.74311452634188,34.339328599593706],[44.74267104044117,34.33954317631491],[44.74219696551835,34.339757753036096],[44.74172288668173,34.340143991134255],[44.741325269155766,34.34035856785544],[44.741034700761126,34.34025127949483],[44.7406829581058,34.33973629536399],[44.740560612329354,34.339178395888894],[44.74046885282597,34.33872778477439],[44.74016298675585,34.33808405461082],[44.73945948861225,34.33694679798848],[44.7391077363088,34.3370755440212],[44.73872539440495,34.33690388264425],[44.7385265756292,34.335959745070966],[44.73845010667826,34.33546621861223],[44.738174817611835,34.335230184218915],[44.73767011756292,34.33559496464494],[44.7371960013557,34.334715200088056],[44.73666070417999,34.33430750431777],[44.73609481314809,34.33377106251477],[44.73611010757361,34.33327753605604],[44.73603363540528,34.33261234822036],[44.73611010757361,34.33224756779433],[44.73653834983471,34.33190424504041],[44.73653834983471,34.33160383763076],[44.73627834598554,34.331153226516236],[44.736232462831154,34.33035929264785],[44.73624775722003,34.3295439011073],[44.7362936403622,34.328986001632224],[44.73637011226522,34.327977491042525],[44.736446583985554,34.327162099502],[44.736324229184135,34.326239419600874],[44.73650776128852,34.32550985874883],[44.73658423288624,34.32493050160157],[44.73667599859633,34.324426246306786],[44.73656893858698,34.32401855053652],[44.73631658206104,34.32363231243837],[44.736255404554456,34.32322461666811],[44.736446584046206,34.32289202275027],[44.73657658573712,34.32207663120972],[44.73671423426561,34.32141144337404],[44.73698188323775,34.32077844204652],[44.737088942477364,34.32056386532533],[44.73698953033291,34.32015616955508],[44.73659952720167,34.31958754124387],[44.73649246704976,34.31910474362119],[44.73648481988843,34.31834299626095],[44.73655364430386,34.31786019863827],[44.73671423428583,34.317398858687724],[44.73665305720279,34.31678731503231],[44.73646952556268,34.316111398360576],[44.73609481330982,34.315714431426365],[44.73578127670935,34.314748836180954],[44.73533773417645,34.31371886791925],[44.73533008686136,34.31337554516533],[44.73513125631175,34.313075137755675],[44.73489418821843,34.31238849224786],[44.734909482963666,34.31201298298576],[44.73448887600627,34.310864997527396],[44.734121798308884,34.31006033482293],[44.73345646402347,34.309084010741515],[44.73350234941562,34.30831153454513],[44.7336553003907,34.30743176998827],[44.733991791102326,34.30665929379196],[44.734251805302115,34.30623014034959],[44.73396120111907,34.306015563628385],[44.73368589053686,34.30582244457933],[44.73376236583094,34.30517871441575],[44.733517644531446,34.30444915356368],[44.733181151042295,34.3036766773674],[44.732936427266644,34.303268981597135],[44.73266111177279,34.302689624449926],[44.73266111177279,34.301874232909405],[44.73269170244838,34.30142362179488],[44.733043494046775,34.301058841368864],[44.73325762700838,34.300822806975546],[44.7335482347509,34.3006511455986],[44.73377766087754,34.30041511120529],[44.73408356095428,34.30022199215623],[44.734251805302115,34.29979283871384],[44.734680061418366,34.299385142943585],[44.73503184083954,34.298998904845426],[44.735276555687946,34.298848701140585],[44.73549068032504,34.29841954769822],[44.73587304380348,34.29803330960004],[44.736071871785285,34.29786164822307],[44.73619422712429,34.29786164822307],[44.736316582202655,34.297647071501885],[44.736461878519655,34.29753978314128],[44.736576585878716,34.2973252064201],[44.7367142344072,34.297507596633125],[44.73689776526534,34.29765780033794],[44.73705835428515,34.29786164822307],[44.73721129579134,34.29800112309186],[44.73747894244715,34.29808695378033],[44.73778482283249,34.297926021239434],[44.73801423203725,34.297647071501885],[44.737945409372024,34.297357392928284],[44.73802187899497,34.29690678181378],[44.73802187899497,34.29664928974834],[44.73804481986199,34.296445441863206],[44.738159524059654,34.296102119109314],[44.738243640325685,34.29584462704387],[44.738258934179,34.295394015929375],[44.738258934179,34.295093608519714],[44.73832775646851,34.29477174343793],[44.73848069459438,34.29451425137248],[44.73861069168117,34.294331861159485],[44.73864892606246,34.29391343655315],[44.73886303814751,34.2936344868156],[44.73902362167231,34.293323350569885],[44.73913067718684,34.29244358601287],[44.73925302600961,34.291971517226244],[44.73947478258653,34.29143507542327],[44.73952066315071,34.29110248150543],[44.739360081015725,34.290866447112116],[44.73931420032325,34.29027636112883],[44.73928361317458,34.289804292342225],[44.739115383565675,34.28950388493255],[44.738794216580246,34.28940732540802],[44.73862598553777,34.28926785053923],[44.738289521994645,34.288956714293526],[44.73804481998322,34.28878505291655],[44.73783070486799,34.28858120503142],[44.73767776501123,34.28834517063811],[44.73765482399757,34.28796966137603],[44.737647176991,34.287744355818795]]
    },
    '2026-06-25': {
        lake: [44.457771, 34.088326],
        coords: [
[44.467423,34.091265],[44.467337,34.091286],[44.467209,34.091158],[44.466994,34.091029],[44.466565,34.090857],[44.466458,34.090750],[44.466307,34.090342],[44.466028,34.090192],[44.465513,34.089720],[44.465471,34.089634],[44.464612,34.088819],[44.464462,34.088626],[44.464333,34.088368],[44.464247,34.088325],[44.464183,34.088153],[44.463969,34.087939],[44.463690,34.087746],[44.463539,34.088132],[44.463389,34.088239],[44.463067,34.088325],[44.462810,34.088282],[44.462681,34.088325],[44.462531,34.088475],[44.462295,34.088518],[44.461994,34.088368],[44.461801,34.088497],[44.461780,34.088561],[44.461587,34.088776],[44.461415,34.088862],[44.461286,34.088862],[44.461093,34.088947],[44.460793,34.089183],[44.460621,34.089419],[44.460600,34.089398],[44.460342,34.089591],[44.460235,34.089505],[44.460149,34.089505],[44.460020,34.089377],[44.459677,34.089441],[44.459570,34.089377],[44.459484,34.089419],[44.459420,34.089377],[44.459312,34.089398],[44.459334,34.089312],[44.459183,34.089377],[44.458926,34.089355],[44.458883,34.089398],[44.458797,34.089334],[44.458711,34.089419],[44.458583,34.089398],[44.458411,34.089484],[44.458046,34.089398],[44.457960,34.089248],[44.458003,34.089334],[44.457896,34.088711],[44.457681,34.088776],[44.457531,34.088905],[44.457338,34.088647],[44.457338,34.088390],[44.457445,34.088111],[44.457596,34.088003],[44.457681,34.088111],[44.457596,34.087982],[44.457531,34.087960],[44.457360,34.088003],[44.457231,34.088175],[44.457166,34.088175],[44.457059,34.088261],[44.457016,34.088411],[44.456651,34.088690],[44.456523,34.089012],[44.456265,34.089462],[44.456201,34.089462],[44.456136,34.089527],[44.455879,34.089570],[44.455943,34.089570],[44.455750,34.089613],[44.455622,34.089698],[44.455407,34.089698],[44.454806,34.089505],[44.454699,34.089505],[44.454592,34.089570],[44.454613,34.089570],[44.454570,34.089656],[44.454592,34.089613],[44.454506,34.089698],[44.454270,34.089763],[44.454248,34.089698],[44.454205,34.089741],[44.454034,34.089698],[44.453841,34.089827],[44.453798,34.089763],[44.453690,34.089892],[44.453368,34.089934],[44.453175,34.089870],[44.453068,34.089784],[44.452853,34.089741],[44.452682,34.089591],[44.452617,34.089613],[44.452575,34.089570],[44.452553,34.089591],[44.452424,34.089548],[44.452446,34.089570],[44.452317,34.089441],[44.452188,34.089419],[44.452210,34.089441],[44.452124,34.089334],[44.451845,34.089141],[44.451866,34.089055],[44.451866,34.089076],[44.451781,34.088947],[44.451587,34.088883],[44.451459,34.088776],[44.451330,34.088411],[44.451223,34.088411],[44.451244,34.088432],[44.451137,34.088390],[44.451051,34.088561],[44.450987,34.088540],[44.450901,34.088647],[44.450686,34.088776],[44.450622,34.088733],[44.450536,34.088754],[44.450450,34.088840],[44.450450,34.088905],[44.450364,34.088926],[44.450343,34.089055],[44.450364,34.089012],[44.450236,34.089119],[44.449849,34.089269],[44.449699,34.089484],[44.449485,34.089548],[44.449249,34.089527],[44.449141,34.089677],[44.449120,34.089849],[44.449077,34.089913],[44.449034,34.089913],[44.448948,34.090106],[44.448498,34.090128],[44.448476,34.090213],[44.448433,34.090192],[44.448262,34.090321],[44.448176,34.090235],[44.448025,34.090299],[44.447983,34.090385],[44.447832,34.090428],[44.447789,34.090364],[44.447725,34.090449],[44.447768,34.090471],[44.447725,34.090600],[44.447639,34.090664],[44.447532,34.090664],[44.447468,34.090621],[44.447210,34.090685],[44.447038,34.090771],[44.446802,34.090492],[44.446674,34.090492],[44.446609,34.090449],[44.446652,34.090449],[44.446373,34.090643],[44.446330,34.090621],[44.446073,34.090814],[44.446008,34.090814],[44.445966,34.090900],[44.445730,34.090836],[44.445730,34.090900],[44.445601,34.090964],[44.445515,34.091265],[44.445451,34.091265],[44.445300,34.091437],[44.445215,34.091479],[44.445000,34.091458],[44.444914,34.091479],[44.444785,34.091415],[44.444592,34.091479],[44.444506,34.091372],[44.444206,34.091479],[44.444099,34.091437],[44.444013,34.091608],[44.444013,34.091565],[44.443949,34.091608],[44.443734,34.091887],[44.443605,34.091930],[44.443519,34.092123],[44.443434,34.092166],[44.443369,34.092273],[44.443283,34.092295],[44.442940,34.092617],[44.442511,34.092595],[44.442361,34.092788],[44.442404,34.092917]
        ]
    },
    '2026-07-05': {
        loop: true,
        finalCamera: { center: [34.1327185, 44.4558105], zoom: 10.79, pitch: 45, bearing: 0 },
        coords: [[44.437181,34.107451],[44.436886,34.107703],[44.436710,34.108175],[44.436507,34.108835],[44.436453,34.109200],[44.436461,34.109629],[44.436495,34.110353],[44.436633,34.110675],[44.436909,34.110836],[44.437223,34.111195],[44.437339,34.112337],[44.437336,34.112691],[44.437221,34.113029],[44.437060,34.113383],[44.436654,34.113748],[44.436206,34.114156],[44.435976,34.114714],[44.435612,34.114971],[44.435439,34.115459],[44.435236,34.116023],[44.435056,34.116543],[44.435095,34.117096],[44.435344,34.117396],[44.435723,34.117868],[44.435738,34.118286],[44.435861,34.118549],[44.436175,34.119113],[44.436356,34.119728],[44.436414,34.120345],[44.436586,34.120769],[44.437096,34.121037],[44.437264,34.121483],[44.437368,34.122191],[44.437724,34.122920],[44.437935,34.123489],[44.437927,34.123988],[44.437866,34.124814],[44.437827,34.125227],[44.437743,34.125908],[44.437984,34.126557],[44.438339,34.127561],[44.438653,34.128028],[44.438772,34.128151],[44.438830,34.127770],[44.438960,34.127775],[44.439278,34.128033],[44.439712,34.128286],[44.440199,34.128098],[44.440613,34.128141],[44.441264,34.127814],[44.441493,34.127771],[44.441551,34.127691],[44.441555,34.127573],[44.441716,34.127315],[44.442187,34.127208],[44.442439,34.127165],[44.442677,34.127095],[44.442972,34.127229],[44.443160,34.127546],[44.443397,34.127337],[44.443849,34.126993],[44.444125,34.127025],[44.444312,34.127181],[44.444630,34.127181],[44.444761,34.127047],[44.444856,34.127095],[44.444918,34.127438],[44.445059,34.127514],[44.445209,34.127401],[44.445278,34.127197],[44.445358,34.127009],[44.445764,34.126881],[44.445994,34.126934],[44.446235,34.126650],[44.446798,34.126485],[44.447139,34.126694],[44.447227,34.127107],[44.447127,34.127547],[44.447219,34.127826],[44.447537,34.128008],[44.447656,34.128180],[44.447878,34.128454],[44.448311,34.128588],[44.448614,34.128905],[44.448862,34.128975],[44.449414,34.128690],[44.449785,34.128653],[44.450057,34.128540],[44.450214,34.128218],[44.450383,34.128090],[44.450578,34.128186],[44.450708,34.128395],[44.450938,34.128132],[44.451375,34.128020],[44.451608,34.128106],[44.451762,34.128205],[44.452209,34.128652],[44.452472,34.128600],[44.452732,34.128493],[44.453230,34.128691],[44.453471,34.128675],[44.453655,34.129029],[44.453996,34.129662],[44.454195,34.130317],[44.454195,34.130537],[44.454475,34.130966],[44.454325,34.131368],[44.454406,34.131781],[44.454628,34.132366],[44.454716,34.133122],[44.454921,34.133721],[44.455154,34.133947],[44.455265,34.134199],[44.454993,34.134253],[44.455307,34.134768],[44.455296,34.135352],[44.455104,34.135599],[44.454859,34.135835],[44.454702,34.135953],[44.454893,34.136168],[44.455070,34.136227],[44.455093,34.135985],[44.455070,34.135722],[44.455246,34.135460],[44.455345,34.135320],[44.455349,34.134837],[44.455322,34.134601],[44.455112,34.134338],[44.455322,34.134258],[44.455345,34.134033],[44.455479,34.134129],[44.455621,34.134467],[44.455920,34.134907],[44.456456,34.135299],[44.456705,34.135202],[44.456953,34.135261],[44.457195,34.135658],[44.457620,34.135942],[44.457957,34.136066],[44.458367,34.136576],[44.458397,34.136769],[44.458141,34.136662],[44.458076,34.137139],[44.457865,34.137751],[44.457727,34.138019],[44.457689,34.138239],[44.457888,34.138341],[44.458642,34.138282],[44.458818,34.138749],[44.458979,34.139387],[44.459328,34.139720],[44.459756,34.139752],[44.459894,34.139569],[44.460388,34.138711],[44.460714,34.138389],[44.461135,34.138319],[44.461541,34.138556],[44.461835,34.138556],[44.462023,34.138802],[44.462280,34.139103],[44.462689,34.139451],[44.462992,34.139521],[44.463344,34.139564],[44.463715,34.139940],[44.464075,34.140471],[44.464443,34.140739],[44.464711,34.140943],[44.464883,34.141624],[44.465063,34.142166],[44.465277,34.142600],[44.465557,34.143201],[44.465865,34.143326],[44.466343,34.143551],[44.466849,34.143857],[44.467327,34.144007],[44.468006,34.144338],[44.468305,34.144360],[44.468630,34.144290],[44.469101,34.144649],[44.469549,34.145245],[44.469874,34.145803],[44.469725,34.146071],[44.469610,34.146419],[44.469522,34.146618],[44.469641,34.146951],[44.469672,34.147219],[44.469400,34.147385],[44.469185,34.147643],[44.468963,34.147718],[44.468667,34.148138],[44.468843,34.148165],[44.469268,34.148079],[44.469612,34.148186],[44.469788,34.148342],[44.470202,34.148390],[44.470366,34.148395],[44.470458,34.148562],[44.470608,34.148739],[44.470562,34.148980],[44.470642,34.149297],[44.470554,34.149495],[44.470619,34.149726],[44.470638,34.150010],[44.470585,34.150166],[44.470757,34.150155],[44.470845,34.150026],[44.470956,34.150219],[44.471308,34.150418],[44.471591,34.150498],[44.471967,34.150783],[44.472211,34.150943],[44.472491,34.151223],[44.472870,34.151448],[44.473203,34.151738],[44.473257,34.151888],[44.473303,34.152001],[44.473383,34.151920],[44.473482,34.152188],[44.473624,34.152333],[44.473815,34.152741],[44.473877,34.152972],[44.474011,34.153213],[44.474202,34.153508],[44.474424,34.153852],[44.474504,34.154104],[44.474780,34.154351],[44.475052,34.154700],[44.475354,34.154995],[44.475534,34.155145],[44.476265,34.155579],[44.476705,34.155829],[44.476885,34.156038],[44.477371,34.156462],[44.477681,34.156746],[44.478064,34.156950],[44.478492,34.157159],[44.478775,34.157363],[44.479248,34.157584],[44.479562,34.157664],[44.479899,34.157836],[44.480565,34.157986]]
    },
    '2026-07-18': {
        loop: true,
        finalCamera: { center: [33.786, 44.495], zoom: 13, pitch: 45, bearing: 0 },
        coords: [[44.493100,33.793747],[44.492947,33.793114],[44.493314,33.792416],[44.493612,33.791515],[44.494240,33.790748],[44.494646,33.790179],[44.494879,33.790314],[44.495246,33.790249],[44.495467,33.789863],[44.495872,33.787240],[44.496335,33.786505],[44.496875,33.785909],[44.497047,33.784879],[44.496974,33.783436],[44.497097,33.782476],[44.497384,33.782320],[44.498751,33.782247],[44.499469,33.781852],[44.499645,33.781492],[44.499939,33.781256],[44.500261,33.780581],[44.501034,33.780328],[44.502006,33.780361],[44.502718,33.780310],[44.503282,33.780061],[44.503485,33.780050],[44.503944,33.779782],[44.504460,33.779723],[44.504904,33.779862],[44.505325,33.779905],[44.505176,33.779674],[44.504774,33.779278],[44.504246,33.779084],[44.504101,33.779208],[44.503875,33.779245],[44.503328,33.779412],[44.502880,33.779599],[44.502421,33.779680],[44.501855,33.779522],[44.501137,33.779351],[44.500678,33.779260],[44.500341,33.779400],[44.500019,33.779737],[44.499840,33.779802],[44.499748,33.780177],[44.499465,33.780725],[44.499105,33.781288],[44.498607,33.781768],[44.497857,33.781790],[44.497271,33.781795],[44.496927,33.781945],[44.496778,33.782294],[44.496736,33.783072],[44.496690,33.783839],[44.496736,33.784231],[44.496648,33.784542],[44.496544,33.785186],[44.496139,33.785615],[44.495446,33.786049],[44.495067,33.785990],[44.494712,33.786344],[44.494343,33.786779],[44.494170,33.787836],[44.493964,33.788179],[44.493773,33.788785],[44.493489,33.789316],[44.493145,33.789960],[44.492736,33.790690],[44.492292,33.791146],[44.491752,33.791559],[44.491626,33.791639],[44.492154,33.792337],[44.492311,33.792562],[44.492494,33.792868],[44.493099,33.793744]]
    },
    '2026-07-19': {
        loop: true,
        finalCamera: { center: [33.786, 44.495], zoom: 13, pitch: 45, bearing: 0 },
        coords: [[44.493100,33.793747],[44.492947,33.793114],[44.493314,33.792416],[44.493612,33.791515],[44.494240,33.790748],[44.494646,33.790179],[44.494879,33.790314],[44.495246,33.790249],[44.495467,33.789863],[44.495872,33.787240],[44.496335,33.786505],[44.496875,33.785909],[44.497047,33.784879],[44.496974,33.783436],[44.497097,33.782476],[44.497384,33.782320],[44.498751,33.782247],[44.499469,33.781852],[44.499645,33.781492],[44.499939,33.781256],[44.500261,33.780581],[44.501034,33.780328],[44.502006,33.780361],[44.502718,33.780310],[44.503282,33.780061],[44.503485,33.780050],[44.503944,33.779782],[44.504460,33.779723],[44.504904,33.779862],[44.505325,33.779905],[44.505176,33.779674],[44.504774,33.779278],[44.504246,33.779084],[44.504101,33.779208],[44.503875,33.779245],[44.503328,33.779412],[44.502880,33.779599],[44.502421,33.779680],[44.501855,33.779522],[44.501137,33.779351],[44.500678,33.779260],[44.500341,33.779400],[44.500019,33.779737],[44.499840,33.779802],[44.499748,33.780177],[44.499465,33.780725],[44.499105,33.781288],[44.498607,33.781768],[44.497857,33.781790],[44.497271,33.781795],[44.496927,33.781945],[44.496778,33.782294],[44.496736,33.783072],[44.496690,33.783839],[44.496736,33.784231],[44.496648,33.784542],[44.496544,33.785186],[44.496139,33.785615],[44.495446,33.786049],[44.495067,33.785990],[44.494712,33.786344],[44.494343,33.786779],[44.494170,33.787836],[44.493964,33.788179],[44.493773,33.788785],[44.493489,33.789316],[44.493145,33.789960],[44.492736,33.790690],[44.492292,33.791146],[44.491752,33.791559],[44.491626,33.791639],[44.492154,33.792337],[44.492311,33.792562],[44.492494,33.792868],[44.493099,33.793744]]
    },
    '2026-08-23': {
        loop: true,
        finalCamera: { center: [34.3550, 44.6582], zoom: 10.79, pitch: 45, bearing: 0 },
        coords: [[44.643028,34.372125],[44.643162,34.371822],[44.643210,34.371220],[44.643479,34.370676],[44.643512,34.370504],[44.643819,34.370032],[44.643978,34.369598],[44.644174,34.369348],[44.644312,34.369295],[44.644437,34.369299],[44.644620,34.369181],[44.644886,34.368878],[44.644903,34.368659],[44.644847,34.368371],[44.644877,34.368169],[44.644964,34.368026],[44.645303,34.367659],[44.645622,34.367098],[44.645871,34.366757],[44.645958,34.366325],[44.646040,34.366142],[44.646181,34.366034],[44.646144,34.365547],[44.646506,34.365075],[44.646594,34.364887],[44.646597,34.364675],[44.646637,34.364567],[44.646958,34.364455],[44.647114,34.364332],[44.647261,34.364440],[44.647316,34.364552],[44.647404,34.364536],[44.647528,34.364421],[44.647627,34.364384],[44.648084,34.364599],[44.648402,34.364307],[44.648355,34.364333],[44.648486,34.364338],[44.648532,34.364423],[44.648536,34.365018],[44.648608,34.365042],[44.648722,34.365006],[44.649005,34.364836],[44.649136,34.364168],[44.649342,34.363626],[44.649408,34.362893],[44.649391,34.362610],[44.649416,34.362425],[44.649471,34.362329],[44.649457,34.362139],[44.649491,34.361966],[44.649493,34.361622],[44.649423,34.361393],[44.649427,34.361206],[44.649815,34.360830],[44.650078,34.360667],[44.650249,34.360506],[44.650366,34.360113],[44.650490,34.359873],[44.651030,34.359069],[44.651180,34.358713],[44.651433,34.358423],[44.651509,34.358093],[44.651565,34.357404],[44.651662,34.356911],[44.651835,34.356752],[44.652025,34.356661],[44.652192,34.356532],[44.652346,34.356336],[44.652551,34.355954],[44.652617,34.355488],[44.652738,34.355285],[44.653035,34.355074],[44.653194,34.355075],[44.653299,34.355003],[44.653452,34.354460],[44.653375,34.354234],[44.653282,34.353618],[44.653296,34.353130],[44.653457,34.352546],[44.653846,34.351931],[44.654308,34.351713],[44.654396,34.351571],[44.654461,34.351394],[44.654449,34.351197],[44.654483,34.350970],[44.654605,34.350620],[44.654980,34.350339],[44.655101,34.350314],[44.655201,34.350250],[44.655505,34.349954],[44.655681,34.349364],[44.655868,34.349089],[44.656164,34.348392],[44.656420,34.348250],[44.656605,34.347953],[44.656716,34.347423],[44.656789,34.346719],[44.657082,34.346576],[44.657229,34.346442],[44.657574,34.345859],[44.657752,34.345669],[44.657917,34.345583],[44.658001,34.345463],[44.658138,34.345039],[44.658647,34.344449],[44.658815,34.344350],[44.659307,34.344229],[44.659411,34.344095],[44.659573,34.343745],[44.659808,34.343399],[44.659932,34.343146],[44.660037,34.342678],[44.660307,34.341947],[44.660536,34.341798],[44.661096,34.341644],[44.661226,34.341523],[44.661331,34.341309],[44.661501,34.341180],[44.661755,34.340832],[44.661968,34.340738],[44.662347,34.340145],[44.662590,34.339884],[44.662785,34.339225],[44.662760,34.338784],[44.662817,34.338549],[44.663061,34.338275],[44.663225,34.338695],[44.663200,34.338779],[44.663305,34.338812],[44.663394,34.338925],[44.663949,34.339338],[44.664186,34.339972],[44.664481,34.340273],[44.664410,34.340963],[44.664483,34.341232],[44.664985,34.341526],[44.665837,34.341565],[44.666407,34.341548],[44.666588,34.341346],[44.666724,34.341043],[44.666546,34.341115],[44.666339,34.340988],[44.666008,34.340932],[44.665709,34.340748],[44.665615,34.340617],[44.665516,34.340598],[44.665384,34.340667],[44.665210,34.340694],[44.665015,34.340933],[44.664957,34.340884],[44.664932,34.340937],[44.664945,34.340884],[44.665015,34.340918],[44.664964,34.340941],[44.665056,34.340958],[44.665110,34.340919],[44.665094,34.340956],[44.665058,34.340898],[44.665168,34.340752],[44.665336,34.340718],[44.665462,34.340652],[44.665578,34.340647],[44.665657,34.340755],[44.665776,34.340810],[44.665857,34.340910],[44.665971,34.340975],[44.666335,34.341040],[44.666469,34.341151],[44.666570,34.341152],[44.666698,34.341067],[44.666656,34.340740],[44.666774,34.340556],[44.666917,34.340476],[44.667170,34.340480],[44.667336,34.340385],[44.667585,34.340078],[44.667738,34.339951],[44.668123,34.340046],[44.668487,34.339829],[44.668616,34.339795],[44.668817,34.339806],[44.669215,34.340105],[44.669431,34.340337],[44.669554,34.340384],[44.669774,34.340355],[44.669918,34.340210],[44.670403,34.339369],[44.670737,34.338904],[44.671225,34.338371],[44.671550,34.337840],[44.671627,34.337866],[44.671883,34.338089],[44.672129,34.338655],[44.672283,34.338822],[44.672472,34.338914],[44.672889,34.338975],[44.673297,34.339233]]
    },
    '2026-06-28': {
        loop: true,
        coords: [
[44.528771,34.170637],[44.528771,34.171474],[44.528535,34.172654],[44.528256,34.173641],[44.528213,34.173920],[44.528213,34.174242],[44.528384,34.175443],[44.528470,34.175551],[44.528663,34.175551],[44.528899,34.175486],[44.529093,34.175508],[44.530037,34.175894],[44.530208,34.176323],[44.530509,34.177396],[44.530659,34.177675],[44.530680,34.177889],[44.530659,34.178104],[44.530530,34.178233],[44.530466,34.178426],[44.530573,34.178769],[44.530702,34.179027],[44.531002,34.179134],[44.530959,34.179306],[44.530659,34.179499],[44.530509,34.179456],[44.530423,34.179349],[44.530316,34.179434],[44.530037,34.179778],[44.529715,34.180379],[44.529693,34.180722],[44.529586,34.180872],[44.529200,34.181280],[44.528835,34.181409],[44.528728,34.181537],[44.527848,34.182245],[44.527591,34.182717],[44.527526,34.182975],[44.527376,34.183190],[44.527204,34.184112],[44.527247,34.184262],[44.527633,34.184327],[44.528148,34.184262],[44.528384,34.183962],[44.528578,34.183812],[44.528814,34.183747],[44.529157,34.183790],[44.529307,34.183705],[44.529736,34.183340],[44.530015,34.183232],[44.530316,34.183297],[44.530595,34.183211],[44.530766,34.183318],[44.531045,34.183426],[44.531195,34.183383],[44.531260,34.182953],[44.531174,34.181559],[44.531260,34.181473],[44.531389,34.181430],[44.531625,34.181859],[44.531989,34.182117],[44.532204,34.182181],[44.532354,34.182160],[44.532676,34.181924],[44.532612,34.181752],[44.532612,34.181602],[44.532740,34.181430],[44.532569,34.181280],[44.532697,34.181387],[44.532826,34.181409],[44.533127,34.181130],[44.533255,34.181065],[44.533470,34.180786],[44.533556,34.180743],[44.533792,34.180872],[44.534307,34.181366],[44.534843,34.182224],[44.534951,34.182267],[44.535101,34.182224],[44.535229,34.182245],[44.535337,34.182310],[44.535616,34.182717],[44.535830,34.182031],[44.536195,34.181773],[44.536860,34.181087],[44.537289,34.180915],[44.537611,34.180872],[44.537804,34.180808],[44.538191,34.180915],[44.538362,34.180786],[44.538534,34.180722],[44.538684,34.180872],[44.539006,34.180808],[44.539264,34.180421],[44.539972,34.179842],[44.540165,34.179628],[44.540122,34.179263],[44.540143,34.178362],[44.540487,34.177739],[44.540851,34.176387],[44.541002,34.176130],[44.540937,34.175787],[44.541087,34.175336],[44.541409,34.175079],[44.542182,34.174585],[44.542568,34.174285],[44.542868,34.173984],[44.543383,34.172825],[44.543298,34.172697],[44.542997,34.172847],[44.542353,34.173298],[44.541903,34.173491],[44.541452,34.173576],[44.541023,34.173813],[44.540100,34.173877],[44.539993,34.173941],[44.540057,34.174220],[44.540036,34.174370],[44.539843,34.174499],[44.539650,34.174757],[44.539392,34.175014],[44.539435,34.175164],[44.539414,34.175422],[44.539285,34.175594],[44.539371,34.176151],[44.539349,34.176473],[44.539221,34.176838],[44.539113,34.177546],[44.538920,34.177739],[44.538770,34.177804],[44.538598,34.177825],[44.537740,34.177482],[44.537483,34.177439],[44.537246,34.177482],[44.537032,34.177396],[44.536839,34.177224],[44.536624,34.177117],[44.536302,34.177289],[44.536088,34.177160],[44.535766,34.177138],[44.535616,34.177246],[44.535616,34.177460],[44.535573,34.177138],[44.535337,34.177138],[44.535187,34.177224],[44.535122,34.177160],[44.535101,34.176860],[44.534822,34.176280],[44.534564,34.176066],[44.534285,34.175658],[44.534135,34.175272],[44.534071,34.174800],[44.533985,34.174585],[44.533963,34.174177],[44.533792,34.173855],[44.532805,34.173233],[44.532461,34.172976],[44.532204,34.172310],[44.532097,34.171881],[44.531861,34.171538],[44.531625,34.171431],[44.531453,34.171452],[44.531303,34.171323],[44.531217,34.171409],[44.531217,34.171559],[44.531088,34.171645],[44.530680,34.171517],[44.530273,34.171281],[44.529865,34.171173],[44.529565,34.170937],[44.529264,34.170766],[44.529135,34.170658],[44.529007,34.170465],[44.528578,34.170379]
        ]
    }
};

export const ROUTE_TRACKS = [
  { id: 'krestovaya', label: 'Крестовая гора', keywords: ['крестовая', 'алупка', 'исар'], coords: [[44.41891,34.04908],[44.41876,34.04975],[44.41902,34.05022],[44.41972,34.05034],[44.41983,34.05067],[44.42000,34.05125],[44.42003,34.05096],[44.41997,34.05028],[44.42009,34.05046],[44.42033,34.05092],[44.42073,34.05079],[44.42111,34.05121],[44.42076,34.05240],[44.42094,34.05310],[44.42118,34.05349],[44.42129,34.05387],[44.42174,34.05418],[44.42176,34.05395],[44.42176,34.05373],[44.42195,34.05387],[44.42228,34.05384],[44.42239,34.05367],[44.42244,34.05317],[44.42277,34.05312],[44.42304,34.05371],[44.42332,34.05444],[44.42360,34.05469],[44.42424,34.05499],[44.42495,34.05582],[44.42529,34.05644],[44.42547,34.05750],[44.42547,34.05870],[44.42588,34.05966],[44.42613,34.06011],[44.42642,34.06093],[44.42637,34.06164],[44.42672,34.06343],[44.42692,34.06427],[44.42702,34.06516],[44.42741,34.06490],[44.42765,34.06384],[44.42800,34.06487],[44.42843,34.06433],[44.42854,34.06488],[44.42915,34.06518],[44.42968,34.06423],[44.42979,34.06390],[44.42987,34.06321],[44.43047,34.06198],[44.43048,34.06041],[44.43146,34.06143],[44.43174,34.06174],[44.43194,34.06203],[44.43178,34.06064],[44.43147,34.05951],[44.43173,34.06084],[44.43217,34.06165],[44.43283,34.06124],[44.43380,34.06163],[44.43510,34.06154]] },
  { id: 'kant', label: 'Форосский кант', keywords: ['кант', 'форосск', 'чёртова', 'лестниц'], coords: [[44.41991,33.87627],[44.41946,33.87452],[44.41915,33.87327],[44.41940,33.87225],[44.41931,33.87147],[44.41932,33.86990],[44.41939,33.86889],[44.42005,33.86819],[44.42003,33.86693],[44.42011,33.86559],[44.42032,33.86476],[44.42017,33.86386],[44.42038,33.86278],[44.42027,33.86142],[44.42073,33.85971],[44.42062,33.85876],[44.42102,33.85805],[44.42050,33.85656],[44.42056,33.85585],[44.42010,33.85535],[44.41929,33.85399],[44.41937,33.85289],[44.41887,33.85110],[44.41883,33.84951],[44.41846,33.84868],[44.41893,33.84750],[44.41848,33.84643],[44.41778,33.84475],[44.41668,33.84309],[44.41588,33.84145],[44.41501,33.83972],[44.41470,33.83820],[44.41420,33.83759],[44.41280,33.83543],[44.41201,33.83447],[44.41187,33.83337],[44.41306,33.83168],[44.41359,33.82961],[44.41475,33.82464],[44.41336,33.82281],[44.41207,33.82086],[44.41159,33.81753],[44.41315,33.81398],[44.41303,33.81265],[44.41051,33.81138],[44.40970,33.80955],[44.40926,33.80998],[44.40690,33.80669],[44.40659,33.80468],[44.40651,33.80168],[44.40658,33.79924],[44.40703,33.79577],[44.40689,33.79415],[44.40677,33.79357],[44.40662,33.79254],[44.40707,33.79058],[44.40675,33.78960],[44.40636,33.78902],[44.40552,33.78869],[44.40469,33.78861]] },
  { id: 'pallasa', label: 'Тропа Палласа', keywords: ['паллас'], coords: [[44.48461,34.10133],[44.48524,34.10078],[44.48512,34.10000],[44.48544,34.09938],[44.48506,34.09855],[44.48539,34.09805],[44.48628,34.09758],[44.48710,34.09741],[44.48848,34.09751],[44.48885,34.09612],[44.48916,34.09377],[44.48921,34.09305],[44.48905,34.09244],[44.48976,34.09221],[44.49048,34.09233],[44.49099,34.09163],[44.49165,34.09151],[44.49210,34.09167],[44.49201,34.09056],[44.49177,34.09006],[44.49189,34.08941],[44.49162,34.08922],[44.49191,34.08785],[44.49145,34.08883],[44.49119,34.08813],[44.49082,34.08720],[44.49081,34.08677],[44.49078,34.08630],[44.49069,34.08574],[44.49054,34.08526],[44.49049,34.08472],[44.49014,34.08431],[44.48982,34.08294],[44.48951,34.08223],[44.48940,34.08189],[44.48925,34.08176],[44.48915,34.08167],[44.48855,34.08179],[44.48827,34.08159],[44.48859,34.08096],[44.48835,34.08056],[44.48805,34.08000],[44.48780,34.07958],[44.48735,34.07915],[44.48671,34.07859],[44.48644,34.07799],[44.48641,34.07751],[44.48614,34.07684],[44.48544,34.07618],[44.48512,34.07540],[44.48480,34.07476],[44.48549,34.07424],[44.48699,34.07516],[44.48755,34.07567],[44.48835,34.07574],[44.49015,34.07672],[44.49166,34.07588],[44.49309,34.07582],[44.49439,34.07582],[44.49622,34.07632]] },
  { id: 'eklizi', label: 'Эклизи-Бурун', keywords: ['эклизи', 'бурун'], coords: [[44.75670,34.34243],[44.75570,34.34179],[44.75579,34.34018],[44.75558,34.33982],[44.75523,34.33918],[44.75486,34.33891],[44.75432,34.33776],[44.75409,34.33717],[44.75340,34.33664],[44.75234,34.33603],[44.75203,34.33527],[44.75123,34.33470],[44.75086,34.33417],[44.75016,34.33319],[44.74950,34.33213],[44.74789,34.33046],[44.74632,34.32703],[44.74627,34.32550],[44.74629,34.32444],[44.74635,34.32323],[44.74675,34.32183],[44.74673,34.32118],[44.74668,34.32087],[44.74656,34.32036],[44.74705,34.31944],[44.74713,34.31887],[44.74744,34.31829],[44.74801,34.31755],[44.74875,34.31641],[44.74915,34.31643],[44.74986,34.31649],[44.75020,34.31619],[44.75086,34.31565],[44.75242,34.31515],[44.75231,34.31411],[44.75132,34.31298],[44.75106,34.31229],[44.74905,34.31008],[44.74839,34.30892],[44.74823,34.30722],[44.74813,34.30534],[44.74808,34.30462],[44.74769,34.30385],[44.74745,34.30353],[44.74664,34.30210],[44.74632,34.30130],[44.74601,34.30022],[44.74559,34.29954],[44.74506,34.29839],[44.74497,34.29769],[44.74438,34.29630],[44.74401,34.29552],[44.74338,34.29463],[44.74269,34.29373],[44.74241,34.29345],[44.74113,34.29238],[44.74068,34.29109],[44.74108,34.28945],[44.74160,34.28895],[44.74001,34.28798]] },
  { id: 'ilyas', label: 'Ильяс-Кая', keywords: ['ильяс'], coords: [[44.42139,33.73569],[44.42096,33.73616],[44.42079,33.73629],[44.42040,33.73695],[44.42017,33.73739],[44.41992,33.73798],[44.41976,33.73810],[44.41920,33.73848],[44.41888,33.73832],[44.41859,33.73824],[44.41805,33.73859],[44.41776,33.73913],[44.41758,33.73933],[44.41706,33.73947],[44.41657,33.73958],[44.41601,33.74041],[44.41574,33.74059],[44.41458,33.74054],[44.41371,33.74161],[44.41341,33.74228],[44.41297,33.74325],[44.41258,33.74352],[44.41237,33.74363],[44.41236,33.74404],[44.41185,33.74431],[44.41067,33.74403],[44.41064,33.74408],[44.41083,33.74456],[44.41081,33.74583],[44.41081,33.74598],[44.41086,33.74526],[44.41065,33.74417],[44.41064,33.74408],[44.41015,33.74384],[44.40959,33.74381],[44.40940,33.74323],[44.40915,33.74247],[44.40857,33.74248],[44.40822,33.74219],[44.40789,33.74208],[44.40709,33.74153],[44.40648,33.74169],[44.40646,33.74179],[44.40630,33.74176],[44.40618,33.74143],[44.40622,33.74108],[44.40631,33.74091],[44.40635,33.74053],[44.40652,33.74006],[44.40667,33.73983],[44.40695,33.73967],[44.40708,33.73919],[44.40705,33.73889],[44.40700,33.73814],[44.40686,33.73759],[44.40648,33.73694],[44.40640,33.73705],[44.40631,33.73715],[44.40626,33.73735],[44.40610,33.73751]] },
  { id: 'biuk', label: 'Биюк-Исар', keywords: ['биюк'], coords: [[44.42249,34.05525],[44.42265,34.05548],[44.42299,34.05549],[44.42287,34.05529],[44.42271,34.05510],[44.42233,34.05483],[44.42210,34.05459],[44.42195,34.05448],[44.42162,34.05422],[44.42178,34.05413],[44.42173,34.05391],[44.42176,34.05373],[44.42195,34.05387],[44.42223,34.05386],[44.42237,34.05377],[44.42240,34.05333],[44.42247,34.05313],[44.42277,34.05312],[44.42304,34.05371],[44.42328,34.05440],[44.42346,34.05454],[44.42395,34.05493],[44.42439,34.05510],[44.42517,34.05605],[44.42528,34.05659],[44.42547,34.05750],[44.42546,34.05853],[44.42575,34.05939],[44.42601,34.05991],[44.42632,34.06042],[44.42642,34.06108],[44.42638,34.06199],[44.42672,34.06343],[44.42692,34.06427],[44.42704,34.06496],[44.42720,34.06518],[44.42747,34.06477],[44.42769,34.06379],[44.42800,34.06487],[44.42843,34.06433],[44.42856,34.06471],[44.42886,34.06510],[44.42956,34.06482],[44.42956,34.06389],[44.43008,34.06384],[44.42991,34.06304],[44.43047,34.06198],[44.43053,34.06061],[44.43063,34.06021],[44.43168,34.06163],[44.43173,34.06193],[44.43187,34.06166],[44.43161,34.06016],[44.43147,34.05951],[44.43173,34.06084],[44.43208,34.06180],[44.43243,34.06134],[44.43305,34.06152],[44.43395,34.06159],[44.43510,34.06154]] },
  { id: 'balaklava', label: 'Мыс Айя — Балаклава', keywords: ['айя', 'балаклав'], coords: [[44.42714,33.65635],[44.42728,33.65908],[44.43128,33.66363],[44.43402,33.66586],[44.43789,33.66325],[44.43990,33.65851],[44.44218,33.65537],[44.44168,33.65311],[44.44139,33.65136],[44.44215,33.64884],[44.44296,33.64722],[44.44329,33.64539],[44.44415,33.64360],[44.44521,33.64344],[44.44370,33.64391],[44.44297,33.64626],[44.44277,33.64843],[44.44196,33.64989],[44.44115,33.65228],[44.44167,33.65411],[44.44307,33.65272],[44.44577,33.65107],[44.44911,33.64855],[44.45152,33.64754],[44.45380,33.64771],[44.45723,33.64657],[44.45961,33.64528],[44.46211,33.64526],[44.46313,33.64624],[44.46448,33.64562],[44.46699,33.64560],[44.46866,33.64623],[44.47011,33.64482],[44.47153,33.64286],[44.47546,33.64117],[44.47879,33.64266],[44.48153,33.64129],[44.48363,33.63991],[44.48612,33.63924],[44.48677,33.63515],[44.48757,33.63004],[44.48916,33.62630],[44.49113,33.62364],[44.49297,33.62178],[44.49404,33.62030],[44.49560,33.61831],[44.49747,33.61876],[44.50017,33.61999],[44.49867,33.61453],[44.50056,33.61140],[44.50539,33.61236],[44.50841,33.61081],[44.50789,33.60563],[44.50518,33.59877],[44.50169,33.59987],[44.49991,33.59992],[44.48794,33.61680],[44.47907,33.62843],[44.48633,33.61611],[44.50030,33.59971]] },
  { id: 'kanyon', label: 'Чернореченский каньон', keywords: ['каньон', 'черноречен'], coords: [[44.49967,33.83396],[44.50130,33.84656],[44.50496,33.83907],[44.50925,33.82868],[44.50155,33.81852],[44.49322,33.79412],[44.49479,33.79037],[44.49877,33.78226],[44.50160,33.78040],[44.50531,33.78012],[44.50609,33.77808],[44.50495,33.77505],[44.50591,33.77240],[44.50579,33.76946],[44.50726,33.76848],[44.50856,33.76523],[44.50789,33.76312],[44.50868,33.76321],[44.50940,33.76401],[44.51246,33.76272],[44.51447,33.76112],[44.51566,33.76067],[44.51627,33.75918],[44.51592,33.75721],[44.51736,33.75194],[44.51438,33.75013],[44.51588,33.74937],[44.51798,33.74944],[44.51952,33.74701],[44.52128,33.74377],[44.52256,33.73990],[44.52417,33.73473],[44.52587,33.73328],[44.52755,33.72991],[44.52810,33.72677],[44.52829,33.72374],[44.52838,33.72118],[44.52872,33.71841],[44.52917,33.71643],[44.52996,33.71464],[44.53051,33.71215],[44.53144,33.71016],[44.53218,33.70978],[44.53169,33.70755],[44.53070,33.70588],[44.53051,33.70422],[44.53224,33.70390],[44.53453,33.70323],[44.53646,33.70242],[44.53858,33.70008],[44.53869,33.69775],[44.53836,33.69614],[44.53849,33.69467],[44.53902,33.69347],[44.53998,33.69346],[44.54102,33.68732],[44.54263,33.68411],[44.54833,33.67792],[44.54928,33.67547],[44.54678,33.66447]] },
  { id: 'demerdji', label: 'Долина привидений — Демерджи', keywords: ['демерджи', 'долина привид', 'привидени'], coords: [[44.74828,34.40367],[44.74899,34.40433],[44.74942,34.40512],[44.74971,34.40561],[44.75000,34.40590],[44.75034,34.40616],[44.75041,34.40634],[44.75056,34.40653],[44.75069,34.40666],[44.75085,34.40696],[44.75081,34.40718],[44.75042,34.40742],[44.75001,34.40759],[44.74957,34.40764],[44.74913,34.40781],[44.74888,34.40784],[44.74867,34.40773],[44.74833,34.40847],[44.74768,34.41015],[44.74645,34.41193],[44.74627,34.41532],[44.74680,34.41564],[44.74821,34.41589],[44.74999,34.41519],[44.75059,34.41461],[44.75175,34.41354],[44.75257,34.41369],[44.75341,34.41365],[44.75468,34.41196],[44.75498,34.40953],[44.75528,34.40878],[44.75572,34.41103],[44.75660,34.41170],[44.75767,34.41181],[44.75838,34.41193],[44.75984,34.41199],[44.76065,34.41154],[44.76322,34.41127],[44.76399,34.41084],[44.76506,34.41064],[44.76571,34.41076],[44.76647,34.41009],[44.76673,34.40977],[44.76695,34.40833],[44.76752,34.40724],[44.76814,34.40695],[44.76893,34.40666],[44.76954,34.40661],[44.77049,34.40803],[44.77186,34.40843],[44.77277,34.40944],[44.77319,34.40988],[44.77451,34.40928],[44.77541,34.40969],[44.77689,34.41155],[44.77787,34.41028],[44.77940,34.40966],[44.77980,34.40890],[44.78126,34.40755],[44.78372,34.40722]] },
  { id: 'ushchelye', label: 'Ущелье Уч-Кош', keywords: ['уч-кош', 'уч кош', 'ущелье'], coords: [[44.49837,34.11387],[44.49779,34.11476],[44.49782,34.11687],[44.49695,34.11859],[44.49622,34.12059],[44.49595,34.12202],[44.49651,34.12227],[44.49714,34.12577],[44.49807,34.12708],[44.49803,34.12947],[44.49833,34.13108],[44.49853,34.13275],[44.49901,34.13471],[44.49935,34.13526],[44.50044,34.13526],[44.50115,34.13556],[44.50170,34.13631],[44.50260,34.13550],[44.50340,34.13378],[44.50429,34.13605],[44.50579,34.13658],[44.50858,34.13566],[44.50998,34.13463],[44.51104,34.13427],[44.51158,34.13271],[44.51199,34.13065],[44.51243,34.12951],[44.51289,34.12801],[44.51314,34.12758],[44.51484,34.12393],[44.51396,34.12678],[44.51307,34.12772],[44.51275,34.12836],[44.51217,34.13046],[44.51168,34.13202],[44.51146,34.13433],[44.51074,34.13448],[44.50925,34.13538],[44.50692,34.13648],[44.50666,34.13968],[44.50826,34.13905],[44.50955,34.13908],[44.51072,34.13857],[44.51159,34.13909],[44.51302,34.13795],[44.51415,34.13735],[44.51472,34.13683],[44.51556,34.13658],[44.51686,34.13519],[44.51773,34.13686],[44.51941,34.13909],[44.52034,34.14042],[44.52087,34.14039],[44.52175,34.14151],[44.52397,34.14167],[44.52743,34.14187],[44.53056,34.14043],[44.53083,34.13880],[44.53298,34.13903],[44.53533,34.13585]] },
  { id: 'ayudag', label: 'Аю-Даг', keywords: ['аю-даг', 'аюдаг', 'аю даг', 'медведь'], coords: [[44.57972,34.33608],[44.58038,34.33693],[44.57966,34.33769],[44.57828,34.33851],[44.57755,34.33897],[44.57699,34.33874],[44.57640,34.33904],[44.57509,34.33968],[44.57349,34.34126],[44.57281,34.34177],[44.57226,34.34151],[44.57173,34.34060],[44.57160,34.33864],[44.57151,34.33745],[44.57133,34.33671],[44.57159,34.33649],[44.57227,34.33582],[44.57065,34.33369],[44.57009,34.33358],[44.56946,34.33362],[44.56907,34.33403],[44.56886,34.33462],[44.56919,34.33520],[44.56894,34.33568],[44.56855,34.33605],[44.56855,34.33660],[44.56853,34.33696],[44.56872,34.33744],[44.56871,34.33796],[44.56869,34.33865],[44.56888,34.33930],[44.56845,34.33942],[44.56747,34.34011],[44.56694,34.34083],[44.56677,34.34097],[44.56625,34.34188],[44.56582,34.34250],[44.56545,34.34277],[44.56514,34.34265],[44.56466,34.34257],[44.56432,34.34301],[44.56386,34.34382],[44.56356,34.34432],[44.56327,34.34397],[44.56284,34.34353],[44.56223,34.34248],[44.56108,34.34166],[44.56011,34.34077],[44.55885,34.34074],[44.55776,34.34056],[44.55634,34.34091],[44.55549,34.34129],[44.55499,34.34137],[44.55420,34.34048],[44.55435,34.33957],[44.55470,34.33902],[44.55578,34.33868],[44.55694,34.33709],[44.55756,34.33649],[44.55893,34.33496]] },
  { id: 'massandra', label: 'Массандровская тропа', keywords: ['массандр'], coords: [[44.51743,34.18808],[44.51845,34.18773],[44.51923,34.18706],[44.52027,34.18682],[44.52045,34.18560],[44.52048,34.18406],[44.52109,34.18199],[44.52126,34.18091],[44.52056,34.18025],[44.52146,34.17889],[44.52208,34.17842],[44.52224,34.17805],[44.52177,34.17704],[44.52141,34.17659],[44.52055,34.17606],[44.51997,34.17519],[44.52106,34.17477],[44.52139,34.17399],[44.52231,34.17298],[44.52303,34.17180],[44.52396,34.17109],[44.52457,34.17079],[44.52531,34.16968],[44.52559,34.16883],[44.52596,34.16929],[44.52581,34.17050],[44.52693,34.17087],[44.52785,34.17063],[44.52979,34.16997],[44.53038,34.16910],[44.53117,34.16924],[44.53223,34.16929],[44.53330,34.17012],[44.53489,34.17245],[44.53617,34.17511],[44.53755,34.17526],[44.53707,34.17367],[44.53777,34.17120],[44.53906,34.16905],[44.54035,34.16741],[44.54046,34.16692],[44.54219,34.16478],[44.54473,34.16235],[44.54672,34.16054],[44.54816,34.15942],[44.54924,34.15860],[44.55004,34.15728],[44.55199,34.15761],[44.55451,34.15801],[44.55619,34.16119],[44.55832,34.16275],[44.55906,34.16058],[44.55838,34.15934],[44.56024,34.15593],[44.56460,34.15241],[44.56629,34.14887],[44.56741,34.14650],[44.56863,34.14701],[44.57292,34.14360],[44.57841,34.14237]] },
  { id: 'paragilmen', label: 'Парагильмен', keywords: ['парагильмен', 'парагил'], coords: [[44.61556,34.34061],[44.61531,34.34082],[44.61505,34.34139],[44.61481,34.34160],[44.61498,34.34205],[44.61506,34.34241],[44.61505,34.34256],[44.61511,34.34284],[44.61524,34.34324],[44.61525,34.34352],[44.61509,34.34387],[44.61506,34.34417],[44.61547,34.34439],[44.61659,34.34379],[44.61762,34.34357],[44.61850,34.34338],[44.61962,34.34359],[44.62179,34.34306],[44.62300,34.34266],[44.62392,34.34235],[44.62504,34.34212],[44.62580,34.34186],[44.62729,34.34160],[44.62757,34.34173],[44.62817,34.34177],[44.62836,34.34216],[44.62949,34.34196],[44.62960,34.34142],[44.62980,34.34096],[44.62978,34.33932],[44.62940,34.33765],[44.62934,34.33666],[44.62931,34.33614],[44.62970,34.33647],[44.62994,34.33644],[44.63062,34.33674],[44.63104,34.33643],[44.63143,34.33625],[44.63168,34.33573],[44.63162,34.33521],[44.63163,34.33479],[44.63121,34.33428],[44.63058,34.33319],[44.63060,34.33245],[44.63045,34.33110],[44.63021,34.32995],[44.62983,34.32900],[44.62982,34.32765],[44.63069,34.32644],[44.63123,34.32659],[44.63210,34.32684],[44.63383,34.32613],[44.63502,34.32628],[44.63588,34.32607],[44.63656,34.32577],[44.63707,34.32594],[44.63729,34.32618],[44.63842,34.32672],[44.63994,34.32710],[44.64201,34.32745]] },
  { id: 'kushkaya', label: 'Куш-Кая', keywords: ['куш-кая', 'куш кая', 'кушкая'], coords: [[44.42139,33.73569],[44.42187,33.73509],[44.42270,33.73446],[44.42406,33.73358],[44.42523,33.73283],[44.42570,33.73259],[44.42576,33.73213],[44.42578,33.73160],[44.42594,33.73104],[44.42686,33.73028],[44.42694,33.72968],[44.42711,33.72896],[44.42696,33.72852],[44.42701,33.72801],[44.42748,33.72661],[44.42731,33.72568],[44.42812,33.72440],[44.42860,33.72160],[44.42880,33.71916],[44.42925,33.71761],[44.42960,33.71555],[44.43005,33.71453],[44.43042,33.71406],[44.43080,33.71416],[44.43105,33.71348],[44.43187,33.71428],[44.43232,33.71452],[44.43213,33.71353],[44.43199,33.71257],[44.43169,33.71133],[44.43203,33.71178],[44.43208,33.71171],[44.43211,33.71131],[44.43191,33.71048],[44.43238,33.71022],[44.43272,33.71028],[44.43352,33.70979],[44.43263,33.70863],[44.43244,33.70765],[44.43171,33.70655],[44.43403,33.70766],[44.43491,33.70746],[44.43481,33.70654],[44.43473,33.70566],[44.43475,33.70460],[44.43495,33.70342],[44.43524,33.70242],[44.43578,33.70049],[44.43504,33.69676],[44.43492,33.69391],[44.43470,33.69040],[44.43512,33.68897],[44.43439,33.68844],[44.43362,33.68700],[44.43332,33.68501],[44.43335,33.68341],[44.43444,33.68318],[44.43544,33.68251],[44.43576,33.68609],[44.43915,33.68927]] },
  { id: 'evrejskaya', label: 'Еврейская тропа', keywords: ['еврейск'], coords: [[44.43147,34.08017],[44.43228,34.08046],[44.43274,34.08234],[44.43327,34.08320],[44.43384,34.08266],[44.43379,34.08180],[44.43413,34.08143],[44.43506,34.08090],[44.43542,34.08025],[44.43648,34.08087],[44.43680,34.08067],[44.43698,34.07995],[44.43769,34.08089],[44.43890,34.08404],[44.43982,34.08406],[44.44099,34.08308],[44.44202,34.08174],[44.44351,34.07980],[44.44419,34.07857],[44.44485,34.07883],[44.44539,34.07692],[44.44617,34.07601],[44.44776,34.07571],[44.45104,34.07554],[44.45251,34.07489],[44.45396,34.07398],[44.45604,34.07534],[44.45720,34.07509],[44.45872,34.07563],[44.46145,34.07620],[44.46267,34.07405],[44.46190,34.07117],[44.46139,34.06854],[44.46211,34.06768],[44.46305,34.06745],[44.46401,34.06790],[44.46585,34.06996],[44.46734,34.07182],[44.46919,34.07301],[44.46976,34.07309],[44.47174,34.07403],[44.47195,34.07250],[44.47149,34.07058],[44.47151,34.06968],[44.47194,34.06838],[44.47389,34.06814],[44.47430,34.06857],[44.47509,34.06977],[44.47652,34.06862],[44.47715,34.06928],[44.47840,34.07001],[44.48262,34.06791],[44.48607,34.06716],[44.48760,34.06797],[44.48994,34.06822],[44.49154,34.06386],[44.49253,34.06078],[44.49193,34.05608],[44.49576,34.05943],[44.49912,34.06383]] },
  { id: 'biruzovoe', label: 'Бирюзовое озеро', keywords: ['бирюзов'], coords: [[44.60433,34.33093],[44.60429,34.33109],[44.60417,34.33135],[44.60406,34.33157],[44.60387,34.33187],[44.60391,34.33194],[44.60395,34.33206],[44.60405,34.33219],[44.60415,34.33228],[44.60422,34.33243],[44.60453,34.33290],[44.60507,34.33335],[44.60556,34.33344],[44.60565,34.33328],[44.60580,34.33281],[44.60599,34.33234],[44.60624,34.33204],[44.60641,34.33205],[44.60650,34.33217],[44.60678,34.33267],[44.60747,34.33353],[44.60767,34.33376],[44.60764,34.33316],[44.60779,34.33102],[44.60775,34.33055],[44.60763,34.32921],[44.60750,34.32831],[44.60775,34.32740],[44.60870,34.32677],[44.60906,34.32674],[44.60972,34.32646],[44.61018,34.32650],[44.61125,34.32580],[44.61500,34.32235],[44.61549,34.32106],[44.61511,34.32122],[44.61477,34.32159],[44.61427,34.32164],[44.61377,34.32159],[44.61324,34.32144],[44.61270,34.32106],[44.61242,34.32079],[44.61241,34.32073],[44.61242,34.32079],[44.61270,34.32106],[44.61324,34.32144],[44.61377,34.32159],[44.61427,34.32164],[44.61477,34.32159],[44.61511,34.32122],[44.61549,34.32106],[44.61866,34.31354]] },
  { id: 'tsarskaya', label: 'Царская тропа', keywords: ['царск'], coords: [[44.46733,34.14366],[44.46709,34.14222],[44.46632,34.14238],[44.46514,34.14069],[44.46429,34.13884],[44.46267,34.13756],[44.46096,34.13758],[44.46016,34.13698],[44.45989,34.13552],[44.45930,34.13514],[44.45826,34.13584],[44.45724,34.13533],[44.45669,34.13449],[44.45590,34.13281],[44.45522,34.13170],[44.45469,34.13140],[44.45459,34.13120],[44.45417,34.13041],[44.45356,34.12907],[44.45249,34.12836],[44.45120,34.12683],[44.45016,34.12752],[44.44817,34.12767],[44.44696,34.12643],[44.44608,34.12683],[44.44520,34.12684],[44.44448,34.12721],[44.44368,34.12709],[44.44295,34.12720],[44.44169,34.12736],[44.44096,34.12796],[44.43928,34.12804],[44.43844,34.12776],[44.43802,34.12661],[44.43783,34.12505],[44.43791,34.12329],[44.43724,34.12123],[44.43647,34.12052],[44.43572,34.11810],[44.43502,34.11657],[44.43539,34.11470],[44.43485,34.11348],[44.43449,34.11174],[44.43523,34.11107],[44.43508,34.10994],[44.43536,34.10814],[44.43630,34.10785],[44.43616,34.10547],[44.43579,34.10494],[44.43544,34.10363],[44.43523,34.10269],[44.43434,34.10449],[44.43414,34.10537],[44.43420,34.10432],[44.43383,34.10269],[44.43379,34.10194],[44.43352,34.10296],[44.43336,34.10163],[44.43318,34.10217],[44.43258,34.10220]] },
  { id: 'ai-yori', label: 'Ай-Йори', keywords: ['ай-йори', 'ай йори', 'йори', 'ай-юри', 'ай юри'], coords: [[44.67799,34.38133],[44.67787,34.38051],[44.67776,34.38023],[44.67753,34.37871],[44.67720,34.37765],[44.67741,34.37713],[44.67758,34.37655],[44.67764,34.37618],[44.67748,34.37587],[44.67688,34.37412],[44.67601,34.37005],[44.67617,34.36964],[44.67613,34.36922],[44.67622,34.36894],[44.67612,34.36852],[44.67590,34.36812],[44.67576,34.36767],[44.67570,34.36736],[44.67562,34.36621],[44.67551,34.36594],[44.67538,34.36532],[44.67541,34.36447],[44.67532,34.36408],[44.67495,34.36355],[44.67472,34.36232],[44.67471,34.36183],[44.67462,34.36125],[44.67449,34.36110],[44.67432,34.36109],[44.67418,34.36095],[44.67410,34.36078],[44.67392,34.36066],[44.67344,34.36017],[44.67329,34.36014],[44.67322,34.35999],[44.67299,34.35972],[44.67292,34.35943],[44.67254,34.35915],[44.67244,34.35904],[44.67230,34.35862],[44.67183,34.35784],[44.67173,34.35759],[44.67152,34.35729],[44.67136,34.35725],[44.67125,34.35713],[44.67102,34.35620],[44.67102,34.35589],[44.67116,34.35558],[44.67122,34.35531],[44.67126,34.35492],[44.67142,34.35432],[44.67145,34.35390],[44.67121,34.35297],[44.67132,34.35265],[44.67139,34.35213],[44.67137,34.35059],[44.67145,34.34927],[44.67128,34.34839],[44.67111,34.34779],[44.67106,34.34736],[44.67110,34.34707],[44.67108,34.34674],[44.67077,34.34629],[44.67066,34.34591],[44.67065,34.34564],[44.67083,34.34510],[44.67098,34.34490],[44.67154,34.34443],[44.67182,34.34435],[44.67200,34.34379],[44.67225,34.34324],[44.67243,34.34295],[44.67250,34.34273],[44.67263,34.34253],[44.67279,34.34246],[44.67311,34.34242],[44.67317,34.34229],[44.67304,34.34183],[44.67287,34.34154],[44.67249,34.34032],[44.67237,34.33977],[44.67233,34.33920],[44.67240,34.33913],[44.67239,34.33897],[44.67282,34.33890],[44.67301,34.33912],[44.67325,34.33930],[44.67331,34.33931]] },
];

const HIKE_ROUTE_TITLES = {
    '2026-09-06': ['форосский кант'],
    '2026-09-13': ['ай-йори', 'ай йори', 'йори'],
    '2026-09-20': ['эклизи-бурун', 'эклизи бурун', 'эклизи'],
    '2026-09-26': ['демерджи', 'долина привидений']
};

// Пока маршрут не добавлен/не синхронизирован в таблице «Маршруты» (Firebase),
// используем его собственную геометрию из ROUTE_TRACKS – иначе карточка хайка
// молча остаётся без 3D-карты.
const HIKE_ROUTE_IDS = {
    '2026-09-06': 'kant',
    '2026-09-13': 'ai-yori',
    '2026-09-20': 'eklizi',
    '2026-09-26': 'demerdji'
};

// Маршрут каталога (18 маршрутов с Google Диска) для хайка: сначала явный route_id из админки,
// иначе – по названию хайка («хайк на Кант» → «Форосский кант»).
export function findCatalogRoute(hike) {
    const routes = state.intelligentsiaRoutes || [];
    if (!hike) return null;
    if (hike.route_id) {
        const byId = routes.find(r => String(r.id) === String(hike.route_id));
        if (byId) return byId;
    }
    return hike.title ? getRouteForHikeTitle(routes, hike.title) : null;
}

// В GPX Ильяс-Кая спуск с вершины идёт по краю обрыва: на карте трек «сползает» по скале.
// Участок между точкой у развилки и вершиной заменяем линией по плато.
const ROUTE_TRACK_FIXES = {
    'ilyas-kaya': [[44.405218, 33.739439], [44.405218, 33.739345], [44.405295, 33.739207], [44.405386, 33.739139], [44.405646, 33.739001], [44.405787, 33.73852], [44.40589, 33.738314], [44.406039, 33.738108], [44.406119, 33.737497]]
};

// Дорисовка трека: в GPX Долины привидений подъём обрывается, не дойдя до пика над обрывом.
// Продолжение – короткой дугой (сначала к северо-западу, потом к югу) до пика ~1171 м (SRTM),
// как нарисовано на схеме в чате 08.10.
const ROUTE_TRACK_EXTENSIONS = {
    'dolina-privideniy': [[44.75045, 34.41445], [44.75045, 34.41405], [44.75025, 34.41375], [44.74995, 34.41360],
        [44.74965, 34.41365], [44.74940, 34.41385], [44.74925, 34.41400]]
};

function nearestIndex(seg, point) {
    let best = 0, bestD = Infinity;
    seg.forEach((c, i) => {
        const d = (c[0] - point[0]) ** 2 + (c[1] - point[1]) ** 2;
        if (d < bestD) { bestD = d; best = i; }
    });
    return best;
}

export function catalogRouteTrack(route) {
    if (!route || !Array.isArray(route.segments) || !route.segments.length) return null;
    const segments = route.segments.map(seg => seg.map(([lat, lon]) => [lat, lon]));
    if (route.replacedTrack) return { loop: true, segments, replacedTrack: true };
    const fix = ROUTE_TRACK_FIXES[route.id];
    const seg = segments[0];
    if (fix && seg.length > 20) {
        const from = nearestIndex(seg, fix[0]);
        const to = nearestIndex(seg, fix[fix.length - 1]);
        if (from < to) segments[0] = seg.slice(0, from).concat(fix, seg.slice(to + 1));
    }
    const ext = ROUTE_TRACK_EXTENSIONS[route.id];
    if (ext) segments[0] = segments[0].concat(ext);
    return { loop: true, segments, finishSegment: route.finishSegment };
}

// Маршруты, у которых рельеф с усилением 1.8 выглядит остриём (плато Ильяс-Кая в данных высот узкое)
// маршруты по краю обрыва: при сильном рельефе трек «сползает» на склон и прячется за гребнем
const ROUTE_TERRAIN_EXAGGERATION = { 'ilyas-kaya': 0.8, 'foros-kant': 1.0 };
// Маршруты по гребню над морем: со стороны гор трек скрывается за гребнем, поэтому камера
// не облетает полный круг, а покачивается со стороны моря на столько градусов
const ROUTE_ORBIT_ARC = { 'foros-kant': 100 };

// точки трека [[lat, lon], …] для профиля высот
export function hikeTrackPoints(hike, { mainSegmentOnly = false } = {}) {
    const t = hike ? getHikeTrackRaw(hike) : null;
    if (t?.coords) return t.coords;
    if (mainSegmentOnly) return t?.segments?.[t.finishSegment ?? 0] || [];
    return t?.segments?.flat() || [];
}

// Хайки по дате или route_id: заход на вершину «туда и обратно» – показываем пунктиром отдельно от основного трека.
// branch – развилка, peak – вершина (точки ищутся в треке ближайшими, так правка переживёт перезагрузку GPX).
// exaggeration – слабее рельеф, demMaxzoom – высоты погрубее: при 1.8 и детальных высотах вершина выглядит остриём.
const BAYDARSKAYA_TERRAIN = { exaggeration: 1.1, demMaxzoom: 12 };
const HIKE_TRACK_SPURS = {
    'baydarskaya-yayla': { branch: [44.40644, 33.74175], peak: [44.40596, 33.7377], top: [44.40595, 33.73919], ...BAYDARSKAYA_TERRAIN, flatPeak: { center: [44.40596, 33.7377], radius: 1000, inner: 420, blur: 110, peak: 681, base: 520 } } // Ильяс-Кая 681 м – округлый купол // Байдарская яйла
};

function withSpur(track, cfg) {
    const C = track.coords;
    if (!Array.isArray(C) || C.length < 10) return track;
    const near = (p, from = 0, to = C.length) => {
        let bi = -1, bd = Infinity;
        for (let k = from; k < to; k++) { const d = _hvKm(C[k][0], C[k][1], p[0], p[1]); if (d < bd) { bd = d; bi = k; } }
        return bd < 0.08 ? bi : -1;
    };
    let a = near(cfg.peak);
    if (a < 0 && cfg.top) a = near(cfg.top);
    const i = a > 0 ? near(cfg.branch, 0, a) : -1;
    const j = a > 0 ? near(cfg.branch, a + 1) : -1;
    if (i < 0 || j < 0) return track;
    // top – макушка сглаженного купола: заход рисуем прямо от развилки к ней, по гребню, а не по сырому GPX
    const spur = cfg.top ? Array.from({ length: 13 }, (_, k) => [C[i][0] + (cfg.top[0] - C[i][0]) * k / 12, C[i][1] + (cfg.top[1] - C[i][1]) * k / 12]) : C.slice(i, a + 1);
    return { ...track, coords: C.slice(0, i + 1).concat(C.slice(j)), spurs: [spur] };
}

function getHikeTrack(hike) {
    let track = getHikeTrackRaw(hike);
    if (track && hike.route_id === 'tropa-pallasa') {
        return { ...track, ...BAYDARSKAYA_TERRAIN, followTerrainOnArrival: true };
    }
    if (track?.replacedTrack) return track;
    // своя запись по дате/маршруту; иначе – любая, чья развилка и вершина лежат на треке
    // (админка у хайка со своим GPX стирает route_id, а перенос даты не должен терять пунктир)
    let spurCfg = track && (HIKE_TRACK_SPURS[hike.date] || HIKE_TRACK_SPURS[hike.route_id]);
    if (track && !spurCfg) spurCfg = Object.values(HIKE_TRACK_SPURS).find(cfg => withSpur(track, cfg) !== track);
    if (spurCfg) track = { ...withSpur(track, spurCfg), ...(spurCfg.exaggeration ? { exaggeration: spurCfg.exaggeration } : {}), ...(spurCfg.demMaxzoom ? { demMaxzoom: spurCfg.demMaxzoom } : {}), ...(spurCfg.flatPeak ? { flatPeak: spurCfg.flatPeak } : {}) };
    const route = track && findCatalogRoute(hike);
    const exaggeration = (route && ROUTE_TERRAIN_EXAGGERATION[route.id]) || track?.exaggeration;
    const orbitArc = route && ROUTE_ORBIT_ARC[route.id];
    return exaggeration || orbitArc ? { ...track, ...(exaggeration ? { exaggeration } : {}), ...(orbitArc ? { orbitArc } : {}) } : track;
}

function mapTrackGeometry(track) {
    const coords = track.coords || track.segments?.flat() || [];
    const destination = track.dest || track.lake;
    let line = coords;
    if (!track.loop && destination) {
        let nearest = 0;
        let best = Infinity;
        for (let i = 0; i < coords.length; i++) {
            const distance = _hvKm(coords[i][0], coords[i][1], destination[0], destination[1]);
            if (distance < best) {
                nearest = i;
                best = distance;
            }
        }
        line = [destination, ...coords.slice(nearest)];
    }
    const segments = Array.isArray(track.segments) && track.segments.length
        ? track.segments.filter(segment => Array.isArray(segment) && segment.length > 1)
        : line.length > 1 ? [line] : [];
    const spurs = Array.isArray(track.spurs) ? track.spurs : [];
    return { segments, spurs, line, destination };
}

export function hikeMapTrackGeometry(hike) {
    const track = hike && getHikeTrack(hike);
    return track ? mapTrackGeometry(track) : { segments: [], spurs: [] };
}

function getHikeTrackRaw(hike) {
    // трек, загруженный через админку (GPX), важнее всего; затем маршрут из каталога по route_id
    if (hike.track && Array.isArray(hike.track.coords) && hike.track.coords.length > 1) return hike.track;
    if (hike.route_id) {
        // Явная замена GPX доступна до загрузки полного каталога.
        const segments = state.catalogRouteTracks?.[hike.route_id];
        if (segments?.length) return { loop: true, segments: routeTravelSegments(hike.route_id, segments), replacedTrack: true };
        const byId = catalogRouteTrack(findCatalogRoute({ route_id: hike.route_id }));
        if (byId) return byId;
    }
    if (HIKE_TRACKS[hike.date]) return HIKE_TRACKS[hike.date];

    const sheetTrack = getIntelligentsiaRouteTrack(HIKE_ROUTE_TITLES[hike.date]);
    if (sheetTrack) return sheetTrack;

    const routeId = HIKE_ROUTE_IDS[hike.date];
    const localRoute = routeId && ROUTE_TRACKS.find(item => item.id === routeId);
    if (localRoute) return { loop: true, coords: localRoute.coords };
    return catalogRouteTrack(findCatalogRoute({ title: hike.title }));
}

export function renderRoutesMap(container) {
    if (!container) return;
    container.innerHTML = `
        <div class="card-container">
            <h2 data-app-copy="copy_5d319434607bbf310623" class="section-title">наши маршруты</h2>
            <div id="routesMapEl" style="height: 340px; border-radius: 14px; margin: 0 16px 16px; overflow: hidden; background: #0A0B09;"></div>
        </div>
    `;

    const features = ROUTE_TRACKS.map(route => ({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: route.coords.map(([la, lo]) => [lo, la]) }
    }));

    ensureMapLibre().then(() => {
        const el = document.getElementById('routesMapEl');
        if (!el) return;
        const map = new maplibregl.Map({
        ...MAP_TWO_FINGERS,
            container: el,
            style: {
                version: 8,
                sources: {
                    satellite: {
                        type: 'raster',
                        tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
                        tileSize: 256, maxzoom: 18
                    }
                },
                layers: [{ id: 'sat', type: 'raster', source: 'satellite', paint: { 'raster-brightness-max': 0.65, 'raster-contrast': 0.1, 'raster-saturation': -1 } }]
            },
            center: [33.95, 44.42],
            zoom: 9.8,
            pitch: 68,
            bearing: -25,
            maxPitch: 85,
            attributionControl: false
        });
        map.on('load', () => {
            map.addSource('dem', { type: 'raster-dem', tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'], tileSize: 256, encoding: 'terrarium', maxzoom: 15 });
            map.setTerrain({ source: 'dem', exaggeration: 1.8 });
            map.setSky({ 'sky-color': '#0A0B09', 'horizon-color': '#1a1a1a', 'fog-color': '#0A0B09' });

            map.addSource('routes', { type: 'geojson', data: { type: 'FeatureCollection', features } });
            map.addLayer({ id: 'routes-glow', type: 'line', source: 'routes', paint: { 'line-color': '#D9FD19', 'line-width': 8, 'line-opacity': 0.28, 'line-blur': 5 } });
            map.addLayer({ id: 'routes', type: 'line', source: 'routes', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#D9FD19', 'line-width': 2.5, 'line-opacity': 1 } });

            map.once('idle', () => {
                map.flyTo({
                    center: [34.1, 44.6],
                    zoom: 7.9,
                    pitch: 48,
                    bearing: 0,
                    speed: 0.22,
                    curve: 1.3,
                    essential: true
                });
            });
        });
    });
}

let currentIntelligentsiaMap = null;
let currentIntelligentsiaRouteIndex = 0;
let intelligentsiaFlightTimer = null;

function routeToFeature(route, active) {
    return {
        type: 'Feature',
        properties: { id: route.id, active },
        geometry: {
            type: 'MultiLineString',
            coordinates: route.segments.map(segment => segment.map(([lat, lon]) => [lon, lat]))
        }
    };
}

function routesFeatureCollection(activeIndex) {
    return {
        type: 'FeatureCollection',
        features: INTELLIGENTSIA_ROUTES.map((route, index) => routeToFeature(route, index === activeIndex))
    };
}

function updateRouteMeta(route, index) {
    const title = document.getElementById('intelligentsiaRouteTitle');
    const subtitle = document.getElementById('intelligentsiaRouteSubtitle');
    const counter = document.getElementById('intelligentsiaRouteCounter');
    if (title) title.textContent = route.title;
    if (subtitle) subtitle.textContent = route.subtitle;
    if (counter) counter.textContent = `${index + 1} / ${INTELLIGENTSIA_ROUTES.length}`;
}

function cameraForRoute(map, route) {
    const camera = map.cameraForBounds(route.bounds, {
        padding: { top: 58, right: 34, bottom: 74, left: 34 },
        maxZoom: 14.2
    }) || {};
    return {
        center: camera.center || [
            (route.bounds[0][0] + route.bounds[1][0]) / 2,
            (route.bounds[0][1] + route.bounds[1][1]) / 2
        ],
        zoom: Math.min(camera.zoom || 12, 14.2),
        pitch: 56,
        bearing: 0
    };
}

function flyToIntelligentsiaRoute(index, instant = false) {
    if (!currentIntelligentsiaMap || !currentIntelligentsiaMap.isStyleLoaded()) return;
    const map = currentIntelligentsiaMap;
    const safeIndex = (index + INTELLIGENTSIA_ROUTES.length) % INTELLIGENTSIA_ROUTES.length;
    currentIntelligentsiaRouteIndex = safeIndex;
    const route = INTELLIGENTSIA_ROUTES[safeIndex];
    updateRouteMeta(route, safeIndex);

    const source = map.getSource('intelligentsia-routes');
    if (source) source.setData(routesFeatureCollection(safeIndex));

    const target = cameraForRoute(map, route);
    window.clearTimeout(intelligentsiaFlightTimer);

    if (instant) {
        map.jumpTo(target);
        return;
    }

    const liftZoom = Math.max((map.getZoom ? map.getZoom() : target.zoom) - 1.05, 8.2);
    map.easeTo({
        zoom: liftZoom,
        pitch: 28,
        bearing: 0,
        duration: 520,
        easing: t => t * (2 - t),
        essential: true
    });

    intelligentsiaFlightTimer = window.setTimeout(() => {
        map.flyTo({
            ...target,
            duration: 1550,
            speed: 0.72,
            curve: 1.25,
            easing: t => t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2,
            essential: true
        });
    }, 540);
}

export function renderIntelligentsiaRoutes(container) {
    if (!container || !INTELLIGENTSIA_ROUTES.length) return;
    currentIntelligentsiaRouteIndex = 0;
    container.innerHTML = `
        <div class="card-container intelligentsia-routes-card">
            <div class="intelligentsia-routes-header">
                <h2 data-app-copy="copy_b5cee11e2fb719fc8b5a" class="section-title">Маршруты интеллигенции</h2>
                <div class="intelligentsia-routes-nav">
                    <button class="calendar-nav-arrow" id="prevIntelligentsiaRoute" aria-label="предыдущий маршрут">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M15 18l-6-6 6-6"/></svg>
                    </button>
                    <button class="calendar-nav-arrow" id="nextIntelligentsiaRoute" aria-label="следующий маршрут">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 18l6-6-6-6"/></svg>
                    </button>
                </div>
            </div>
            <div class="intelligentsia-route-map-wrap">
                <div id="intelligentsiaRoutesMap" class="intelligentsia-route-map"></div>
                <div class="intelligentsia-route-caption">
                    <div>
                        <div id="intelligentsiaRouteTitle" class="intelligentsia-route-title"></div>
                        <div id="intelligentsiaRouteSubtitle" class="intelligentsia-route-subtitle"></div>
                    </div>
                    <div id="intelligentsiaRouteCounter" class="intelligentsia-route-counter"></div>
                </div>
            </div>
        </div>
    `;

    const prevBtn = document.getElementById('prevIntelligentsiaRoute');
    const nextBtn = document.getElementById('nextIntelligentsiaRoute');

    prevBtn?.addEventListener('click', () => {
        haptic();
        flyToIntelligentsiaRoute(currentIntelligentsiaRouteIndex - 1);
        log('маршруты интеллигенции назад', state.userCard.status !== 'active', state.user);
    });
    nextBtn?.addEventListener('click', () => {
        haptic();
        flyToIntelligentsiaRoute(currentIntelligentsiaRouteIndex + 1);
        log('маршруты интеллигенции вперёд', state.userCard.status !== 'active', state.user);
    });

    updateRouteMeta(INTELLIGENTSIA_ROUTES[0], 0);

    ensureMapLibre().then(() => {
        const el = document.getElementById('intelligentsiaRoutesMap');
        if (!el) return;
        try { if (currentIntelligentsiaMap) currentIntelligentsiaMap.remove(); } catch (e) {}

        const route = INTELLIGENTSIA_ROUTES[0];
        const startCenter = [
            (route.bounds[0][0] + route.bounds[1][0]) / 2,
            (route.bounds[0][1] + route.bounds[1][1]) / 2
        ];
        currentIntelligentsiaMap = new maplibregl.Map({
        ...MAP_TWO_FINGERS,
            container: el,
            style: {
                version: 8,
                sources: {
                    satellite: {
                        type: 'raster',
                        tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
                        tileSize: 256,
                        maxzoom: 18
                    }
                },
                layers: [{
                    id: 'satellite-layer',
                    type: 'raster',
                    source: 'satellite',
                    paint: {
                        'raster-brightness-max': 0.58,
                        'raster-brightness-min': 0.02,
                        'raster-contrast': 0.12,
                        'raster-saturation': -1
                    }
                }]
            },
            center: startCenter,
            zoom: 10.8,
            pitch: 24,
            bearing: 0,
            maxPitch: 85,
            attributionControl: false,
            keyboard: false,
            doubleClickZoom: false
        });

        const map = currentIntelligentsiaMap;
        map.on('load', () => {
            map.addSource('dem', {
                type: 'raster-dem',
                tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
                tileSize: 256,
                encoding: 'terrarium',
                maxzoom: 15
            });
            map.setTerrain({ source: 'dem', exaggeration: 1.65 });
            map.setSky({ 'sky-color': '#0A0B09', 'horizon-color': '#151515', 'fog-color': '#0A0B09' });
            map.addSource('intelligentsia-routes', {
                type: 'geojson',
                data: routesFeatureCollection(0)
            });
            map.addLayer({
                id: 'intelligentsia-routes-muted',
                type: 'line',
                source: 'intelligentsia-routes',
                filter: ['==', ['get', 'active'], false],
                layout: { 'line-cap': 'round', 'line-join': 'round' },
                paint: { 'line-color': '#FFFFFF', 'line-width': 1.5, 'line-opacity': 0.22 }
            });
            map.addLayer({
                id: 'intelligentsia-route-glow',
                type: 'line',
                source: 'intelligentsia-routes',
                filter: ['==', ['get', 'active'], true],
                paint: { 'line-color': '#D9FD19', 'line-width': 8, 'line-opacity': 0.32, 'line-blur': 5 }
            });
            map.addLayer({
                id: 'intelligentsia-route-line',
                type: 'line',
                source: 'intelligentsia-routes',
                filter: ['==', ['get', 'active'], true],
                layout: { 'line-cap': 'round', 'line-join': 'round' },
                paint: { 'line-color': '#D9FD19', 'line-width': 3.2, 'line-opacity': 1 }
            });

            map.once('idle', () => flyToIntelligentsiaRoute(0, true));
        });
    }).catch(() => {
        const el = document.getElementById('intelligentsiaRoutesMap');
        if (el) el.innerHTML = '<div data-app-copy="copy_3b2c0287ca323f8162c0" class="intelligentsia-map-fallback">карта временно недоступна</div>';
    });
}

// карты стоят внутри прокручиваемых экранов: одним пальцем листаем страницу, двумя – двигаем карту
const MAP_TWO_FINGERS = {
    cooperativeGestures: true,
    locale: {
        'CooperativeGesturesHandler.MobileHelpText': 'двигай карту двумя пальцами',
        'CooperativeGesturesHandler.WindowsHelpText': 'зажми Ctrl и крути колесо, чтобы приблизить',
        'CooperativeGesturesHandler.MacHelpText': 'зажми ⌘ и крути колесо, чтобы приблизить'
    }
};

function _hvKm(a1, o1, a2, o2) {
    const R = 6371, dLa = (a2 - a1) * Math.PI / 180, dLo = (o2 - o1) * Math.PI / 180;
    const a = Math.sin(dLa / 2) ** 2 + Math.cos(a1 * Math.PI / 180) * Math.cos(a2 * Math.PI / 180) * Math.sin(dLo / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

let currentHikeMap = null;
let cancelHikeMapOrbit = null;

// Полный оборот камеры вокруг маршрута после прилёта. Базовый наклон сохраняем
// боковым, но подмешиваем рельеф: над вершинами камера чуть приподнимается и
// доворачивается сверху, будто облетает их по кругу. Мягкий старт и мягкая
// остановка — круг замыкается ровно на той точке, с которой начали.
const HIKE_MAP_ORBIT_DURATION = 24000;
const RELIEF_FADE_MS = 2000;
const ORBIT_SAMPLES = 72;
// Насколько ниже (горизонтальнее) наклон камеры во время оборота, чем в кадре
// прилёта – горизонт опускается, и высота гор читается лучше.
const ORBIT_PITCH_OFFSET = 15;

// Высоты по кольцу облёта: считаем один раз, потом только интерполируем.
function sampleOrbitRelief(map, center, radiusDeg) {
    const raw = [];
    const latRad = center[1] * Math.PI / 180;
    const lonScale = Math.max(Math.cos(latRad), 0.1);
    for (let i = 0; i < ORBIT_SAMPLES; i++) {
        const azimuth = (i / ORBIT_SAMPLES) * 2 * Math.PI;
        const lat = center[1] + radiusDeg * Math.cos(azimuth);
        const lng = center[0] + (radiusDeg * Math.sin(azimuth)) / lonScale;
        let elevation = null;
        try { elevation = map.queryTerrainElevation({ lng, lat }); } catch (e) {}
        raw.push(Number.isFinite(elevation) ? elevation : 0);
    }

    // Сглаживаем по кругу, чтобы камера не вздрагивала на отдельных пиках
    const smoothed = raw.map((_, i) => {
        let sum = 0;
        for (let k = -5; k <= 5; k++) sum += raw[(i + k + ORBIT_SAMPLES * 2) % ORBIT_SAMPLES];
        return sum / 11;
    });

    const min = Math.min(...smoothed);
    const max = Math.max(...smoothed);
    if (!Number.isFinite(min) || max - min < 1) return null;
    return smoothed.map(v => ((v - min) / (max - min)) * 2 - 1);
}

function reliefAt(profile, azimuthDeg) {
    const pos = ((((azimuthDeg % 360) + 360) % 360) / 360) * ORBIT_SAMPLES;
    const i0 = Math.floor(pos) % ORBIT_SAMPLES;
    const i1 = (i0 + 1) % ORBIT_SAMPLES;
    const f = pos - Math.floor(pos);
    return profile[i0] * (1 - f) + profile[i1] * f;
}

function startHikeMapOrbit(map, camera, radiusDeg, standalone = false, arc = 0) {
    let rafId = null;
    let cancelled = false;

    const cancel = () => {
        cancelled = true;
        if (rafId) cancelAnimationFrame(rafId);
        rafId = null;
    };
    if (!standalone) cancelHikeMapOrbit = cancel;

    // Если человек сам взялся крутить карту — автоповорот больше не мешает.
    // Одним пальцем по карте листают шторку – это не повод останавливать облёт.
    map.on('mousedown', cancel);
    map.on('touchstart', e => { if ((e.originalEvent?.touches?.length || 0) >= 2) cancel(); });
    map.on('wheel', e => { const o = e.originalEvent; if (o?.ctrlKey || o?.metaKey) cancel(); });

    const startBearing = camera.bearing || 0;
    // Ниже, чем кадр прилёта: горизонт опускается, и высота гор читается лучше.
    const basePitch = Math.min(80, (Number.isFinite(camera.pitch) ? camera.pitch : 45) + ORBIT_PITCH_OFFSET);
    const baseZoom = map.getZoom();
    let profile = null;
    try { profile = sampleOrbitRelief(map, camera.center, radiusDeg); } catch (e) {}

    const startFlyToPitch = Number.isFinite(camera.pitch) ? camera.pitch : 45;
    const startedAt = performance.now();
    const step = (now) => {
        if (cancelled || (!standalone && map !== currentHikeMap) || map._removed) return;
        const progress = Math.min((now - startedAt) / HIKE_MAP_ORBIT_DURATION, 1);
        const eased = 0.5 - Math.cos(progress * Math.PI) / 2;
        // arc – покачивание в секторе (туда-обратно) вместо полного круга
        const bearing = arc ? startBearing + Math.sin(progress * Math.PI * 2) * arc / 2 : startBearing + eased * 360;

        // На первом кадре и наклон-ниже, и рельеф уже не нулевые на текущем азимуте,
        // поэтому обе поправки вводим плавно за RELIEF_FADE_MS – иначе в момент
        // передачи от flyTo к обороту камера дёргается.
        const fadeT = Math.min(1, (now - startedAt) / RELIEF_FADE_MS);
        const fade = fadeT * fadeT * (3 - 2 * fadeT);

        const view = { bearing };
        // Плавно уходим от кадра прилёта к более низкому наклону оборота
        let pitch = startFlyToPitch + (basePitch - startFlyToPitch) * fade;
        if (profile) {
            // Камера стоит с противоположной стороны от направления взгляда
            const relief = reliefAt(profile, bearing + 180) * fade;
            // Над вершиной — чуть больше сверху и чуть дальше, будто поднялись выше
            pitch -= relief * 5;
            view.zoom = baseZoom - relief * 0.12;
        }
        view.pitch = Math.max(30, Math.min(82, pitch));

        try {
            map.jumpTo(view);
        } catch (e) {
            cancel();
            return;
        }
        if (progress < 1) rafId = requestAnimationFrame(step);
        else rafId = null;
    };
    rafId = requestAnimationFrame(step);
}

// Предпросмотр 3D-карты трека (админка): та же карта, что в слайдере хайка.
export function previewHikeTrack(el, track) {
    return ensureMapLibre().then(() => initHikeMap(el, track, true));
}

// Карту показываем только когда рельеф и снимки уже загрузились: иначе при входе
// сначала видна плоская подложка, а потом горы «выпрыгивают». До этого – тёмный фон контейнера.
function hideUntilReady(map) {
    const canvas = map.getCanvas();
    canvas.style.transition = 'none';
    canvas.style.opacity = '0';
    let shown = false;
    // плавность включаем только на проявление – иначе новая карта сначала мелькнула бы и погасла
    const show = () => { if (shown) return; shown = true; requestAnimationFrame(() => { canvas.style.transition = 'opacity .6s ease'; canvas.style.opacity = '1'; }); };
    const fallback = setTimeout(show, 5000);
    return () => { clearTimeout(fallback); show(); };
}

// standalone – отдельная карта (карточка в календаре): не трогает карту слайдера и её облёт.
// still – неподвижный кадр без облёта (для картинки в сторис); pixelRatio – чёткость снимка
// camera – поправка кадра для снимка: { pitch, bearing, zoomDelta, centerShift } (centerShift – доля высоты трека к югу)
// colorful – цветной спутник вместо обычного приглушённого чёрно-белого
function initHikeMap(el, track, instant = false, standalone = false, { still = false, pixelRatio, camera, colorful = false } = {}) {
    if (!standalone) {
        try { if (cancelHikeMapOrbit) { cancelHikeMapOrbit(); cancelHikeMapOrbit = null; } } catch (e) {}
        try { if (currentHikeMap) { currentHikeMap.remove(); currentHikeMap = null; } } catch (e) {}
    }
    const { segments, spurs, line, destination } = mapTrackGeometry(track);
    const geojson = {
        type: 'Feature',
        geometry: segments.length === 1
            ? { type: 'LineString', coordinates: segments[0].map(c => [c[1], c[0]]) }
            : { type: 'MultiLineString', coordinates: segments.map(segment => segment.map(c => [c[1], c[0]])) }
    };
    el.style.backgroundColor = '#0A0B09'; // только цвет: картинка-снимок под картой должна остаться

    let minLat = Infinity, maxLat = -Infinity, minLon = Infinity, maxLon = -Infinity;
    for (const c of segments.flat()) { minLat = Math.min(minLat, c[0]); maxLat = Math.max(maxLat, c[0]); minLon = Math.min(minLon, c[1]); maxLon = Math.max(maxLon, c[1]); }
    const cLon = (minLon + maxLon) / 2, cLat = (minLat + maxLat) / 2;

    let target;
    if (track.finalCamera) {
        target = { ...track.finalCamera };
    } else {
        // Камера облетает маршрут по кругу, поэтому центр – ровно в середине трека, а масштаб
        // подбираем по описанному кругу: при любом повороте весь маршрут остаётся в кадре.
        const latM = (maxLat - minLat) * 111320;
        const lonM = (maxLon - minLon) * 111320 * Math.cos(cLat * Math.PI / 180);
        const diameter = Math.max(Math.hypot(latM, lonM), 400);
        const side = Math.max(120, Math.min(el.clientWidth || 360, el.clientHeight || 360));
        const mpp = diameter / (side * 0.82);
        const z = Math.min(14.5, Math.log2(78271.5 * Math.cos(cLat * Math.PI / 180) / mpp));
        target = { center: [cLon, cLat], zoom: z, pitch: 45, bearing: 0 };
    }
    if (camera) {
        const latSpan = maxLat - minLat;
        target = {
            ...target,
            ...(camera.pitch != null ? { pitch: camera.pitch } : {}),
            ...(camera.bearing != null ? { bearing: camera.bearing } : {}),
            zoom: target.zoom + (camera.zoomDelta || 0),
            ...(camera.centerShift != null ? { center: [cLon, cLat - latSpan * camera.centerShift] } : {})
        };
    }
    const orbitRadiusDeg = Math.max(maxLat - minLat, maxLon - minLon, 0.004) * 0.6;

    const CRIMEA = [[32.4, 44.2], [36.7, 46.3]];

    const map = new maplibregl.Map({
        ...MAP_TWO_FINGERS,
        container: el,
        style: {
            version: 8,
            sources: {
                'satellite': {
                    type: 'raster',
                    tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
                    // в карточке календаря – тайлы на уровень детальнее: на ретине снимок не «мылится»
                    tileSize: 256, maxzoom: 18
                }
            },
            layers: [{
                id: 'satellite-layer', type: 'raster', source: 'satellite',
                paint: colorful
                    ? { 'raster-brightness-max': 0.92, 'raster-contrast': 0.12, 'raster-saturation': 0.15 }
                    : { 'raster-brightness-max': 0.7, 'raster-contrast': 0.15, 'raster-saturation': -1 }
            }]
        },
        // При перелистывании стрелками сразу встаём в финальный кадр – смотреть,
        // как камера облетает пустой ландшафт до появления трека, незачем.
        // Старт сверху: смотрим на маршрут почти вертикально и издалека, потом камера опускается.
        // Перелистывание стрелками – та же посадка, только с небольшой высоты. Снимок для сторис – сразу кадр.
        center: still ? target.center : (instant ? target.center : [cLon, cLat + 0.06]),
        zoom: still ? target.zoom : (instant ? Math.max(target.zoom - 1.6, 5) : 9.5),
        pitch: still ? (target.pitch ?? 45) : 0,
        bearing: still ? (target.bearing || 0) : (instant ? (target.bearing || 0) - 40 : 0),
        maxPitch: 85,
        maxBounds: CRIMEA,
        attributionControl: false,
        keyboard: false,
        doubleClickZoom: false,
        // в карточке календаря кадр сохраняем снимком – на iOS без этого он получался чёрным
        preserveDrawingBuffer: standalone,
        ...(pixelRatio ? { pixelRatio } : {})
    });
    if (!standalone) currentHikeMap = map;
    const reveal = hideUntilReady(map);

    // плоская вершина: тайлы высот сглаживаются вокруг неё (smooth-dem.js)
    const smoothTiles = track.flatPeak && ensureSmoothDem(maplibregl) ? smoothDemTiles(track.flatPeak) : null;
    map.on('load', () => {
        map.addSource('dem', {
            type: 'raster-dem',
            tiles: smoothTiles || ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
            tileSize: 256, encoding: 'terrarium', maxzoom: track.demMaxzoom || 15
        });
        map.setTerrain({ source: 'dem', exaggeration: track.exaggeration || 1.8 });
        map.setSky({ 'sky-color': '#0A0B09', 'horizon-color': '#1a1a1a', 'fog-color': '#0A0B09' });

        map.addSource('route', { type: 'geojson', data: geojson });
        map.addLayer({
            id: 'route-glow', type: 'line', source: 'route',
            // тонкий ореол: на маленькой карте толстое свечение превращало трек в размытую полосу
            paint: { 'line-color': '#D9FD19', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 3.5, 15, 6], 'line-opacity': 0.25, 'line-blur': 2 },
            layout: { 'line-cap': 'round', 'line-join': 'round' }
        });
        map.addLayer({
            id: 'route-line', type: 'line', source: 'route',
            paint: { 'line-color': '#D9FD19', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 1.8, 15, 3.2], 'line-opacity': 1 },
            layout: { 'line-cap': 'round', 'line-join': 'round' }
        });

        // заход на вершину и обратно – пунктиром тем же цветом
        if (spurs.length) {
            map.addSource('route-spur', { type: 'geojson', data: { type: 'Feature', geometry: { type: 'MultiLineString', coordinates: spurs.map(sp => sp.map(c => [c[1], c[0]])) } } });
            map.addLayer({
                id: 'route-spur', type: 'line', source: 'route-spur',
                paint: { 'line-color': '#D9FD19', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 1.8, 15, 3.2], 'line-opacity': 0.95, 'line-dasharray': [2, 1.4] },
                layout: { 'line-cap': 'butt', 'line-join': 'round' }
            });
        }

        // Точки начала и конца рисуем слоем карты, а не DOM-маркерами: на рельефе
        // маркеры пересчитывают высоту каждый кадр и дрожат, а слой едет вместе с треком.
        const endpoints = [];
        const addDot = (lat, lon, r) => endpoints.push({
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [lon, lat] },
            properties: { r }
        });
        if (track.loop) {
            addDot(line[0][0], line[0][1], 5);
            const lastPt = track.segments?.[track.finishSegment]?.at(-1) || line.at(-1);
            if (_hvKm(lastPt[0], lastPt[1], line[0][0], line[0][1]) > 0.05) {
                addDot(lastPt[0], lastPt[1], 5);
            }
        } else {
            const startCoord = line[line.length - 1];
            addDot(startCoord[0], startCoord[1], 5);
            addDot(destination[0], destination[1], 6);
        }
        map.addSource('endpoints', { type: 'geojson', data: { type: 'FeatureCollection', features: endpoints } });
        map.addLayer({
            id: 'endpoints-glow', type: 'circle', source: 'endpoints',
            paint: {
                'circle-radius': ['*', ['get', 'r'], 2.2],
                'circle-color': '#D9FD19',
                'circle-opacity': 0.35,
                'circle-blur': 1
            }
        });
        map.addLayer({
            id: 'endpoints-core', type: 'circle', source: 'endpoints',
            paint: { 'circle-radius': ['get', 'r'], 'circle-color': '#D9FD19' }
        });

        map.once('idle', () => {
            reveal();
            if (still) {
                map.jumpTo(target);
                map.fire('still-ready');
                return;
            }

            if (track.followTerrainOnArrival) {
                // MapLibre 4.7.1 может сохранить высоту начала полёта при смене центра.
                // queryTerrainElevation возвращает разницу с текущей высотой камеры.
                map.transformCameraUpdate = ({ center }) => {
                    const offset = map.queryTerrainElevation(center);
                    return Number.isFinite(offset) ? { elevation: map.transform.elevation + offset } : {};
                };
            }
            const startOrbit = () => {
                if (track.followTerrainOnArrival) map.transformCameraUpdate = null;
                startHikeMapOrbit(map, target, orbitRadiusDeg, standalone, track.orbitArc || 0);
            };
            if (instant) {
                // посадка сверху вниз с поворотом, затем оборот
                map.easeTo({ ...target, duration: 3200, essential: true,
                    easing: t => 1 - Math.pow(1 - t, 3) });
            } else {
                map.flyTo({ ...target, speed: 0.4, curve: 1.2, essential: true });
            }
            map.once('moveend', startOrbit);
        });
    });

    // в слайдере хайка – подсказка, что карту можно крутить; исчезает при первом касании
    if (!standalone) {
        const tip = document.createElement('div');
        tip.className = 'map-gesture-tip';
        setUiCopy(tip, ["copy_764534cddb76eb7e4ac4", 'ты можешь крутить, наклонять и увеличивать карту двумя пальцами: вверх, вниз или по кругу']);
        el.appendChild(tip);
        const hideTip = () => { tip.classList.add('is-hidden'); setTimeout(() => tip.remove(), 400); };
        ['touchstart', 'mousedown', 'wheel'].forEach(ev => el.addEventListener(ev, hideTip, { once: true, passive: true }));
        setTimeout(hideTip, 9000);
    }

    // подсказка жестами – когда карта уже проявилась, а не над пустым фоном
    map.once('idle', () => {
        const hint = document.createElement('div');
        hint.className = 'map-swipe-hint';
        hint.innerHTML = '<div class="mh-dot mh-l"></div><div class="mh-dot mh-r"></div><div class="mh-dot mh-cw"></div><div class="mh-dot mh-ccw"></div>';
        el.appendChild(hint);
        setTimeout(() => { hint.remove(); }, 4500);
    });
    return map;
}

let sheetCurrentIndex = 0;
// Слайдер помнит хайк по дате: список хайков приходит из базы в несколько приёмов,
// и номер в нём может сдвинуться – тогда по старому номеру открылся бы чужой хайк.
let sheetCurrentDate = null;
function setSheetIndex(index) {
    sheetCurrentIndex = index;
    sheetCurrentDate = state.hikesWithTitle[index]?.date || null;
}
function curSheetIndex() {
    if (sheetCurrentDate) {
        const i = state.hikesWithTitle.findIndex(h => h.date === sheetCurrentDate);
        if (i !== -1) sheetCurrentIndex = i;
    }
    return sheetCurrentIndex;
}
let sheetLastOpenedAt = 0;
let sheetScrollListener = null;
let currentUnsubscribe = null;

const avatarCache = new Map();
const CACHE_TTL = 60 * 60 * 1000;

async function getCachedAvatar(userId, photoUrl) {
    const now = Date.now();
    if (avatarCache.has(userId)) {
        const entry = avatarCache.get(userId);
        if (now - entry.timestamp < CACHE_TTL) return entry.url;
    }
    avatarCache.set(userId, { url: photoUrl, timestamp: now });
    return photoUrl;
}

// Сколько карт осталось в этом месяце — управляется из Firebase (popupConfig.cardsLeft).
// Фолбэк 9, если значение не задано.
export function getAvailableCardsCount() {
    const v = state.popupConfig?.cardsLeft;
    if (v === undefined || v === null || v === '') return 9;
    const n = parseInt(v, 10);
    return Number.isFinite(n) ? Math.max(0, n) : 9;
}

// Всего карт в месяц (popupConfig.cardsTotal, фолбэк 10)
export function getTotalCardsCount() {
    const n = parseInt(state.popupConfig?.cardsTotal, 10);
    return Number.isFinite(n) && n > 0 ? n : 10;
}

export function showBottomSheet(index) {
    if (!state.hikesWithTitle.length || !state.hikesWithTitle[index]) return;
    // анонс без записи (js/booking-opens.js): детали откроются вместе с записью
    if (!isInactiveHike(state.hikesWithTitle[index]) && bookingNotOpen(state.hikesWithTitle[index].date)) {
        const d = state.hikesWithTitle[index].date;
        feedToast(`маршрут и запись откроем ${opensPhrase(d)}${isWaitlisted(d) ? ' – ты в списке первых' : ''}`);
        return;
    }
    scheduleHikeClock();

    sheetLastOpenedAt = Date.now();
    const selectedHike = state.hikesWithTitle[index];
    // число участников – сразу из уже загруженного календаря, пока не ответила подписка (а не от прошлого хайка)
    window._participantCount = feedGoingList[selectedHike.date]?.length || 0;
    // для язычка бота: сколько смотрел хайк и записался ли (см. bot-nudge.js)
    sheetActHike = { date: selectedHike.date, at: Date.now(), registered: false };
    window.dispatchEvent(new CustomEvent('club:act', { detail: { type: 'hike_open', date: selectedHike.date } }));
    setLumenContext({
        screen: 'route',
        scenario: 'route',
        action: 'open_route',
        route: selectedHike ? {
            id: selectedHike.id || selectedHike.date || String(index),
            title: selectedHike.title || '',
            date: selectedHike.date || '',
            difficulty: selectedHike.difficulty || ''
        } : null
    });


    const existingOverlay = document.querySelector('.bottom-sheet-overlay');
    if (existingOverlay) existingOverlay.remove();
    const existingSheetButtons = document.querySelector('.floating-sheet-buttons');
    if (existingSheetButtons) existingSheetButtons.remove();
    const existingLetter = document.querySelector('.letter-icon');
    if (existingLetter) existingLetter.remove();

    document.body.style.overflow = 'hidden';

    const overlay = document.createElement('div');
    overlay.className = 'bottom-sheet-overlay';
    overlay.innerHTML = `<div class="bottom-sheet" id="hikeBottomSheet"><div class="bottom-sheet-handle"></div><div class="bottom-sheet-content-wrapper" id="bottomSheetContent"></div></div>`;
    document.body.appendChild(overlay);

    const sheet = document.getElementById('hikeBottomSheet');
    const contentWrapper = document.getElementById('bottomSheetContent');

    // 16.11: как окно карты – верх ниже кнопок Telegram «Закрыть» и «•••», снизу отступ 10 px (+ системная полоска)
    const safeTop = (tg?.safeAreaInset?.top || 0) + (tg?.contentSafeAreaInset?.top || 0);
    const safeBottom = tg?.safeAreaInset?.bottom || 0;
    const maxHeight = window.innerHeight - (safeTop ? safeTop + 14 : 40) - 10 - safeBottom;
    sheet.style.maxHeight = `${maxHeight}px`;
    sheet.style.height = `${maxHeight}px`;

    setSheetIndex(index);
    const isGuest = state.userCard.status !== 'active';
    if (currentUnsubscribe) {
        currentUnsubscribe();
        currentUnsubscribe = null;
    }

    if (Object.keys(state.profiles).length === 0) {
        loadAllProfiles().then(profiles => {
            state.profiles = profiles;
        }).catch(() => {});
    }

    function updateContent(instant = false) {
        const hike = state.hikesWithTitle[curSheetIndex()];
        if (!hike) return;
        // 16.11: анонс без записи – если долистали до него в шторке: название, дата и «запись откроется …», без деталей и записи
        if (!isInactiveHike(hike) && bookingNotOpen(hike.date)) {
            const d = new Date(hike.date + 'T12:00:00');
            const WDF = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];
            contentWrapper.classList.remove('city-sheet', 'bookclub-sheet');
            contentWrapper.innerHTML = `<div class="ann-sheet">
                <span data-app-copy="copy_7be49ec0932ca83d94b1" class="ann-tag">анонс</span>
                <div class="ann-date">${WDF[d.getDay()]}, ${d.getDate()} ${FEED_MONTHS_GEN[d.getMonth()]}${hike.start_time ? ' · ' + hike.start_time : ''}</div>
                <div class="ann-title">${String(hike.title).replace(/</g, "&lt;")}</div>
                <div class="ann-plate"><b data-app-copy="copy_b2e03fc144861b44183e">регистрация ещё не открыта</b><span>маршрут и запись откроем ${opensPhrase(hike.date)}. включи уведомление – напишем в бота в эту минуту</span></div>
            </div>`;
            updateFloatingSheetButtons();
            return;
        }
        trackFunnel('hike_view', hike.date);

        const isWoman = hike.woman === 'yes';
        const isCity = hike.city === true || hike.city === 'yes';
        const isBookClub = hike.book_club === true;
        let accentColor;
        if (isBookClub) {
            accentColor = '#FFF1B2';
        } else if (isCity) {
            accentColor = '#41B5ED';
        } else if (isWoman) {
            accentColor = '#FB5EB0';
        } else {
            accentColor = 'var(--yellow)';
        }

        contentWrapper.classList.remove('city-sheet', 'bookclub-sheet');
        if (isBookClub) {
            contentWrapper.classList.add('bookclub-sheet');
        } else if (isCity) {
            contentWrapper.classList.add('city-sheet');
        }

        const isInactive = isInactiveHike(hike);
        const isPlaceholder = !hike.title || hike.title.trim() === '';

        const monthNamesArr = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
        let formattedDate = '';
        if (hike.date) {
            const parts = hike.date.split('-');
            if (parts.length === 3) {
                const day = parseInt(parts[2], 10);
                const month = parseInt(parts[1], 10) - 1;
                formattedDate = `${day} ${monthNamesArr[month]}`;
            } else formattedDate = hike.date;
        }

        const hasPrev = curSheetIndex() > 0;
        const hasNext = curSheetIndex() < state.hikesWithTitle.length - 1;

        let tagsHtml = '';
        if (hike.tags && hike.tags.length > 0) {
            tagsHtml = '<div class="bottom-sheet-tags">';
            hike.tags.forEach(tag => {
                tagsHtml += `<span class="bottom-sheet-tag">${tag}</span>`;
            });
            tagsHtml += '</div>';
        }

        let sectionsHtml = '';
        if ((hike.features && hike.features.trim() !== '') || (hike.feature_tags && hike.feature_tags.length)) {
            let processedText = parseLinks(hike.features || '', isGuest);
            processedText = processedText.replace(/\n/g, '<br>');
            let featureTagsHtml = '';
            if (hike.feature_tags && hike.feature_tags.length > 0) {
                featureTagsHtml = '<div class="feature-tags-container">';
                const tagTextColor = accentColor === '#41B5ED' ? '#ffffff' : '#000000';
                hike.feature_tags.forEach(tag => {
                    featureTagsHtml += `<span class="feature-tag" style="background: ${accentColor} !important; color: ${tagTextColor} !important;">${tag}</span>`;
                });
                featureTagsHtml += '</div>';
            }
            sectionsHtml += `
                <div class="bottom-sheet-section">
                    <div class="bottom-sheet-section-title" style="color: ${accentColor};">особенности</div>
                    ${featureTagsHtml}
                    <div class="bottom-sheet-section-content${isWoman ? ' woman-content' : ''}">${processedText}</div>
                </div>
            `;
        }
        if (hike.access && hike.access.trim() !== '') {
            let processedText = parseLinks(hike.access, isGuest);
            processedText = processedText.replace(/\n/g, '<br>');
            // городское событие: «как добраться» видят только владельцы карты, остальным – пиксельная мозаика
            // (сам текст гостю не отдаём – только заглушку похожей длины)
            if (isGuest && isCity) processedText = pixelMask(hike.access.length);
            sectionsHtml += `
                <div class="bottom-sheet-section">
                    <div class="bottom-sheet-section-title" style="color: ${accentColor};">как добраться</div>
                    <div class="bottom-sheet-section-content${isWoman ? ' woman-content' : ''}">${processedText}</div>
                </div>
            `;
        }
        if (hike.details && hike.details.trim() !== '') {
            let processedText = parseLinks(hike.details, isGuest);
            processedText = processedText.replace(/\n/g, '<br>');
            sectionsHtml += `
                <div class="bottom-sheet-section">
                    <div class="bottom-sheet-section-title" style="color: ${accentColor};">${isBookClub ? 'что читаем' : 'детали'}</div>
                    <div class="bottom-sheet-section-content${isWoman ? ' woman-content' : ''}">${processedText}</div>
                </div>
            `;
        }

        let shareButtonHtml = '';
        if (!isPlaceholder && !isInactive) {
            let buttonColor, buttonTextColor, buttonText;
            if (isBookClub) {
                buttonColor = '#FFF1B2';
                buttonTextColor = '#000000';
                buttonText = 'поделиться событием';
            } else if (isCity) {
                buttonColor = '#41B5ED';
                buttonTextColor = '#ffffff';
                buttonText = 'поделиться событием';
            } else {
                buttonColor = 'var(--yellow)';
                buttonTextColor = '#000000';
                buttonText = 'поделиться хайком';
            }
            // владельцу карты на хайке – скромная ссылка (главное у него – блок «твой +1»);
            // гостю и на городских событиях / книжном клубе (там +1 нет) – полноценная кнопка
            shareButtonHtml = (isGuest || isCity || isBookClub) ? `
                <div style="margin-top: 20px; margin-bottom: 16px;">
                    <button class="btn btn-share" id="shareEventBtn" style="background-color: ${buttonColor} !important; color: ${buttonTextColor} !important; font-weight: 800; border-radius: 40px; padding: 12px 24px; width: auto; display: block; margin: 0 auto; border: none;">🔗 ${isGuest && !isCity && !isBookClub ? 'поделиться ссылкой' : buttonText}</button>
                </div>
            ` : `
                <div style="margin-top: 16px; margin-bottom: 16px; text-align: center;">
                    <button type="button" id="shareEventBtn" class="share-text-link" style="color: ${isCity ? '#41B5ED' : buttonColor};">🔗 ${buttonText}</button>
                </div>
            `;
        }

        const hikeDateObj = new Date(hike.date);
        const todayDate = new Date();
        todayDate.setHours(0, 0, 0, 0);
        const isPast = hikeDateObj < todayDate;

        let imageHtml = '';
        const hikeTrack = getHikeTrack(hike);
        if ((hikeTrack || hike.image) && !isPlaceholder) {
            const participantText = isPast
                ? (isBookClub ? 'читали' : (isCity ? 'были' : 'ходили'))
                : (isBookClub ? 'читают' : (isCity ? 'будут' : 'идут'));
            const mediaHtml = hikeTrack
                ? `<div class="hike-map-box" id="hikeMapBox"></div>`
                : `<img src="${hike.image}" class="bottom-sheet-image" loading="lazy" onerror="this.style.display='none'" id="hikeMainImage">`;
            imageHtml = `
                <div class="image-container${hikeTrack ? ' has-map' : ''}">
                    ${mediaHtml}
                    <div class="participant-counter" id="participantCounter" data-hike-date="${hike.date}" style="color: ${accentColor};">
                        <span class="participant-text" style="color: ${accentColor};">${participantText}</span>
                        <span class="participant-count" id="participantCountValue" style="color: ${accentColor}; display: none;">0</span>
                        <div class="participant-avatars" id="participantAvatars"></div>
                    </div>
                </div>
            `;
        }

        let extraInfoHtml = '';
        if (!isPast && !isInactive && !isPlaceholder) {
            extraInfoHtml = '<div class="hike-extra-info">';
            if (hike.start_time) {
                if (isCity || isBookClub) {
                    if (!isGuest) {
                        extraInfoHtml += `
                            <div class="info-row ${isWoman ? 'woman-row' : ''}" style="color: ${accentColor};">
                                <span class="info-icon" style="color: ${accentColor};">
                                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
                                </span>
                                <span><strong data-app-copy="copy_90133052df0590869a1b">начало:</strong> ${hike.start_time}</span>
                            </div>
                        `;
                    } else {
                        extraInfoHtml += `
                            <div class="info-row ${isWoman ? 'woman-row' : ''}" style="color: ${accentColor};">
                                <span class="info-icon" style="color: ${accentColor};">
                                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
                                </span>
                                <span><strong data-app-copy="copy_90133052df0590869a1b">начало:</strong> ${hike.start_time}</span>
                            </div>
                        `;
                    }
                } else {
                    extraInfoHtml += `
                        <div class="info-row ${isWoman ? 'woman-row' : ''}" style="color: ${accentColor};">
                            <span class="info-icon" style="color: ${accentColor};">
                                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
                            </span>
                            <span><strong data-app-copy="copy_90133052df0590869a1b">начало:</strong> ${hike.start_time}</span>
                        </div>
                    `;
                }
            }
            if (hike.location_link) {
                const locationLabel = (isCity || isBookClub) ? 'локация' : 'точка сбора';
                let locationHtml = '';
                if (isGuest && isCity) {
                    locationHtml = pixelMask(18, true);
                } else if (hike.location_link.includes('[') && hike.location_link.includes('](')) {
                    locationHtml = parseLinks(hike.location_link, isGuest);
                } else {
                    locationHtml = `<a href="#" data-url="${hike.location_link}" data-guest="${isGuest}" class="dynamic-link">открыть на карте</a>`;
                }
                extraInfoHtml += `
                    <div class="info-row ${isWoman ? 'woman-row' : ''}" style="color: ${accentColor};">
                        <span class="info-icon" style="color: ${accentColor};">
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>
                        </span>
                        <span><strong>${locationLabel}:</strong> ${locationHtml}</span>
                    </div>
                `;
            }
            if (hike.leaders && hike.leaders.length) {
                const leaderLinks = hike.leaders.map(leaderUsername => {
                    const username = String(leaderUsername || '').replace(/^@/, '');
                    const leaderData = state.leaders[username] || state.leaders[`@${username}`];
                    const organizerProfile = Object.values(state.profiles || {}).find(profile =>
                        String(profile?.username || '').replace(/^@/, '').toLowerCase() === username.toLowerCase()
                    );
                    const displayName = organizerProfile?.name?.split(' ')[0] || leaderData?.name?.split(' ')[0] || `@${username}`;
                    return isCity
                        ? `<a href="#" class="organizer-profile-link" data-organizer-username="${username}" data-organizer-name="${displayName}"><img class="organizer-telegram-avatar" src="https://t.me/i/userpic/320/${username}.jpg" alt="" onerror="this.remove()"><span>${displayName}</span></a>`
                        : `<a href="#" class="leader-name">${displayName}</a>`;
                });
                let leaderText = '';
                const leaderLabel = isCity
                    ? (hike.leaders.length === 1 ? 'организатор' : 'организаторы')
                    : (hike.leaders.length === 1 ? 'ведёт' : 'ведут');
                if (leaderLinks.length === 1) leaderText = leaderLinks[0];
                else if (leaderLinks.length === 2) leaderText = `${leaderLinks[0]} <span data-app-copy="copy_eead37caf818d0fae6de" style="color: white;">и</span> ${leaderLinks[1]}`;
                else {
                    const last = leaderLinks.pop();
                    leaderText = `${leaderLinks.join(', ')} <span data-app-copy="copy_eead37caf818d0fae6de" style="color: white;">и</span> ${last}`;
                }
                extraInfoHtml += `
                    <div class="info-row ${isWoman ? 'woman-row' : ''}" style="color: ${accentColor};">
                        <span class="info-icon" style="color: ${accentColor};">
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="8" r="4"/><path d="M5 20v-2a7 7 0 0 1 14 0v2"/></svg>
                        </span>
                        <span><strong>${leaderLabel}:</strong> ${leaderText}</span>
                    </div>
                `;
            }
            extraInfoHtml += '</div>';
        }

        const prevArrow = hasPrev
            ? `<div class="bottom-sheet-nav-arrow" id="prevHike"><svg width="24" height="24" viewBox="0 0 24 24" fill="none"><path d="M15 7 L9 12 L15 17" stroke="currentColor" stroke-width="2.2"/></svg></div>`
            : '<div class="bottom-sheet-nav-arrow hidden" id="prevHike"></div>';
        const nextArrow = hasNext
            ? `<div class="bottom-sheet-nav-arrow" id="nextHike"><svg width="24" height="24" viewBox="0 0 24 24" fill="none"><path d="M9 7 L15 12 L9 17" stroke="currentColor" stroke-width="2.2"/></svg></div>`
            : '<div class="bottom-sheet-nav-arrow hidden" id="nextHike"></div>';

        // блок «твой +1» для владельца карты, записанного на хайк (заполняет fillPlus1Slot)
        let inviteButtonHtml = `<div class="plus1-slot" id="plus1Slot"></div>`;

        // шторка «вариант А» (07.11, пока только @maxmolotov): фото-обложка с датой и названием, факты плитками, кто идёт
        const sheetA = false; // вариант А выключен 07.11 – у всех прежняя шторка, лаймовый слайдер записи – для всех хайков (style.css)
        document.getElementById('hikeBottomSheet')?.classList.toggle('sheet-a', sheetA);
        const trackKm = (() => {
            const c = hikeTrack?.coords; if (!Array.isArray(c) || c.length < 2) return 0;
            const ll = p => (p[0] > p[1] ? [p[0], p[1]] : [p[1], p[0]]); let m = 0;
            for (let k = 1; k < c.length; k++) { const [a1, o1] = ll(c[k - 1]), [a2, o2] = ll(c[k]); const R = 6371, dA = (a2 - a1) * Math.PI / 180, dO = (o2 - o1) * Math.PI / 180;
                const q = Math.sin(dA / 2) ** 2 + Math.cos(a1 * Math.PI / 180) * Math.cos(a2 * Math.PI / 180) * Math.sin(dO / 2) ** 2; m += 2 * R * Math.asin(Math.sqrt(q)); }
            return Math.round(m * 10) / 10;
        })();
        const sheetAHero = sheetA ? `
            <div class="sha-hero" id="shaHero"><span class="sha-pill"><i></i>${formattedDate}${hike.start_time ? ` · ${hike.start_time}` : ''}</span>
                <div class="sha-ttl"><b>${hike.title}</b></div></div>
            <div class="sha-facts">${trackKm ? `<span><b>${String(trackKm).replace('.', ',')} км</b>маршрут</span>` : ''}${hike.start_time ? `<span><b>${hike.start_time}</b>сбор</span>` : ''}${!isCity && !isBookClub ? `<span><b>${capacityFor(hike)}</b>мест</span>` : ''}</div>
            <div class="sha-going" id="shaGoing"></div>` : '';

        contentWrapper.innerHTML = `
            ${sheetAHero}
            <div class="bottom-sheet-header-block">
                <div class="bottom-sheet-header">
                    <div class="bottom-sheet-header-left">
                        <div class="bottom-sheet-header-date" style="color: ${accentColor};">${formattedDate}</div>
                        <div class="bottom-sheet-header-title">${isPlaceholder ? 'Готовим хайк' : hike.title}</div>
                    </div>
                    <div class="bottom-sheet-nav">${prevArrow}${nextArrow}</div>
                </div>
                ${tagsHtml}
            </div>
            ${state.pendingInvite?.date === hike.date && !state.hikeBookingStatus[state.hikesWithTitle.findIndex(h => h.date === hike.date)] ? `<div class="inv-sheet-banner" id="inviteSheetBanner">🎟️ ${String(state.pendingInvite.name || 'член клуба').replace(/</g, '&lt;')} берёт тебя своим +1 – для тебя <b data-app-copy="copy_cabe9668a66a2b40b78d">без билета</b>. сдвинь «иду» внизу, чтобы записаться</div>` : ''}
            ${imageHtml}
            ${isRedesign() && !isPlaceholder && !isInactive ? '<div class="rd-sheet-going" id="rdSheetGoing"></div>' : ''}
            ${extraInfoHtml}
            ${sectionsHtml}
            ${inviteButtonHtml}
            ${shareButtonHtml}
            ${!isPlaceholder && !isInactive && new Date(hike.date) >= new Date().setHours(0, 0, 0, 0) ? `<button class="hike-ask-row" id="hikeAskBtn">есть вопрос про ${isCity || isBookClub ? 'это событие' : 'этот хайк'}? <b data-app-copy="copy_f5519113efaa604fe21d">спросить ›</b></button>` : ''}
        `;

        if (sheetA) {
            import('./rd-home.js').then(m => { const el = contentWrapper.querySelector('#shaHero'); if (el) el.style.backgroundImage = `url('assets/teaser/${m.heroPhotoFor(hike.title)}.webp')`; }).catch(() => {});
            const gEl = contentWrapper.querySelector('#shaGoing');
            if (gEl) fetchGoingFromServer([hike.date]).then(([list]) => {
                const ppl = (Array.isArray(list) ? list : []).filter(p => p && p.userId); const n = ppl.length, cap = capacityFor(hike);
                const G = ['#e06666', '#3d85c6', '#38761d', '#741b47', '#bf9000'];
                const fn = x => String(x || '').trim().split(/\s+/)[0] || '';
                gEl.innerHTML = n ? `<span class="sha-avs">${ppl.slice(0, 4).map((p, k) => `<i style="background:${G[k % 5]}">${p.photoUrl ? `<img src="${String(p.photoUrl).replace(/"/g, '')}" alt="" onerror="this.remove()">` : (fn(p.name)[0] || '?').toUpperCase()}</i>`).join('')}</span>
                    <span class="sha-gt"><b>${ppl.slice(0, 2).map(p => fn(p.name)).join(', ')}${n > 2 ? ` +${n - 2}` : ''}</b><small>${isPast ? 'были на хайке' : Math.max(0, cap - n) ? `осталось ${Math.max(0, cap - n)} мест` : 'мест нет'}</small></span>${!isCity && !isBookClub ? `<span class="sha-n">${n}/${cap}</span>` : ''}`
                    : `<span class="sha-gt"><b data-app-copy="copy_72d79e96e893be8b8aaf">запись открыта</b><small data-app-copy="copy_109fb742babb4efd1321">будь первым</small></span>`;
            }).catch(() => {});
        }

        // новый дизайн: цвет шторки по типу события и сетка «кто идёт» с именами
        if (isRedesign()) {
            document.getElementById('hikeBottomSheet')?.setAttribute('data-rd-kind', isPostponed(hike) ? 'rain' : isCity ? 'city' : isWoman ? 'woman' : 'hike');
            const rdBox = contentWrapper.querySelector('#rdSheetGoing');
            if (rdBox) fetchGoingFromServer([hike.date]).then(([list]) => rdFillSheetGoing(rdBox, hike, list, isPast)).catch(() => {});
        }

        contentWrapper.querySelector('#hikeAskBtn')?.addEventListener('click', () => {
            haptic();
            log(`вопрос про хайк: ${hike.title}`, state.userCard.status !== 'active', state.user);
            const [, mo, d] = String(hike.date).split('-');
            openOnboardingChat(null, null, false, { supportTopic: {
                intro: `напиши вопрос про «${hike.title}» – передам организаторам. как только ответят, покажу здесь 🤍`,
                prefix: `[хайк ${d}.${mo} «${hike.title}»] `,
            } });
        });

        if (hikeTrack) {
            const mapBox = contentWrapper.querySelector('#hikeMapBox');
            if (mapBox) ensureMapLibre().then(() => initHikeMap(mapBox, hikeTrack, instant)).catch(() => {});
        }

        const shareBtn = contentWrapper.querySelector('#shareEventBtn');
        if (shareBtn) {
            shareBtn.addEventListener('click', (e) => {
                e.preventDefault();
                haptic();
                const shareUrl = `https://t.me/share/url?url=${encodeURIComponent(`https://t.me/yaltahiking_bot?startapp=hike_${hike.date}`)}`;
                if (tg && tg.openTelegramLink) {
                    tg.openTelegramLink(shareUrl);
                } else {
                    window.open(shareUrl, '_blank');
                }
                log('поделиться хайком', isGuest, state.user, { hike_date: hike.date });
            });
        }

        contentWrapper.querySelectorAll('.organizer-profile-link').forEach(link => {
            link.addEventListener('click', async (e) => {
                e.preventDefault();
                e.stopPropagation();
                haptic();

                const username = link.dataset.organizerUsername;
                const fallbackName = link.dataset.organizerName || username;
                if (!username) return;

                if (Object.keys(state.profiles || {}).length === 0) {
                    state.profiles = await loadAllProfiles();
                }

                const profile = Object.values(state.profiles || {}).find(item =>
                    String(item?.username || '').replace(/^@/, '').toLowerCase() === username.toLowerCase()
                );

                state.pendingProfileClick = {
                    userId: profile?.userId || profile?.id || '',
                    name: profile?.name || fallbackName,
                    photoUrl: profile?.avatarUrl || profile?.photoUrl || null
                };
                log('профиль организатора события', isGuest, state.user, { hike_date: hike.date, username });
                closeBottomSheet();
                renderProfiles();

                if (profile?.userId) {
                    setTimeout(() => {
                        const profileCard = document.querySelector(`.profile-card[data-user-id="${profile.userId}"]`);
                        if (profileCard) {
                            profileCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
                            profileCard.classList.add('highlight-pulse');
                            setTimeout(() => profileCard.classList.remove('highlight-pulse'), 2000);
                        }
                    }, 500);
                }
            });
        });

        if (!isInactive && !isPlaceholder) {
            const updateAvatars = async (participants, totalCount) => {
                const count = totalCount !== undefined ? totalCount : participants.length;
                const countEl = contentWrapper.querySelector('#participantCountValue');
                const avatarsEl = contentWrapper.querySelector('#participantAvatars');
                if (countEl) {
                    // 16.11: никто ещё не записан – вместо «идут 0» зовём первым (у прошедших – как было)
                    const txt = contentWrapper.querySelector('#participantCounter .participant-text');
                    if (txt && !txt.dataset.base) txt.dataset.base = txt.textContent;
                    if (count === 0 && !isPast) {
                        countEl.style.display = 'none';
                        if (txt) setUiCopy(txt, isCity || isBookClub ? ["copy_7259bcdc37ea08501af6", 'стань первым'] : ["copy_b5cd82f4ab4040a84256", 'будь первым на тропе']);
                    } else if (count === 0) {
                        countEl.style.display = 'inline';
                        countEl.textContent = count;
                    } else {
                        countEl.style.display = 'none';
                        if (txt && txt.dataset.base) txt.textContent = txt.dataset.base;
                    }
                }
                if (avatarsEl) {
                    avatarsEl.innerHTML = '';
                    for (const p of participants.slice(0, 3)) {
                        const cachedUrl = await getCachedAvatar(p.userId, p.photoUrl);
                        const hasProfile = !!state.profiles[p.userId];
                        const img = document.createElement('img');
                        img.src = cachedUrl || '';
                        img.className = 'participant-avatar' + (hasProfile ? ' has-profile' : '');
                        img.alt = p.name || '';
                        img.title = p.name || '';
                        img.dataset.userId = p.userId;
                        img.style.cssText = `
                            width: 28px !important;
                            height: 28px !important;
                            border-radius: 50% !important;
                            object-fit: cover !important;
                            box-shadow: 0 0 0 2px rgba(255,255,255,0.3) !important;
                        `;
                        img.onerror = function () {
                            const placeholder = document.createElement('div');
                            placeholder.className = 'participant-avatar placeholder' + (hasProfile ? ' has-profile' : '');
                            placeholder.style.cssText = `
                                width: 28px !important;
                                height: 28px !important;
                                border-radius: 50% !important;
                                background-color: #40a7e3 !important;
                                display: flex !important;
                                align-items: center !important;
                                justify-content: center !important;
                                font-weight: bold !important;
                                font-size: 14px !important;
                                color: white !important;
                                text-transform: uppercase !important;
                                box-shadow: 0 0 0 2px rgba(255,255,255,0.3) !important;
                            `;
                            const initial = p.name ? p.name.charAt(0).toUpperCase() : '?';
                            placeholder.textContent = initial;
                            placeholder.dataset.userId = p.userId;
                            this.parentNode?.replaceChild(placeholder, this);
                        };
                        avatarsEl.appendChild(img);
                    }
                }
                const imageContainer = contentWrapper.querySelector('.image-container');
                const isSoldOut = count >= capacityFor(hike) && !isPast && state.pendingInvite?.date !== hike.date;
                applyImageBlurAndOverlay(imageContainer, isSoldOut, hike.image, 'https://i.postimg.cc/zGR0SStj/ilrmdosl-2.png');
                window._participantCount = count;
                updateFloatingSheetButtons();
            };

            // сначала – что уже знаем (сервер /api/going или лента), живая подписка Firebase потом уточнит
            let liveArrived = false;
            const early = list => { if (!liveArrived && Array.isArray(list) && state.hikesWithTitle[curSheetIndex()]?.date === hike.date) updateAvatars(list); };
            if (feedGoingList[hike.date]) early(feedGoingList[hike.date]);
            else feedLoadGoing(hike.date).then(early).catch(() => {});
            if (isPast) {
                loadAllParticipants(hike.date).then(list => { liveArrived = true; updateAvatars(list); });
            } else {
                if (currentUnsubscribe) currentUnsubscribe();
                currentUnsubscribe = subscribeToParticipantCount(hike.date, (count, participants, allParticipants) => {
                    liveArrived = true;
                    feedSetGoing(hike.date, allParticipants, true);
                    updateAvatars(participants, count);
                });
            }
        }

        if (isPast && !isInactive && !isPlaceholder) {
            import('./post-hike-story-banner.js').then(({ completedPhotoHike, openPhotoStoryFor }) => {
                if (!contentWrapper.isConnected || !completedPhotoHike(hike) || !hikeMapTrackGeometry(hike).segments.length) return;
                if (contentWrapper.querySelector('[data-past-photo-story]')) return;
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'story-save';
                button.dataset.pastPhotoStory = '';
                setUiCopy(button, ["copy_9c32cb6c608a05e4cc27", 'сделать сторис']);
                button.addEventListener('click', () => openPhotoStoryFor(hike));
                contentWrapper.append(button);
            });
        }
        updateFloatingSheetButtons();

        const imageContainer = contentWrapper.querySelector('.image-container');
        const isSoldOut = (window._participantCount || 0) >= capacityFor(hike) && !isPast && state.pendingInvite?.date !== hike.date;
        applyImageBlurAndOverlay(imageContainer, isSoldOut, hike.image, 'https://i.postimg.cc/zGR0SStj/ilrmdosl-2.png');

        const participantCounterEl = document.getElementById('participantCounter');
        if (participantCounterEl) {
            participantCounterEl.removeEventListener('click', participantCounterHandler);
            participantCounterEl.addEventListener('click', participantCounterHandler);
        }

        document.getElementById('prevHike')?.addEventListener('click', e => {
            e.stopPropagation();
            if (curSheetIndex() > 0) {
                closeParticipantDropdown();
                closeLeaderDropdown();
                setSheetIndex(curSheetIndex() - 1);
                updateContent(true);
                contentWrapper.scrollTop = 0;
                haptic();
                log('предыдущий хайк', false, state.user);
            }
        });
        document.getElementById('nextHike')?.addEventListener('click', e => {
            e.stopPropagation();
            if (curSheetIndex() < state.hikesWithTitle.length - 1) {
                closeParticipantDropdown();
                closeLeaderDropdown();
                setSheetIndex(curSheetIndex() + 1);
                updateContent(true);
                contentWrapper.scrollTop = 0;
                haptic();
                log('следующий хайк', false, state.user);
            }
        });
    }

    updateContent();

    function participantCounterHandler(e) {
        e.stopPropagation();
        const hike = state.hikesWithTitle[curSheetIndex()];
        if (!hike) return;
        toggleParticipantDropdown(e.currentTarget, hike.date);
    }

    function removeFloatingSheetButtons() {
        const btn = document.querySelector('.floating-sheet-buttons');
        if (btn) btn.remove();
    }

    function createFloatingButtons() {
        removeFloatingSheetButtons();
        const container = document.createElement('div');
        container.className = 'floating-sheet-buttons';
        container.id = 'floatingSheetButtons';
        document.body.appendChild(container);
        updateFloatingSheetButtons();
    }
    createFloatingButtons();

    function checkScroll() {
        const container = document.querySelector('.floating-sheet-buttons');
        if (!container) return;
        const scrollTop = contentWrapper.scrollTop;
        const scrollHeight = contentWrapper.scrollHeight;
        const clientHeight = contentWrapper.clientHeight;
        const maxScroll = scrollHeight - clientHeight;
        if (maxScroll <= 0) return;
        const scrollPercentage = (scrollTop / maxScroll) * 100;
        if (scrollPercentage > 95) container.classList.add('hidden');
        else container.classList.remove('hidden');
    }

    if (sheetScrollListener) contentWrapper.removeEventListener('scroll', sheetScrollListener);
    sheetScrollListener = checkScroll;
    contentWrapper.addEventListener('scroll', sheetScrollListener);

    setTimeout(() => {
        overlay.classList.add('visible');
        sheet.classList.add('visible');
    }, 20);

    overlay.addEventListener('click', e => {
        if (e.target === overlay) closeBottomSheet();
    });

    // свайп вниз – общий для всех шторок, см. sheet-drag.js

    log('детали хайка', state.userCard?.status !== 'active', state.user, { hike_date: selectedHike.date });
}

// Записи догрузились, а шторка уже открыта (например, из ссылки на хайк): обновляем только кнопки
// записи на месте. Раньше шторка открывалась заново – и на глазах исчезала и выезжала снова.
export function refreshBottomSheetIfOpen() {
    if (document.getElementById('hikeBottomSheet')) updateFloatingSheetButtons();
}

let sheetActHike = null;

export function closeBottomSheet() {
    if (sheetActHike) {
        const h = sheetActHike;
        sheetActHike = null;
        const registered = h.registered || state._userRegs?.[h.date] === true || !!state.hikeBookingStatus?.[state.hikesWithTitle.findIndex(x => x.date === h.date)];
        window.dispatchEvent(new CustomEvent('club:act', { detail: { type: 'hike_close', date: h.date, ms: Date.now() - h.at, registered } }));
        // посмотрел хайк и не записался – самое понятное место предложить анонсы маршрутов
        if (!registered && Date.now() - h.at > 8000) maybeAskNotifications('hike', 800);
    }
    closeParticipantDropdown();
    closeLeaderDropdown();
    if (currentUnsubscribe) {
        currentUnsubscribe();
        currentUnsubscribe = null;
    }
    const overlay = document.querySelector('.bottom-sheet-overlay');
    if (overlay) {
        overlay.classList.remove('visible');
        const sheet = document.getElementById('hikeBottomSheet');
        if (sheet) sheet.classList.remove('visible');
        document.body.style.overflow = '';
        const sheetButtons = document.querySelector('.floating-sheet-buttons');
        if (sheetButtons) sheetButtons.remove();
        if (sheetScrollListener) {
            const contentWrapper = document.getElementById('bottomSheetContent');
            if (contentWrapper) contentWrapper.removeEventListener('scroll', sheetScrollListener);
            sheetScrollListener = null;
        }
        setTimeout(() => overlay.remove(), 300);
    }
}

const isTouchDevice = () => 'ontouchstart' in window || navigator.maxTouchPoints > 0;

function renderSwipeControl({ isBooked, isGuest, hike, accentColor }) {
    if (!isTouchDevice()) return null;

    const isBookClub = hike.book_club === true;
    const isCity = hike.city === true || hike.city === 'yes';
    const bookedText = isBookClub ? 'читаю' : (hike.woman === 'yes' ? 'ты записана' : 'ты записан');
    const unbookedText = isBookClub ? 'читаю' : (isCity ? 'буду' : 'иду');
    const thumbText = isBooked ? bookedText : unbookedText;

    const hintTextBooked = 'сдвинь для отмены ‹';
    const hintTextUnbooked = '› сдвинь, чтобы записаться';
    // вторая строка в дорожке (10.11): гостю – цена билета до свайпа, у владельца карты строки нет
    const trailHike = !isBookClub && !isCity && accentColor === 'var(--yellow)';
    const ticketRub = `${Number(state.popupConfig?.ticketPrice || 1200).toLocaleString('ru-RU').replace(/\s/g, '\u00a0')}\u00a0₽`;
    const subUnbooked = !trailHike ? '' : isGuest ? `билет · <b>${ticketRub}</b>` : ''; // у владельца карты второй строки нет – только «сдвинь, чтобы записаться»

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    ctx.font = '700 italic 14px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    const thumbTextWidth = ctx.measureText(thumbText).width;
    const minThumbWidth = 80;
    const THUMB_PADDING = 18;
    let currentThumbWidth = isBooked ? Math.max(minThumbWidth, thumbTextWidth + THUMB_PADDING * 2) : minThumbWidth;

    const trackWidth = Math.min(400, Math.max(280, 
        (isBooked ? ctx.measureText(hintTextBooked).width : ctx.measureText(hintTextUnbooked).width) + currentThumbWidth + 64));

    // хайк (лаймовый акцент) – жёлтая заливка дорожки слайдера
    const lime = accentColor === 'var(--yellow)';
    const track = document.createElement('div');
    track.className = 'swipe-track' + (lime ? ' is-lime' : '');
    track.style.cssText = `
        width: ${trackWidth}px;
        margin: 0 auto;
        padding: 0 12px;
        box-sizing: border-box;
        height: 56px;
        border-radius: 40px;
        background: ${lime ? 'rgba(217,253,25,0.13)' : 'rgba(73, 138, 176, 0.15)'};
        backdrop-filter: blur(12px);
        -webkit-backdrop-filter: blur(12px);
        border: 1px solid ${lime ? 'rgba(217,253,25,0.4)' : 'rgba(255,255,255,0.2)'};
        position: relative;
        overflow: hidden;
        user-select: none;
        touch-action: none;
        -webkit-user-select: none;
        pointer-events: auto;
        z-index: 20;
    `;

    const hint = document.createElement('div');
    hint.className = 'swipe-hint';
    hint.style.cssText = `
        position: absolute;
        top: 0; bottom: 0;
        display: flex; align-items: center;
        font-size: 14px; font-weight: 500;
        color: rgba(255,255,255,0.7);
        pointer-events: none;
        white-space: nowrap;
        overflow: hidden;
        z-index: 1;
    `;

    const thumb = document.createElement('div');
    thumb.className = 'swipe-thumb';
    thumb.style.cssText = `
        position: absolute;
        top: 50%; transform: translateY(-50%);
        height: 40px;
        border-radius: 40px;
        background: ${accentColor};
        border: 1px solid rgba(0,0,0,0.07);
        box-shadow:
            inset 0 1px 0 rgba(255,255,255,0.55),
            inset 0 -2px 0 rgba(0,0,0,0.10),
            0 3px 10px rgba(0,0,0,0.22),
            0 1px 2px rgba(0,0,0,0.12);
        display: flex; align-items: center; justify-content: center;
        font-size: 14px; font-weight: 900;
        color: #000;
        transition: left 0.2s ease-out, width 0.25s ease;
        z-index: 2;
        cursor: pointer;
        white-space: nowrap;
        overflow: hidden;
        width: ${currentThumbWidth}px;
        box-sizing: border-box;
    `;
    thumb.textContent = thumbText;
    thumb.style.fontWeight = '900';
    if (isBooked) {
        thumb.style.fontStyle = 'italic';
    } else {
        thumb.style.fontStyle = 'normal';
    }

    track.appendChild(hint);
    track.appendChild(thumb);

    let startX = 0, thumbLeft = 0, maxLeft = 0, isDown = false, completed = false, gestureHaptic = false;
    const THUMB_MARGIN = 8;
    const EDGE_PADDING = 30;
    const GAP_BETWEEN = 0;
    let paymentPhase = !isBooked ? ticketPaymentPhase(hike.date) : '';
    track.dataset.hikeDate = hike.date;

    function placeHint(thumbLeftPos) {
        const trackW = track.clientWidth;
        const thumbW = thumb.offsetWidth;

        if (paymentPhase) {
            hint.style.left = '20px';
            hint.style.right = 'auto';
            hint.style.width = Math.max(0, thumbLeftPos - 28) + 'px';
            hint.style.justifyContent = 'flex-start';
            setUiCopy(hint, paymentPhase === 'creating' ? ["copy_28afaba873407aa3b10c", 'готовим оплату'] : ["copy_4752eb37055c886b031c", 'ожидаем оплату']);
        } else if (!isBooked) {
            const availableLeft = thumbLeftPos + thumbW + GAP_BETWEEN;
            const compact = track.parentElement?.classList.contains('is-hike-registration');
            const availableRight = trackW - (compact ? 12 : EDGE_PADDING);
            const label = compact && trackW < 305 ? '› сдвинь для записи' : hintTextUnbooked;
            const hintWidth = Math.max(0, availableRight - availableLeft);
            hint.style.left = availableLeft + 'px';
            hint.style.right = 'auto';
            hint.style.width = hintWidth + 'px';
            hint.style.justifyContent = subUnbooked || compact ? 'center' : 'flex-end';
            if (subUnbooked) hint.innerHTML = `<span class="sw-two"><span>${label}</span><small class="${isGuest ? 'is-price' : 'is-card'}">${subUnbooked}</small></span>`;
            else hint.textContent = label;
        } else {
            const availableRight = thumbLeftPos - GAP_BETWEEN;
            const availableLeft = EDGE_PADDING;
            const hintWidth = Math.max(0, availableRight - availableLeft);
            hint.style.left = availableLeft + 'px';
            hint.style.right = 'auto';
            hint.style.width = hintWidth + 'px';
            hint.style.justifyContent = 'flex-start';
            hint.textContent = hintTextBooked;
        }
    }

    function initPosition() {
        maxLeft = track.clientWidth - thumb.offsetWidth - THUMB_MARGIN;
        if (isBooked || paymentPhase) {
            thumb.style.left = maxLeft + 'px';
            thumbLeft = maxLeft;
        } else {
            thumb.style.left = THUMB_MARGIN + 'px';
            thumbLeft = THUMB_MARGIN;
        }
        placeHint(thumbLeft);
    }
    track.updateTicketPayment = phase => {
        paymentPhase = phase;
        completed = !!phase;
        isDown = false;
        track.dataset.paymentState = phase || '';
        track.setAttribute('aria-busy', String(!!phase));
        thumb.style.width = minThumbWidth + 'px';
        thumb.style.transition = 'left 0.2s ease-out, width 0.25s ease';
        if (phase) {
            thumb.innerHTML = '<span class="swipe-payment-dots" aria-hidden="true"><i></i><i></i><i></i></span>';
            thumb.setAttribute('aria-label', phase === 'creating' ? 'готовим оплату' : 'ожидаем оплату');
        } else {
            thumb.textContent = unbookedText;
            thumb.removeAttribute('aria-label');
        }
        if (track.isConnected) initPosition();
    };
    if (paymentPhase) track.updateTicketPayment(paymentPhase);
    requestAnimationFrame(initPosition);

    const onStart = (clientX) => {
        if (paymentPhase === 'waiting') { offerPendingTicketRecovery({ force: true }); return; }
        if (completed || paymentPhase) return;
        startX = clientX;
        gestureHaptic = false;
        isDown = true;
        thumb.style.transition = 'none';
        hint.style.transition = 'none';
        maxLeft = track.clientWidth - thumb.offsetWidth - THUMB_MARGIN;
        thumbLeft = parseFloat(thumb.style.left) || THUMB_MARGIN;
    };

    const onMove = (clientX) => {
        if (!isDown || completed) return;
        const delta = clientX - startX;
        let newLeft = thumbLeft + delta;
        newLeft = Math.max(THUMB_MARGIN, Math.min(newLeft, maxLeft));
        thumb.style.left = newLeft + 'px';
        placeHint(newLeft);

        if (!gestureHaptic && (isBooked ? delta < -8 : delta > 8)) {
            gestureHaptic = true;
            haptic();
        }

        if (!isBooked && newLeft >= maxLeft * 0.95) {
            if (!feedIsCity(hike) && hike.book_club !== true && hikeTiming(hike).isClosed) {
                isDown = false;
                updateFloatingSheetButtons();
                return;
            }
            trackFunnel('booking_intent', hike.date);
            if (isGuest) {
                isDown = false;
                thumb.style.transition = 'left 0.2s ease-out';
                hint.style.transition = 'left 0.2s ease-out, width 0.2s ease-out';
                thumb.style.left = maxLeft + 'px';
                placeHint(maxLeft);
                const resetSwipe = () => {
                    const phase = ticketPaymentPhase(hike.date);
                    if (phase) { track.updateTicketPayment(phase); return; }
                    completed = false;
                    thumb.style.transition = 'left 0.3s ease-out, width 0.25s ease';
                    hint.style.transition = 'left 0.3s ease-out, width 0.3s ease-out';
                    currentThumbWidth = minThumbWidth;
                    thumb.style.width = currentThumbWidth + 'px';
                    thumb.style.left = THUMB_MARGIN + 'px';
                    thumb.textContent = unbookedText;
                    thumb.style.fontWeight = '900';
                    thumb.style.fontStyle = 'normal';
                    placeHint(THUMB_MARGIN);
                };
                const isHikeCity = hike.city === true || hike.city === 'yes';
                if (isHikeCity) {
                    showCityGuestPopup(hike.date, hike.title, resetSwipe);
                } else {
                    showHikeRegisterChoicePopup(hike.date, hike.title, resetSwipe, true); // свайп слайдера – сразу к оплате билета
                }
                return;
            }
            completed = true;
            isDown = false;
            const newText = bookedText;
            const newWidth = Math.max(minThumbWidth, ctx.measureText(newText).width + THUMB_PADDING * 2);
            currentThumbWidth = newWidth;
            thumb.style.transition = 'left 0.2s ease-out, width 0.25s ease';
            hint.style.transition = 'left 0.2s ease-out, width 0.2s ease-out';
            thumb.style.width = currentThumbWidth + 'px';
            thumb.style.left = maxLeft + 'px';
            thumb.textContent = newText;
            thumb.style.fontWeight = '900';
            thumb.style.fontStyle = 'italic';
            isBooked = true;
            placeHint(maxLeft);

            bookWithoutPayment(hike);
            log('начал запись', false, state.user, { hike_date: hike.date });
        }
    };

    const onEnd = () => {
        if (!isDown) return;
        isDown = false;
        if (completed) return;

        const currentLeft = parseFloat(thumb.style.left) || THUMB_MARGIN;
        if (isBooked && currentLeft <= THUMB_MARGIN + 10) {
            cancelWithoutPayment(hike, isGuest);
            return;
        }

        thumb.style.transition = 'left 0.2s ease-out, width 0.25s ease';
        hint.style.transition = 'left 0.2s ease-out, width 0.2s ease-out';
        thumb.style.width = currentThumbWidth + 'px';
        if (isBooked) {
            thumb.style.left = maxLeft + 'px';
            thumbLeft = maxLeft;
        } else {
            thumb.style.left = THUMB_MARGIN + 'px';
            thumbLeft = THUMB_MARGIN;
        }
        placeHint(thumbLeft);
    };

    track.addEventListener('touchstart', (e) => {
        e.stopPropagation();
        e.preventDefault();
        onStart(e.touches[0].clientX);
    }, { passive: false });

    track.addEventListener('touchmove', (e) => {
        e.stopPropagation();
        e.preventDefault();
        onMove(e.touches[0].clientX);
    }, { passive: false });

    track.addEventListener('touchend', (e) => {
        e.stopPropagation();
        e.preventDefault();
        onEnd();
    }, { passive: false });
    track.addEventListener('touchcancel', () => {
        if (!isDown) return;
        isDown = false;
        initPosition();
    });

    if (isAdmissionPilot() && !isBooked && admission.application?.status !== 'approved' && state.pendingInvite?.date !== hike.date) {
        const wrapper = document.createElement('div');
        wrapper.className = 'admission-swipe-wrapper';
        wrapper.append(track);
        const note = document.createElement('p');
        note.className = 'admission-swipe-note';
        setUiCopy(note, ["copy_c221155b23eec8f40a05", 'сначала познакомимся – по анкете или по приглашению']);
        wrapper.append(note);
        return wrapper;
    }
    return track;
}

// «Твой +1»: только владельцу карты, записанному на будущий хайк (не городское событие и не книжный клуб)
function fillPlus1Slot() {
    const slot = document.getElementById('plus1Slot');
    if (!slot) return;
    const idx = curSheetIndex();
    const hike = state.hikesWithTitle[idx];
    const isPast = hike && new Date(hike.date) < new Date().setHours(0, 0, 0, 0);
    const ok = hike && state.userCard?.status === 'active' && state.hikeBookingStatus[idx]
        && !isPast && !isInactiveHike(hike) && !(hike.city === true || hike.city === 'yes') && hike.book_club !== true;
    if (!ok) { slot.innerHTML = ''; slot.dataset.date = ''; return; }
    if (slot.dataset.date === hike.date && slot.firstChild) return;
    slot.dataset.date = hike.date;
    import('./invite.js').then(m => m.renderPlus1Block(slot, hike));
}

// ==================== ЗАПИСЬ БЕЗ ОПЛАТЫ: владелец карты, городские события ====================
// Запись и отмена идут через сервер (js/registration.js). Успех показываем только после ответа:
// раньше слайдер сразу писал «записан», а при сбое соединения с базой запись молча терялась.
let bookingBusy = false;
function setBookingFlag(hikeDate, booked, guest = false) {
    const index = state.hikesWithTitle.findIndex(h => h.date === hikeDate);
    if (index >= 0) {
        if (booked) state.hikeBookingStatus[index] = true;
        else delete state.hikeBookingStatus[index];
    }
    if (booked || !guest) state._userRegs = { ...(state._userRegs || {}), [hikeDate]: booked };
    try { saveBookingStatusToLocal(); } catch (e) { /* хранилище может быть недоступно */ }
}
function refreshAfterBooking() {
    updateFloatingSheetButtons();
    const cal = document.getElementById('calendarContainer');
    if (cal) renderCalendar(cal);
}
function bookWithoutPayment(hike) {
    if (bookingBusy) return;
    bookingBusy = true;
    const { date: hikeDate, title: hikeTitle } = hike;
    bookHike(hikeDate)
        .then(() => {
            setBookingFlag(hikeDate, true);
            updateRegistrationInSheet(hikeDate, hikeTitle, 'booked', 'card_holder', state.user, true);
            sendBookingNotification(hikeDate, hikeTitle, state.user);
            refreshAfterBooking();
            showRegistrationSuccess(hikeDate, hikeTitle);
        })
        .catch(error => {
            console.error('запись:', error);
            log('запись не прошла', false, state.user, { hike_date: hikeDate, reason: String(error?.code || error?.message || '').slice(0, 60) });
            refreshAfterBooking();
            alert(bookingErrorText(error));
        })
        .finally(() => { bookingBusy = false; });
}
function cancelWithoutPayment(hike, isGuest) {
    if (bookingBusy) return;
    bookingBusy = true;
    const { date: hikeDate, title: hikeTitle } = hike;
    cancelHike(hikeDate, { guest: isGuest })
        .then(() => {
            setBookingFlag(hikeDate, false, isGuest);
            updateRegistrationInSheet(hikeDate, hikeTitle, 'cancelled', '', state.user, !isGuest);
            log('запись отменена', isGuest, state.user, { hike_date: hikeDate });
            refreshFeedRegistration(hikeDate, false);
            refreshAfterBooking();
        })
        .catch(error => {
            console.error('отмена записи:', error);
            log('отмена записи не прошла', isGuest, state.user, { hike_date: hikeDate, reason: String(error?.code || error?.message || '').slice(0, 60) });
            refreshAfterBooking();
            alert(bookingErrorText(error, true));
        })
        .finally(() => { bookingBusy = false; });
}

function updateFloatingSheetButtons() {
    fillPlus1Slot();
    const container = document.querySelector('.floating-sheet-buttons');
    if (!container) return;
    const hike = state.hikesWithTitle[curSheetIndex()];
    if (!hike) return;

    const isPlaceholder = !hike.title || hike.title.trim() === '';
    const isCancelled = hike.cancelled === true;
    const isInactive = isInactiveHike(hike);
    const isCity = (hike.city === true || hike.city === 'yes');
    const isBookClub = hike.book_club === true;
    const isGuest = state.userCard.status !== 'active';
    const timing = hikeTiming(hike);
    const isPast = timing.isPast;

    // Фазы по времени в день хайка:
    //   запись на хайк закрывается через час после старта, не позднее 18:00 МСК
    //   хайк завершён с 18:00 МСК
    const isCompletedToday = !isInactive && !isPlaceholder && timing.isCompletedToday;
    const isClosedRegistration = !isPast && !isInactive && !isPlaceholder && timing.isClosed && !isCompletedToday;

    const previousNext = container.querySelector('.next-hike-toggle');
    container.innerHTML = '';
    container.classList.remove('has-plates', 'is-hike-registration');
    // анонс без записи: вместо записи – «сообщить об открытии записи» (лист ожидания)
    if (!isInactive && bookingNotOpen(hike.date)) {
        const on = isWaitlisted(hike.date);
        container.innerHTML = `<button type="button" class="btn ${on ? 'btn-outline' : 'btn-yellow'}" id="annNotifyBtn">${on ? '✓ сообщим об открытии' : 'сообщить об открытии записи'}</button>`;
        container.querySelector('#annNotifyBtn').addEventListener('click', async event => {
            const subscribed = await toggleTeaserNotify(hike.date, event.currentTarget).catch(() => on);
            if (subscribed !== on) updateFloatingSheetButtons();
        });
        return;
    }

    // Бокс предлагаем только на ближайшем актуальном хайке с открытой записью.
    // плашка над слайдером – и для записавшихся тоже (14.11: бокс можно взять после записи)
    if (!isInactive && !isPlaceholder && !isCity && !isBookClub && !isClosedRegistration && hikingBoxEnabled(hike.date)) {
        mountHikingBoxPlate(container, hike, isGuest);
    }

    // Городские события / книжный клуб: для гостей – баннеры (книжный клуб) или свайп (город)
    if ((isCity || isBookClub) && !isPast && !isInactive && !isPlaceholder) {
        if (isGuest && isBookClub) {
            // Баннер "вход по карте" только для книжного клуба
            const infoMsg = document.createElement('div');
            infoMsg.className = 'availability-floating';
            infoMsg.style.cssText = `margin: 0 auto 6px auto; width: auto; max-width: calc(100% - 32px); border-radius: 28px; padding: 12px 16px; background: rgba(255, 241, 178, 0.15); backdrop-filter: blur(12px); text-align: center; color: #ffffff;`;
            setUiCopy(infoMsg, ["copy_164a237131428bb8675b", 'вход по карте интеллигента']);
            container.appendChild(infoMsg);

            const cardsBlock = document.createElement('div');
            cardsBlock.className = 'availability-floating';
            cardsBlock.style.cssText = `margin: 0 auto 6px auto; width: auto; max-width: calc(100% - 32px); border-radius: 28px; padding: 12px 16px; background: rgba(255, 241, 178, 0.15); backdrop-filter: blur(12px); text-align: center;`;
            cardsBlock.innerHTML = `
                <div style="font-size: 14px; line-height: 1.4;">
                    <strong data-app-copy="copy_ddd60f3e9f6cc65857be" style="color: #FFF1B2; font-style: italic; font-weight: 800;">вступить в клуб</strong>
                </div>
                <button id="buyCardFromFloatingBtn" class="btn" style="margin-top: 10px; background-color: #FFF1B2; color: #000000; font-weight: 800; border-radius: 40px; padding: 8px 20px; border: none; width: auto; display: inline-block;">узнать о карте</button>
            `;
            const buyBtn = cardsBlock.querySelector('#buyCardFromFloatingBtn');
            if (buyBtn) {
                buyBtn.addEventListener('click', (e) => {
                    e.preventDefault();
                    haptic();
                    log('узнать о карте: шторка хайка', true, state.user);
                    openCardSheet({ source: 'шторка хайка', hikeDate: hike.date, hikeTitle: hike.title });
                });
            }
            container.appendChild(cardsBlock);
            return;
        } else {
            // Городские события: и гости, и владельцы карт видят свайп-контрол
            const isWoman = hike.woman === 'yes';
            const accentColor = isBookClub ? '#FFF1B2' : (isCity ? '#41B5ED' : (isWoman ? '#FB5EB0' : 'var(--yellow)'));
            const isBooked = state.hikeBookingStatus[curSheetIndex()] || false;

            // Счётчик участников
            const cityBookedCount = window._participantCount || 0;
            // своё число мест у события (capacity) – показываем сразу, даже когда никто ещё не записан
            if (Number(hike.capacity) > 0) {
                const cap = Number(hike.capacity), left = Math.max(0, cap - cityBookedCount);
                const chipRow = document.createElement('div');
                chipRow.style.cssText = 'flex-basis: 100%; display: flex; justify-content: center; pointer-events: none; margin-bottom: 4px;';
                const chip = document.createElement('div');
                chip.className = 'spots-counter-chip city-seats-chip';
                const ic = hike.emoji || '🏙️';
                chip.innerHTML = left > 0 ? `${ic} <strong>${left}</strong> из ${cap} мест свободно` : `${ic} мест нет`;
                chipRow.appendChild(chip);
                container.appendChild(chipRow);
                if (!left && !isBooked) { container.style.pointerEvents = 'none'; return; }
            } else if (cityBookedCount > 0) {
                const chipRow = document.createElement('div');
                chipRow.style.cssText = 'flex-basis: 100%; display: flex; justify-content: center; pointer-events: none; margin-bottom: 4px;';
                const chip = document.createElement('div');
                chip.className = 'spots-counter-chip';
                const w = cityBookedCount === 1 ? 'человек' : cityBookedCount < 5 ? 'человека' : 'человек';
                chip.innerHTML = isBookClub
                    ? `📖 уже читают <strong>${cityBookedCount}</strong> ${w}`
                    : `🏙️ будут <strong>${cityBookedCount}</strong> ${w}`;
                chipRow.appendChild(chip);
                container.appendChild(chipRow);
            }

            const swipeControl = renderSwipeControl({ isBooked, isGuest, hike, accentColor });
            if (swipeControl) {
                container.appendChild(swipeControl);
                if (!isBooked && isGuest && hike.book_club !== true && !(hike.city === true || hike.city === 'yes') && accentColor === 'var(--yellow)') {
                    const n = document.createElement('button');
                    n.type = 'button'; n.className = 'sw-card-note';
                    n.innerHTML = 'с картой – <b data-app-copy="copy_e7a23134c87cb13b9710">все хайки без билетов ›</b>';
                    n.addEventListener('click', () => { haptic(); log('слайдер: с картой без билетов', true, state.user); import('./card-sheet.js').then(m => m.openCardSheet({ source: 'слайдер записи' })); });
                    container.appendChild(n);
                }
                container.style.pointerEvents = 'auto';
                return;
            }
            // fallback: кнопка "буду" если свайп не поддерживается
            const row = document.createElement('div');
            row.style.display = 'flex';
            row.style.gap = '12px';
            row.style.justifyContent = 'center';
            row.style.width = '100%';
            const goBtn = document.createElement('a');
            goBtn.href = '#';
            goBtn.className = 'btn btn-yellow btn-glow';
            setUiCopy(goBtn, isBooked ? (isBookClub ? ["copy_ced369940866f8487aa6", 'читаю'] : ["copy_4e79e83cf0573589520f", 'ты записан']) : (isBookClub ? ["copy_ced369940866f8487aa6", 'читаю'] : (isCity ? ["copy_a69a88b459d4e648fbc9", 'буду'] : ["copy_cac8aef6b0cbfc9579e6", 'я иду'])));
            goBtn.style.backgroundColor = accentColor;
            goBtn.style.color = (accentColor === '#41B5ED') ? '#ffffff' : '#000000';
            goBtn.addEventListener('click', (e) => {
                e.preventDefault();
                if (isBooked) cancelWithoutPayment(hike, false);
                else bookWithoutPayment(hike);
                log('городское событие', false, state.user);
            });
            row.appendChild(goBtn);
            container.appendChild(row);
            container.style.pointerEvents = 'auto';
            return;
        }
    }

    // Далее – обычные хайки (не городские)
    if (isPlaceholder) {
        const placeholderMsg = document.createElement('div');
        placeholderMsg.className = 'availability-floating';
        placeholderMsg.style.cssText = 'margin: 0 auto 6px auto; width: auto; max-width: calc(100% - 32px); border-radius: 28px; padding: 12px 16px; background: rgba(73, 138, 176, 0.15); backdrop-filter: blur(12px); text-align: center; color: #ffffff;';
        setUiCopy(placeholderMsg, ["copy_c07df417dad891628c37", '💫 скоро появится']);
        container.appendChild(placeholderMsg);
        return;
    }

    if (isPostponed(hike) && !isCancelled) {
        const rainMsg = document.createElement('div');
        rainMsg.className = 'availability-floating rain-plate';
        rainMsg.innerHTML = '<span data-app-copy="copy_3255a4cc14c4edd8ee54" class="rain-plate-ic">🌧️</span><span><b data-app-copy="copy_19452ce27613304ff2e6">дата перенесена</b><small data-app-copy="copy_eb18f8d0fb54d555d619">погода не пускает в горы – новую дату объявим в календаре</small></span>';
        container.appendChild(rainMsg);
        container.style.pointerEvents = 'none';
        return;
    }

    if (isCancelled) {
        const cancelledMsg = document.createElement('div');
        cancelledMsg.className = 'availability-floating';
        cancelledMsg.style.cssText = 'margin: 0 auto 6px auto; width: auto; max-width: calc(100% - 32px); border-radius: 28px; padding: 12px 16px; background: rgba(73, 138, 176, 0.15); backdrop-filter: blur(12px); text-align: center; color: #ffffff;';
        setUiCopy(cancelledMsg, ["copy_f50a32ba43f1672b96e0", '🚫 хайк отменён']);
        container.appendChild(cancelledMsg);
        return;
    }

    const isWoman = hike.woman === 'yes';
    let accentColor;
    if (isCity) {
        accentColor = '#41B5ED';
    } else if (isWoman) {
        accentColor = '#FB5EB0';
    } else {
        accentColor = 'var(--yellow)';
    }
    const isBooked = state.hikeBookingStatus[curSheetIndex()] || false;
    const MAX_TICKETS = capacityFor(hike);
    const bookedCount = window._participantCount || 0;
    // по приглашению +1 записываем и сверх лимита: у приглашённого своё место
    const hasInvite = state.pendingInvite?.date === hike.date;
    const available = hasInvite ? Math.max(1, MAX_TICKETS - bookedCount) : Math.max(0, MAX_TICKETS - bookedCount);
    const isSoldOut = !hasInvite && bookedCount >= MAX_TICKETS;
    const firstName = state.user?.first_name || 'друг';

    // мест нет – но тому, кто уже записан, оставляем его кнопку (чтобы мог и отменить запись).
    // Владелец карты записывается и сверх мест (привилегия): над слайдером – подпись с картой.
    // Без карты вместо слайдера – плашка с картой, по нажатию открывается шторка карты.
    const soldOutForMe = !isPast && !isClosedRegistration && !isCompletedToday && available === 0 && !isBooked;
    const hasCard = state.userCard?.status === 'active';
    // открыл личную ссылку «место сверх лимита» на этот хайк – запись открыта (билет или карта)
    const viaPass = !hasCard && !!passCodeFor(hike.date);
    if (soldOutForMe && !hasCard && viaPass) {
        const note = document.createElement('div');
        note.className = 'availability-floating so-card-plate';
        note.innerHTML = `<div class="so-card-text" style="text-align:center"><b data-app-copy="copy_a4d420700a50d0466df7">🔑 место для тебя</b><span data-app-copy="copy_ebec281d83cd83940399">запись открыта по личной ссылке</span></div>`;
        const noteRow = document.createElement('div');
        noteRow.style.cssText = 'flex-basis: 100%; display: flex; justify-content: center;';
        noteRow.appendChild(note);
        container.appendChild(noteRow);
        // дальше – обычный слайдер записи
    }
    if (soldOutForMe && !hasCard && !viaPass && state.bcHikeDate && normalizeDate(state.bcHikeDate) === normalizeDate(hike.date)) {
        state.bcHikeDate = '';
        setTimeout(() => spotTakenBanner(hike), 350);
    }
    if (soldOutForMe && !hasCard && !viaPass) {
        // мест нет: сверху – прийти с картой (шторка карты), снизу – написать организатору лично
        const plate = document.createElement('div');
        plate.className = 'availability-floating so-card-plate so-full';
        plate.innerHTML = `
            <button type="button" class="so-full-top">
                <img src="assets/card-front.jpg" alt="" class="so-card-img">
                <div class="so-card-text"><b data-app-copy="copy_4bd96ee4fa19e1caebc4">места закончились</b><span data-app-copy="copy_b64f6ccb11030bc55d0c">но с картой интеллигента можно прийти</span></div>
                <div class="so-card-arrow">›</div>
            </button>
            <div class="so-full-ask">очень хочешь пойти? <button data-app-copy="copy_6d5fbbe2e81ba12d863b" type="button" class="so-full-write">напиши нам</button></div>`;
        plate.querySelector('.so-full-top').addEventListener('click', e => {
            e.preventDefault();
            haptic();
            log('мест нет: плашка карты', true, state.user, { hike_date: hike.date });
            openCardSheet({ source: 'мест нет', hikeDate: hike.date, hikeTitle: hike.title, allowTicket: false });
        });
        plate.querySelector('.so-full-write').addEventListener('click', e => {
            e.preventDefault();
            haptic();
            log('мест нет: написать нам', true, state.user, { hike_date: hike.date });
            openLink('https://t.me/hellointelligent', 'мест нет: написать организатору', true);
        });
        container.appendChild(plate);
        container.style.pointerEvents = 'auto';
        return; // мест нет – слайдер записи не показываем
    }
    if (soldOutForMe && hasCard) {
        const note = document.createElement('div');
        // та же плашка, что без карты, но без «напиши нам» и без перехода – запись слайдером ниже
        note.className = 'availability-floating so-card-plate so-full';
        note.innerHTML = `
            <div class="so-full-top" style="cursor:default">
                <img src="assets/card-front.jpg" alt="" class="so-card-img">
                <div class="so-card-text"><b data-app-copy="copy_4bd96ee4fa19e1caebc4">места закончились</b><span data-app-copy="copy_b64f6ccb11030bc55d0c">но с картой интеллигента можно прийти</span></div>
            </div>`;
        const noteRow = document.createElement('div');
        noteRow.style.cssText = 'flex-basis: 100%; display: flex; justify-content: center;';
        noteRow.appendChild(note);
        container.appendChild(noteRow);
        // дальше – обычный слайдер записи
    }

    if (isPast || isCompletedToday) {
        const glassBase = 'margin: 0 auto 6px auto; width: auto; max-width: calc(100% - 32px); border-radius: 28px; padding: 12px 16px; backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px); box-shadow: 0 4px 20px rgba(0,0,0,0.2); border: 1px solid rgba(255,255,255,0.2); box-sizing: border-box; text-align: center; color: #ffffff; font-weight: 600;';

        const completedMsg = document.createElement('div');
        completedMsg.className = 'availability-floating';
        // margin: 0 – с auto-отступами плашка и кнопка «отчёт» разъезжались к краям; теперь обе по центру рядом
        completedMsg.style.cssText = glassBase + ' background: rgba(73, 138, 176, 0.15); margin: 0;';
        setUiCopy(completedMsg, (isCity || isBookClub) ? ["copy_c8b49c6e6aa2e5eff778", '✓ событие завершено'] : ["copy_1ed74e50a9812a0b9d08", '✓ хайк завершён']);
        container.appendChild(completedMsg);

        if (hasReportLink(hike)) {
            // как основные кнопки – жёлтая, с тенью, чтобы было видно, что нажимается
            const reportBtn = document.createElement('button');
            reportBtn.type = 'button';
            reportBtn.className = 'btn btn-yellow report-btn';
            setUiCopy(reportBtn, ["copy_ad4dc824fc3c46e90edb", '📷 отчёт']);
            reportBtn.addEventListener('click', e => {
                e.preventDefault();
                e.stopPropagation();
                haptic();
                const url = hike.report_link.trim();
                if (url) openLink(url, 'отчёт хайка', state.userCard.status !== 'active');
            });
            container.appendChild(reportBtn);
        }
        if (hasLetterLink(hike)) {
            // письмо Макса после хайка – конверт, переход к посту в чате клуба
            const letterRow = document.createElement('div');
            letterRow.style.cssText = 'flex-basis: 100%; min-width: 0; max-width: 100%; display: flex; justify-content: center;';
            letterRow.innerHTML = `<button type="button" class="letter-plate">
                <span data-app-copy="copy_93b2d3447a7fdd7df7ce" class="letter-plate-env">✉️</span>
                <span class="letter-plate-text"><b data-app-copy="copy_88fc0ca4c24f18876083">письмо Макса</b><small data-app-copy="copy_2d040930494d7152150a">после хайка · читать в чате клуба</small></span>
                <span class="letter-plate-go">›</span></button>`;
            letterRow.querySelector('.letter-plate').addEventListener('click', e => {
                e.preventDefault();
                e.stopPropagation();
                openLetterLink(String(hike.letter_link).trim(), hike.title, state.userCard.status !== 'active');
            });
            container.insertBefore(letterRow, container.firstChild);
        }
        const mountSummary = summary => {
            if (!summary) return;
            const sumRow = document.createElement('div');
            sumRow.style.cssText = 'flex-basis: 100%; min-width: 0; max-width: 100%; display: flex; justify-content: center;';
            sumRow.innerHTML = `<button type="button" class="letter-plate summary-plate">
                <img class="summary-plate-img" src="assets/plaud-v2.webp" alt="">
                <span class="letter-plate-text"><b data-app-copy="homeMastermind">саммари мастермайнда</b><small></small></span>
                <span class="letter-plate-go">${state.userCard.status === 'active' ? '›' : '🔒'}</span></button>`;
            sumRow.querySelector('small').textContent = summary.title;
            sumRow.querySelector('.summary-plate').addEventListener('click', async e => {
                e.preventDefault();
                e.stopPropagation();
                haptic();
                const isGuest = state.userCard.status !== 'active';
                log(`саммари из шторки хайка: ${hike.title}`, isGuest, state.user);
                await ensureMmNotes();
                const note = mmNoteForDate(hike.date);
                if (note) return openMmReader(note.id);
                if (summary.id) return;
                if (isGuest) { showGuestBookingPopup(null, null, null, 'mastermind'); return; }
                if (summary.link) openLink(summary.link, '', false);
            });
            container.insertBefore(sumRow, container.firstChild);
            container.style.pointerEvents = 'auto';
            container.classList.add('has-plates');
        };
        container.style.pointerEvents = hasReportLink(hike) || hasLetterLink(hike) ? 'auto' : 'none';
        if (hasLetterLink(hike)) container.classList.add('has-plates');
        const summary = hikeSummary(hike);
        if (summary) mountSummary(summary);
        if (!summary && !state.mmNotes) ensureMmNotes().then(() => {
            if (completedMsg.parentNode === container) mountSummary(hikeSummary(hike));
        });
        return;
    }

    if (isClosedRegistration) {
        const closedMsg = document.createElement('div');
        closedMsg.className = 'availability-floating';
        closedMsg.style.cssText = 'margin: 0 auto 6px auto; width: auto; max-width: calc(100% - 32px); border-radius: 28px; padding: 12px 16px; background: rgba(73, 138, 176, 0.15); backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px); box-shadow: 0 4px 20px rgba(0,0,0,0.2); border: 1px solid rgba(255,255,255,0.2); box-sizing: border-box; text-align: center; color: #ffffff; font-weight: 600;';
        setUiCopy(closedMsg, ["copy_8cde7998e46b77a470e4", '⏳ запись закрыта']);
        container.appendChild(closedMsg);
        container.style.pointerEvents = 'none';
        return;
    }


    const offerNext = !isBooked && !isCity && !isBookClub && !isSoldOut && !hasInvite && canAnswerHikeIntent(state.user);
    // В панели записи оставляем только предупреждение о последних местах для гостей.
    if (!isSoldOut && !hasInvite && bookedCount > 0 && !hasCard && (isBooked || available <= 3)) {
        const spotsLeft = available;
        const chipRow = document.createElement('div');
        chipRow.style.cssText = 'flex-basis: 100%; display: flex; justify-content: center; pointer-events: none;';
        const chip = document.createElement('div');
        chip.className = 'spots-counter-chip';
        if (spotsLeft > 3) {
            const w = bookedCount === 1 ? 'человек' : bookedCount < 5 ? 'человека' : 'человек';
            chip.innerHTML = `⛰️ уже записано <strong>${bookedCount}</strong> ${w}`;
        } else {
            const w = getPlaceWord(spotsLeft);
            chip.innerHTML = spotsLeft > 0
                ? `⏳ осталось <strong>${spotsLeft}</strong> ${w}`
                : '⏳ места закончились';
        }
        chipRow.appendChild(chip);
        container.prepend(chipRow);
    }

    const swipeControl = renderSwipeControl({ isBooked, isGuest, hike, accentColor });
    if (swipeControl) {
        if (!isBooked && !isCity && !isBookClub) container.classList.add('is-hike-registration');
        container.appendChild(swipeControl);
        if (offerNext) mountNextHike(container, hike.date, previousNext);
        if (!isBooked && isGuest && hike.book_club !== true && !(hike.city === true || hike.city === 'yes') && accentColor === 'var(--yellow)') {
            const n = document.createElement('button');
            n.type = 'button'; n.className = 'sw-card-note';
            n.innerHTML = 'с картой – <b data-app-copy="copy_e7a23134c87cb13b9710">все хайки без билетов ›</b>';
            n.addEventListener('click', () => { haptic(); log('слайдер: с картой без билетов', true, state.user); import('./card-sheet.js').then(m => m.openCardSheet({ source: 'слайдер записи' })); });
            container.appendChild(n);
        }
        container.style.pointerEvents = 'auto';
        return;
    }

    container.style.pointerEvents = 'auto';
    if (isBooked) {
        const row = document.createElement('div');
        row.style.display = 'flex';
        row.style.gap = '12px';
        row.style.justifyContent = 'center';
        row.style.width = '100%';

        const cancelBtn = document.createElement('a');
        cancelBtn.href = '#';
        cancelBtn.className = 'btn btn-outline';
        setUiCopy(cancelBtn, ["copy_bf5ddc74cddcc2fd780d", 'отменить']);
        cancelBtn.addEventListener('click', e => {
            e.preventDefault();
            cancelWithoutPayment(hike, isGuest);
            log('начал отмену записи', isGuest, state.user, { hike_date: hike.date });
        });
        row.appendChild(cancelBtn);

        const goBtn = document.createElement('a');
        goBtn.href = '#';
        goBtn.className = 'btn btn-yellow';
        goBtn.style.backgroundColor = accentColor;
        goBtn.style.color = accentColor === '#41B5ED' ? '#ffffff' : '#000000';
        if (isCity || isBookClub) {
            setUiCopy(goBtn, ["copy_4e79e83cf0573589520f", 'ты записан']);
            goBtn.style.pointerEvents = 'none';
        } else {
            // 16.11: вместо неактивного «ты записан» – билет «ты в деле» (что взять, точка сбора, чат)
            setUiCopy(goBtn, ["copy_81ffebfa6ee2ef0faf08", '✓ открыть билет']);
            goBtn.addEventListener('click', e => { e.preventDefault(); haptic(); openHikeTicket(hike.date); });
        }
        row.appendChild(goBtn);
        container.appendChild(row);
        return;
    }

    if (isGuest) {
        const row = document.createElement('div');
        row.style.display = 'flex';
        row.style.gap = '12px';
        row.style.justifyContent = 'center';
        row.style.width = '100%';

        const questionBtn = document.createElement('a');
        questionBtn.href = '#';
        questionBtn.className = 'btn btn-outline';
        setUiCopy(questionBtn, ["copy_3b5dda237b815f0ddf0a", 'задать вопрос']);
        questionBtn.addEventListener('click', e => {
            e.preventDefault();
            openLink('https://t.me/hellointelligent', 'написать организатору', true);
        });
        row.appendChild(questionBtn);

        const goBtn = document.createElement('a');
        goBtn.href = '#';
        goBtn.className = 'btn btn-yellow btn-glow';
        setUiCopy(goBtn, ["copy_031988da09439a4af689", 'иду']);
        goBtn.style.fontWeight = '900';
        goBtn.style.backgroundColor = accentColor;
        goBtn.style.color = accentColor === '#41B5ED' ? '#ffffff' : '#000000';
        goBtn.addEventListener('click', e => {
            e.preventDefault();
            trackFunnel('booking_intent', hike.date);
            showGuestBookingPopup(hike.date, hike.title);
        });
        row.appendChild(goBtn);
        container.appendChild(row);
        return;
    }

    const row = document.createElement('div');
    row.style.display = 'flex';
    row.style.gap = '12px';
    row.style.justifyContent = 'center';
    row.style.width = '100%';

    const goBtn = document.createElement('a');
    goBtn.href = '#';
    goBtn.className = 'btn btn-yellow btn-glow';
    setUiCopy(goBtn, ["copy_031988da09439a4af689", 'иду']);
    goBtn.style.fontWeight = '900';
    goBtn.style.backgroundColor = accentColor;
    goBtn.style.color = accentColor === '#41B5ED' ? '#ffffff' : '#000000';
    goBtn.addEventListener('click', e => {
        e.preventDefault();
        if (!feedIsCity(hike) && hike.book_club !== true && hikeTiming(hike).isClosed) {
            updateFloatingSheetButtons();
            return;
        }
        trackFunnel('booking_intent', hike.date);
        bookWithoutPayment(hike);
        log('начал запись', false, state.user, { hike_date: hike.date });
    });
    row.appendChild(goBtn);
    container.appendChild(row);
}

// «Возвращающийся» = есть хотя бы один прошедший хайк, на который человек был записан (по Firebase).
// Серверный источник правды: админ может снова открыть человеку покупку разового билета, удалив userRegistrations.
function hasPastBooking() {
    if (isAdmissionPilot()) return false;
    const regs = state._userRegs || {};
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return Object.keys(regs).some(date => {
        if (regs[date] !== true) return false;
        const d = new Date(date);
        return !isNaN(d.getTime()) && d < today;
    });
}

async function showCityGuestPopup(hikeDate, hikeTitle, onClose) {
    if (!await requireAdmission({ hikeDate, hikeTitle }, onClose)) return;
    haptic();
    // приглашение «в городе мы собираемся своими» прямо в шторке карты; после оплаты сервер сам записывает на событие
    log('городское событие — шторка карты', true, state.user, { hike_date: hikeDate });
    if (onClose) onClose();
    openCardSheet({ source: 'городское событие', hikeDate, hikeTitle, cityEvent: true, allowTicket: false });
    return;
    const tgw = window.Telegram?.WebApp;
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.id = 'cityGuestPopup';

    const topInset = (tgw?.safeAreaInset?.top || 0) + (tgw?.contentSafeAreaInset?.top || 0);

    overlay.innerHTML = `
        <div class="modal-content" style="background: linear-gradient(160deg, #0d2535 0%, #1a3a4a 100%); border: 1px solid rgba(65,181,237,0.25);">
            <button class="modal-close" id="cityPopupClose">&times;</button>
            <div style="text-align: center; padding: 8px 0 20px;">
                <div style="font-size: 18px; font-weight: 900; color: #41B5ED; margin-bottom: 10px; line-height: 1.3;">${hikeTitle || 'городское событие'}</div>
                <div style="color: rgba(255,255,255,0.85); font-size: 15px; line-height: 1.55;">городские события – только для членов клуба<br>оформи карту и приходи</div>
            </div>
            <div style="display: flex; flex-direction: column; gap: 10px; width: 100%;">
                <button id="cityCardBtn" class="btn btn-yellow" style="width:100%; margin:0; background:#41B5ED; color:#fff; font-weight:800;">узнать о карте</button>
                <button id="cityChatBtn" class="btn btn-outline" style="width:100%; margin:0; color:rgba(255,255,255,0.55); font-size:14px;">познакомиться с клубом</button>
            </div>
        </div>
    `;
    document.body.appendChild(overlay);
    overlay.style.paddingTop = Math.max(topInset + 12, 64) + 'px';

    const closePopup = (callOnClose = true) => {
        if (overlay?.parentNode) overlay.parentNode.removeChild(overlay);
        if (callOnClose && onClose) onClose();
    };

    document.getElementById('cityPopupClose').addEventListener('click', () => { haptic(); closePopup(); });
    overlay.addEventListener('click', e => { if (e.target === overlay) { haptic(); closePopup(); } });

    document.getElementById('cityCardBtn').addEventListener('click', () => {
        haptic();
        closePopup();
        setTimeout(() => openCardSheet({ source: 'городское событие', hikeDate, hikeTitle }), 200);
        log('городское событие — узнать о карте', true, state.user, { hike_date: hikeDate });
    });

    document.getElementById('cityChatBtn').addEventListener('click', () => {
        haptic();
        closePopup();
        log('городское событие — познакомиться с клубом', true, state.user, { hike_date: hikeDate });
        setTimeout(() => openOnboardingChat(), 200);
    });
}

export async function showGuestBookingPopup(hikeDate, hikeTitle, onClose, feature = 'hike') {
    const targetHike = state.hikesWithTitle.find(h => h.date === hikeDate);
    if (targetHike && (isInactiveHike(targetHike) || (!feedIsCity(targetHike) && targetHike.book_club !== true && hikeTiming(targetHike).isClosed))) {
        onClose?.();
        refreshBottomSheetIfOpen();
        return;
    }
    // Profile introduction is informational; admission is checked when purchasing.
    if (feature !== 'profiles' && !await requireAdmission({ hikeDate, hikeTitle }, onClose)) return;
    haptic();
    const config = state.popupConfig;
    const isHikeContext = feature === 'hike';

    window._bookingPopupHikeDate = hikeDate;
    window._bookingPopupHikeIndex = state.hikesWithTitle.findIndex(h => h.date === hikeDate);

    // Returning visitor = has any past hike registration
    const isReturning = hasPastBooking();

    const firstName = state.user?.first_name || '';
    const nameLower = firstName.toLowerCase();
    const isFemale = nameLower.endsWith('а') || nameLower.endsWith('я');
    const walked = isFemale ? 'ходила' : 'ходил';
    const was = isFemale ? 'была' : 'был';

    const FEATURE_TEXTS = {
        profiles: `
            <div class="bpu-text">
                <div data-app-copy="copy_c3a5304bb50d272cbc0f" class="bpu-line bpu-title">профили – это не тиндер</div>
                <div data-app-copy="copy_4f52c015c20fec70dcec" class="bpu-line">здесь живут анкеты людей, которые ходят с нами</div>
                <div class="bpu-line"><em data-app-copy="copy_ad6a3319af106ba39755">кто чем занят, что умеет, с кем стоит обсудить твою идею</em></div>
                <div class="bpu-divider"></div>
                <div data-app-copy="copy_cf39ff5da5582466ae6a" class="bpu-line">публично профили не покажем. это не реклама себя в интернете. это закрытый круг деятельных личностей</div>
                <div data-app-copy="copy_27d8b360b09137cabc18" class="bpu-line bpu-accent">с картой – ты станешь его частью и обретёшь новые связи</div>
            </div>
        `,
        mastermind: `
            <div class="bpu-text">
                <div data-app-copy="copy_f80008bd1a5f1450a5f7" class="bpu-line bpu-title">саммари – главное из разговора на вершине</div>
                <div data-app-copy="copy_ef4eef8567b393f4269c" class="bpu-line">каждый мастермайнд мы записываем и превращаем в короткий конспект: какие задачи разбирали и к каким решениям пришли</div>
                <div class="bpu-line"><em data-app-copy="copy_4329f44d22c2041a366f">опыт людей, которые уже прошли то, с чем ты сейчас разбираешься</em></div>
                <div class="bpu-divider"></div>
                <div data-app-copy="copy_aae76af17ab180b46872" class="bpu-line">можно прочитать за пару минут – даже если в тот день не получилось подняться с нами – и вернуться, когда понадобится</div>
                <div data-app-copy="copy_788718edaac94ecc4ed0" class="bpu-line bpu-accent">карта открывает все саммари – прошлые и будущие</div>
            </div>
        `,
        city: `
            <div class="bpu-text">
                <div data-app-copy="copy_9600bf11a69d8bda6cd5" class="bpu-line bpu-title">событие в городе и на море – для своих</div>
                <div data-app-copy="copy_a10496c8263c2b3a02ec" class="bpu-line">закрытый чат с членами клуба, привилегии у десятка партнёров в городе, безлимитный VPN, саммари мастермайндов, профили членов клуба, одна карта – все двери открыты</div>
            </div>
        `,
        generic: `
            <div class="bpu-text">
                <div data-app-copy="copy_ab549bb5be6c9a7875ed" class="bpu-line bpu-title">эта часть клуба – для своих</div>
                <div data-app-copy="copy_2d233b2a24f286d69768" class="bpu-line">и ещё десятки: события в городе, чат с членами клуба, привилегии у десятка партнёров в городе, безлимитный *PN, мастермайнды, профили членов клуба</div>
                <div class="bpu-line"><em data-app-copy="copy_fc3047a0f9245a39fd73">одна карта – все двери открыты</em></div>
                <div class="bpu-divider"></div>
                <div class="bpu-line">мы не продаём доступы по билетам – <em data-app-copy="copy_ae9d125ffd48d424a43a">намеренно</em></div>
                <div data-app-copy="copy_6b6a5ce9ec8d7c10568a" class="bpu-line">клуб – это единое целое, а не набор кнопок</div>
                <div data-app-copy="copy_95175226e08e41c54700" class="bpu-line bpu-accent">здесь не туристы. личности</div>
            </div>
        `
    };

    const hikeReturningHtml = `
        <div class="bpu-text">
            <div class="bpu-line bpu-title">рады снова видеть тебя, ${firstName || 'друг'}</div>
            <div data-app-copy="copy_bc3ec5dd46362c5e660d" class="bpu-line">один хайк позади – и обычным хайком это уже не назовёшь</div>
            <div class="bpu-divider"></div>
            <div data-app-copy="copy_1b448a2464d1118b4094" class="bpu-line">мы ждём тебя в клубе</div>
            <div data-app-copy="copy_3a557838a9e526b48d27" class="bpu-line">карта интеллигента – твой вход в закрытое окружение</div>
            <div data-app-copy="copy_95175226e08e41c54700" class="bpu-line bpu-accent">здесь не туристы. личности</div>
        </div>
    `;
    const hikeNewHtml = `
        <div class="bpu-text">
            <div data-app-copy="copy_e9e6c91d75a6ed3303ed" class="bpu-line bpu-title">запись на хайк</div>
            <div data-app-copy="copy_8e06bc0b7c9553ec848c" class="bpu-line">билет на хайк – 1 200 ₽ 🎟️</div>
            <div data-app-copy="copy_36119ee9f65d8465e6e3" class="bpu-line">купил – идёшь. один раз, без обязательств</div>
            <div class="bpu-divider"></div>
            <div data-app-copy="copy_3153a1d356b64b4d2f39" class="bpu-line">хочешь ходить постоянно и быть частью клуба?</div>
            <div data-app-copy="copy_c0cfcb1f0730686d1d58" class="bpu-line bpu-accent">карта открывает всё – и хайки, и людей</div>
        </div>
    `;

    const popupTextHtml = isHikeContext
        ? (isReturning ? hikeReturningHtml : hikeNewHtml)
        : (FEATURE_TEXTS[feature] || FEATURE_TEXTS.generic);

    let faqItemsHtml = '';
    if (state.faq && state.faq.length) {
        state.faq.forEach((item, i) => {
            faqItemsHtml += `
                <div class="booking-popup-faq-item">
                    <div class="booking-popup-faq-q" data-idx="${i}">${item.q}</div>
                    <div class="booking-popup-faq-a" id="bpfaq-a-${i}">${item.a}</div>
                </div>
            `;
        });
    }
    const faqHtml = faqItemsHtml ? `
        <div class="booking-popup-faq-toggle" id="faqToggle">
            <span data-app-copy="copy_1fd3b4f703e85fcb7dfb">частые вопросы</span><span class="faq-toggle-arrow">↓</span>
        </div>
        <div id="faqBody" style="display:none;">${faqItemsHtml}</div>
    ` : '';

    // #3 социальное доказательство (аватарки членов клуба + счётчик)
    const membersText = state.popupConfig?.membersText || '20+';
    const socialProofHtml = `
        <div class="booking-social-proof" id="bookingSocialProof">
            <div class="sp-avatars" id="spAvatars"></div>
            <div class="sp-text">нас уже <strong>${membersText}</strong> – и каждого знаем по имени</div>
        </div>`;

    // #4 превью привилегий внутри аккордеона
    const perks = (state.guestPrivileges?.club || []).filter(p => p && p.title);
    const perksPreviewHtml = perks.length ? `
        <div class="booking-perks">
            <button class="booking-perks-toggle" id="perksToggle">что даёт карта <span class="booking-perks-arrow">›</span></button>
            <div class="booking-perks-body" id="perksBody" style="display:none;">
                ${perks.slice(0, 6).map(p => `<div class="booking-perk-item">${p.title.replace(/^новое:\s*/i, '')}</div>`).join('')}
                <button class="btn btn-outline" id="allPerksBtn" style="width:100%; margin:10px 0 0;">смотреть все привилегии</button>
            </div>
        </div>` : '';

    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay booking-popup-overlay';
    overlay.id = 'guestBookingPopup';
    overlay.innerHTML = `
        <div class="modal-content booking-popup-content">
            <button class="modal-close" id="closePopup">&times;</button>
            ${popupTextHtml}

            ${socialProofHtml}

            <div style="display: flex; flex-direction: column; gap: 8px; width: 100%; margin-top: 4px;">
                ${!isReturning && isHikeContext
                    ? `<button class="btn btn-outline" id="buyTicketBtn" style="width: 100%; margin: 0;">купить билет · 🎟️ 1 200 ₽</button>`
                    : ''}
                ${!isReturning && !isHikeContext
                    ? `<button class="btn btn-outline" id="pickHikeBtn" style="width: 100%; margin: 0;">выбрать хайк</button>`
                    : ''}
                <button class="btn btn-yellow" id="joinClubBtn" style="width: 100%; margin: 0;">узнать о карте</button>
            </div>

            <div id="clubJoinAccordion" style="display: none; margin-top: 20px;">

                <div data-app-copy="copy_d0e47933dc41e2a9a291" class="booking-popup-what-is-card">
                    карта интеллигента – это членство, а не билет. мы ограничиваем число новых членов каждый месяц, чтобы каждый получил внимание клуба, а не растворился в толпе
                </div>

                <div class="booking-popup-economy">билет на один хайк – 1 200 ₽. бессрочная карта окупается с ${Math.ceil((config.permanentCardPrice || 15000) / TICKET_PRICE)}-го хайка</div>

                <div class="booking-card-option">
                    <div class="booking-card-name">бессрочная – ${Number(config.permanentCardPrice || 15000).toLocaleString('ru-RU')} ₽</div>
                                        <div data-app-copy="copy_38d92330fc1434ad6ed7" class="booking-card-desc">оплатил один раз – доступ к клубу всегда, без продлений и подписок. выгоднее годовой уже на второй год – привилегии остаются навсегда. все хайки, городские события, привилегии у партнёров, книжный клуб и все новые функции карты</div>
                    <button class="btn btn-yellow" id="buyPermanentCardBtn" style="width: 100%; margin: 0;">купить навсегда</button>
                    <div data-app-copy="copy_47c27c756d12fc7281e0" class="booking-card-ticket-note">если ты оплачивал билет, но так и не успел сходить по нему – можешь приобрести карту с учётом ранее оплаченного билета. для этого напиши нам в поддержку и пришли чек билета – отправим тебе специальную ссылку для оформления карты</div>
                    <button class="btn btn-outline booking-card-support-btn" id="cardTicketSupportBtn" style="width: 100%; margin: 10px 0 0;">написать в поддержку</button>
                </div>

                <div class="booking-card-option" style="margin-top: 12px;">
                    <div class="booking-card-name">на год – ${config.seasonCardPrice} ₽</div>
                    <div data-app-copy="copy_9545a05f604dd913e379" class="booking-card-desc">действует год с момента оплаты</div>
                    <button class="btn btn-outline" id="buySeasonCardBtn" style="width: 100%; margin: 0;">купить на год</button>
                </div>

                <div data-app-copy="copy_2c1087aa194213fe400f" class="booking-popup-reassurance">🔒 оформление через Robokassa займёт минуту – карта появится в приложении сразу после оплаты. платёж защищён</div>

                ${perksPreviewHtml}

                ${faqHtml}
            </div>
        </div>
    `;
    document.body.appendChild(overlay);

    // Отступ под системные кнопки Telegram (fullscreen) – чтобы контент не заезжал под них
    const tgw = window.Telegram?.WebApp;
    const topInset = (tgw?.safeAreaInset?.top || 0) + (tgw?.contentSafeAreaInset?.top || 0);
    const bottomInset = (tgw?.safeAreaInset?.bottom || 0) + (tgw?.contentSafeAreaInset?.bottom || 0);
    overlay.style.paddingTop = Math.max(topInset + 12, 64) + 'px';
    const _content = overlay.querySelector('.booking-popup-content');
    if (_content) _content.style.maxHeight = `calc(100dvh - ${Math.max(topInset + 12, 64) + bottomInset + 24}px)`;

    const closePopup = (resetSwipe = true) => {
        if (overlay && overlay.parentNode) {
            overlay.parentNode.removeChild(overlay);
        }
        if (resetSwipe && onClose) onClose();
    };

    document.getElementById('closePopup').addEventListener('click', () => {
        haptic();
        closePopup();
    });

    // #3 подгружаем аватарки членов клуба (лениво, не блокируя показ попапа)
    (async () => {
        try {
            if (!state.profiles || !Object.keys(state.profiles).length) {
                state.profiles = await loadAllProfiles();
            }
            const arr = Object.values(state.profiles || {}).filter(p => p && (p.avatarUrl || p.photoUrl));
            for (let i = arr.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [arr[i], arr[j]] = [arr[j], arr[i]];
            }
            const picks = arr.slice(0, 3);
            const el = document.getElementById('spAvatars');
            if (el && picks.length) {
                el.innerHTML = picks.map(p => `<img src="${p.avatarUrl || p.photoUrl}" class="sp-avatar" onerror="this.remove()">`).join('');
            } else {
                document.getElementById('bookingSocialProof')?.classList.add('sp--noavatars');
            }
        } catch (_) {
            document.getElementById('bookingSocialProof')?.classList.add('sp--noavatars');
        }
    })();

    // #4 превью привилегий: разворот + переход к полному списку
    document.getElementById('perksToggle')?.addEventListener('click', () => {
        haptic();
        const body = document.getElementById('perksBody');
        const arrow = document.querySelector('#perksToggle .booking-perks-arrow');
        if (!body) return;
        const opening = body.style.display === 'none';
        body.style.display = opening ? 'block' : 'none';
        if (arrow) arrow.style.transform = opening ? 'rotate(90deg)' : '';
    });
    document.getElementById('allPerksBtn')?.addEventListener('click', () => {
        haptic();
        closePopup();
        closeBottomSheet();
        log('все привилегии из попапа', true, state.user);
        setTimeout(() => renderGuestPrivileges(true), 150);
    });

    overlay.addEventListener('click', e => {
        if (e.target === overlay) {
            haptic();
            closePopup();
        }
    });

    // «узнать о карте» – в шторку с анимацией карты (там цены, привилегии и оплата)
    document.getElementById('joinClubBtn').addEventListener('click', (e) => {
        e.preventDefault();
        haptic();
        log('узнать о карте: попап', true, state.user, { feature });
        closePopup();
        setTimeout(() => openCardSheet({ source: `попап: ${feature}`, hikeDate: hikeDate || '', hikeTitle: hikeTitle || '' }), 200);
    });

    // FAQ section toggle
    overlay.addEventListener('click', e => {
        const toggle = e.target.closest('#faqToggle');
        if (toggle) {
            const body = document.getElementById('faqBody');
            const arrow = toggle.querySelector('.faq-toggle-arrow');
            if (body) {
                const isOpen = body.style.display !== 'none';
                body.style.display = isOpen ? 'none' : 'block';
                if (arrow) arrow.textContent = isOpen ? '↓' : '↑';
            }
            return;
        }
        // FAQ item toggle
        const q = e.target.closest('.booking-popup-faq-q');
        if (!q) return;
        const idx = q.dataset.idx;
        const answer = document.getElementById(`bpfaq-a-${idx}`);
        if (answer) answer.classList.toggle('open');
    });

    if (!isReturning && !isHikeContext) {
        document.getElementById('pickHikeBtn')?.addEventListener('click', e => {
            e.preventDefault();
            haptic();
            closePopup();
            try { showHikePickerSheet(); } catch (_) {}
            log('выбрать хайк из попапа фичи', true, state.user, { feature });
        });
    }

    if (!isReturning && isHikeContext) {
        document.getElementById('buyTicketBtn')?.addEventListener('click', e => {
            e.preventDefault();
            haptic();
            closePopup(false);
            startTicketPurchase(hikeDate, hikeTitle, 'купить билет на хайк');
        });
    }

    document.getElementById('buySeasonCardBtn')?.addEventListener('click', async e => {
        e.preventDefault();
        const btn = e.target;
        if (btn.dataset.processing === 'true') return;
        btn.dataset.processing = 'true';
        const origText = btn.textContent;
        log('клик сезонная карта', true, state.user, { hike_date: hikeDate });
        const stopSpinner = startSpinner(btn);
        try {
            const { url } = await initPayment({
                userId: state.user?.id,
                firstName: state.user?.first_name,
                lastName: state.user?.last_name,
                username: state.user?.username,
                hikeDate, hikeTitle, cardType: 'season'
            });
            stopSpinner();
            closePopup();
            rememberCardPayment({ hikeDate, hikeTitle });
            openLink(url, 'оплата сезонной карты', true);
        } catch (err) {
            stopSpinner();
            console.error('initPayment error:', err);
            btn.textContent = origText;
            btn.dataset.processing = 'false';
            alert(paymentErrorText(err, 'Не удалось открыть оплату. Проверь соединение и попробуй ещё раз.'));
        }
    });

    document.getElementById('buyPermanentCardBtn')?.addEventListener('click', async e => {
        e.preventDefault();
        const btn = e.target;
        if (btn.dataset.processing === 'true') return;
        btn.dataset.processing = 'true';
        const origText = btn.textContent;
        log('клик бессрочная карта', true, state.user, { hike_date: hikeDate });
        const stopSpinner = startSpinner(btn);
        try {
            const { url } = await initPayment({
                userId: state.user?.id,
                firstName: state.user?.first_name,
                lastName: state.user?.last_name,
                username: state.user?.username,
                hikeDate, hikeTitle, cardType: 'permanent'
            });
            stopSpinner();
            closePopup();
            rememberCardPayment({ hikeDate, hikeTitle });
            openLink(url, 'оплата бессрочной карты', true);
        } catch (err) {
            stopSpinner();
            console.error('initPayment error:', err);
            btn.textContent = origText;
            btn.dataset.processing = 'false';
            alert(paymentErrorText(err, 'Не удалось открыть оплату. Проверь соединение и попробуй ещё раз.'));
        }
    });

    document.getElementById('cardTicketSupportBtn')?.addEventListener('click', e => {
        e.preventDefault();
        haptic();
        log('зачёт билета — написать в поддержку', true, state.user, { hike_date: hikeDate });
        openLink('https://t.me/hellointelligent', 'поддержка зачёт билета', true);
    });
}

let currentDropdownHikeDate = null;
export function closeParticipantDropdown() {
    const existing = document.querySelector('.participant-dropdown.show');
    if (existing) {
        existing.remove();
        currentDropdownHikeDate = null;
    }
}

export async function toggleParticipantDropdown(counterElement, hikeDate) {
    const existing = document.querySelector('.participant-dropdown.show');
    if (existing && currentDropdownHikeDate === hikeDate) {
        closeParticipantDropdown();
        return;
    }
    closeParticipantDropdown();
    haptic();

    // список не ждёт профили: показываем сразу (участники – из кэша нашего сервера, он уже загружен слайдером),
    // а кликабельность профилей добавляем, когда они придут
    const withTimeout = (p, ms) => Promise.race([p, new Promise(r => setTimeout(() => r(null), ms))]);
    const profilesP = Object.keys(state.profiles).length === 0
        ? loadAllProfiles().then(pr => { if (pr) state.profiles = pr; }).catch(e => console.error('Failed to load profiles', e))
        : null;

    const showHikeIntents = canAnswerHikeIntent(state.user);
    let participants = null;
    try {
        if (showHikeIntents && feedGoingFromFb[hikeDate]) {
            participants = feedGoingList[hikeDate];
        } else if (showHikeIntents) {
            const fresh = await fetchGoingFromServer([hikeDate], true);
            participants = fresh?.[hikeDate] || null;
        } else {
            participants = (await fetchGoingFromServer([hikeDate]))?.[0] || null;
        }
    } catch (e) {}
    if (!participants) {
        try { participants = await withTimeout(loadAllParticipants(hikeDate), 4000); } catch (e) { console.error('Failed to load participants', e); }
    }
    participants = participants || [];
    // за время загрузки человек мог закрыть шторку или открыть другой список
    if (document.querySelector('.participant-dropdown.show') || !counterElement.isConnected) return;
    const dropdown = document.createElement('div');
    dropdown.className = 'participant-dropdown';
    dropdown.style.maxHeight = '250px';
    dropdown.style.overflowY = 'auto';

    dropdown.addEventListener('wheel', (e) => e.stopPropagation());
    dropdown.addEventListener('touchstart', (e) => e.stopPropagation());
    dropdown.addEventListener('touchmove', (e) => e.stopPropagation());

    if (participants.length === 0) {
        dropdown.innerHTML = '<div data-app-copy="copy_280d06fad6c7f0dc900d" class="participant-dropdown-item" style="justify-content:center;">Пока никого нет</div>';
    } else {
        participants.forEach(p => {
            const name = p.name || 'Участник';
            const hasProfile = !!state.profiles[p.userId];
            const item = document.createElement('div');
            item.className = 'participant-dropdown-item';
            item.dataset.userId = p.userId;
            item.classList.add('clickable-profile');
            item.style.cursor = 'pointer';

            const avatarClass = 'participant-dropdown-avatar' + (hasProfile ? ' has-profile' : '');
            const placeholder = document.createElement('div');
            placeholder.className = avatarClass + ' placeholder';
            placeholder.textContent = name.charAt(0).toUpperCase();
            if (p.photoUrl) {
                const avatar = document.createElement('img');
                avatar.className = avatarClass;
                avatar.alt = '';
                avatar.addEventListener('error', () => avatar.replaceWith(placeholder), { once: true });
                avatar.src = p.photoUrl;
                item.appendChild(avatar);
            } else {
                item.appendChild(placeholder);
            }
            const nameSpan = document.createElement('span');
            nameSpan.className = 'participant-dropdown-name';
            nameSpan.textContent = name;
            item.appendChild(nameSpan);

            {
                item.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const profile = state.profiles[p.userId];
                    // Гостевой профиль (или неизвестный статус карты) не должен
                    // открываться как платное превью члена клуба.
                    const memberProfile = profile?.guest === false;
                    log('профиль участника из списка', state.userCard.status !== 'active', state.user);
                    closeParticipantDropdown();
                    closeBottomSheet();
                    state.pendingProfileClick = memberProfile ? {
                        userId: p.userId,
                        name: name,
                        photoUrl: p.photoUrl || null
                    } : null;
                    renderProfiles();
                    if (memberProfile) setTimeout(() => {
                        const profileCard = document.querySelector(`.profile-card[data-user-id="${p.userId}"]`);
                        if (profileCard) {
                            profileCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
                            profileCard.classList.add('highlight-pulse');
                            setTimeout(() => profileCard.classList.remove('highlight-pulse'), 2000);
                        }
                    }, 500);
                });
            }

            dropdown.appendChild(item);
        });
    }

    const container = counterElement.closest('.bottom-sheet-content-wrapper') || document.body;
    const containerRect = container.getBoundingClientRect();
    const elementRect = counterElement.getBoundingClientRect();
    const top = elementRect.bottom - containerRect.top + container.scrollTop;
    const right = containerRect.right - elementRect.right;

    dropdown.style.position = 'absolute';
    dropdown.style.top = top + 'px';
    dropdown.style.right = right + 'px';
    dropdown.style.width = counterElement.offsetWidth + 'px';
    dropdown.style.zIndex = '1001';
    container.appendChild(dropdown);
    if (showHikeIntents && participants.length) fillParticipantHikeIntents(dropdown, hikeDate);

    setTimeout(() => dropdown.classList.add('show'), 10);
    currentDropdownHikeDate = hikeDate;
    // профили пришли позже списка – делаем участников с профилем кликабельными
    profilesP?.then(() => {
        dropdown.querySelectorAll('.participant-dropdown-item[data-user-id]').forEach(it => {
            if (!state.profiles[it.dataset.userId]) return;
            it.classList.add('clickable-profile');
            it.style.cursor = 'pointer';
            it.querySelector('.participant-dropdown-avatar')?.classList.add('has-profile');
        });
    });

    const closeHandler = e => {
        if (!dropdown.contains(e.target) && e.target !== counterElement) {
            closeParticipantDropdown();
            document.removeEventListener('click', closeHandler);
        }
    };
    setTimeout(() => document.addEventListener('click', closeHandler), 0);
    log('участники', state.userCard.status !== 'active', state.user, { hike_date: hikeDate });
}

let currentLeaderDropdown = null;
export function closeLeaderDropdown() {
    if (currentLeaderDropdown) {
        currentLeaderDropdown.remove();
        currentLeaderDropdown = null;
    }
}

export function showLeaderDropdown(leaderElement, leaderData) {
    closeLeaderDropdown();
    const dropdown = document.createElement('div');
    dropdown.className = 'participant-dropdown';
    dropdown.style.width = '300px';
    dropdown.style.position = 'fixed';
    dropdown.style.top = '50%';
    dropdown.style.left = '50%';
    dropdown.style.transform = 'translate(-50%, -50%)';
    dropdown.style.zIndex = '9999';
    dropdown.style.backgroundColor = 'rgba(0,0,0,0.9)';
    dropdown.style.border = '1px solid rgba(255,255,255,0.2)';
    dropdown.style.borderRadius = '28px';
    dropdown.style.padding = '20px 0 12px 0';

    const photoUrl = leaderData.username ? `https://t.me/i/userpic/320/${leaderData.username}.jpg` : null;
    const avatarHtml = photoUrl
        ? `<img src="${photoUrl}" class="participant-dropdown-avatar" alt="${leaderData.name}" onerror="this.style.display='none'; this.parentNode.innerHTML='<div class=\'participant-dropdown-avatar placeholder\'>${leaderData.name.charAt(0).toUpperCase()}</div>';">`
        : `<div class="participant-dropdown-avatar placeholder">${leaderData.name.charAt(0).toUpperCase()}</div>`;

    const contactHtml = leaderData.username
        ? `<a href="#" data-url="https://t.me/${leaderData.username}" data-guest="false" class="dynamic-link" style="color: var(--yellow); text-decoration: none;">@${leaderData.username}</a>`
        : '';

    dropdown.innerHTML = `
        <div style="position: relative; padding: 0 20px;"><button class="leader-close-btn" style="position: absolute; top: -12px; right: 12px; background: none; border: none; color: #aaa; font-size: 28px; cursor: pointer; z-index: 10000; line-height: 1;">&times;</button></div>
        <div style="display: flex; flex-direction: column; gap: 12px; padding: 0 20px 16px;">
            <div style="display: flex; align-items: center; gap: 12px;">${avatarHtml}<span style="font-weight: 600; color: white;">${leaderData.name}</span></div>
            <div style="font-size: 14px; color: rgba(255,255,255,0.9);">${leaderData.bio || ''}</div>
            <div style="font-size: 14px;">${contactHtml}</div>
        </div>
    `;
    document.body.appendChild(dropdown);
    setTimeout(() => dropdown.classList.add('show'), 10);

    const closeBtn = dropdown.querySelector('.leader-close-btn');
    if (closeBtn)
        closeBtn.addEventListener('click', e => {
            e.stopPropagation();
            closeLeaderDropdown();
        });

    currentLeaderDropdown = dropdown;
    const closeHandler = e => {
        if (!dropdown.contains(e.target) && e.target !== leaderElement) {
            closeLeaderDropdown();
            document.removeEventListener('click', closeHandler);
        }
    };
    setTimeout(() => document.addEventListener('click', closeHandler), 0);
}

// ==================== ЭКРАН ПОСЛЕ ЗАПИСИ НА ГОРОДСКОЕ СОБЫТИЕ ====================
// Коротко и тепло (вариант В): эмоджи события в круге, «ты с нами», что и когда,
// где встречаемся (после записи адрес открыт) и «есть вопрос?».
function showCityRegistrationSuccess(h) {
    document.querySelector('.city-ticket-overlay')?.remove();
    const escT = t => String(t || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const d = feedDate(h.date);
    const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
    const WD = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
    const when = `${WD[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]}${h.start_time ? ' · ' + h.start_time : ''}`;
    const loc = String(h.location_link || '');
    const locUrl = (loc.match(/\((https?:[^)\s]+)\)/) || loc.match(/https?:\/\/\S+/) || [])[1] || (loc.match(/https?:\/\/\S+/) || [])[0] || '';
    const tgw = window.Telegram?.WebApp;
    const inset = (tgw?.safeAreaInset?.top || 0) + (tgw?.contentSafeAreaInset?.top || 0);

    const overlay = document.createElement('div');
    overlay.className = 'city-ticket-overlay';
    overlay.style.paddingTop = (inset ? inset + 16 : 40) + 'px';
    overlay.innerHTML = `
        <div class="ct-wrap ct-v">
            <div class="ct-circle">${escT(h.emoji || '🏙️')}</div>
            <div data-app-copy="copy_774d76cba8563e56db11" class="ct-big">ты с нами 🤍</div>
            <div class="ct-sub">записали тебя на <b>${escT(h.title)}</b><br>${when}</div>
            <button type="button" class="ct-line" id="ctMap"${locUrl ? '' : ' disabled'}><i>📍</i><span><b data-app-copy="copy_3257c7b33e9ddffec77f">где встречаемся</b><small>${locUrl ? 'адрес теперь открыт для тебя' : 'адрес пришлём ближе к дате'}</small></span>${locUrl ? '<em>›</em>' : ''}</button>
            <button type="button" class="ct-line" id="ctAsk"><i>💬</i><span><b data-app-copy="copy_1dac711458d5bc2fac41">есть вопрос?</b><small data-app-copy="copy_443c587ad47a4642c1c2">напиши – ответим лично</small></span><em>›</em></button>
            <button type="button" class="btn ct-ok" id="ctOk">до встречи</button>
        </div>`;
    document.body.appendChild(overlay);
    requestAnimationFrame(() => overlay.classList.add('is-on'));
    showConfetti({ soft: true });
    log('городское событие: экран после записи', state.userCard?.status !== 'active', state.user, { hike_date: h.date });
    const close = () => { haptic(); overlay.classList.remove('is-on'); setTimeout(() => overlay.remove(), 250); };
    overlay.querySelector('#ctOk').addEventListener('click', close);
    overlay.addEventListener('click', e => { if (e.target === overlay) close(); });
    overlay.querySelector('#ctMap').addEventListener('click', () => { if (locUrl) openLink(locUrl, 'городское событие: адрес на карте', false); });
    overlay.querySelector('#ctAsk').addEventListener('click', () => {
        close();
        const [, mo, dd] = String(h.date).split('-');
        openOnboardingChat(null, null, false, { supportTopic: {
            intro: `напиши вопрос про «${h.title}» – передам организаторам. как только ответят, покажу здесь 🤍`,
            prefix: `[событие ${dd}.${mo} «${h.title}»] `,
        } });
    });
}

// ==================== ЭКРАН ПОСЛЕ РЕГИСТРАЦИИ ====================
export function showRegistrationSuccess(hikeDate, hikeTitle) {
    log('запись подтверждена', state.userCard?.status !== 'active', state.user, { hike_date: hikeDate });
    trackFunnel('booking_success', hikeDate);
    refreshFeedRegistration(hikeDate, true);
    if (sheetActHike) sheetActHike.registered = true;
    window.dispatchEvent(new CustomEvent('club:act', { detail: { type: 'hike_registered', date: hikeDate } }));
    const hikeObj = state.hikesWithTitle.find(h => h.date === hikeDate);
    if (hikeObj && (hikeObj.city === true || hikeObj.city === 'yes')) return showCityRegistrationSuccess(hikeObj);
    if (hikeObj && hikeObj.book_club === true) return;
    openHikeTicket(hikeDate, { fresh: true, title: hikeTitle });
}

// 16.11: билет «ты в деле» – открывается после записи и потом снова: «твой билет» на главной, в «моих записях», в шторке хайка.
// Погоды нет (прогноз не на ту дату), вместо неё – точка сбора; «что взять» – чек-лист прямо в билете
const PACK_BASE = [['copy_56764baadd6f118e3e11', 'вода 1,5 л'], ['copy_e5e581f0112bb23a6cce', 'перекус'], ['copy_82f7d3c74acc1ab34c8c', 'обувь с протекторами']];
const packKey = d => `packChecks:${d}`;
export function openHikeTicket(hikeDate, { fresh = false, title = '', fromBoardingPass = false } = {}) {
    document.querySelector('.reg-ticket-overlay')?.remove();
    const hikeObj = state.hikesWithTitle.find(h => h.date === hikeDate);
    const hikeTitle = title || hikeObj?.title || '';
    if (!fresh) log('открыл билет', state.userCard.status !== 'active', state.user, { hike_date: hikeDate });

    const isExperienced = hasPastBooking() || state.userCard.status === 'active';
    const d = feedDate(hikeDate);
    const whenShort = `${FEED_WD[d.getDay()]}, ${d.getDate()} ${FEED_MONTHS_SHORT[d.getMonth()]}${hikeObj?.start_time ? ' · ' + hikeObj.start_time : ''}`;
    const esc = t => String(t || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const route = hikeObj ? findCatalogRoute(hikeObj) : null;
    const PHONE = '+7 978 549 09 74';
    const boxOk = hikingBoxEnabled(hikeDate) && !!hikeObj;

    const tgw = window.Telegram?.WebApp;
    const inset = (tgw?.safeAreaInset?.top || 0) + (tgw?.contentSafeAreaInset?.top || 0);

    const overlay = document.createElement('div');
    overlay.className = 'reg-ticket-overlay';
    overlay.style.paddingTop = (inset ? inset + 12 : 24) + 'px';
    const footer = `
        <div class="rt-links">
            <button type="button" class="rt-link is-main" id="rtInvite">${fromBoardingPass ? '<span data-app-copy="ticketInvite">позвать +1</span>' : '<span data-app-copy="ticketInviteFriend">позвать друга</span>'}</button>
            <button type="button" class="rt-link" id="rtDone"><span data-app-copy="ticketDone">готово</span></button>
        </div>`;
    overlay.innerHTML = `
        <div class="reg-ticket${fromBoardingPass ? ' rt-boarding-sheet' : ''}">
            ${fromBoardingPass ? '<div class="cs-grab" aria-hidden="true"></div>' : ''}
            <div class="rt-part rt-top">
                <div class="rt-head">
                    <div class="rt-check">✓</div>
                    <div class="rt-head-text">
                        <div class="rt-title"><span data-app-copy="ticketStatus">ты в деле</span></div>
                        <div class="rt-sub"><b>${esc(hikeTitle)}</b> · ${whenShort}</div>
                    </div>
                </div>
            </div>
            <div class="rt-part rt-bot">
                <div class="rt-list">
                    <div class="rt-row">
                        <div class="rt-n is-done">✓</div>
                        <div class="rt-text"><b><span data-app-copy="ticketSaved">записали тебя</span></b><span id="rtCount"><span data-app-copy="copy_f28b66d2075b7b7f707c">до встречи на тропе</span></span></div>
                    </div>
                    ${needsWriteAccess() ? `<button type="button" class="rt-row rt-notify" id="rtNotify">
                        <div class="rt-n"><span data-app-copy="ticketBell">🔔</span></div>
                        <div class="rt-text"><b><span data-app-copy="ticketNotify">разреши нам написать тебе</span></b><span><span data-app-copy="ticketNotifyInfo">пришлём в бот, если по хайку что-то поменяется</span></span></div>
                        <div data-app-copy="copy_547683134baf0f89aaf7" class="rt-chip">включить</div>
                    </button>` : ''}
                    <button type="button" class="rt-row" id="rtChat">
                        <div class="rt-n">2</div>
                        <div class="rt-text"><b>${isExperienced ? '<span data-app-copy="copy_7e3be613e59f5e36209b">загляни в чат хайка</span>' : '<span data-app-copy="copy_45749aeaf4fb29adbd0c">вступи в чат хайка</span>'}</b><span data-app-copy="copy_54d81d3236a9839706c3">такси, детали и обновления – только там</span></div>
                        <div class="rt-go">›</div>
                    </button>
                    <button type="button" class="rt-row" id="rtPack">
                        <div class="rt-n">3</div>
                        <div class="rt-text"><b><span data-app-copy="ticketPack">что взять с собой</span></b><span id="rtPackSub"></span></div>
                        <div class="rt-go" id="rtPackGo">⌄</div>
                    </button>
                    <div class="rt-pack" id="rtPackList" hidden></div>
                    ${hikingBoxRowHtml('rt-box', hikeDate, { paidOnly: !boxOk })}
                    ${hikeObj?.location_link ? `<button type="button" class="rt-row" id="rtPlace">
                        <div class="rt-n">4</div>
                        <div class="rt-text"><b><span data-app-copy="copy_ef773baa141d01d0ffd1">точка сбора</span>${hikeObj.start_time ? ' · ' + esc(hikeObj.start_time) : ''}</b><span>${route ? esc(route.title) + ' · ' : ''}<span data-app-copy="ticketPlace">место встречи на карте</span></span></div>
                        <div data-app-copy="copy_7566e3f4f0a3d1e3e955" class="rt-chip">карта</div>
                    </button>` : ''}
                    <button type="button" class="rt-row" id="rtPhone">
                        <div class="rt-n">5</div>
                        <div class="rt-text"><b><span data-app-copy="ticketPhone">сохрани телефон организатора</span></b><span>${PHONE} · Максим</span></div>
                        <div class="rt-chip" id="rtPhoneChip" data-app-copy="copy_0dae8170890cf83cf3fb">скопировать</div>
                    </button>
                </div>
            </div>
            ${fromBoardingPass ? footer : ''}
        </div>
        ${fromBoardingPass ? '' : `<button type="button" class="btn btn-yellow rt-story" id="rtStory">поделиться в сторис</button>${footer}`}
    `;
    document.body.appendChild(overlay);
    requestAnimationFrame(() => overlay.classList.add('is-on'));
    if (fresh) {
        showConfetti({ soft: true });
        tg?.HapticFeedback?.notificationOccurred?.('success');
    }
    haptic();
    // чек-лист «что взять»: отметки – на телефоне, по дате хайка
    const winter = [10, 11, 0, 1, 2].includes(d.getMonth());
    const packItems = [...PACK_BASE, ...(winter ? [['copy_8b924754849461674578', 'ветровка и тёплая кофта']] : []), ['copy_3c51b645313c58027878', 'фонарик']];
    let packOn = {}; try { packOn = JSON.parse(localStorage.getItem(packKey(hikeDate)) || '{}') || {}; } catch (e) {}
    const paintPack = () => {
        const n = packItems.filter((_, i) => packOn[i]).length;
        const sub = document.getElementById('rtPackSub');
        if (sub) sub.innerHTML = n ? `<span data-app-copy="copy_13b3085ab6cd6d037276">собрано</span> ${n} из ${packItems.length}` : `${packItems.length} пунктов · <span data-app-copy="copy_8f4a201c269c04c08b98">отметь собранное</span>`;
    };
    const packList = document.getElementById('rtPackList');
    packList.innerHTML = packItems.map(([key, t], i) => `<button type="button" class="rt-pk${packOn[i] ? ' is-on' : ''}" data-pk="${i}"><i></i><span data-app-copy="${key}">${esc(t)}</span></button>`).join('')
        + '<button type="button" class="rt-pk-ask" id="rtPackAsk" data-app-copy="copy_5250395adb1a6c513694">спросить помощника, что ещё взять ›</button>';
    paintPack();

    loadAllParticipants(hikeDate).then(pts => {
        const el = document.getElementById('rtCount');
        if (!el) return;
        el.innerHTML = pts.length > 1 ? `ты ${pts.length}-й участник – <span data-app-copy="copy_f28b66d2075b7b7f707c">до встречи на тропе</span>` : '<span data-app-copy="copy_582263d64c4655ab27db">ты первый – скоро подтянутся остальные</span>';
    }).catch(() => {});

    const closeSuccess = () => {
        haptic();
        overlay.classList.remove('is-on');
        setTimeout(() => overlay.remove(), 250);
        // после поздравления – самый понятный момент попросить разрешение на сообщения
        if (fresh) maybeAskNotifications('booking', 400);
    };

    // разрешение писать в бот – прямо в билете: без него человек не попадёт в рассылки и напоминания
    document.getElementById('rtNotify')?.addEventListener('click', async (e) => {
        haptic();
        const row = e.currentTarget;
        const ok = await ensureCanMessage('билет после записи');
        if (!ok) return;
        row.disabled = true;
        row.querySelector('.rt-n').textContent = '✓';
        row.querySelector('.rt-n').classList.add('is-done');
        row.querySelector('.rt-text').innerHTML = '<b data-app-copy="copy_e8c1819568474f9cc991">сообщения включены</b><span data-app-copy="copy_7d5f409862428f7ed048">напишем в бот, если что-то поменяется</span>';
        row.querySelector('.rt-chip')?.remove();
    });
    overlay.querySelector('#rtStory')?.addEventListener('click', () => {
        import('./story.js').then(m => m.openStoryShare(hikeDate, 'после записи'));
    });
    document.getElementById('rtChat').addEventListener('click', () => {
        haptic();
        openLink('https://t.me/yaltahikingchat', 'чат хайка из успешной регистрации', false);
    });
    // хайкинг бокс сразу под «собери рюкзак»: открываем шторку бокса, билет закрываем
    bindHikingBoxRow(overlay.querySelector('.rt-box'), hikeDate, 'записали тебя', () => overlay.remove());
    document.getElementById('rtPack').addEventListener('click', () => {
        haptic();
        const open = packList.hidden;
        packList.hidden = !open;
        document.getElementById('rtPackGo').textContent = open ? '⌃' : '⌄';
    });
    packList.addEventListener('click', e => {
        const pk = e.target.closest('[data-pk]');
        if (pk) {
            haptic();
            const i = pk.dataset.pk;
            packOn[i] = !packOn[i];
            pk.classList.toggle('is-on', !!packOn[i]);
            try { localStorage.setItem(packKey(hikeDate), JSON.stringify(packOn)); } catch (err) {}
            paintPack();
            return;
        }
        if (e.target.closest('#rtPackAsk')) {
            // помощник поверх билета: билет прячем и показываем снова, когда чат закроют
            haptic();
            overlay.style.display = 'none';
            openOnboardingChat('pack');
            setTimeout(() => {
                const watch = setInterval(() => {
                    if (!document.body.contains(overlay)) { clearInterval(watch); return; }
                    if (!document.querySelector('.bot-chat-overlay')) { clearInterval(watch); overlay.style.display = ''; }
                }, 400);
            }, 1500);
        }
    });
    document.getElementById('rtPlace')?.addEventListener('click', () => {
        haptic();
        log('точка сбора из билета', state.userCard.status !== 'active', state.user, { hike_date: hikeDate });
        openLink(hikeObj.location_link, 'точка сбора из билета', state.userCard.status !== 'active');
    });
    document.getElementById('rtPhone').addEventListener('click', () => {
        haptic();
        const phoneChip = document.getElementById('rtPhoneChip');
        const done = () => { if (phoneChip) setUiCopy(phoneChip, ["copy_322226736ff3dafdf2b4", 'скопировано ✓']); };
        try {
            navigator.clipboard.writeText(PHONE.replace(/\s/g, '')).then(done, done);
        } catch (e) { done(); }
        log('скопировал телефон организатора', state.userCard.status !== 'active', state.user, { hike_date: hikeDate });
    });
    document.getElementById('rtInvite').addEventListener('click', () => {
        haptic();
        const link = `https://t.me/yaltahiking_bot?startapp=hike_${hikeDate}`;
        const text = `пойдём со мной на «${hikeTitle}» ${d.getDate()} ${FEED_MONTHS_GEN[d.getMonth()]}? 🥾`;
        const shareUrl = `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(text)}`;
        log('пригласить друга после записи', state.userCard.status !== 'active', state.user, { hike_date: hikeDate });
        if (tg?.openTelegramLink) tg.openTelegramLink(shareUrl); else window.open(shareUrl, '_blank');
    });
    document.getElementById('rtDone').addEventListener('click', closeSuccess);
    overlay.addEventListener('click', e => { if (e.target === overlay) closeSuccess(); });
}

function regWeatherIcon(code) {
    if (code === 0) return '☀️';
    if (code === 1 || code === 2) return '⛅';
    if (code === 3) return '☁️';
    if (code === 45 || code === 48) return '🌫️';
    if (code >= 51 && code <= 67) return '🌧️';
    if (code >= 71 && code <= 86) return '❄️';
    if (code >= 95) return '⛈️';
    return '🌤️';
}

// ==================== ВЫБОР ХАЙКА (для гостей без карты) ====================
export function showHikePickerSheet() {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const upcoming = (state.hikesWithTitle || [])
        .filter(h => h.date && !isInactiveHike(h) && h.city !== true && h.city !== 'yes' && h.book_club !== true && new Date(h.date) >= today)
        .slice(0, 6);
    if (!upcoming.length) return;

    const pickerOverlay = document.createElement('div');
    pickerOverlay.className = 'bottom-sheet-overlay';
    pickerOverlay.innerHTML = `
        <div class="bottom-sheet hike-picker-sheet">
            <div class="bottom-sheet-handle"></div>
            <div class="hike-slider hike-picker-slider">
                ${upcoming.map(h => `
                    <div class="hike-slide" data-date="${h.date}" data-title="${(h.title || '').replace(/"/g, '&quot;')}">
                        <div class="hike-slide-image-wrap">
                            ${h.image ? `<img src="${h.image}" class="hike-slide-img" alt="" onerror="this.style.display='none'">` : ''}
                            <div class="hike-slide-overlay"></div>
                            <div class="hike-slide-info">
                                <div class="hike-slide-date">${formatDateForDisplay(h.date)}</div>
                                <div class="hike-slide-title">${h.title}</div>
                            </div>
                        </div>
                        <div class="hike-slide-footer">
                            <button data-app-copy="copy_36477f30eadb4628d790" class="btn btn-yellow hike-slide-reg-btn">записаться</button>
                        </div>
                    </div>
                `).join('')}
            </div>
        </div>
    `;
    document.body.appendChild(pickerOverlay);
    requestAnimationFrame(() => {
        pickerOverlay.classList.add('visible');
        pickerOverlay.querySelector('.bottom-sheet')?.classList.add('visible');
    });
    pickerOverlay.addEventListener('click', e => {
        if (e.target.closest('.hike-slide-reg-btn')) {
            const slide = e.target.closest('.hike-slide');
            pickerOverlay.classList.remove('visible');
            pickerOverlay.querySelector('.bottom-sheet')?.classList.remove('visible');
            setTimeout(() => pickerOverlay.remove(), 400);
            showHikeRegisterChoicePopup(slide.dataset.date, slide.dataset.title);
            return;
        }
        if (e.target === pickerOverlay) {
            pickerOverlay.classList.remove('visible');
            pickerOverlay.querySelector('.bottom-sheet')?.classList.remove('visible');
            setTimeout(() => pickerOverlay.remove(), 400);
        }
    });
}

// ==================== ПОКУПКА БИЛЕТА НА ХАЙК ====================
// Для билета оплата и есть запись. Счёт создаётся на сервере (initPayment): у платежа свой InvId,
// привязанный к user_id и дате хайка, и Robokassa на своём ResultURL записывает человека сама –
// даже если он не вернулся в приложение. SuccessURL ведёт назад в приложение (startapp=paid_<дата>).
//
// Статического счёта здесь намеренно нет. По нему оплата приходила без user_id и без даты хайка:
// ResultURL не понимал, кого записывать, а Robokassa не возвращала человека в приложение –
// так остались незаписанными две участницы. Если сервер недоступен, лучше не взять деньги вовсе,
// чем взять их без следа.
const TICKET_PRICE = 1200;
const TICKET_SUPPORT_LINK = 'https://t.me/hellointelligent';
let ticketPurchase = null;

function ticketPaymentPhase(hikeDate) {
    if (ticketPurchase?.hikeDate === hikeDate && ticketPurchase.userId === state.user?.id) return 'creating';
    const pending = readPendingTicket();
    return pending?.hikeDate === hikeDate && Date.now() - pending.ts < TICKET_PENDING_TTL ? 'waiting' : '';
}

function updateTicketPaymentControls(hikeDate, phase) {
    document.querySelectorAll('.swipe-track').forEach(track => {
        if (track.dataset.hikeDate === hikeDate) track.updateTicketPayment?.(phase);
    });
}

async function startTicketPurchase(hikeDate, hikeTitle, logLabel) {
    if (ticketPurchase) return;
    const hike = state.hikesWithTitle.find(h => h.date === hikeDate);
    if (!hike || isInactiveHike(hike)) { refreshBottomSheetIfOpen(); return; }
    ticketPurchase = { hikeDate, userId: state.user?.id };
    updateTicketPaymentControls(hikeDate, 'creating');
    log(logLabel, true, state.user, { hike_date: hikeDate });

    let payUrl = '', payErr = null;
    try {
        const data = await initPayment({
            userId: state.user?.id,
            firstName: state.user?.first_name,
            lastName: state.user?.last_name,
            username: state.user?.username,
            hikeDate, hikeTitle, cardType: 'ticket'
        });
        // Старая версия Apps Script не знает про билеты и выставит цену карты.
        // Открываем счёт, только если сервер подтвердил тип и сумму билета.
        if (data?.url && data.card_type === 'ticket' && Number(data.amount) === TICKET_PRICE) {
            payUrl = data.url;
        } else {
            log('билет – сервер не подтвердил счёт', true, state.user, { hike_date: hikeDate });
        }
    } catch (err) {
        payErr = err;
        console.error('initPayment (ticket) error:', err);
        log('билет – счёт не создан', true, state.user, { hike_date: hikeDate });
    }

    if (!payUrl) {
        ticketPurchase = null;
        updateTicketPaymentControls(hikeDate, '');
        alert(paymentErrorText(payErr, 'Не удалось открыть оплату. Проверь соединение и попробуй ещё раз – или напиши нам в поддержку: @hellointelligent'));
        return;
    }

    // Запоминаем хайк только теперь, когда счёт точно создан: это подстраховка на случай,
    // если по возврату в приложение не придёт startapp (см. offerPendingTicketRecovery).
    if (hikeDate) {
        pendingTicketMemory = {
            hikeDate, hikeTitle: hikeTitle || '', type: 'ticket', userId: state.user?.id, ts: Date.now()
        };
        resetTicketConfirmation(state.user?.id, hikeDate);
        try {
            localStorage.setItem('pending_reg_celebration', JSON.stringify(pendingTicketMemory));
        } catch (e) {}
    }
    ticketPurchase = null;
    updateTicketPaymentControls(hikeDate, 'waiting');
    watchTicketReturn(hikeDate);
    try {
        log('билет · переход к оплате', true, state.user, { hike_date: hikeDate });
        openLink(payUrl, '', true);
    } catch (error) {
        ticketWatch?.stop();
        clearPendingTicket(hikeDate);
        updateTicketPaymentControls(hikeDate, '');
        alert('Не удалось открыть оплату. Попробуй ещё раз');
    }
}

// Банки (TinkoffPay, SberPay) часто не возвращают в приложение по SuccessURL – человек просто
// переключается обратно в Telegram. Ловим возврат сами: когда приложение снова на экране, тихо
// проверяем запись; как только сервер её создал – показываем экран «ты записан».
let ticketWatch = null;
function watchTicketReturn(hikeDate) {
    if (!hikeDate || !state.user?.id) return;
    if (ticketWatch) ticketWatch.stop();
    const started = Date.now();
    let timer = null, busy = false, stopped = false;
    const check = async () => {
        if (stopped || busy || document.visibilityState !== 'visible') return;
        if (Date.now() - started > 30 * 60 * 1000 || readPendingTicket()?.hikeDate !== hikeDate) return stop();
        busy = true;
        try {
            const registered = await isRegisteredFor(hikeDate);
            if (stopped) return;
            if (registered) {
                stop();
                log('вернулся из оплаты сам (без ссылки возврата)', true, state.user, { hike_date: hikeDate });
                confirmTicketPaymentReturn(hikeDate);
                return;
            }
        } catch (e) { /* сеть – попробуем на следующем тике */ }
        busy = false;
    };
    const onShow = () => { if (document.visibilityState === 'visible') check(); };
    function stop() {
        stopped = true;
        clearInterval(timer);
        document.removeEventListener('visibilitychange', onShow);
        window.removeEventListener('focus', onShow);
        window.Telegram?.WebApp?.offEvent?.('activated', onShow);
        if (ticketWatch === watcher) ticketWatch = null;
    }
    document.addEventListener('visibilitychange', onShow);
    window.addEventListener('focus', onShow);
    window.Telegram?.WebApp?.onEvent?.('activated', onShow);
    timer = setInterval(check, 5000);
    const watcher = { stop };
    ticketWatch = watcher;
    check();
}

// Срок хранения контекста быстрого возврата с оплаты.
export const TICKET_PENDING_TTL = 6 * 60 * 60 * 1000;

// Записан ли человек на хайк. Спрашиваем наш сервер (/api/me, лёгкое действие status): он отвечает
// за доли секунды и не зависит от соединения телефона с Firebase – раньше без Firebase экран успеха
// не приходил вовсе. Не ответил сервер – Firebase, тоже не дольше 6 с.
async function isRegisteredFor(hikeDate) {
    const me = await fetchServerStatus(6000);
    if (me) {
        state._userRegs = { ...(state._userRegs || {}), ...(me.regs || {}) };
        return me.regs?.[hikeDate] === true;
    }
    try {
        const regs = await withTimeout(loadUserRegistrations(state.user?.id), 6000, 'записи');
        return regs?.[hikeDate] === true;
    } catch (e) {
        return false;
    }
}

// Если Robokassa не вернула человека в приложение, предлагаем проверить оплату
// при следующих заходах — иначе оплаченный билет молча теряется.
const TICKET_RECOVERY_TTL = 72 * 60 * 60 * 1000;
let pendingTicketMemory = null;
const ticketConfirmations = new Map();
const confirmedTickets = new Set();

const ticketConfirmationStorageKey = key => `ticket-confirmed:${key}`;

export function hasConfirmedTicketReturn(hikeDate) {
    const userId = state.user?.id;
    if (!userId || !hikeDate) return false;
    const key = `${userId}:${hikeDate}`;
    if (confirmedTickets.has(key)) return true;
    try {
        return localStorage.getItem(ticketConfirmationStorageKey(key)) === '1';
    } catch (error) {
        return false;
    }
}

function resetTicketConfirmation(userId, hikeDate) {
    if (!userId) return;
    const key = `${userId}:${hikeDate}`;
    confirmedTickets.delete(key);
    try { localStorage.removeItem(ticketConfirmationStorageKey(key)); } catch (error) {}
}


function readPendingTicket() {
    try {
        const pending = pendingTicketMemory || JSON.parse(localStorage.getItem('pending_reg_celebration') || 'null');
        if (pending?.userId && String(pending.userId) !== String(state.user?.id)) return null;
        return pending && pending.type === 'ticket' && pending.hikeDate ? pending : null;
    } catch (e) {
        return pendingTicketMemory?.userId === state.user?.id ? pendingTicketMemory : null;
    }
}

function clearPendingTicket(hikeDate) {
    if (hikeDate && readPendingTicket()?.hikeDate !== hikeDate) return;
    pendingTicketMemory = null;
    try { localStorage.removeItem('pending_reg_celebration'); } catch (e) {}
}

// Подстраховка на случай, когда возврата по startapp=paid не случилось.
export function offerPendingTicketRecovery({ force = false } = {}) {
    const pending = readPendingTicket();
    if (!pending) return;

    if (pending.ts && Date.now() - pending.ts > TICKET_RECOVERY_TTL) {
        clearPendingTicket();
        return;
    }

    const index = state.hikesWithTitle.findIndex(h => h.date === pending.hikeDate);
    if (index < 0) {
        clearPendingTicket();
        return;
    }
    if (state.hikeBookingStatus[index]) { confirmTicketPaymentReturn(pending.hikeDate); return; }
    watchTicketReturn(pending.hikeDate);
    if (!force && pending.ts && Date.now() - pending.ts < TICKET_PENDING_TTL) return;
    if (document.querySelector('.modal-overlay') || (!force && document.querySelector('.bottom-sheet-overlay'))) return;

    const title = pending.hikeTitle || state.hikesWithTitle[index].title || '';
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay ticket-recovery-overlay';
    overlay.dataset.hikeDate = pending.hikeDate;
    overlay.innerHTML = `
        <div class="modal-content" style="max-width:360px; text-align:center;">
            <div data-app-copy="copy_9649deffe6a8c47a99de" class="modal-title" style="text-align:center; font-size:20px; color: var(--yellow);">проверим оплату билета?</div>
            <div class="modal-text" style="text-align:center; margin-top:8px;">если оплатил билет за «${title}», проверим подтверждение от платёжной системы</div>
            <button class="btn btn-yellow" id="ticketPaidYesBtn" style="width:100%; margin:16px 0 0;">проверить оплату</button>
            <button class="btn btn-outline" id="ticketPaidNoBtn" style="width:100%; margin:10px 0 0;">не оплатил – отменить</button>
        </div>
    `;
    document.body.appendChild(overlay);

    document.getElementById('ticketPaidYesBtn').addEventListener('click', async () => {
        haptic();
        const button = document.getElementById('ticketPaidYesBtn');
        if (button.disabled) return;
        button.disabled = true;
        setUiCopy(button, ["copy_9e73efeabffc8efa0233", 'проверяем оплату…']);
        document.getElementById('ticketPaidNoBtn').disabled = true;
        log('проверить оплату билета', true, state.user, { hike_date: pending.hikeDate });
        try { await confirmTicketPaymentReturn(pending.hikeDate); }
        finally { overlay.remove(); }
    });
    document.getElementById('ticketPaidNoBtn').addEventListener('click', () => {
        haptic();
        clearPendingTicket();
        ticketWatch?.stop();
        updateTicketPaymentControls(pending.hikeDate, '');
        overlay.remove();
        log('билет не оплачен – отказ от записи', true, state.user, { hike_date: pending.hikeDate });
    });
}

// Compatibility for older callers: only the payment callback may create a ticket booking.
export function completeTicketRegistration(hikeDate) {
    return confirmTicketPaymentReturn(hikeDate);
}

// Возврат из оплаты по ссылке startapp=paid_<дата>. Запись делает сервер по ResultURL Robokassa,
// обычно за несколько секунд после оплаты, – ждём её и показываем экран успеха. Клиент сам никого
// не записывает: иначе любая ручная ссылка вида ?startapp=paid_<дата> давала бы бесплатную запись.
export function confirmTicketPaymentReturn(hikeDate) {
    const key = `${state.user?.id}:${hikeDate}`;
    if (hasConfirmedTicketReturn(hikeDate)) return Promise.resolve(true);
    if (ticketConfirmations.has(key)) return ticketConfirmations.get(key);
    const promise = verifyTicketPaymentReturn(hikeDate).finally(() => {
        ticketConfirmations.delete(key);
    });
    ticketConfirmations.set(key, promise);
    return promise;
}

async function verifyTicketPaymentReturn(hikeDate) {
    if (ticketWatch) ticketWatch.stop(); // вернулся по ссылке – автопроверка больше не нужна
    const userId = state.user?.id;
    const index = state.hikesWithTitle.findIndex(h => h.date === hikeDate);
    const title = index >= 0 ? state.hikesWithTitle[index].title : '';
    if (!userId || !hikeDate) return false;
    updateTicketPaymentControls(hikeDate, 'waiting');

    // ResultURL обычно записывает за несколько секунд: до 8 проверок раз в 2 с, не дольше ~25 с
    let registered = false;
    const deadline = Date.now() + 25000;
    for (let attempt = 0; attempt < 8 && !registered; attempt++) {
        registered = await isRegisteredFor(hikeDate);
        if (registered || Date.now() > deadline || state.user?.id !== userId) break;
        if (attempt < 7) await new Promise(r => setTimeout(r, 2000));
    }

    if (state.user?.id !== userId) return false;
    if (registered) {
        clearPendingTicket(hikeDate);
        const currentIndex = state.hikesWithTitle.findIndex(h => h.date === hikeDate);
        if (currentIndex >= 0) {
            state.hikeBookingStatus[currentIndex] = true;
            try { saveBookingStatusToLocal(); } catch (e) { /* private storage may be unavailable */ }
        }
        document.querySelectorAll('.ticket-recovery-overlay, .ticket-payment-wait-overlay').forEach(overlay => {
            if (overlay.dataset.hikeDate === hikeDate) overlay.remove();
        });
        updateFloatingSheetButtons();
        const cal = document.getElementById('calendarContainer');
        if (cal) renderCalendar(cal);
        log('оплата билета подтверждена сервером', true, state.user, { hike_date: hikeDate });
        markPaymentSeen();
        if (sheetActHike?.date === hikeDate) sheetActHike.registered = true;
        window.dispatchEvent(new CustomEvent('club:act', { detail: { type: 'hike_registered', date: hikeDate } }));
        showRegistrationSuccess(hikeDate, title);
        const key = `${userId}:${hikeDate}`;
        confirmedTickets.add(key);
        try { localStorage.setItem(ticketConfirmationStorageKey(key), '1'); } catch (error) {}
        return true;
    }

    // Сервер запись ещё не создал. Не пугаем человека и не записываем вслепую: подсказываем,
    // что делать. Локальная подстраховка (offerPendingTicketRecovery) остаётся на следующие заходы.
    log('оплата билета не подтверждена сервером', true, state.user, { hike_date: hikeDate });
    if (readPendingTicket()?.hikeDate === hikeDate) watchTicketReturn(hikeDate);
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay ticket-payment-wait-overlay';
    overlay.dataset.hikeDate = hikeDate;
    overlay.innerHTML = `
        <div class="modal-content" style="max-width:360px; text-align:center;">
            <div data-app-copy="copy_151a51d026d7f0a4878d" class="modal-title" style="text-align:center; font-size:20px; color: var(--yellow);">оплату обрабатываем</div>
            <div data-app-copy="copy_6bdd5bf6deb3412ce245" class="modal-text" style="text-align:center; margin-top:8px;">пока не получили подтверждение от платёжной системы. проверь оплату позже или напиши нам, поможем разобраться</div>
            <button class="btn btn-yellow" id="ticketWaitSupportBtn" style="width:100%; margin:16px 0 0;">написать в поддержку</button>
            <button class="btn btn-outline" id="ticketWaitOkBtn" style="width:100%; margin:10px 0 0;">хорошо</button>
        </div>
    `;
    document.body.appendChild(overlay);
    document.getElementById('ticketWaitSupportBtn').addEventListener('click', () => {
        haptic();
        overlay.remove();
        openLink(TICKET_SUPPORT_LINK, 'оплата билета – написать в поддержку', true);
    });
    document.getElementById('ticketWaitOkBtn').addEventListener('click', () => { haptic(); overlay.remove(); });
    return false;
}

// ==================== КОРОТКИЙ БАННЕР ВЫБОРА: БИЛЕТ ИЛИ КАРТА (гость без карты) ====================
// Хайк открыт из приглашения +1 (state.pendingInvite): слайдер записывает по приглашению, без билета
async function registerByInvite(hikeDate, hikeTitle, onClose) {
    const hike = state.hikesWithTitle.find(h => h.date === hikeDate);
    if (hike && hikeTiming(hike).isClosed) { onClose?.(); refreshBottomSheetIfOpen(); return; }
    const inv = state.pendingInvite;
    try {
        const { inviteApi } = await import('../api.js');
        await inviteApi('inviteAccept', { code: inv.code });
    } catch (e) {
        alert(e.message || 'не получилось записаться, попробуй ещё раз');
        if (onClose) onClose();
        return;
    }
    log('+1: записался по приглашению', true, state.user, { hike_date: hikeDate });
    state.pendingInvite = null;
    const idx = state.hikesWithTitle.findIndex(h => h.date === hikeDate);
    if (idx >= 0) { state.hikeBookingStatus[idx] = true; saveBookingStatusToLocal(); }
    document.getElementById('inviteSheetBanner')?.remove();
    updateFloatingSheetButtons();
    showRegistrationSuccess(hikeDate, hikeTitle);
}

async function showHikeRegisterChoicePopup(hikeDate, hikeTitle, onClose, direct = false) {
    const unavailable = () => {
        const hike = state.hikesWithTitle.find(h => h.date === hikeDate);
        return !hike || isInactiveHike(hike) || hikeTiming(hike).isClosed;
    };
    if (unavailable()) { onClose?.(); refreshBottomSheetIfOpen(); return; }
    // по приглашению +1 анкета не нужна – за человека ручается тот, кто его позвал
    if (state.pendingInvite?.date === hikeDate) return registerByInvite(hikeDate, hikeTitle, onClose);
    if (!await requireAdmission({ hikeDate, hikeTitle }, onClose)) return;
    if (unavailable()) { onClose?.(); refreshBottomSheetIfOpen(); return; }
    // места на экране могли прийти из кэша сервера (до 10 с) – перед покупкой сверяемся без кэша.
    // Нет ответа – не мешаем записи (как было раньше).
    if (!passCodeFor(hikeDate)) {
        const fresh = await fetchGoingFromServer([hikeDate], true);
        const list = fresh?.[hikeDate];
        if (Array.isArray(list)) {
            feedSetGoing(hikeDate, list, true);
            if (list.length >= capacityForDate(hikeDate)) {
                log('места закончились перед покупкой билета', true, state.user, { hike_date: hikeDate });
                window._participantCount = list.length;
                updateFloatingSheetButtons();
                const msg = 'места только что закончились 😔 с картой интеллигента можно прийти и сверх мест';
                if (tg?.showAlert) tg.showAlert(msg); else alert(msg);
                if (onClose) onClose();
                return;
            }
        }
    }
    // по свайпу слайдера окно «билет или карта» пропускаем: сразу к оплате билета (про карту есть подпись под слайдером)
    if (direct) { startTicketPurchase(hikeDate, hikeTitle, 'свайп слайдера: купить билет'); return; }
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.innerHTML = `
        <div class="modal-content" style="max-width:360px; text-align:center;">
            <div data-app-copy="copy_62fb63a3e17974a69e56" class="modal-title" style="text-align:center; font-size:20px; color: var(--yellow);">пойти на хайк</div>
            <div data-app-copy="copy_5485acedd11cb5d6ab5c" class="modal-text" style="text-align:center; margin-top:8px;">можешь купить разовый билет или оформить карту интеллигента, чтобы ходить безлимитно – не только на хайки, но и на события в городе</div>
            <button class="btn btn-outline" id="choiceButBtn" style="width:100%; margin:16px 0 0;">купить билет · 🎟️ 1 200 ₽</button>
            <button class="btn btn-yellow" id="choiceCardBtn" style="width:100%; margin:10px 0 0;">узнать о карте</button>
        </div>
    `;
    document.body.appendChild(overlay);
    let handedOff = false;
    const closeBanner = () => {
        overlay.remove();
        if (!handedOff && onClose) onClose();
    };
    overlay.addEventListener('click', (e) => { if (e.target === overlay) { haptic(); closeBanner(); } });
    document.getElementById('choiceButBtn').addEventListener('click', () => {
        haptic();
        handedOff = true;
        closeBanner();
        startTicketPurchase(hikeDate, hikeTitle, 'купить билет на хайк из короткого баннера');
    });
    document.getElementById('choiceCardBtn').addEventListener('click', () => {
        haptic();
        handedOff = true;
        overlay.remove();
        log('узнать о карте из короткого баннера', true, state.user, { hike_date: hikeDate });
        openCardSheet({ source: 'короткий баннер', hikeDate, hikeTitle });
    });
}

// ==================== ПРЕВЬЮ ХАЙКА НА ГЛАВНОЙ (гостевой экран) ====================
export function mountHikePreviewCard(containerId, hike, onRegisterClick) {
    const container = document.getElementById(containerId);
    if (!container || !hike) return null;

    const monthNames = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
    let formattedDate = '';
    if (hike.date) {
        const parts = hike.date.split('-');
        if (parts.length === 3) {
            formattedDate = `${parseInt(parts[2], 10)} ${monthNames[parseInt(parts[1], 10) - 1]}`;
        }
    }

    let tagsHtml = '';
    if (hike.tags && hike.tags.length) {
        tagsHtml = '<div class="bottom-sheet-tags preview-tags">' +
            hike.tags.map(t => `<span class="bottom-sheet-tag">${t}</span>`).join('') +
            '</div>';
    }

    container.innerHTML = `
        <div class="hike-preview-header">
            <div class="hike-preview-date">${formattedDate}</div>
            <div class="hike-preview-title">${hike.title}</div>
        </div>
        ${tagsHtml}
        ${hike.image ? `
        <div class="image-container hike-preview-img-wrap">
            <img src="${hike.image}" class="bottom-sheet-image hike-preview-img" loading="lazy" onerror="this.style.display='none'">
            <div class="participant-counter" id="hikePreviewCounter" style="color: var(--yellow);">
                <span data-app-copy="copy_1fa041d65ab87964907e" class="participant-text" style="color: var(--yellow);">идут</span>
                <span class="participant-count" id="hikePreviewCountVal" style="color: var(--yellow); display: none;">0</span>
                <div class="participant-avatars" id="hikePreviewAvatars"></div>
            </div>
        </div>
        ` : ''}
        <div class="hike-preview-footer">
            <button data-app-copy="copy_68660b0da105c0f2cbfe" class="btn btn-yellow hike-preview-reg-btn">записаться на хайк</button>
        </div>
    `;

    container.querySelector('.hike-preview-reg-btn')?.addEventListener('click', () => {
        haptic();
        if (onRegisterClick) onRegisterClick();
    });

    const updateAvatars = async (participants) => {
        const countEl = container.querySelector('#hikePreviewCountVal');
        const avatarsEl = container.querySelector('#hikePreviewAvatars');
        if (countEl) {
            countEl.style.display = 'none';
            const txt = container.querySelector('#hikePreviewCounter .participant-text');
            if (txt) setUiCopy(txt, participants.length === 0 ? ["copy_b5cd82f4ab4040a84256", 'будь первым на тропе'] : ["copy_1fa041d65ab87964907e", 'идут']);
        }
        if (avatarsEl) {
            avatarsEl.innerHTML = '';
            for (const p of participants.slice(0, 3)) {
                const cachedUrl = await getCachedAvatar(p.userId, p.photoUrl);
                const img = document.createElement('img');
                img.src = cachedUrl || '';
                img.className = 'participant-avatar';
                img.alt = p.name || '';
                img.style.cssText = 'width:28px!important;height:28px!important;border-radius:50%!important;object-fit:cover!important;box-shadow:0 0 0 2px rgba(255,255,255,0.3)!important;';
                img.onerror = function() { this.style.display = 'none'; };
                avatarsEl.appendChild(img);
            }
        }
    };

    const unsub = subscribeToParticipantCount(hike.date, (_count, participants) => {
        updateAvatars(participants);
    });

    return unsub;
}

// ==================== ГЛОБАЛЬНЫЙ ОБРАБОТЧИК ДЛЯ ССЫЛОК ====================
document.addEventListener('click', function(e) {
    const dynamicLink = e.target.closest('.dynamic-link');
    if (dynamicLink) {
        e.preventDefault();
        const url = dynamicLink.getAttribute('data-url');
        const isGuest = dynamicLink.getAttribute('data-guest') === 'true';
        if (url) {
            // в журнале – текст ссылки и куда ведёт, а не просто «ссылка»
            let where = '';
            try { const u = new URL(url); where = u.hostname.replace(/^www\./, '') + (u.hostname === 't.me' ? u.pathname : ''); } catch (err) { where = url.slice(0, 40); }
            const text = (dynamicLink.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40);
            openLink(url, `ссылка: ${text || where}${text ? ` → ${where}` : ''}`, isGuest);
        }
        return;
    }
});

// ---------- новый дизайн: «кто идёт» в шторке ----------
const RD_GRADS = [['#F6B26B', '#E06666'], ['#6FA8DC', '#3D85C6'], ['#93C47D', '#38761D'], ['#C27BA0', '#741B47'], ['#FFD966', '#BF9000'], ['#8E7CC3', '#351C75']];
function rdFillSheetGoing(box, hike, list, isPast) {
    if (!box?.isConnected) return;
    const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const people = (Array.isArray(list) ? list : []).filter(p => p && p.userId);
    const me = String(state.user?.id || '');
    const cap = capacityFor(hike);
    const isCity = hike.city === true || hike.city === 'yes';
    const showCap = !isCity || Number(hike.capacity) > 0;
    const iAmIn = people.some(p => String(p.userId) === me);
    if (!people.length && isPast) { box.remove(); return; }
    const cells = people.slice(0, iAmIn || isPast || people.length >= cap ? 10 : 9).map((p, i) => {
        const g = RD_GRADS[i % RD_GRADS.length];
        const name = String(p.name || '').trim().split(/\s+/)[0] || 'участник';
        const photo = String(p.photoUrl || '');
        return `<div class="rd-sg-cell"><span class="rd-sg-av" style="background:linear-gradient(135deg,${g[0]},${g[1]})">${photo ? `<img src="${esc(photo)}" alt="" onerror="this.remove()">` : ''}${esc(name[0] || '?').toUpperCase()}</span><span class="rd-sg-name">${String(p.userId) === me ? 'ты' : esc(name)}</span></div>`;
    }).join('');
    const free = !isPast && !iAmIn && people.length < cap ? '<div class="rd-sg-cell is-free"><span class="rd-sg-av">+</span><span data-app-copy="copy_4a258b81de80df45edbc" class="rd-sg-name">ты?</span></div>' : '';
    box.innerHTML = `
        <div class="rd-sg-head"><span>${isPast ? 'кто был' : 'кто идёт'}</span>${showCap ? `<b>${people.length} из ${cap}</b>` : `<b>${people.length}</b>`}</div>
        ${people.length || free ? `<div class="rd-sg-grid">${cells}${free}</div>` : ''}
        ${people.length > 10 ? `<div class="rd-sg-more">и ещё ${people.length - 10}</div>` : ''}`;
}

// классика v2 (главная): ближайшая дата-заглушка «готовим хайк» и подписка «сообщить» – тем же листом ожидания
export function nextTeaser() {
    const events = feedEvents({ includeAnnouncement: true });
    const next = feedNearest(events.filter(h => h.title?.trim() || !/🏄/.test(h.emoji || '')));
    if (next) return next.title?.trim() ? null : next;
    const postponedDate = Object.entries(state.hikesData || {})
        .filter(([date, h]) => /^\d{4}-\d{2}-\d{2}$/.test(date) && isPostponed(h))
        .map(([date]) => date).sort().at(-1);
    if (!postponedDate) return null;
    const date = nextHikeMonthWaitlistDate(postponedDate);
    return date.slice(0, 7) >= feedTodayStr().slice(0, 7) ? { date, nextMonth: true } : null;
}
export const isWaitlisted = date => !!feedWaitlist()[date];
export async function toggleTeaserNotify(date, trigger) {
    await feedToggleNotify(date, feedClockContainer || document.createElement('div'), { silentOff: true, trigger });
    return isWaitlisted(date);
}
