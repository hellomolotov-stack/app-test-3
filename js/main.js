import { initCopyEditor } from './ui/copy-editor.js';
// js/main.js
import { applyAdmissionVisitorMode, initAdmission, isAdmissionPilot } from './admission.js';
import { openAdmission } from './ui/admission.js';
import { haptic, openLink, normalizeDate, formatDateForDisplay, parseLinks, mainDiv, subtitle, tg, scrollToElement, showConfetti } from './utils.js';
import { state, loadCachedState, saveCachedState, loadBookingStatusFromLocal, saveBookingStatusToLocal } from './state.js';
import { startAnalytics } from './analytics.js';
import { initFirebase, getDatabase, hikesFromSnapshot, subscribeToHikes, subscribeToRoutes, subscribeToRouteFavorites, loadUserData, loadMetrics, loadFaq, loadPrivileges, loadGuestPrivileges, loadPassInfo, loadGiftContent, loadRandomPhrases, loadLeaders, loadRegistrationsPopup, loadPopupConfig, loadUserRegistrations, loadUpdates, loadMastermindSummaries, loadTestimonials, loadSafety, loadPopups, parseNode } from './firebase.js';
import { log, logAutoSendClick, markPaymentSeen } from './api.js';
import { timeoutSignal, fetchServerStatus } from './net.js';
import { initErrorReporting } from './error-report.js';
import { pingAppUser, maybeShowHomeBanner } from './ui/notify-optin.js';
import { openAdmin } from './ui/admin-entry.js';
import { initClickLog } from './ui/click-log.js';
import { initSheetDrag } from './ui/sheet-drag.js';
import { initTypograph } from './typograph.js';
import { passCodeFor, savePass } from './pass-store.js';
import { initCollapsibleBlocks } from './ui/collapsible.js';
import { ROBOKASSA_LINK, SEASON_CARD_LINK, PERMANENT_CARD_LINK } from './config.js';
import { showAnimatedLoader, hideAnimatedLoader, showBottomNav, setUserInteracted, setManualNav, updateActiveNav, setActiveNav, resetNavActive, cleanupProfileOverlays } from './ui/common.js';
import { renderHome } from './ui/home.js';
import { renderNewcomerPage, renderGuestPrivileges, renderPriv, renderGift, renderPassPage, renderSafetyPage } from './ui/privileges.js';
import { refreshOpenProfilesAfterHikeChange, renderProfiles } from './ui/profiles.js';
import { showBottomSheet, showGuestBookingPopup, showRegistrationSuccess, refreshBottomSheetIfOpen, completeTicketRegistration, confirmTicketPaymentReturn, hasConfirmedTicketReturn, offerPendingTicketRecovery, TICKET_PENDING_TTL } from './ui/calendar.js';
import { mountBotTab, showBotTabHint } from './ui/bot-nudge.js';
import { mountLumen, setLumenContext, setLumenEligibility } from './ui/lumen.js';
import { isLumenPilotUser } from './lumen/config.js';
import { openOnboardingChat } from './ui/chat-entry.js';
import { setCatalogRouteTracks, setIntelligentsiaRoutes, setIntelligentsiaRouteFavorites } from './ui/intelligentsia-routes.js';
import { focusNextUnopenedHike } from './ui/next-hike-link.js';
import { startClubMetricsRefresh } from './club-content.js';
import { startHofLinkScroll, cancelHofLinkScroll, deferHofHomeRender, hofLinkActive, hofLinkGeneration } from './ui/hof-link-scroll.js';

window.userInteracted = false;
window.isPrivPage = false;
// главная сейчас на экране? фоновые перерисовки главной (догрузились данные) не должны уводить с других вкладок
const homeOnScreen = () => !!(document.getElementById('calendarContainer') || document.getElementById('rdHero') || document.querySelector('#mainContent > .loader') || !document.getElementById('mainContent')?.children.length);
// Любое ручное действие отменяет отложенное восстановление старой прокрутки.
let homeScrollGeneration = 0;
let lastHomeScrollInput = 0;
const cancelHomeScrollRestore = () => { homeScrollGeneration++; lastHomeScrollInput = Date.now(); };
for (const type of ['touchstart', 'touchend', 'pointerdown', 'pointerup', 'wheel', 'keydown']) {
    window.addEventListener(type, cancelHomeScrollRestore, { passive: true });
}
let navScrollBound = false;
let navScrollFrame = 0;
// фоновая перерисовка главной (догрузились данные) – без сброса прокрутки: после перехода по ссылке к блоку
// (startapp=hof и т.п.) экран раньше прыгал наверх. Возвращаем позицию после отрисовки и после асинхронных блоков
function renderHomeKeep() {
    if (deferHofHomeRender(renderHomeKeep)) return;
    const hofGeneration = hofLinkGeneration();
    const scrollGeneration = ++homeScrollGeneration;
    const y = window.scrollY;
    renderHome({ preserveLoadedBlocks: true });
    if (hofLinkActive() || Date.now() - lastHomeScrollInput < 1200) return;
    // идёт плавный доскролл по ссылке – он сам пересчитывает цель каждый кадр, не мешаем
    if (window._glideActive) return;
    // недавно доехали по ссылке до блока – после перерисовки держим именно этот блок, а не старую цифру прокрутки
    const keep = window._keepTarget && Date.now() < window._keepTarget.until ? window._keepTarget : null;
    if (keep) {
        const align = () => { if (scrollGeneration !== homeScrollGeneration || !homeOnScreen() || hofLinkActive() || hofGeneration !== hofLinkGeneration()) return; const yy = keep.y(); if (yy != null && Math.abs(window.scrollY - yy) > 4) window.scrollTo(0, yy); };
        requestAnimationFrame(() => requestAnimationFrame(align));
        setTimeout(align, 350);
        setTimeout(align, 900);
        return;
    }
    if (y < 40) return;
    const back = () => { if (scrollGeneration === homeScrollGeneration && homeOnScreen() && !hofLinkActive() && hofGeneration === hofLinkGeneration() && Math.abs(window.scrollY - y) > 4) window.scrollTo(0, y); };
    requestAnimationFrame(() => requestAnimationFrame(back));
    setTimeout(back, 350);
    setTimeout(back, 900);
}
window.isMenuActive = false;

function mountAssistant() {
    if (isLumenPilotUser(state.user)) mountLumen();
    else mountBotTab();
}

function getCurrentTopOffset() {
    if (!tg) return 76;
    const safeTop = tg.contentSafeAreaInset?.top || 0;
    return safeTop + 60;
}

window.toggleShareButton = function(show) {
    let shareBtn = document.getElementById('floatingShareBtn');
    if (show) {
        if (!shareBtn) {
            shareBtn = document.createElement('button');
            shareBtn.id = 'floatingShareBtn';
            shareBtn.textContent = '🔗 отправить другу';
            shareBtn.style.cssText = `
                position: fixed;
                bottom: 90px;
                right: 16px;
                max-width: calc(100% - 32px);
                width: auto;
                padding: 12px 20px;
                background: linear-gradient(180deg, #e8ff4a 0%, #c9ec00 100%);
                color: #000000;
                border: 1px solid rgba(0,0,0,0.07);
                border-radius: 40px;
                font-size: 16px;
                font-weight: 600;
                cursor: pointer;
                z-index: 101;
                box-shadow:
                    inset 0 1px 0 rgba(255,255,255,0.55),
                    inset 0 -2px 0 rgba(0,0,0,0.10),
                    0 3px 10px rgba(0,0,0,0.22),
                    0 1px 2px rgba(0,0,0,0.12);
                transition: box-shadow 0.12s, transform 0.1s;
            `;
            shareBtn.addEventListener('click', () => {
                haptic();
                log('поделиться приглашением новичка', false, state.user);
                const shareUrl = `https://t.me/share/url?url=${encodeURIComponent('https://t.me/yaltahiking_bot?startapp=newcomer')}`;
                tg?.openTelegramLink(shareUrl);
            });
            document.body.appendChild(shareBtn);
        }
        shareBtn.style.display = 'block';
    } else {
        if (shareBtn) shareBtn.style.display = 'none';
    }
};

function setupBottomNav() {
    const navHome = document.getElementById('navHome');
    const navHikes = document.getElementById('navHikes');
    const navProfiles = document.getElementById('navProfiles');
    const navMore = document.getElementById('navMore');
    const popup = document.getElementById('navPopup');
    const popupChat = document.getElementById('popupChat');
    const popupChannel = document.getElementById('popupChannel');
    const popupGift = document.getElementById('popupGift');
    const popupNewcomer = document.getElementById('popupNewcomer');
    const popupPass = document.getElementById('popupPass');
    const popupZapovednik = document.getElementById('popupZapovednik');
    const popupQuestion = document.getElementById('popupQuestion');

    if (!navHome || !navHikes || !navMore || !popup) return;

    const newNavHome = navHome.cloneNode(true);
    const newNavHikes = navHikes.cloneNode(true);
    const newNavProfiles = navProfiles.cloneNode(true);
    const newNavMore = navMore.cloneNode(true);
    navHome.parentNode.replaceChild(newNavHome, navHome);
    navHikes.parentNode.replaceChild(newNavHikes, navHikes);
    navProfiles.parentNode.replaceChild(newNavProfiles, navProfiles);
    navMore.parentNode.replaceChild(newNavMore, navMore);

    const navHomeNew = document.getElementById('navHome');
    const navHikesNew = document.getElementById('navHikes');
    const navProfilesNew = document.getElementById('navProfiles');
    const navMoreNew = document.getElementById('navMore');

    navHomeNew.addEventListener('click', () => {
        haptic(); setUserInteracted(); setManualNav('home');
        cleanupProfileOverlays();
        document.getElementById('floatingCardBtn')?.remove();
        renderHome(); window.scrollTo({ top: 0, behavior: 'smooth' });
        log('главная', state.userCard.status !== 'active', state.user);
        if (popup.classList.contains('show')) popup.classList.remove('show');
        window.isMenuActive = false;
        updateActiveNav();
        window.toggleShareButton(false);
    });
    navHikesNew.addEventListener('click', () => {
        haptic(); setUserInteracted(); setManualNav('hikes');
        cleanupProfileOverlays();
        document.getElementById('floatingCardBtn')?.remove();
        renderHome();
        setLumenContext({ screen: 'route', scenario: 'route' });
        setTimeout(() => {
            const calendar = document.getElementById('calendarContainer');
            if (calendar) {
                const topOffset = getCurrentTopOffset();
                const rect = calendar.getBoundingClientRect();
                const scrollTop = window.pageYOffset || document.documentElement.scrollTop;
                const targetY = rect.top + scrollTop - topOffset;
                window.scrollTo({ top: targetY, behavior: 'smooth' });
            }
        }, 150);
        log('календарь', state.userCard.status !== 'active', state.user);
        if (popup.classList.contains('show')) popup.classList.remove('show');
        window.isMenuActive = false;
        updateActiveNav();
        window.toggleShareButton(false);
    });
    navProfilesNew.addEventListener('click', () => {
        haptic(); setUserInteracted(); setManualNav('profiles');
        setLumenContext({ screen: 'profiles', scenario: 'profiles' });
        cleanupProfileOverlays();
        document.getElementById('floatingCardBtn')?.remove();
        renderProfiles();
        log('профили', state.userCard.status !== 'active', state.user);
        if (popup.classList.contains('show')) popup.classList.remove('show');
        window.isMenuActive = false;
        updateActiveNav();
        window.toggleShareButton(false);
    });
    navMoreNew.addEventListener('click', (e) => {
        e.stopPropagation(); haptic();
        if (popup.classList.contains('show')) {
            popup.classList.remove('show');
            window.isMenuActive = false;
        } else {
            popup.classList.add('show');
            window.isMenuActive = true;
            setLumenContext({ screen: 'menu', scenario: 'menu' });
        }
        log('меню', state.userCard.status !== 'active', state.user);
        updateActiveNav();
    });

    // пункты шторки вешаем один раз: setupBottomNav вызывается при каждой перерисовке
    if (!popup.dataset.wired) {
        popup.dataset.wired = '1';
        popupChat.addEventListener('click', (e) => { e.preventDefault(); haptic(); setUserInteracted(); openLink('https://t.me/yaltahikingchat', 'чат клуба', state.userCard.status !== 'active'); popup.classList.remove('show'); window.isMenuActive = false; updateActiveNav(); window.toggleShareButton(false); });
        popupChannel.addEventListener('click', (e) => { e.preventDefault(); haptic(); setUserInteracted(); openLink('https://t.me/yaltahiking', 'канал клуба', state.userCard.status !== 'active'); popup.classList.remove('show'); window.isMenuActive = false; updateActiveNav(); window.toggleShareButton(false); });
        popupGift?.addEventListener('click', (e) => { e.preventDefault(); haptic(); setUserInteracted(); log('меню: подарить карту', state.userCard.status !== 'active', state.user); import('./ui/card-sheet.js').then(m => m.openCardSheet({ source: 'меню', gift: true })); popup.classList.remove('show'); window.isMenuActive = false; updateActiveNav(); window.toggleShareButton(false); });
        popupNewcomer.addEventListener('click', (e) => { e.preventDefault(); haptic(); setUserInteracted(); renderNewcomerPage(state.userCard.status !== 'active'); popup.classList.remove('show'); window.isMenuActive = false; updateActiveNav(); window.toggleShareButton(true); });
        popupPass?.addEventListener('click', (e) => { e.preventDefault(); haptic(); setUserInteracted(); renderPassPage(state.userCard.status !== 'active'); popup.classList.remove('show'); window.isMenuActive = false; updateActiveNav(); window.toggleShareButton(false); });
        popupZapovednik?.addEventListener('click', (e) => { e.preventDefault(); haptic(); setUserInteracted(); import('./ui/zapovednik.js').then(m => m.openZapovednikGuide('меню')); popup.classList.remove('show'); window.isMenuActive = false; updateActiveNav(); window.toggleShareButton(false); });
        const popupSafety = document.getElementById('popupSafety');
        if (popupSafety) {
            popupSafety.addEventListener('click', (e) => { e.preventDefault(); haptic(); setUserInteracted(); renderSafetyPage(state.userCard.status !== 'active'); popup.classList.remove('show'); window.isMenuActive = false; updateActiveNav(); window.toggleShareButton(false); });
        }
        if (popupQuestion) {
            popupQuestion.addEventListener('click', (e) => { e.preventDefault(); haptic(); setUserInteracted(); openLink('https://t.me/hellointelligent', 'написать организатору', state.userCard.status !== 'active'); popup.classList.remove('show'); window.isMenuActive = false; updateActiveNav(); window.toggleShareButton(false); });
        }

        // плитки разделов: прокрутка к блоку главной (свёрнутый блок раскрываем)
        const JUMP_TARGETS = {
            calendar: () => document.getElementById('calendarContainer'),
            bookings: () => document.getElementById('calendarContainer'),
            weather: () => document.getElementById('weatherBlock'),
            mastermind: () => document.getElementById('mastermindSummariesCard'),
            metrics: () => document.querySelector('.metrics-header')?.closest('.card-container'),
            updates: () => document.querySelector('.updates-container'),
            circle: () => document.querySelector('.lv-net')?.closest('.card-container') || document.getElementById('circleBlock'),
        };
        const closeMenu = () => { popup.classList.remove('show'); window.isMenuActive = false; updateActiveNav(); };
        popup.querySelectorAll('[data-jump]').forEach(tile => {
            tile.addEventListener('click', () => {
                haptic(); setUserInteracted();
                const key = tile.dataset.jump;
                log('меню: ' + tile.textContent.trim(), state.userCard.status !== 'active', state.user);
                closeMenu();
                window.toggleShareButton(false);
                const onHome = !!document.getElementById('cardBlock');
                if (!onHome) { cleanupProfileOverlays(); document.getElementById('floatingCardBtn')?.remove(); setManualNav('home'); renderHome(); updateActiveNav(); }
                scrollToWhenReady(() => {
                    const el = JUMP_TARGETS[key]?.();
                    if (el && el.classList.contains('is-collapsed')) el.querySelector('.blk-toggle')?.click();
                    return el;
                }, { delay: onHome ? 50 : 300 });
            });
        });
        // в меню показываем только разделы, которые есть на главной у этого человека
        const refreshTiles = () => popup.querySelectorAll('[data-jump]').forEach(tile => {
            const onHome = !!document.getElementById('cardBlock');
            tile.hidden = onHome && !JUMP_TARGETS[tile.dataset.jump]?.();
        });
        popup._refreshTiles = refreshTiles;
        // шапка меню (вариант А, 09.11): твоя карта – тап открывает привилегии (без карты – шторку карты)
        const refreshMe = () => {
            const owner = state.userCard.status === 'active';
            const img = document.getElementById('nsMeImg'), name = document.getElementById('nsMeName'), sub = document.getElementById('nsMeSub');
            if (!img) return;
            img.src = owner && state.userCard.cardUrl ? state.userCard.cardUrl : 'assets/card-front.jpg';
            img.classList.toggle('is-grey', !owner);
            name.textContent = owner ? String(state.user?.first_name || 'привет').split(' ')[0] : 'клубная карта';
            sub.textContent = owner ? `карта интеллигента · ${Number(state.userCard.hikes || 0)} ${(n => { const a = n % 10, b = n % 100; return a === 1 && b !== 11 ? 'хайк' : a >= 2 && a <= 4 && (b < 12 || b > 14) ? 'хайка' : 'хайков'; })(Number(state.userCard.hikes || 0))}` : 'узнать о карте интеллигента';
        };
        popup._refreshMe = refreshMe;
        // пока меню открыто – страница под ним не листается (класс show ставят и снимают в разных местах – следим за ним)
        new MutationObserver(() => {
            const on = popup.classList.contains('show');
            document.documentElement.classList.toggle('menu-lock', on);
        }).observe(popup, { attributes: true, attributeFilter: ['class'] });
        popup.addEventListener('touchmove', e => { if (!e.target.closest('.ns-panel')) e.preventDefault(); }, { passive: false });
        document.getElementById('nsMe')?.addEventListener('click', () => {
            haptic(); setUserInteracted(); closeMenu(); window.toggleShareButton(false);
            log('меню: моя карта', state.userCard.status !== 'active', state.user);
            if (state.userCard.status === 'active') import('./ui/privileges.js').then(m => m.renderPriv());
            else import('./ui/card-sheet.js').then(m => m.openCardSheet({ source: 'меню' }));
        });
        popup.querySelectorAll('[data-act]').forEach(tile => tile.addEventListener('click', () => {
            haptic(); setUserInteracted(); closeMenu(); window.toggleShareButton(false);
            log('меню: ' + tile.textContent.trim(), state.userCard.status !== 'active', state.user);
            if (tile.dataset.act === 'badges') {
                // «все значки» – та же коллекция, что открывается из блока значков на главной
                if (!document.getElementById('cardBlock')) { cleanupProfileOverlays(); setManualNav('home'); renderHome(); updateActiveNav(); }
                let n = 0; const t = setInterval(() => { const b = document.querySelector('[data-mya-all]'); if (b || ++n > 40) { clearInterval(t); b?.click(); } }, 150);
            }
            if (tile.dataset.act === 'summary') import('./ui/mm-reader.js').then(m => m.openMmReader()).catch(() => {});
        }));
        popup.addEventListener('click', (e) => { if (e.target === popup) closeMenu(); });
    }
    navMoreNew.addEventListener('click', () => { popup._refreshTiles?.(); popup._refreshMe?.(); const pn = popup.querySelector('.ns-panel'); if (pn) { pn.style.transform = ''; pn.style.transition = ''; pn.querySelector('.ns-grab')?.style.setProperty('--pull', '0'); } });

    document.addEventListener('click', (e) => {
        if (popup.classList.contains('show') && !navMoreNew.contains(e.target) && !popup.contains(e.target)) {
            popup.classList.remove('show');
            window.isMenuActive = false;
            updateActiveNav();
        }
    });
    if (!navScrollBound) {
        navScrollBound = true;
        window.addEventListener('scroll', () => {
            setUserInteracted();
            if (navScrollFrame) return;
            navScrollFrame = requestAnimationFrame(() => { navScrollFrame = 0; updateActiveNav(); });
        }, { passive: true });
    }
    updateActiveNav();
}

import { uiActions } from './ui/common.js';
uiActions.setupBottomNav = setupBottomNav;

function highlightElement(el) {
    if (!el) return;
    el.style.transition = 'box-shadow 0.5s';
    el.style.boxShadow = '0 0 20px 5px rgba(255,255,255,0.7)';
    setTimeout(() => { el.style.boxShadow = ''; }, 2000);
}

// Скролл к баннеру ЧП на главной + янтарная подсветка под его цвет.
// Ждём появления баннера (он есть только при safety.active), затем пульсируем.
function highlightSafetyBanner({ delay = 400, interval = 100, timeout = 6000 } = {}) {
    const flash = (el) => {
        // не скроллим — баннер вверху, экран не должен двигаться
        el.classList.remove('safety-banner-flash');
        void el.offsetWidth; // перезапуск анимации
        el.classList.add('safety-banner-flash');
        setTimeout(() => el.classList.remove('safety-banner-flash'), 2600);
    };
    setTimeout(() => {
        const el0 = document.getElementById('safetyBanner');
        if (el0) { flash(el0); return; }
        const t0 = Date.now();
        const iv = setInterval(() => {
            const el = document.getElementById('safetyBanner');
            if (el) { clearInterval(iv); flash(el); }
            else if (Date.now() - t0 > timeout) clearInterval(iv);
        }, interval);
    }, delay);
}

// Открываем страницу ЧП и подсвечиваем-мерцаем кнопку скачивания офлайн-чек-листа.
// Ждём, пока кнопка появится в DOM, скроллим к ней и запускаем пульс-анимацию.
function flashSafetyDownload({ delay = 450, interval = 100, timeout = 6000 } = {}) {
    const flash = (el) => {
        scrollToElement(el, getCurrentTopOffset());
        el.classList.remove('safety-download-flash');
        void el.offsetWidth; // перезапуск анимации
        el.classList.add('safety-download-flash');
        setTimeout(() => el.classList.remove('safety-download-flash'), 3400);
    };
    setTimeout(() => {
        const el0 = document.getElementById('safetyDownloadBtn');
        if (el0) { flash(el0); return; }
        const t0 = Date.now();
        const iv = setInterval(() => {
            const el = document.getElementById('safetyDownloadBtn');
            if (el) { clearInterval(iv); flash(el); }
            else if (Date.now() - t0 > timeout) clearInterval(iv);
        }, interval);
    }, delay);
}

// Ждём появления элемента и скроллим к нему. С таймаутом — без вечного setInterval (#4)
// медленный плавный скролл: человек успевает увидеть, что выше есть главная
function glideTo(targetY, duration = 1200) {
    const y0 = window.pageYOffset, dy = targetY - y0, t0 = performance.now();
    const ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    const step = now => {
        const t = Math.min(1, (now - t0) / duration);
        window.scrollTo(0, y0 + dy * ease(t));
        if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
}
// плавный доскролл к движущейся цели: getY() вызывается каждый кадр; касание экрана прерывает
function glideToLive(getY, duration, done) {
    const hofGeneration = hofLinkGeneration();
    const y0 = window.pageYOffset, t0 = performance.now();
    const ease = t => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2); // плавный разгон и плавное торможение
    let stop = false;
    const cancel = () => { stop = true; };
    window.addEventListener('touchstart', cancel, { once: true, passive: true });
    window.addEventListener('wheel', cancel, { once: true, passive: true });
    window._glideActive = true;
    const html = document.documentElement, prev = html.style.scrollBehavior;
    html.style.scrollBehavior = 'auto';
    const step = now => {
        const t = Math.min(1, (now - t0) / duration), target = getY();
        if (stop || target == null || hofGeneration !== hofLinkGeneration()) { finish(); return; }
        window.scrollTo(0, y0 + (target - y0) * ease(t));
        if (t < 1) requestAnimationFrame(step); else finish(true);
    };
    const finish = ok => {
        window._glideActive = false;
        html.style.scrollBehavior = prev;
        window.removeEventListener('touchstart', cancel); window.removeEventListener('wheel', cancel);
        if (ok && done) done();
    };
    requestAnimationFrame(step);
}
const loaderGone = () => { const l = document.getElementById('initial-loader'); return !l || l.classList.contains('fade-out') || l.style.display === 'none'; };

// диплинк на блок главной: после заставки сначала видно верх приложения, затем плавный доскролл к блоку
// По ссылке («календарь» и т.п.): если при входе всплывает окно новых значков – сначала оно,
// прокрутка к нужному блоку – после его закрытия. Нажал в окне «записаться на хайк» – не прокручиваем.
function scrollToWhenReady(getter, opts = {}) {
    cancelHofLinkScroll();
    window.scrollTo(0, 0);
    import('./ui/achievements-popup.js').then(m => m.afterNewAchievements()).catch(() => null)
        .then(r => { if (r !== 'handled') scrollToWhenReadyNow(getter, opts); });
}
function scrollToWhenReadyNow(getter, { pause = 900, interval = 100, timeout = 12000, center = false, glow = '' } = {}) {
    const hofGeneration = hofLinkGeneration();
    const t0 = Date.now();
    let goneAt = 0;
    const iv = setInterval(() => {
        if (hofGeneration !== hofLinkGeneration()) return clearInterval(iv);
        if (Date.now() - t0 > timeout) return clearInterval(iv);
        if (!loaderGone()) return;
        goneAt ||= Date.now();
        if (Date.now() - goneAt < pause) return;
        const el = getter();
        if (!el) return;
        clearInterval(iv);
        // цель считаем заново на каждом кадре: блок может перерисоваться и съехать, пока догружаются данные
        const targetY = () => {
            const e = getter(); if (!e) return null;
            const r = e.getBoundingClientRect();
            const y = center ? r.top + window.pageYOffset - Math.max(getCurrentTopOffset(), (window.innerHeight - r.height) / 2)
                : r.top + window.pageYOffset - getCurrentTopOffset();
            return Math.max(0, Math.min(y, document.documentElement.scrollHeight - window.innerHeight));
        };
        // ждём, пока страница перестанет перестраиваться (цель на месте 3 замера подряд), и едем встроенной плавной
        // прокруткой браузера – она идёт отдельно от загрузки данных и не дёргается, даже если приложение занято
        let prevY = null, same = 0, tries = 0;
        const arrive = () => {
            window._keepTarget = { y: targetY, until: Date.now() + 8000 };
            const drop = () => { window._keepTarget = null; };
            window.addEventListener('touchstart', drop, { once: true, passive: true });
            window.addEventListener('wheel', drop, { once: true, passive: true });
            const cur = getter() || el;
            // своё свечение блока (класс со своей анимацией) вместо общей белой подсветки
            if (glow) { cur.classList.remove(glow); void cur.offsetWidth; cur.classList.add(glow); setTimeout(() => cur.classList.remove(glow), 4200); }
            else highlightElement(cur);
        };
        const go = () => {
            // страница уже спокойна – своя мягкая кривая (разгон и долгое торможение), цель пересчитывается каждый кадр
            glideToLive(targetY, 1300, () => {
                const t = targetY();
                if (t != null && Math.abs(window.scrollY - t) > 4) window.scrollTo({ top: t, behavior: 'smooth' });
                arrive();
            });
        };
        const settle = setInterval(() => {
            if (hofGeneration !== hofLinkGeneration()) return clearInterval(settle);
            const y = targetY();
            same = y != null && prevY != null && Math.abs(y - prevY) < 2 ? same + 1 : 0;
            prevY = y;
            if (same >= 3 || ++tries > 25) { clearInterval(settle); go(); }
        }, 150);
    }, interval);
}

// Ждём, пока в списке хайков появится нужный (main.js шлёт club:hikes-updated при каждом обновлении).
// Раньше здесь была своя подписка на Firebase: без соединения с базой она отдавала пустой список
// и стирала уже загруженные хайки. Возвращает true, если дождались, false – по истечении ms.
function waitForHikes(ready, ms) {
    return new Promise(resolve => {
        let done = false;
        const finish = ok => {
            if (done) return;
            done = true;
            window.removeEventListener('club:hikes-updated', onUpdate);
            clearTimeout(timer);
            resolve(ok);
        };
        const onUpdate = () => { if (ready()) finish(true); };
        const timer = setTimeout(() => finish(!!ready()), ms);
        window.addEventListener('club:hikes-updated', onUpdate);
        if (ready()) finish(true);
    });
}

export function scrollToSurveyBanner() {
    window._keepTarget = null;
    let navigatedFromAchievements = false;
    startHofLinkScroll({
        getTarget: () => document.querySelector('#surveyHost #svBanner'),
        getTopOffset: getCurrentTopOffset,
        ready: import('./ui/achievements-popup.js').then(async m => {
            navigatedFromAchievements = (await m.afterNewAchievements()) === 'handled';
        }),
        isReady: () => !navigatedFromAchievements && loaderGone() && !document.documentElement.classList.contains('sheet-lock'),
        glow: '',
    });
}

// These are fixed examples, never codes from a real gift or a paid invoice.
function giftPreviewDesign(param) {
    if (param === 'giftpreview_letter') return 'letter';
    if (param === 'giftpreview_ribbon') return 'ribbon';
    return null;
}

function handleDeepLink(startParam) {
    if (!startParam) return;
    const preview = giftPreviewDesign(startParam);
    if (preview) {
        import('./ui/gift.js').then(m => m.openGiftPreview(preview));
        return;
    }
    if (startParam === 'admission' && isAdmissionPilot()) {
        openAdmission();
        return;
    }
    if (startParam.startsWith('nudge_')) {
        const keyMap = {
            nudge_firsthike: 'first_hike',
            nudge_day3: 'second_hike_day3',
            nudge_retention: 'retention_48h',
            nudge_payment: 'payment_incomplete',
        };
        const messageKey = keyMap[startParam] || startParam;
        logAutoSendClick(messageKey, state.user);
        log('клик по авто-сообщению', false, state.user, { message_key: messageKey });
        if (startParam === 'nudge_retention') {
            scrollToWhenReady(() => document.getElementById('calendarContainer'));
        } else {
            scrollToWhenReady(() => document.getElementById('cardBlock'));
        }
        return;
    }
    if (startParam.startsWith('card_')) {
        const targetDate = normalizeDate(startParam.substring(5));
        console.log('Deep link card popup target:', targetDate);
        log('открыла попап карты по напоминанию', false, state.user, { hike_date: targetDate });
        const tryShow = () => {
            const hike = state.hikesWithTitle.find(h => h.date === targetDate);
            if (hike) {
                setTimeout(() => showGuestBookingPopup(hike.date, hike.title), 200);
                return true;
            }
            return false;
        };
        if (tryShow()) return;
        waitForHikes(tryShow, 10000);
        return;
    }
    // Возврат из оплаты билета: paid_<дата хайка>. Дата приходит в самой ссылке, поэтому возврат
    // работает и без localStorage (другой webview, очищенный кэш). Запись делает сервер по ResultURL.
    // подарок: даритель вернулся после оплаты / получатель открыл ссылку-подарок
    if (startParam.startsWith('giftpaid_')) {
        const inv = startParam.substring(9).replace(/[^0-9]/g, '');
        setTimeout(() => import('./ui/gift.js').then(m => m.openGiftPaidScreen(inv)), 400);
        return;
    }
    if (startParam.startsWith('gift_')) {
        const code = startParam.substring(5).replace(/[^a-z0-9]/g, '');
        setTimeout(() => import('./ui/gift.js').then(m => m.openGiftReceiveScreen(code)), 400);
        return;
    }
    // ссылка «место сверх лимита» из админки: запись на хайк открыта даже без мест
    if (startParam.startsWith('pass_')) {
        const code = startParam.substring(5).replace(/[^a-z0-9]/g, '');
        setTimeout(() => import('./ui/pass-link.js').then(m => m.openPassLink(code)), 400);
        return;
    }
    // приглашение +1 от владельца карты
    if (startParam.startsWith('inv_')) {
        const code = startParam.substring(4).replace(/[^a-z0-9]/g, '');
        setTimeout(() => import('./ui/invite.js').then(m => m.openInviteScreen(code)), 400);
        return;
    }
    if (startParam.startsWith('paid_')) {
        const paidDate = normalizeDate(startParam.substring(5));
        if (hasConfirmedTicketReturn(paidDate)) return;
        log('вернулась из оплаты билета', true, state.user, { hike_date: paidDate });
        const run = () => confirmTicketPaymentReturn(paidDate);
        // Нужен список хайков, чтобы найти название и обновить кнопки; ждём его как в card_/hike_
        if (state.hikesWithTitle.some(h => normalizeDate(h.date) === paidDate)) {
            setTimeout(run, 400);
            return;
        }
        // хайк ещё не в списке – ждём список (с нашего сервера или из Firebase), но не дольше 8 с:
        // проверка оплаты нужна и без названия хайка
        waitForHikes(() => state.hikesWithTitle.some(h => normalizeDate(h.date) === paidDate), 8000).then(run);
        return;
    }
    if (startParam.startsWith('hike_') && startParam !== 'hike_map') {
        const targetDate = normalizeDate(decodeURIComponent(startParam.substring(5)).split('T')[0]);
        console.log('Deep link hike target:', targetDate);
        const tryShow = () => {
            const targetIndex = state.hikesWithTitle.findIndex(h => normalizeDate(h.date) === targetDate);
            if (targetIndex !== -1) {
                const date = state.hikesWithTitle[targetIndex].date;
                import('./ui/calendar.js').then(m => m.prefetchHikeParticipants(date)).catch(() => {})
                    .then(() => showBottomSheet(targetIndex));
                return true;
            }
            return false;
        };
        if (tryShow()) return;
        waitForHikes(tryShow, 10000);
        return;
    }
    const isGuest = state.userCard.status !== 'active';
    switch (startParam) {
        case 'research_2026':
            import('./ui/research-book.js').then(m => m.openResearchBook());
            break;
        case 'hof':
            // ссылка из поста: t.me/yaltahiking_bot?startapp=hof – плавно к трекеру дыхания, мягкое голубое свечение из-под блока
            log('пришёл к трекеру дыхания по ссылке', isGuest, state.user);
            window._keepTarget = null;
            startHofLinkScroll({
                getTarget: () => document.querySelector('#hofBlock .hof-card'),
                getTopOffset: getCurrentTopOffset,
                ready: import('./ui/achievements-popup.js').then(m => m.afterNewAchievements()),
                isReady: () => loaderGone() && !document.documentElement.classList.contains('sheet-lock'),
            });
            break;
        case 'survey':
            scrollToSurveyBanner();
            break;
        case 'card_offer':
            // из рассылки «новичкам после хайка»: сразу шторка карты со спецпредложением
            log('открыл спецпредложение карты', true, state.user);
            setTimeout(() => import('./ui/card-sheet.js').then(m => m.openCardSheet({ source: 'рассылка' })), 600);
            break;
        case 'buy_card':
            // прямая ссылка из постов: t.me/yaltahiking_bot?startapp=buy_card – сразу шторка покупки карты.
            // у кого карта уже есть – показываем его карту на главной
            if (state.userCard?.status === 'active') {
                scrollToWhenReady(() => document.getElementById('cardBlock'));
            } else {
                log('открыл покупку карты по ссылке', true, state.user);
                setTimeout(() => import('./ui/card-sheet.js').then(m => m.openCardSheet({ source: 'прямая ссылка' })), 600);
            }
            break;
        case 'calendar':
            scrollToWhenReady(() => document.querySelector('#calendarContainer .cf-track')?.parentElement, { center: true });
            break;
        case 'next_hike':
            // Ссылка для поста: https://t.me/yaltahiking_bot?startapp=next_hike
            window.scrollTo({ top: 0, behavior: 'instant' });
            focusNextUnopenedHike({
                gate: import('./ui/achievements-popup.js').then(m => m.afterNewAchievements()),
                ready: () => {
                    const loader = document.getElementById('initial-loader');
                    return loaderGone() && (!loader || getComputedStyle(loader).display === 'none' || Number(getComputedStyle(loader).opacity) < .05);
                }, topOffset: getCurrentTopOffset,
            });
            break;
        case 'hike_map':
        case 'routes':
            // блока «карта хайков» на главной больше нет – ведём к календарю с картой ближайшего хайка
            scrollToWhenReady(() => document.getElementById('calendarContainer'));
            break;
        case 'updates':
            scrollToWhenReady(() => document.querySelector('.updates-container'));
            break;
        case 'summary':
            scrollToWhenReady(() => document.getElementById('mastermindSummariesCard'));
            break;
        case 'card':
            scrollToWhenReady(() => document.getElementById('cardBlock'));
            break;
        case 'nearest': {
            // кнопка бота «ближайший хайк»: сразу шторка ближайшего хайка (не городского события)
            const today = new Date().toISOString().slice(0, 10);
            const idx = state.hikesWithTitle.findIndex(h => h.date >= today && h.cancelled !== true && h.city !== true && h.city !== 'yes' && h.book_club !== true);
            if (idx >= 0) {
                import('./ui/calendar.js').then(m => m.prefetchHikeParticipants(state.hikesWithTitle[idx].date)).catch(() => {})
                    .then(() => showBottomSheet(idx));
            } else scrollToWhenReady(() => document.getElementById('calendarContainer'));
            break;
        }
        case 'ask':
            // кнопка бота «задать вопрос»: чат с поддержкой в приложении
            log('бот: задать вопрос', state.userCard?.status !== 'active', state.user);
            setTimeout(() => openOnboardingChat('support'), 600);
            break;
        case 'bookings':
            scrollToWhenReady(() => document.getElementById('calendarContainer'));
            break;
        case 'newcomer':
            scrollToWhenReady(() => document.querySelector('.btn-newcomer')?.closest('.card-container'));
            break;
        case 'safety':
            highlightSafetyBanner();
            break;
        case 'safety_download':
        case 'checklist':
            window._deepLinkPageChanged = true;
            renderSafetyPage(isGuest);
            flashSafetyDownload();
            break;
        case 'privileges':
            window._deepLinkPageChanged = true;
            if (isGuest) renderGuestPrivileges();
            else renderPriv();
            break;
        case 'profiles':
            window._deepLinkPageChanged = true;
            renderProfiles();
            break;
        case 'ach':
            // ссылка из бота «🏅 посмотреть ачивки» – поп-ап с новыми медалями
            setTimeout(() => import('./ui/achievements-popup.js').then(m => m.maybeShowNewAchievements({ fromLink: true })), 400);
            break;
        case 'zapovednik':
            // ссылка для текстов: t.me/yaltahiking_bot?startapp=zapovednik – инструкция по пропуску в заповедник
            setTimeout(() => import('./ui/zapovednik.js').then(m => m.openZapovednikGuide('ссылка')), 600);
            break;
        case 'pass':
            window._deepLinkPageChanged = true;
            renderPassPage(isGuest);
            break;
        case 'gift':
            window._deepLinkPageChanged = true;
            renderGift(isGuest);
            break;
        case 'support':
            // ответ организаторов в чате поддержки (ссылка из бота «прочитать 💬»)
            setTimeout(() => openOnboardingChat(), 600);
            break;
        case 'bot':
            // старые ссылки из постов («помощник»): раньше сразу открывали чат во весь экран –
            // люди закрывали его и уходили. Теперь главная и подсказка язычка помощника сбоку.
            setTimeout(() => { if (!showBotTabHint()) openOnboardingChat(); }, 1500);
            break;
        case 'admin':
            setTimeout(() => openAdmin(), 400);
            break;
        case 'paid':
            setTimeout(() => {
                let celebData = null;
                try {
                    const pending = localStorage.getItem('pending_reg_celebration');
                    if (pending) {
                        celebData = JSON.parse(pending);
                        // Билет держим в localStorage, пока сервер не подтвердил запись: если оплата
                        // ещё обрабатывается, следующий заход предложит подтвердить (offerPendingTicketRecovery).
                        if (celebData?.type !== 'ticket') localStorage.removeItem('pending_reg_celebration');
                    }
                } catch {}
                // Билет на хайк: запись делает сервер по ResultURL Robokassa. Ждём её и показываем экран успеха.
                // билет (даже давний) проверяем как билет: запись подтверждает только сервер
                if (celebData?.type === 'ticket' && celebData.hikeDate) {
                    confirmTicketPaymentReturn(celebData.hikeDate);
                    return;
                }

                // Оплата карты: «карта твоя» – только после подтверждения сервера (js/ui/payment-return.js)
                import('./ui/payment-return.js').then(m => m.confirmCardPaymentReturn(celebData));
            }, 800);
            break;
        case 'suggest':
            setTimeout(() => {
                const tryHighlight = () => {
                    const cal = document.getElementById('calendarContainer');
                    const btn = document.getElementById('suggestEventBtn');
                    if (cal && btn) {
                        scrollToElement(cal, getCurrentTopOffset());
                        highlightElement(btn);
                        return true;
                    }
                    return false;
                };
                if (!tryHighlight()) {
                    const check = setInterval(() => {
                        if (tryHighlight()) clearInterval(check);
                    }, 100);
                    setTimeout(() => clearInterval(check), 5000);
                }
            }, 300);
            break;
    }
}

// #5: проставить записи владельца карты по последнему снимку хайков
function applyOwnerBookings() {
    if (state.userCard?.status === 'active' && state._userRegs) {
        state.hikesWithTitle.forEach((hike, index) => {
            state.hikeBookingStatus[index] = state._userRegs[hike.date] === true;
        });
    }
}

// Firebase SDK подгружаем сами, после старта приложения: раньше три его файла с серверов Google
// держали весь запуск (из Крыма без VPN – до 10+ секунд), теперь главная рисуется параллельно.
const FIREBASE_SDK = [
    'https://www.gstatic.com/firebasejs/10.8.0/firebase-app-compat.js',
    'https://www.gstatic.com/firebasejs/10.8.0/firebase-database-compat.js',
    'https://www.gstatic.com/firebasejs/10.8.0/firebase-auth-compat.js'
];
function loadScript(src, timeoutMs = 6000) {
    return new Promise((resolve, reject) => {
        const s = document.createElement('script');
        const timer = setTimeout(() => {
            s.remove();
            reject(new Error('Script load timed out'));
        }, timeoutMs);
        s.src = src;
        s.onload = () => { clearTimeout(timer); resolve(); };
        s.onerror = () => { clearTimeout(timer); s.remove(); reject(new Error('Script load failed')); };
        document.head.appendChild(s);
    });
}
let firebaseSdkPromise = null;
function loadFirebaseSdk() {
    if (window.firebase?.database && window.firebase?.auth) return Promise.resolve();
    // app – первым (остальные к нему цепляются), database и auth – параллельно
    firebaseSdkPromise ||= loadScript(FIREBASE_SDK[0])
        .then(() => Promise.all([loadScript(FIREBASE_SDK[1]), loadScript(FIREBASE_SDK[2])]))
        .catch(e => console.error('Firebase SDK load failed', e));
    return firebaseSdkPromise;
}
loadFirebaseSdk(); // стартуем загрузку сразу при запуске модуля

// замеры скорости запуска (08–12.10) сняты: сервер /api/me и /api/boot отвечают до 1 с у ~90% открытий

async function loadAppData() {
    showAnimatedLoader();
    let startupFallbackTimer;
    try {
        loadCachedState();
        applyAdmissionVisitorMode();
        // Do not wait for unrelated content. On an early close use only this account's cache.
        const cachedCard = state.userCard;
        let opened = false;
        const openedOnce = card => {
            if (opened) return;
            opened = true;
            clearTimeout(openTimer);
            window.removeEventListener('pagehide', onExit);
            document.removeEventListener('visibilitychange', onVisibility);
            const isGuestNow = card?.status === 'inactive';
            log('открыл приложение', isGuestNow, state.user);
            // Лист guests хранит только текст действия, поэтому источник и медленную загрузку
            // пишем отдельными событиями – они попадут в ежечасный отчёт.
            const src = tg?.initDataUnsafe?.start_param || '';
            if (/^pin/.test(src)) log('📌 пришёл из закрепа', isGuestNow, state.user);
            else if (src === 'post') log('📝 пришёл из поста', isGuestNow, state.user);
            else if (src === 'story') log('📸 пришёл из сторис', isGuestNow, state.user);
            else if (src) {
                // Never report invitation codes, passes or payment references.
                const key = src === 'next_hike' ? src : src.split('_')[0];
                const names = new Map([['next_hike','ближайший хайк'], ['calendar','календарь'], ['bookings','мои записи'],
                    ['hike','хайк'], ['card','карта'], ['gift','подарок'], ['inv','приглашение'], ['pass','пропуск'],
                    ['paid','возврат из оплаты'], ['giftpaid','оплата подарка'], ['survey','опрос'], ['nudge','напоминание']]);
                const date = src.match(/^(?:hike|card|paid)_(\d{4}-\d{2}-\d{2})/);
                log('пришёл по ссылке · ' + (names.get(key) || 'другой раздел'), isGuestNow, state.user, { hike_date: date?.[1] });
            }
        };
        const onExit = () => openedOnce(cachedCard);
        const onVisibility = () => { if (document.hidden) onExit(); };
        const openTimer = setTimeout(onExit, 1200);
        window.addEventListener('pagehide', onExit);
        document.addEventListener('visibilitychange', onVisibility);
        const hadCache = state.hikesWithTitle.length > 0;
        // Отдельный мгновенный кэш safety — чтобы баннер ЧП рисовался на первом кадре
        try { const sc = localStorage.getItem('safetyCache'); if (sc) state.safety = JSON.parse(sc); } catch (e) {}

        // deep-link из поста Telegram — читаем сразу, чтобы выполнить как можно раньше
        const urlParams = new URLSearchParams(window.location.search);
        let startParam = tg?.initDataUnsafe?.start_param
            || tg?.initData?.start_param
            || urlParams.get('startapp')
            || urlParams.get('start_param')
            || '';
        // кнопка из рассылки админки: bc<id>_<раздел> – отмечаем нажатие для статистики и открываем раздел
        const bcMatch = /^bc([a-z0-9]{4,16})_(.*)$/.exec(startParam);
        if (bcMatch) {
            startParam = bcMatch[2];
            // пришёл из рассылки на хайк: если мест уже нет – покажем баннер «место уже заняли»
            if (startParam.startsWith('hike_')) state.bcHikeDate = decodeURIComponent(startParam.substring(5)).split('T')[0];
            try {
                fetch('/api/bc', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ b: bcMatch[1], initData: tg?.initData || '' }) }).catch(() => {});
            } catch (e) {}
        }
        let firstRenderDone = false;
        let firstRenderWasEmpty = false;
        let deepLinkHandled = false;
        // Deep link выполняем после первого экрана. Возврат из оплаты, хайк, карта, подарок, пропуск
        // и приглашение Firebase не нужен: хватает списка хайков с нашего сервера и статуса из /api/me –
        // их не ждём дольше 4 с. Остальным ссылкам (чат, карта маршрутов) нужна база – ждём Firebase SDK.
        // Раньше все ссылки ждали SDK с серверов Google: на плохой сети – до ~12 с.
        // next_hike нужен только календарь: ни SDK, ни статус карты для прокрутки не требуются.
        const EARLY_LINK = /^(paid|giftpaid_|gift_|card_|pass_|inv_|buy_card$|card_offer$|nudge_|next_hike$|hike_(?!map))/;
        let firebaseReady = false;
        let statusKnown = false;
        const linkStartedAt = Date.now();
        const ensureDeepLink = () => {
            if (deepLinkHandled || !startParam || !firstRenderDone) return;
            const early = !!giftPreviewDesign(startParam) || startParam === 'calendar' || startParam === 'next_hike' || startParam === 'survey' || (EARLY_LINK.test(startParam) && (statusKnown || Date.now() - linkStartedAt > 4000));
            if (!firebaseReady && !early) return;
            deepLinkHandled = true;
            handleDeepLink(startParam);
        };
        if (startParam && EARLY_LINK.test(startParam)) setTimeout(() => ensureDeepLink(), 4100);
        // Ранний рендер главной: как только есть список хайков (из кэша или первого ответа Firebase) —
        // показываем экран и сразу выполняем deep-link, не дожидаясь всех сетевых запросов
        const earlyRenderHome = (allowEmpty = false) => {
            if (firstRenderDone || (!allowEmpty && !state.hikesWithTitle.length)) return;
            clearTimeout(startupFallbackTimer);
            firstRenderWasEmpty = !state.hikesWithTitle.length;
            if (!state.userCard || state.userCard.status === 'loading') {
                state.userCard = { status: 'inactive', hikes: 0, cardUrl: '' };
            }
            state.hikeBookingStatus = loadBookingStatusFromLocal();
            hideAnimatedLoader();
            renderHome();
            // сколько человек ждал главную: с открытия страницы, из кэша или с сети – для поиска тормозов
            setTimeout(() => {
                const sec = performance.now() / 1000;
                const bucket = sec < 2 ? 'до 2 с' : sec < 5 ? '2–5 с' : sec < 10 ? '5–10 с' : 'дольше 10 с';
                log(`загрузка: главная ${bucket} (${hadCache ? 'из кэша' : 'с сети'})`, state.userCard?.status !== 'active', state.user);
            }, 0);
            mountAssistant();
            firstRenderDone = true;
            ensureDeepLink();
        };
        startupFallbackTimer = setTimeout(() => {
            if (firstRenderDone) return;
            window.dispatchEvent(new Event('club:connection-problem'));
            earlyRenderHome(true);
        }, 9000);

        let hikesFromFirebase = false;
        const applyHikes = (newList) => {
            state.hikesList = newList;
            state.hikesData = Object.fromEntries(newList.map(h => [h.date, h]));
            state.hikesWithTitle = newList.filter(h => h.title && h.title.trim() !== '');
            window.dispatchEvent(new Event('club:hikes-updated'));
            refreshOpenProfilesAfterHikeChange();
            applyOwnerBookings(); // #5: переприменить записи владельца при обновлении хайков
            saveCachedState();
            earlyRenderHome(); // показать экран сразу, как пришли хайки (для тех, у кого нет кэша)
            if (firstRenderWasEmpty && newList.length && !window._deepLinkPageChanged && homeOnScreen()) {
                firstRenderWasEmpty = false;
                renderHomeKeep();
            }
        };

        // Быстрый первый запуск: список хайков с нашего сервера (/api/hikes), запрошен ещё в index.html.
        // Применяем всегда, пока не ответил Firebase: раньше при старом списке из памяти телефона ответ
        // сервера отбрасывался, и у кого Firebase не подключается (Android без VPN) новые хайки не появлялись.
        window.__hikesBoot?.then(raw => {
            if (raw && !hikesFromFirebase) applyHikes(hikesFromSnapshot(raw));
        });
        // Firebase так и не ответил – раз в 2 минуты подтягиваем свежий список с сервера
        const hikesPoll = setInterval(() => {
            if (hikesFromFirebase) return clearInterval(hikesPoll);
            fetch('/api/hikes', { cache: 'no-store', signal: timeoutSignal(10000) }).then(r => (r.ok ? r.json() : null)).then(raw => {
                if (raw && !hikesFromFirebase) applyHikes(hikesFromSnapshot(raw));
            }).catch(() => {});
        }, 120000);

        // Статус карты и записи: применяем один раз – из /api/me (наш домен, обычно < 1 с)
        // или из Firebase, смотря кто ответит первым. Firebase остаётся запасным путём.
        let userStatusFrom = '';
        const applyUserStatus = (userData, userRegs, from) => {
            if (userStatusFrom) return;
            userStatusFrom = from;
            state.userCard = userData;
            applyAdmissionVisitorMode();
            statusKnown = true;
            openedOnce(from === 'cache' ? cachedCard : userData);
            setTimeout(() => ensureDeepLink(), 0);
            // _userRegs нужен всем — по нему понятно, ходил ли человек уже на хайк (билет – только на первый).
            // Серверный источник правды → админ может сбросить право, удалив userRegistrations.
            state._userRegs = userRegs || {};
            const lumenHikesCount = Object.values(state._userRegs || {}).filter(value => value === true).length;
            setLumenEligibility({
                firstHikePending: lumenHikesCount === 0,
                hikesCount: lumenHikesCount,
                status: state.userCard.status,
            });
            if (state.userCard.status === 'active') {
                applyOwnerBookings(); // #5
                saveBookingStatusToLocal(); // кэш на следующий запуск, чтобы ранний рендер видел корректный статус
                refreshBottomSheetIfOpen(); // обновить открытый шит если он уже был показан до загрузки _userRegs
                // ранний рендер показал гостевую главную – перерисовываем для владельца карты сразу,
                // не дожидаясь отзывов, саммари и прочего
                if (firstRenderDone && !window._deepLinkPageChanged && homeOnScreen()) renderHomeKeep();
            } else {
                state.hikeBookingStatus = loadBookingStatusFromLocal();
            }
            saveCachedState();
        };
        const myId = state.user?.id;
        const pMe = (window.__meBoot || (tg?.initData && myId ? fetch('/api/me', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ initData: tg.initData }), signal: timeoutSignal(8000)
        }).then(r => (r.ok ? r.json() : null)) : null) || Promise.resolve(null))
            .catch(() => null)
            .then(me => (me && me.card && String(me.uid) === String(myId) ? me : null));
        pMe.then(me => {
            if (!me) return;
            try { applyUserStatus(me.card, me.regs, 'server'); } catch (e) { console.error('me apply', e); }
            // пропуски по личным ссылкам, открытым хоть на другом устройстве (см. pass-store.js)
            try {
                const fresh = Object.entries(me.passes || {}).filter(([date, code]) => passCodeFor(date) !== code);
                fresh.forEach(([date, code]) => savePass(date, code));
                if (fresh.length) {
                    if (firstRenderDone && !window._deepLinkPageChanged && homeOnScreen()) renderHomeKeep();
                    refreshBottomSheetIfOpen();
                }
            } catch (e) { console.error('me passes', e); }
            // личное спецпредложение карты (включает админка «новички») – баннер над меню
            if (me.offer && me.card?.status !== 'active') {
                import('./ui/offer-banner.js').then(m => m.mountOfferBanner(me.offer)).catch(e => console.error('offer banner', e));
            }
        });

        state.catalogRouteTracksLoading = fetch('/api/club-content?routeTracks=1', { signal: timeoutSignal(10000) })
            .then(r => r.ok ? r.json() : null)
            .then(data => {
                if (!Object.keys(data?.tracks || {}).length) return;
                setCatalogRouteTracks({ ...data.tracks, ...state.catalogRouteTracks });
                if (firstRenderDone && homeOnScreen()) renderHomeKeep();
            })
            .catch(error => console.error('route tracks:', error.message))
            .finally(() => { state.catalogRouteTracksLoading = null; });

        // Общие данные главной с CDN (/api/boot, запрошен ещё в index.html) – быстрый старт для
        // новичков без кэша. Применяем, только если Firebase ещё не ответил: он свежее и всё равно
        // придёт следом. Разбор – тот же parseNode, что и для ответов Firebase.
        let firebaseCommonApplied = false;
        // обложки прошедших хайков (календарь «полоса дней», админка) – только из /api/boot
        window.__bootData?.then(raw => { if (raw?.hikePhotos) state.hikePhotos = { ...raw.hikePhotos, ...(state.hikePhotos || {}) }; }).catch(() => {});
        // «анонс без записи» (js/booking-opens.js): время открытия записи – только из /api/boot
        window.__bootData?.then(async raw => {
            if (!raw || !raw.bookingOpens) return;
            const bo = await import('./booking-opens.js');
            const before = JSON.stringify(state.bookingOpens || {});
            bo.setBookingOpens(raw.bookingOpens);
            const rerender = () => { if (document.getElementById('rdHero') || document.querySelector('.cf-wrap')) renderHomeKeep(); };
            if (JSON.stringify(state.bookingOpens) !== before) rerender();
            Object.keys(state.bookingOpens).forEach(d => {
                const at = bo.bookingOpensAt(d), left = at - Date.now();
                // время пришло – просим сервер разослать «открыли запись» (повтор безопасен)
                if (at && left <= 0 && left > -3 * 86400000) fetch(`/api/hikes?open=${d}`).catch(() => {});
                // открытие сегодня, пока приложение открыто – в эту минуту карточка сама становится обычной
                else if (at && left > 0 && left < 12 * 3600000) setTimeout(() => { rerender(); fetch(`/api/hikes?open=${d}`).catch(() => {}); }, left + 1500);
            });
        }).catch(() => {});
        window.__bootData?.then(raw => {
            if (!raw || firebaseCommonApplied) return;
            try {
                const v = key => (key in raw ? parseNode[key](raw[key]) : null);
                const safety = v('safety');
                if (safety) {
                    state.safety = safety;
                    try { localStorage.setItem('safetyCache', JSON.stringify(state.safety)); } catch (e) {}
                    const safetyMenuItem = document.getElementById('popupSafety');
                    if (safetyMenuItem) safetyMenuItem.style.display = state.safety?.active ? '' : 'none';
                }
                const regsPopup = v('registrationsPopup');
                if (regsPopup) state.registrationsPopup = regsPopup;
                const popupConfig = v('popupConfig');
                if (popupConfig) state.popupConfig = { ...state.popupConfig, ...popupConfig };
                state.popupConfig.ticketLink = ROBOKASSA_LINK;
                state.popupConfig.seasonCardLink = SEASON_CARD_LINK;
                state.popupConfig.permanentCardLink = PERMANENT_CARD_LINK;
                const popups = v('popups');
                if (popups) state.popups = popups;
                const keys = { faq: 'faq', privileges: 'privileges', guestPrivileges: 'guestPrivileges',
                    passInfo: 'passInfo', gift: 'giftContent', randomPhrases: 'randomPhrases', leaders: 'leaders',
                    mastermindSummaries: 'mastermindSummaries', testimonials: 'testimonials' };
                Object.entries(keys).forEach(([node, field]) => { const val = v(node); if (val) state[field] = val; });
                saveCachedState();
                // у кого был кэш – главная уже нарисована из него, лишний раз не перерисовываем
                if (!hadCache && firstRenderDone && !window._deepLinkPageChanged && homeOnScreen()) renderHomeKeep();
            } catch (e) { console.error('boot apply', e); }
        });

        // кэш есть – показываем главную сразу, не дожидаясь Firebase SDK
        earlyRenderHome();
        await loadFirebaseSdk();
        initFirebase();
        const database = getDatabase();
        firebaseReady = true;
        if (firstRenderDone) ensureDeepLink();

        if (database) {
            subscribeToHikes((newList) => {
                hikesFromFirebase = true;
                applyHikes(newList);
            });
            subscribeToRoutes(setIntelligentsiaRoutes);
            subscribeToRouteFavorites((favorites) => {
                state.routeFavorites = favorites;
                setIntelligentsiaRouteFavorites(favorites);
            });
        }

        // #2: если в кэше уже есть данные — показываем главную мгновенно, сеть обновит тихо
        earlyRenderHome();

        // Все запросы стартуют сразу, включая записи человека (раньше записи шли отдельным кругом
        // после всех остальных). Применяем в две очереди: сначала то, от чего зависят кнопки и вид
        // главной (карта, записи, настройки попапов, ЧС), потом остальное – как и раньше.
        // Firebase-путь как раньше; ответ /api/me его просто обгоняет (сломался сервер – ждём Firebase)
        const pUserData = loadUserData(state.user?.id);
        const pUserRegs = loadUserRegistrations(state.user?.id).catch(() => null);
        // Ответ Firebase учитываем, только если он знает статус: null – нет соединения или ошибка.
        // Раньше «не знаю» из Firebase приходило мгновенно, обгоняло /api/me, и владелец карты
        // без VPN видел приложение как гость.
        const pFirebaseStatus = Promise.all([pUserData, pUserRegs])
            .then(([userData, regs]) => (userData ? [userData, regs || {}, 'firebase'] : null))
            .catch(() => null);
        const never = new Promise(() => {});
        const pStatus = Promise.race([
            pMe.then(me => (me ? [me.card, me.regs, 'server'] : never)),
            pFirebaseStatus.then(status => status || never),
            // не ответил никто – остаёмся с тем, что было в кэше (нет кэша – гость)
            Promise.all([pMe, pFirebaseStatus]).then(([me, fb]) => (me || fb ? never : [
                ['active', 'inactive'].includes(state.userCard?.status) ? state.userCard : { status: 'inactive', hikes: 0, cardUrl: '' },
                state._userRegs || {}, 'cache'
            ]))
        ]);
        // счётчик хайков считает только сервер (история до приложения + хайки в приложении):
        // если первым ответил Firebase, число под картой подменяем, когда придёт /api/me
        pMe.then(me => {
            const n = Number(me?.card?.hikes) || 0;
            if (!n || !state.userCard || n <= (Number(state.userCard.hikes) || 0)) return;
            state.userCard.hikes = n;
            document.querySelectorAll('.hike-counter .counter-number, #rdMiniCard:not(.is-guest) > span').forEach(el => { el.textContent = n; });
        }).catch(() => {});
        const pRegsPopup = loadRegistrationsPopup();
        const pPopupConfig = loadPopupConfig();
        const pPopups = loadPopups().catch(() => null);
        const pSafety = loadSafety().catch(() => null);
        const pRest = Promise.all([
            loadMetrics(), loadFaq(), loadPrivileges(), loadGuestPrivileges(),
            loadPassInfo(), loadGiftContent(), loadRandomPhrases(), loadLeaders(),
            loadUpdates(), loadMastermindSummaries(), loadTestimonials().catch(() => [])
        ]);

        // ── очередь 1: карта, записи, настройки ──
        const [[userData, userRegs, statusFrom], regsPopup, popupConfig, popups, safety] = await Promise.all([
            pStatus, pRegsPopup, pPopupConfig, pPopups, pSafety
        ]);
        // данные /api/boot больше не нужны, только если Firebase действительно что-то вернул
        firebaseCommonApplied = !!(regsPopup || popupConfig || popups || safety);
        if (safety) state.safety = safety;
        try { localStorage.setItem('safetyCache', JSON.stringify(state.safety)); } catch (e) {}
        const safetyMenuItem = document.getElementById('popupSafety');
        if (safetyMenuItem) safetyMenuItem.style.display = state.safety?.active ? '' : 'none';
        if (regsPopup) state.registrationsPopup = regsPopup;
        if (popupConfig) state.popupConfig = { ...state.popupConfig, ...popupConfig };
        if (popups) state.popups = popups;

        state.popupConfig.ticketLink = ROBOKASSA_LINK;
        state.popupConfig.seasonCardLink = SEASON_CARD_LINK;
        state.popupConfig.permanentCardLink = PERMANENT_CARD_LINK;

        applyUserStatus(userData, userRegs, statusFrom); // если уже применено из /api/me – ничего не делает

        // ── очередь 2: всё остальное ──
        const [metrics, faq, privileges, guestPrivileges, passInfo, giftContent,
               randomPhrases, leaders, updates, mastermindSummaries, testimonials] = await pRest;

        if (metrics) state.metrics = metrics;
        if (faq) state.faq = faq;
        if (privileges) state.privileges = privileges;
        if (guestPrivileges) state.guestPrivileges = guestPrivileges;
        if (passInfo) state.passInfo = passInfo;
        if (giftContent) state.giftContent = giftContent;
        if (randomPhrases) state.randomPhrases = randomPhrases;
        if (leaders) state.leaders = leaders;
        if (updates) state.updates = updates;
        if (mastermindSummaries) state.mastermindSummaries = mastermindSummaries;
        if (testimonials) state.testimonials = testimonials;

        saveCachedState();

        if (tg) {
            tg.expand();
            if (tg.disableVerticalSwipes) tg.disableVerticalSwipes();
            import('./ui/pull-refresh.js').then(m => m.initPullRefresh()).catch(() => {});
            import('./ui/scroll-lock.js').then(m => m.initScrollLock()).catch(() => {});
        }

        // финальный рендер с актуальными данными — пропускаем, если диплинк увёл на другую страницу
        // или человек уже сам ушёл с главной (16.11: из «интеллигентов» выкидывало на главную, когда догружались данные)
        if (!window._deepLinkPageChanged && homeOnScreen()) renderHomeKeep();
        window.toggleShareButton(false);
        if (!firstRenderDone) mountAssistant();

        // если ранний рендер не случился (нет кэша и Firebase не успел) — выполняем deep-link сейчас
        ensureDeepLink();

        // отмечаем открытие в app_users. Разрешение на сообщения при входе не спрашиваем – это
        // перебивало первое впечатление (9 из 16 нажимали «не сейчас»). Спрашиваем после
        // просмотра хайка и после записи (calendar.js). На главной – тихая карточка над меню сразу после загрузки.
        pingAppUser();
        // /api/me не ответил – про спецпредложение спрашиваем Apps Script напрямую
        pMe.then(me => {
            if (!me && state.userCard.status !== 'active') import('./ui/offer-banner.js').then(m => m.mountOfferBanner()).catch(() => {});
        });
        maybeShowHomeBanner(1200);

        // Если оплата билета была, а возврата по startapp=paid не случилось —
        // предлагаем подтвердить оплату. Ждём, пока отработает deep link.
        setTimeout(() => {
            try { offerPendingTicketRecovery(); } catch (e) { console.error(e); }
            // оплатил карту, но подтверждения не дождался – проверим тихо, покажем «карта твоя»
            import('./ui/payment-return.js').then(m => m.offerPendingCardRecovery()).catch(e => console.error(e));
        }, 2500);
        // новый владелец карты: один раз экран «карта твоя» с привилегиями
        setTimeout(() => import('./ui/card-welcome.js').then(m => m.maybeShowCardWelcome()).catch(e => console.error(e)), 3500);

    } catch (e) {
        console.error('Unhandled error in loadData:', e);
        renderHome();
    } finally {
        clearTimeout(startupFallbackTimer);
        hideAnimatedLoader();
    }
}

// Глобальное скрытие нижнего меню при появлении клавиатуры
// Работает для всех input/textarea во всём приложении
let _keyboardHideTimer = null;
document.addEventListener('focusin', (e) => {
    if (e.target.matches('input, textarea')) {
        if (_keyboardHideTimer) { clearTimeout(_keyboardHideTimer); _keyboardHideTimer = null; }
        showBottomNav(false);
    }
});
document.addEventListener('focusout', (e) => {
    if (e.target.matches('input, textarea')) {
        _keyboardHideTimer = setTimeout(() => showBottomNav(true), 200);
    }
});

// Стартуем, как только готов DOM, а не по 'load': тот ждёт фоновую картинку и библиотеку карт,
// и на медленном интернете приложение стояло пустым лишние 10+ секунд.
// Refresh a session that stays open across the completion boundary.
function watchHikeCompletion() {
    const keyAt = now => new Date(now - 15 * 3600000).toISOString().slice(0, 10);
    let key = keyAt(Date.now());
    let timer;
    function tick() {
        clearTimeout(timer);
        const now = Date.now(), nextKey = keyAt(now);
        if (key !== nextKey) {
            key = nextKey;
            if (homeOnScreen()) renderHome();
            if (tg?.initData && state.user?.id) {
                fetch('/api/me', {
                    method: 'POST', headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ initData: tg.initData }), signal: timeoutSignal(8000),
                }).then(r => r.ok ? r.json() : null).then(me => {
                    if (String(me?.uid) !== String(state.user?.id) || !state.userCard || typeof me?.card?.hikes !== 'number') return;
                    state.userCard.hikes = me.card.hikes;
                    document.querySelectorAll('.hike-counter .counter-number, #rdMiniCard:not(.is-guest) > span').forEach(el => { el.textContent = me.card.hikes; });
                    saveCachedState();
                }).catch(() => {});
            }
        }
        timer = setTimeout(tick, Date.parse(nextKey + 'T15:00:00Z') + 86400000 - now + 30);
    }
    document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
    tick();
}

function startApp() {
    state.user = tg?.initDataUnsafe?.user;
    initErrorReporting();
    if (!tg) window.dispatchEvent(new Event('club:connection-problem'));
    startAnalytics();
    // сразу на весь экран: кнопки бота открывают приложение в половину экрана, пока его не развернуть
    try {
        tg?.expand?.();
        // Цвета рамки Телеграма вокруг приложения: без них низ (полоса под приложением) и шапка берут цвета
        // темы Телеграма – в светлой теме это белая полоса под меню. Ставим тёмный фон приложения.
        try { tg?.setBackgroundColor?.('#0A0B09'); } catch (e) {}
        try { tg?.setHeaderColor?.('#0A0B09'); } catch (e) {}
        try { tg?.setBottomBarColor?.('#0A0B09'); } catch (e) {}
        if (tg?.requestFullscreen && !tg.isFullscreen && ['ios', 'android'].includes(tg.platform) && tg.isVersionAtLeast?.('8.0')) tg.requestFullscreen();
    } catch (e) {}
    initAdmission();
    initCollapsibleBlocks();
    initClickLog();
    initSheetDrag();
    initCopyEditor(tg);
    initTypograph(); // без висящих предлогов во всех текстах
    loadAppData();
    startClubMetricsRefresh();
    watchHikeCompletion();
}
const startWhenTelegramReady = () => Promise.resolve(window.__telegramReady).then(startApp);
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startWhenTelegramReady, { once: true });
else startWhenTelegramReady();
