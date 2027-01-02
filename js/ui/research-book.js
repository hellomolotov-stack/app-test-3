import { state } from '../state.js';
import { haptic } from '../utils.js';
import { showBack, hideBack } from './common.js';
import { openCardSheet } from './card-sheet.js';
import { openOnboardingChat } from './chat-entry.js';
import { createResearchInvitation } from './research-invitation.js';
import { continuations, preface, topics, vocation } from './research-content.js';

const ns = 'http://www.w3.org/2000/svg';
const paths = {
    menu: 'M8 6h13M8 12h13M8 18h13M3 6h.1M3 12h.1M3 18h.1',
    mark: 'M6 3h12a1 1 0 0 1 1 1v17l-7-4.4L5 21V4a1 1 0 0 1 1-1Z',
    right: 'M4 12h16m-7-7 7 7-7 7',
    left: 'M20 12H4m7-7-7 7 7 7',
    down: 'm5 9 7 7 7-7',
    up: 'm5 15 7-7 7 7',
    plus: 'M5 12h14M12 5v14',
    minus: 'M5 12h14',
    yes: 'm4 12 5 5L20 6',
    close: 'M5 5l14 14M19 5 5 19',
    next: 'm9 5 7 7-7 7',
    book: 'M12 6c-3-2-6-2-10-1v14c4-1 7-1 10 1 3-2 6-2 10-1V5c-4-1-7-1-10 1v14',
};
function icon(k) {
    const s = document.createElementNS(ns, 'svg'),
        p = document.createElementNS(ns, 'path');
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('aria-hidden', 'true');
    p.setAttribute('d', paths[k]);
    s.append(p);
    return s;
}
function tag(type, cls = '', txt = '') {
    const e = document.createElement(type);
    e.className = cls;
    e.textContent = txt;
    return e;
}
function button(act, txt, cls = '', symbol = '') {
    const e = tag('button', cls, txt);
    e.type = 'button';
    e.dataset.a = act;
    if (symbol) e.prepend(icon(symbol));
    return e;
}
paths.back = 'm15.5 4-8 8 8 8';
paths.lock = 'M7 10V7a5 5 0 0 1 10 0v3M6 10h12q2 0 2 2v7q0 2-2 2H6q-2 0-2-2v-7q0-2 2-2ZM12 14v3';
const titles = ['самостоятельность и поддержка', 'поиск призвания', ...topics];
// Keep the existing local bookmark IDs. Only the display order swaps 01 and 02.
const order = [1, 0, ...topics.map((_, i) => i + 2)];
const serial = n => index(order.indexOf(n));
const parts = ['начало', 'личный опыт', 'наша интерпретация', 'чит-код', 'вопрос к себе'];
const index = (i) => String(i + 1).padStart(2, '0');

function heading(c) {
    if (c >= 2) {
        const words = titles[c].replaceAll(' ', ' ').split(' ');
        const split = Math.max(1, Math.floor(words.length / 2));
        const title = tag('h1', 'hi-title topic-title', words.slice(0, split).join(' ') + ' ');
        title.append(tag('em', '', words.slice(split).join(' ')));
        return title;
    }
    const h = tag('h1', 'hi-title', c ? 'поиск' : 'самостоятельность');
    h.append(tag('br'), tag('em', '', c ? 'призвания' : 'и поддержка'));
    return h;
}

// Индексы из рукописи: 1 — «поиск призвания», 0 — «самостоятельность и поддержка».
const first = 1;
const hasCard = () => state.userCard?.status === 'active';
const readerKey = () =>
    'hi-book-2026:' + (window.Telegram?.WebApp?.initDataUnsafe?.user?.id || state.user?.id || 'guest');
function remembered(key) {
    try {
        return JSON.parse(localStorage.getItem(key)) || {};
    } catch {
        return {};
    }
}
function updateMark(host, place) {
    if (!host) return;
    const marked = place === first || (order.includes(place) && hasCard());
    host.querySelector('.book-block').classList.toggle('marked-place', marked);
    host.querySelector('[data-flow=launch]').setAttribute(
        'aria-label',
        'открыть исследование «человеческий опыт. 2026»' + (marked ? ' и продолжить чтение «' + titles[place] + '»' : ''),
    );
}
function offer(chapter) {
    const research = chapter === 'mastermind'
        ? { kind: 'mastermind' }
        : { kind: 'reading', chapter, title: titles[chapter] };
    openCardSheet({ source: 'человеческий опыт 2026', allowTicket: false, research });
}
export function researchBookHtml() {
    return `<div class="research-book-host" data-role="${hasCard() ? 'member' : 'guest'}">
<section class="book-block" aria-label="исследование клуба">
    <button type="button" class="hardback" data-flow="launch" aria-label="открыть исследование «человеческий опыт. 2026»">
      <span class="bound-volume" aria-hidden="true">
        <span class="backboard"></span>
        <span class="leaves"></span>
        <span class="bookmark"></span>
        <span class="frontboard">
          <span class="printed-art"></span>
          <span class="fibre"></span>
          <span class="hinge"></span>
          <span class="publisher"></span>
          <span class="start-reading"><span data-symbol="book"></span>Открыть</span>
        </span>
      </span>
    </button>
    <div class="access-line for-guest">
      <span>первая тема бесплатно</span><i aria-hidden="true"></i>
      <button type="button" class="more-link" data-flow="get-card">ещё 15 с картой<span data-symbol="next"></span></button>
    </div>
  </section>
 </div>`;
}

export function wireResearchBook() {
    const host = document.querySelector('.research-book-host');
    if (!host || host.dataset.wired) return;
    host.dataset.wired = '1';
    host.querySelectorAll('[data-symbol]').forEach((el) => el.append(icon(el.dataset.symbol)));
    updateMark(host, remembered(readerKey()).last);
    host.querySelector('[data-flow="launch"]').addEventListener('click', () => openResearchBook());
    host.querySelector('[data-flow="get-card"]').addEventListener('click', () => offer());
}

// Все тексты — редакционные фрагменты. Из закрытой ветки принимаем только книжную разметку.
function fragment(html) {
    const t = document.createElement('template');
    t.innerHTML = html;
    for (const el of t.content.querySelectorAll('*')) {
        if (!el.matches('div,span,p,h1,h2,h3,b,em,mark,details,summary,a,ol,li')) {
            el.remove();
            continue;
        }
        for (const attr of Array.from(el.attributes)) {
            if (attr.name === 'class' || (el.tagName === 'OL' && attr.name === 'start')) continue;
            if (
                el.tagName === 'A' &&
                attr.name === 'href' &&
                /^https:\/\/(doi\.org|pubmed\.ncbi\.nlm\.nih\.gov)\//.test(attr.value)
            )
                continue;
            el.removeAttribute(attr.name);
        }
        if (el.tagName === 'A') {
            el.target = '_blank';
            el.rel = 'noopener noreferrer';
        }
    }
    return t.content;
}

async function loadChapter(signal, expanded) {
    const initData = window.Telegram?.WebApp?.initData;
    if (!initData) throw new Error('telegram');
    const response = await fetch('/api/me', {
        method: 'POST',
        cache: 'no-store',
        signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'research_book', initData, expanded }),
    });
    if (response.status === 403) return null;
    if (!response.ok) throw new Error('unavailable');
    const { pages, questions, addition } = await response.json();
    const list = expanded ? addition : [];
    if (!Array.isArray(list) || list.length !== (expanded ? topics.length : 0)) throw new Error('incomplete');
    const result = [{ pages, questions }, vocation, ...list];
    if (!result.every(item => [item?.pages, item?.questions].every(arr =>
        Array.isArray(arr) && arr.length === 5 && arr.every(v => typeof v === 'string' && v.trim())
    ))) throw new Error('chapter');
    return result;
}

// A confirmed payment can return to an open reader or start a new Mini App session.
export function resumeResearch(destination) {
    if (!hasCard() || (destination !== 'mastermind' && !order.includes(destination))) return false;
    const reader = document.querySelector('.research-reader');
    if (reader) reader.dispatchEvent(new CustomEvent('research-activated', { detail: destination }));
    else openResearchBook(destination);
    return true;
}

export function openResearchBook(destination) {
    if (document.querySelector('.research-reader')) return;
    haptic();
    const key = readerKey(),
        origin = document.activeElement;
    const device = tag('div', 'research-reader');
    device.setAttribute('role', 'dialog');
    device.setAttribute('aria-modal', 'true');
    device.setAttribute('aria-label', 'человеческий опыт. 2026');
    const volume = tag('article', 'volume');
    volume.tabIndex = -1;
    const telegram = window.Telegram?.WebApp;
    const exit = button('exit', '', 'research-exit', 'close');
    exit.setAttribute('aria-label', 'закрыть исследование');
    exit.hidden = !!(telegram?.initData && telegram.BackButton);
    exit.addEventListener('click', leave);
    device.append(exit, volume);
    let chapters = [null, vocation];
    let qs = [[], vocation.questions];
    function clearPrivate() {
        chapters = [null, vocation];
        qs = [[], vocation.questions];
    }
    function copy(c, p) {
        const box = tag('div', 'prose');
        box.append(fragment(chapters[c].pages[p]));
        box.querySelectorAll('summary').forEach((el) => {
            el.append(icon('down'));
        });
        if (p === 4) {
            if (c === first) box.querySelector('.question').after(invitation.render());
            box.querySelectorAll('details .n').forEach(label => {
                const n = order[Number(label.textContent) - 1];
                if (n === undefined || n === c) return;
                label.closest('details').append(button('chapter-' + n, locked(n) ? 'читать с картой' : 'открыть наблюдение', 'jumpBack', locked(n) ? 'lock' : 'book'));
            });
        }
        if (p === 3) {
            const save = button('keep-' + c, '', 'keep');
            save.dataset.code = String(c);
            (box.querySelector('.take') || box).append(save);
        }

        return box;
    }
    const reduce = matchMedia('(prefers-reduced-motion:reduce)');
    const named = (el, name) => {
        el.setAttribute('aria-label', name);
        return el;
    };
    function animate(el, from, ms = 260) {
        if (!reduce.matches && el.animate)
            el.animate([from, { opacity: 1, transform: 'none' }], {
                duration: ms,
                easing: 'cubic-bezier(.2,.76,.2,1)',
            });
    }

    const pick = (val, options) => (options.includes(val) ? val : options[0]);
    const v = remembered(key);
    const s = {
        first,
        chapter: first,
        member: hasCard(),
        view: 'home',
        page: 0,
        returnTo: 'home',
        last: pick(v.last, [-1, ...order]),
        lastPage: pick(v.lastPage, [0, 1, 2, 3, 4, 5]),
        tone: pick(v.tone, ['night', 'day', 'warm']),
        face: pick(v.face, ['serif', 'ui']),
        size: pick(v.size, [0, -2, -1, 1, 2]),
        saved: titles.map((_, j) => v.saved?.[j] === true),
        recent: titles.map((_, j) => pick(v.recent?.[j], [-1, 0, 1, 2, 3, 4])),
        offsets: Array.from({ length: titles.length * 6 }, (_, j) => Math.max(0, Math.min(1, Number(v.offsets?.[j]) || 0))),
    };
    let scene, page, overlay, opener, counter, meter, scrollTimer, request;
    // Статус на главной влияет только на подсказку. Сами страницы всегда запрашиваем у сервера.
    const locked = (n) => n !== first && !s.member;
    const hasSaved = () => s.saved.some((saved, n) => saved && !locked(n));
    const invitation = createResearchInvitation({
        key,
        isMember: () => s.member,
        onCard: () => offer('mastermind'),
        onContact() {
            if (readerKey() !== key) return leave();
            if (!s.member) return offer('mastermind');
            const optionalText = invitation.question();
            leave();
            openOnboardingChat(null, null, false, { supportTopic: {
                intro: 'давай подберём хайк для мастермайнда. можно сначала обсудить дату, а вопрос задать уже на встрече. разговор записываем для конспекта клуба',
                draft: 'привет! я хочу прийти на мастермайнд со своим вопросом. на каком хайке его можно обсудить?',
                optionalText,
            } });
        },
        onRead() {
            record();
            s.view = 'related';
            s.returnTo = 'read';
            draw(1);
            save();
        },
    });
    let fromRelated = null;
    let chosen = continuations[0][0];
    function save() {
        const { last, lastPage, tone, face, size, saved, recent, offsets } = s;
        try {
            localStorage.setItem(
                key,
                JSON.stringify({ last, lastPage, tone, face, size, saved, recent, offsets }),
            );
        } catch {}
    }
    function leave() {
        if (!device.isConnected) return;
        record();
        invitation.destroy();
        save();
        clearTimeout(scrollTimer);
        request?.abort();
        window.removeEventListener('pagehide', leave);
        document.removeEventListener('visibilitychange', onVisibility);
        device.remove();
        page = null;
        clearPrivate();
        if (exit.hidden) hideBack();
        const host = document.querySelector('.research-book-host');
        updateMark(host, s.last);
        const target =
            origin?.isConnected && origin !== document.body ? origin : host?.querySelector('[data-flow=launch]');
        target?.focus({ preventScroll: true });
    }
    function back() {
        const sheet = document.querySelector('.cs-overlay');
        if (sheet) {
            sheet.querySelector('.cs-grab')?.click();
            return;
        }
        if (overlay) return dismiss();
        if (request) {
            request.abort();
            return;
        }
        if (s.view === 'home' && !fromRelated) return leave();
        record();
        if (s.view === 'home' && fromRelated) return restoreRelated();
        if (s.view === 'index' || s.view === 'saved' || s.view === 'related') s.view = s.returnTo;
        else s.view = s.view === 'intro' ? 'index' : 'home';
        draw(-1);
        save();
    }
    function onVisibility() {
        if (document.hidden) {
            record();
            save();
            // Не переносим закрытую главу между сеансами и аккаунтами.
            if (chapters[0] || request) leave();
        } else if (readerKey() !== key) leave();
    }
    function notice(message) {
        const el = tag('div', 'book-notice', message);
        el.setAttribute('role', 'status');
        device.querySelector('.book-notice')?.remove();
        device.append(el);
        setTimeout(() => el.remove(), 4500);
        return el;
    }
    async function authorize(expanded) {
        if (request) return false;
        device.querySelector('.book-notice')?.remove();
        const ctrl = new AbortController();
        request = ctrl;
        const timeout = setTimeout(() => ctrl.abort('timeout'), 14000);
        volume.setAttribute('aria-busy', 'true');
        let loading;
        const timer = setTimeout(() => {
            loading = notice('открываем наблюдение…');
        }, 350);
        try {
            const result = await loadChapter(ctrl.signal, expanded);
            if (!device.isConnected || readerKey() !== key || ctrl.signal.aborted) return false;
            s.member = !!result;
            if (!result) {
                clearPrivate();
                if (s.chapter !== first) {
                    s.chapter = first;
                    s.view = 'home';
                }
                draw();
                return false;
            }
            if (expanded) chapters = result;
            else chapters[0] = result[0];
            qs = chapters.map(chapter => chapter.questions);
            return true;
        } catch {
            if (device.isConnected && (!ctrl.signal.aborted || ctrl.signal.reason === 'timeout')) {
                notice('не удалось загрузить тему. попробуй открыть её ещё раз');
            }
            return false;
        } finally {
            clearTimeout(timer);
            clearTimeout(timeout);
            loading?.remove();
            volume.removeAttribute('aria-busy');
            request = null;
        }
    }
    function style() {
        volume.dataset.tone = s.tone;
        volume.dataset.face = s.face;
        volume.style.setProperty('--font-step', [-2, -1, 0, 2, 4][s.size + 2] + 'px');
        device.dataset.theme = s.tone;
        const top = s.view === 'home' || s.view === 'index';
        device.style.setProperty(
            '--reader-top',
            (top
                ? { day: '#d1e7f8', warm: '#f1dfc3', night: '#223b55' }
                : { day: '#fdfdfc', warm: '#f7f0df', night: '#14191f' })[s.tone],
        );
    }
    function aa() {
        const b = named(button('settings', '', 'aa'), 'настройки чтения');
        b.append(tag('span', '', 'А'), tag('span', '', 'А'));
        b.setAttribute('aria-haspopup', 'dialog');
        return b;
    }
    function head() {
        const h = tag('header', 'bar'),
            toIndex = button('index', 'оглавление', '', 'menu');
        const saved = named(button('saved', s.view === 'read' ? '' : 'мои чит-коды', '', 'mark'), 'мои чит-коды');
        const back = (act, title) => button(act, title, 'nav-left', 'back');
        if (s.view === 'home') h.append(toIndex, saved);
        if (s.view === 'read') {
            const tools = tag('div', 'tools');
            tools.append(aa(), saved);
            counter = tag('span', 'counter');
            counter.setAttribute('aria-live', 'polite');
            h.append(back('home', 'к вопросам'), counter, tools);
        }
        if (s.view === 'index' || s.view === 'saved') {
            h.append(
                back('resume', s.returnTo === 'home' ? 'к вопросам' : 'к чтению'),
                s.view === 'index' ? saved : toIndex,
            );
        }
        if (s.view === 'intro') h.append(back('index', 'оглавление'), aa());
        if (s.view === 'related') h.append(back('resume', 'к чтению'), aa());
        return h;
    }
    function paintSaves() {
        scene.querySelectorAll('[data-code]').forEach((b) => {
            const active = s.saved[Number(b.dataset.code)];
            b.setAttribute('aria-pressed', String(active));
            b.replaceChildren(
                icon(active ? 'yes' : 'mark'),
                active ? (s.view === 'saved' ? 'убрать из коллекции' : 'чит-код сохранён') : 'сохранить чит-код',
            );
            named(b, active ? 'убрать из коллекции' : 'сохранить чит-код');
        });
        scene.querySelector('[data-a="saved"]')?.classList.toggle('marked', hasSaved());
    }
    function step(action, name, subtitle) {
        const b = button(action, '', 'step'),
            t = tag('span', '', name);
        t.prepend(tag('small', '', subtitle));
        b.append(t, icon('right'));
        return b;
    }
    function nextChapter() {
        const n = order[order.indexOf(s.chapter) + 1];
        if (n === undefined) return step('index', 'к оглавлению', 'конец наблюдения');
        const b = step(
            'chapter-' + n,
            titles[n],
            locked(n) ? 'дальше с картой интеллигента' : 'следующее наблюдение',
        );
        if (locked(n)) {
            b.classList.add('locked');
            b.lastChild.replaceWith(icon('lock'));
        }
        return b;
    }
    function hero(toc = false) {
        const section = tag('section', 'hero'),
            col = tag('div');
        const jacket = named(button('cover', '', 'jacket'), 'рассмотреть обложку');
        jacket.setAttribute('aria-haspopup', 'dialog');
        if (toc) {
            const name = tag('h1', 'hi-title', 'человеческий');
            name.append(tag('br'), tag('em', '', 'опыт. 2026'));
            const facts = tag('div', 'facts', '12 мастермайндов');
            facts.append(tag('span', '', '5 часов 11 минут записей'));
            col.append(name, facts);
        } else
            col.append(
                tag('div', 'eyebrow', 'наблюдение ' + serial(s.chapter)),
                heading(s.chapter),
                button('all', 'читать подряд', 'primary', 'book'),
            );
        section.append(jacket, col);
        return section;
    }
    function home() {
        const h = tag('div', 'question-head');
        h.append(tag('h2', '', '5 вопросов'), aa());
        const rows = tag('nav', 'questions');
        qs[s.chapter].forEach((title, n) => {
            const b = button('open-' + n, '', 'question-row');
            if (n === s.recent[s.chapter]) {
                b.classList.add('current');
                b.setAttribute('aria-current', 'step');
                named(b, 'продолжить чтение. ' + title);
            }
            b.append(tag('span', 'num', index(n)), tag('span', 'qname', title), icon('next'));
            rows.append(b);
        });
        const f = tag('footer', 'finish');
        f.append(nextChapter());
        if (fromRelated) page.append(button('related', 'к выбору продолжения', 'related-back', 'back'));
        page.append(hero(), h, rows, f);
    }
    function progress(n) {
        s.recent[s.chapter] = n;
        if (counter.dataset.step === String(n)) return;
        counter.dataset.step = String(n);
        counter.textContent = n + 1 + ' из 5';
        Array.from(meter.children).forEach((el, i) => (el.className = i === n ? 'active' : i < n ? 'past' : ''));
    }
    const slot = () => 6 * s.chapter + s.page;
    function record() {
        if (s.view !== 'read') return;
        const max = page.scrollHeight - page.clientHeight;
        s.offsets[slot()] =
            max > 0 ? Math.max(0, Math.min(1, Math.round((10000 * page.scrollTop) / max) / 10000)) : 0;
        if (s.page === 5) {
            const y = page.getBoundingClientRect().top + 54;
            let n = 0;
            page.querySelectorAll('.leaf').forEach((leaf, i) => {
                if (leaf.getBoundingClientRect().top <= y) n = i;
            });
            if (max > 0 && page.scrollTop >= max - 2) n = 4;
            progress(n);
        }
    }
    function reading() {
        s.last = s.chapter;
        s.lastPage = s.page;
        meter = tag('div', 'hairline');
        meter.setAttribute('aria-hidden', 'true');
        for (let i = 0; i < 5; i++) meter.append(tag('span'));
        scene.insertBefore(meter, page);
        const row = tag('footer', 'navrow'),
            p = s.page;
        qs[s.chapter].forEach((question, i) => {
            if (p !== 5 && i !== p) return;
            const leaf = tag('section', 'leaf');
            leaf.append(tag('div', 'eyebrow', parts[i]));
            if (s.chapter !== first || i !== 4) leaf.append(tag('h2', 'prompt', question));
            leaf.append(copy(s.chapter, i));
            page.append(leaf);
        });
        if (s.chapter === first && p >= 4) {
            if (p === 4) page.append(button('open-3', 'вернуться к упражнению', 'related-back'));
            progress(p === 5 ? 0 : p);
            return;
        }
        if (p > 0 && p < 5) row.append(named(button('open-' + (p - 1), '', 'prev', 'left'), 'предыдущий вопрос'));
        row.append(p < 4 ? step('open-' + (p + 1), qs[s.chapter][p + 1], 'следующий вопрос') : nextChapter());
        if (p === 5) page.append(row);
        else scene.append(row);
        progress(p === 5 ? 0 : p);
    }
    function option(act, title, n = '') {
        const b = button(act, title, 'index-row');
        if (n) b.prepend(tag('span', 'ix', n));
        b.append(icon('next'));
        return b;
    }
    function restoreRelated() {
        Object.assign(s, fromRelated, { view: 'related', returnTo: 'read' });
        fromRelated = null;
        draw(-1);
        save();
    }
    function related() {
        const section = tag('section', 'leaf related');
        section.append(tag('h1', 'prompt', 'что тебе сейчас ближе?'));
        if (!s.member) section.append(tag('p', 'eyebrow', 'ещё 15 наблюдений с картой интеллигента'));
        for (const [n, question, teaser] of continuations) {
            const item = tag('details');
            const summary = tag('summary', '', question);
            summary.prepend(tag('span', 'n', serial(n)));
            summary.append(icon('down'));
            item.open = chosen === n;
            item.addEventListener('toggle', () => {
                if (!item.open || !item.isConnected) return;
                chosen = n;
                for (const other of section.querySelectorAll('details')) {
                    if (other !== item) other.open = false;
                }
            });
            const read = button('chapter-' + n, s.member ? 'читать наблюдение ' + serial(n) : 'читать с картой', 'keep');
            item.append(summary, tag('p', '', teaser), read);
            section.append(item);
        }
        page.append(section);
    }
    function appendix() {
        if (s.view === 'intro') {
            const content = fragment(preface),
                title = content.querySelector('h1');
            const section = tag('section', 'leaf');
            title.className = 'preface';
            section.append(tag('div', 'eyebrow', 'вступление'), title, content.querySelector('.prose'));
            const bar = tag('footer', 'navrow');
            bar.append(step('chapter-' + s.first, titles[s.first], 'первое наблюдение'));
            page.append(section, bar);
            return;
        }
        const info = tag('section', 'aux');
        if (s.view === 'index') {
            page.append(hero(true));
            info.append(tag('h2', 'list-name', 'оглавление'), option('intro', 'вступление'));
            order.forEach((n, position) => {
                const b = option('chapter-' + n, titles[n], index(position));
                if (locked(n)) {
                    b.classList.add('locked');
                    named(b, index(position) + ' ' + titles[n] + ', с картой интеллигента');
                    const wrap = tag('span', '', titles[n]);
                    if (position === 1) wrap.append(tag('span', 'gate-note', 'с картой интеллигента'));
                    b.replaceChildren(tag('span', 'ix', index(position)), wrap, icon('lock'));
                }
                if (s.chapter === n) b.setAttribute('aria-current', 'true');
                info.append(b);
            });
        } else {
            info.append(tag('h1', '', 'мои чит-коды'));
            const personal = invitation.collection();
            if (personal) info.append(personal);
            if (!hasSaved() && !personal)
                info.append(
                    tag('p', 'message', 'здесь появятся чит-коды, которые ты сохранишь во время чтения.'),
                    option('code-' + s.chapter, 'к чит-коду этого наблюдения'),
                );
            order.forEach(n => {
                if (!s.saved[n] || !chapters[n] || locked(n)) return;
                const code = copy(n, 3);
                code.prepend(tag('div', 'eyebrow', titles[n]));
                code.append(button('code-' + n, 'к наблюдению', 'jumpBack', 'book'));
                info.append(code);
            });
        }
        page.append(info);
    }
    function draw(direction = 0) {
        clearTimeout(scrollTimer);
        style();
        overlay = null;
        scene = tag('div', 'scene');
        scene.dataset.mode = s.view;
        scene.dataset.chapter = String(s.chapter);
        page = tag('div', 'page stack');
        scene.append(head(), page);
        if (s.view === 'home') home();
        else if (s.view === 'read') reading();
        else if (s.view === 'related') related();
        else appendix();
        paintSaves();
        volume.replaceChildren(scene);
        volume.focus({ preventScroll: true });
        if (s.view === 'read') {
            const thisPage = page,
                fraction = s.offsets[slot()];
            let touched = false;
            const align = () => {
                if (page !== thisPage || touched) return;
                page.scrollTop = fraction * (page.scrollHeight - page.clientHeight);
                record();
            };
            align();
            document.fonts?.ready.then(align);
            for (const type of ['wheel', 'touchstart', 'keydown', 'pointerdown'])
                page.addEventListener(
                    type,
                    () => {
                        touched = true;
                    },
                    { passive: true },
                );
            page.addEventListener(
                'scroll',
                () => {
                    if (page !== thisPage) return;
                    record();
                    if (touched) {
                        clearTimeout(scrollTimer);
                        scrollTimer = setTimeout(save, 300);
                    }
                },
                { passive: true },
            );
        }
        if (direction) animate(page, { transform: 'translateX(' + direction * 16 + 'px)', opacity: 0.4 });
    }
    function syncSettings() {
        const get = (a) => overlay.querySelector('[data-a="' + a + '"]');
        get('smaller').disabled = s.size === -2;
        get('larger').disabled = s.size === 2;
        overlay.querySelectorAll('.ticks i').forEach((e, n) => e.classList.toggle('on', n === s.size + 2));
        overlay.querySelector('.ticks').setAttribute('aria-label', 'размер шрифта ' + (s.size + 3) + ' из 5');
        for (const k of ['day', 'warm', 'night', 'serif', 'ui'])
            get(k).setAttribute('aria-pressed', String(k === s.tone || k === s.face));
    }
    function showDialog(b) {
        opener = b;
        const cover = b.dataset.a === 'cover';
        overlay = tag('div', cover ? 'overlay cover-view' : 'overlay');
        const body = tag('section', cover ? 'big-cover' : 'sheet');
        body.setAttribute('role', 'dialog');
        body.setAttribute('aria-modal', 'true');
        named(body, cover ? 'человеческий опыт. 2026' : 'настройки чтения');
        overlay.append(body);
        if (cover) {
            const jacket = tag('div', 'jacket');
            jacket.setAttribute('role', 'img');
            named(jacket, 'обложка исследования «человеческий опыт. 2026»');
            body.append(jacket, named(button('close', '', 'close', 'close'), 'закрыть обложку'));
        } else {
            const header = tag('header');
            header.append(tag('h2', '', 'настройки чтения'), button('close', 'готово', 'ok'));
            const size = tag('div', 'size-bar'),
                ticks = tag('span', 'ticks');
            ticks.setAttribute('role', 'status');
            for (let i = 0; i < 5; i++) ticks.append(tag('i'));
            size.append(
                named(button('smaller', 'А'), 'уменьшить шрифт'),
                ticks,
                named(button('larger', 'А'), 'увеличить шрифт'),
            );
            const faces = tag('div', 'faces'),
                tones = tag('div', 'tones');
            faces.append(button('serif', 'с засечками'), button('ui', 'системный'));
            for (const [key, label] of [
                ['day', 'день'],
                ['warm', 'бумага'],
                ['night', 'ночь'],
            ]) {
                const choice = named(button(key, label), label);
                const sample = tag('span', 'sample ' + key, 'Аа');
                sample.setAttribute('aria-hidden', 'true');
                choice.prepend(sample);
                tones.append(choice);
            }
            body.append(header, size, faces, tones);
            syncSettings();
        }
        scene.inert = true;
        exit.inert = true;
        volume.append(overlay);
        overlay.querySelector('button').focus({ preventScroll: true });
        if (!cover) animate(body, { transform: 'translateY(95%)', opacity: 1 }, 310);
    }
    function dismiss() {
        overlay.remove();
        overlay = null;
        scene.inert = false;
        exit.inert = false;
        opener.focus({ preventScroll: true });
    }
    volume.addEventListener('keydown', (e) => {
        if (!overlay) return;

        if (e.key === 'Tab') {
            const buttons = overlay.querySelectorAll('button:not(:disabled)'),
                a = buttons[0],
                b = buttons[buttons.length - 1];
            if (e.shiftKey && e.target === a) {
                e.preventDefault();
                b.focus();
            }
            if (!e.shiftKey && e.target === b) {
                e.preventDefault();
                a.focus();
            }
        }
    });
    volume.addEventListener('click', async (e) => {
        if (request) return;
        if (e.target === overlay) {
            dismiss();
            return;
        }
        const b = e.target.closest('[data-a]');
        if (!b || b.disabled) return;
        const a = b.dataset.a,
            n = Number(a.split('-')[1]);
        if (a === 'cover' || a === 'settings') {
            showDialog(b);
            return;
        }
        if (a === 'close') {
            dismiss();
            return;
        }
        if (overlay) {
            const frac = page.scrollTop / Math.max(1, page.scrollHeight - page.clientHeight);
            if (a === 'larger' || a === 'smaller')
                s.size = Math.min(2, Math.max(-2, s.size + (a === 'larger' ? 1 : -1)));
            if (['day', 'night', 'warm'].includes(a)) s.tone = a;
            if (['serif', 'ui'].includes(a)) s.face = a;
            style();
            syncSettings();
            page.scrollTop = frac * (page.scrollHeight - page.clientHeight);
            record();
            save();
            return;
        }
        record();
        if (a.startsWith('keep-')) {
            s.saved[n] = !s.saved[n];
            if (s.view === 'saved') draw();
            else paintSaves();
            save();
            return;
        }

        const restricted = (a.startsWith('chapter-') || a.startsWith('code-')) && n !== first;
        if (a === 'related' && fromRelated) return restoreRelated();
        const wantsSaved = a === 'saved' && s.member && s.saved.some((v, i) => v && i !== first);
        const expanded = wantsSaved ? s.saved.slice(2).some(Boolean) : n >= 2;
        if (restricted || wantsSaved) {
            if (!hasCard() && !s.member) return offer(n);
            if (!(await authorize(expanded))) {
                if (!s.member && restricted && device.isConnected) offer(n);
                if (!wantsSaved || s.member || !device.isConnected) return;
            }
        }
        let dir = 1;
        if (a === 'index' || a === 'saved') {
            if (s.view === 'home' || s.view === 'read') s.returnTo = s.view;
            if (s.view === 'intro') {
                s.returnTo = 'home';
                dir = -1;
            }
            s.view = a;
        } else if (a === 'resume' || a === 'home') {
            s.view = a === 'home' ? 'home' : s.returnTo;
            dir = -1;
        } else if (a === 'intro') s.view = 'intro';
        else if (a.startsWith('chapter-')) {
            if (s.view === 'related') fromRelated = { chapter: s.chapter, page: s.page };
            s.chapter = n;
            s.view = 'home';
        } else if (a.startsWith('code-')) {
            s.chapter = n;
            s.view = 'read';
            s.page = 3;
        } else if (a === 'all' || a.startsWith('open-')) {
            if (s.view === 'read' && n < s.page) dir = -1;
            s.view = 'read';
            s.page = a === 'all' ? 5 : n;
        } else return;
        draw(dir);
        save();
    });

    device.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            e.preventDefault();
            back();
        }
    });
    window.addEventListener('pagehide', leave);
    document.addEventListener('visibilitychange', onVisibility);
    document.body.append(device);
    if (exit.hidden) showBack(back);
    async function resume(target) {
        if (!hasCard() || readerKey() !== key) return;
        record();
        s.member = true;
        if (target === 'mastermind') {
            s.chapter = first;
            s.page = 4;
            s.view = 'read';
            fromRelated = null;
            s.offsets[slot()] = 0;
            draw();
            page.querySelector('.ri-action')?.scrollIntoView({ block: 'nearest' });
            notice('карта активна. теперь можно обсудить дату');
        } else if (order.includes(target) && await authorize(target >= 2)) {
            if (s.view === 'related') fromRelated = { chapter: s.chapter, page: s.page };
            s.chapter = target;
            s.page = 0;
            s.view = 'read';
            s.offsets[slot()] = 0;
            draw();
            notice('карта активна');
        }
        save();
    }
    device.addEventListener('research-activated', e => resume(e.detail));
    if (destination === 'mastermind' || order.includes(destination)) {
        draw();
        resume(destination);
        return;
    }
    if (s.last === first) {
        s.page = s.lastPage;
        s.view = 'read';
    }
    draw();
    animate(volume, { transform: 'translateY(25px) scale(.975)', opacity: 0.55 }, 340);
    const restore = s.last;
    if (restore !== first && order.includes(restore) && s.member)
        authorize(restore >= 2).then((ok) => {
            if (ok && device.isConnected) {
                s.chapter = restore;
                s.page = s.lastPage;
                s.view = 'read';
                draw();
            }
        });
}
