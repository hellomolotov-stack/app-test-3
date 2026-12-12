const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { build } = require('esbuild');
const { chromium } = require('./_playwright.cjs');

const root = path.resolve(__dirname, '..');
const date = '2026-12-13';
(async () => {
    const { outputFiles } = await build({
        bundle: true, write: false, format: 'iife',
        plugins: [{ name: 'test-registration', setup(b) {
            b.onLoad({ filter: /\/js\/config\.js$/ }, args => ({
                contents: fs.readFileSync(args.path, 'utf8').replace("REGISTRATION_API_URL = ''",
                    "REGISTRATION_API_URL = 'https://announce-test.local/registration'"),
            }));
        } }],
        stdin: { resolveDir: root, contents: `
            import { state } from './js/state.js';
            import { openAdmin } from './js/ui/admin-entry.js';
            window.openFixtureAdmin = (tab) => { state.user.username = 'maxmolotov'; return openAdmin(tab); };
            import { renderCalFlow } from './js/ui/cal-flow.js';
            import { renderCalendar } from './js/ui/calendar.js';
            import { v2HomeTopHtml, wireRdHomeTop } from './js/ui/rd-home.js';
            import { DECEMBER_ANNOUNCEMENT_DATE as date } from './js/ui/calendar-announcement.js';
            state.user = { id: 123 };
            window.resetFixture = () => { state.bookingOpens = {}; state.user.username = ''; return window.renderFixture(null, true); };
            state.userCard = { status: 'inactive' };
            window.renderFixture = (entry, viaApp = false) => {
                const previous = { date: '2026-12-06', title: 'прошедший хайк' };
                state.hikesList = entry ? [previous, { date, ...entry }] : [previous];
                state.hikesData = Object.fromEntries(state.hikesList.map(h => [h.date, h]));
                state.hikesWithTitle = state.hikesList.filter(h => h.title);
                document.getElementById('top').innerHTML = v2HomeTopHtml();
                wireRdHomeTop();
                const element = document.getElementById('calendar');
                if (viaApp) renderCalendar(element);
                else renderCalFlow(element);
                return Object.hasOwn(state.hikesData, date);
            };
        ` },
    });
    const browser = await chromium.launch(process.env.CHROMIUM_EXECUTABLE
        ? { executablePath: process.env.CHROMIUM_EXECUTABLE, headless: true }
        : { channel: 'chrome', headless: true });
    try {
        const page = await browser.newPage({ viewport: { width: 390, height: 800 }, hasTouch: true });
        const errors = [], requests = [], writes = [], views = [];
        let subscribers = [{ name: 'Тестовый участник', username: 'dec13_fixture' }];
        page.on('pageerror', e => errors.push(e.message));
        await page.route('**/*', async route => {
            const req = route.request(), url = new URL(req.url());
            if (url.pathname === '/') return route.fulfill({ contentType: 'text/html',
                body: '<html lang="ru" class="v2"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><main><div id="top"></div><div id="calendar"></div></main></html>' });
            const p = new URLSearchParams(req.postData() || '');
            if (p.get('action') === 'adminParticipants') {
                const seen = p.get('date');
                views.push(seen);
                return route.fulfill({ json: { status: 'ok', participants: [], waitlist: seen === date ? subscribers : [] } });
            }
            if (p.get('action') === 'adminSaveHike') {
                writes.push({ action: p.get('action'), date: p.get('date'), original: p.get('original_date'), fields: JSON.parse(p.get('fields')) });
                return route.fulfill({ json: { status: 'ok' } });
            }
            if (url.pathname === '/api/club-content' && req.method() === 'POST') {
                const body = req.postDataJSON();
                if (body.action === 'booking_open_get') return route.fulfill({ json: { text: '' } });
                writes.push(body);
                return route.fulfill({ json: { ok: true } });
            }
            if (p.get('action') === 'hikeWaitlist') {
                requests.push([p.get('date'), p.get('on')]);
                return route.fulfill({ json: { status: 'ok' } });
            }
            if (url.pathname.endsWith('/past-hikes.json')) return route.fulfill({ json: [] });
            return route.fulfill({ json: { status: 'ok' } });
        });
        await page.goto('https://announce-test.local');
        await page.clock.install({ time: new Date('2026-12-07T19:00:00Z') });
        await page.evaluate(() => {
            localStorage.setItem('cfHinted2', '1');
            localStorage.setItem('notifyOptin', JSON.stringify({ ok: true }));
        });
        await page.addStyleTag({ content: fs.readFileSync(path.join(root, 'style.css'), 'utf8') });
        await page.addScriptTag({ content: outputFiles[0].text });
        assert.equal(await page.evaluate(() => window.renderFixture(null, true)), false, 'must not add a real event to state');
        const selector = '.cf-card[data-date="' + date + '"]';
        const card = page.locator(selector);
        const topSwitch = page.locator('#v2TeaserBtn');
        assert.equal(await topSwitch.getAttribute('data-date'), date);
        assert.equal(await page.locator('.v2-tg-date').textContent(), '13дек');
        await card.waitFor();
        assert.equal(await card.count(), 1);
        const spring = page.locator('.cf-card.is-spring');
        assert.equal(await page.locator('.cf-card.is-next').count(), 1);
        assert.equal(await spring.locator('.cf-title').textContent(), 'весенние хайки');
        assert.equal(await spring.locator('.cf-tag').textContent(), 'скоро');
        assert.equal(await spring.locator('.cf-q').textContent(), '🌸');
        assert.equal(await page.locator('.cf-d.is-next b').textContent(), '🌸');
        assert.equal(await spring.getAttribute('data-date'), '2027-03-01');
        assert.ok(await card.evaluate(el => el.nextElementSibling?.classList.contains('is-spring')), 'spring follows December 13');
        assert.equal(await card.locator('small').textContent(), 'вс, 13 декабря');
        assert.equal(await card.locator('.cf-title').textContent(), 'готовим хайк');
        assert.equal(await card.locator('.cf-tlab').textContent(), 'напомнить');
        await page.evaluate(() => window.openFixtureAdmin('today'));
        await page.locator('[data-rd-go="slot"]').filter({ hasText: '13 дек' }).click();
        const admin = page.locator('.adm');
        const people = admin.locator('#admPeople');
        await people.getByText('Тестовый участник').waitFor();
        assert.equal(views.at(-1), date);
        assert.equal(await people.locator('b').textContent(), '1');
        assert.equal(await admin.locator('[data-k="date"]').inputValue(), date);
        assert.equal(await admin.locator('[data-k="date"]').evaluate(el => el.readOnly), true);
        assert.equal(await admin.locator('#admDelete').count(), 0);
        assert.deepEqual(writes, [], 'looking at the list does not create an event or send a notification');
        await admin.locator('[data-k="booking_opens"]').fill('2026-12-10T18:00');
        await admin.locator('#admSave').click();
        await admin.locator('#admSaveError').getByText(/укажите название хайка/).waitFor();
        assert.deepEqual(writes, [], 'a nameless teaser should not schedule a notification');
        await admin.locator('[data-k="title"]').fill('хайк на Крестовую');
        await admin.locator('#admSave').click();
        const adminRow = admin.locator('[data-date="' + date + '"]');
        await adminRow.getByText('хайк на Крестовую').waitFor();
        assert.equal(await adminRow.count(), 1);
        assert.equal(writes.length, 2);
        assert.equal(writes[0].action, 'booking_opens');
        assert.equal(writes[0].date, date);
        assert.equal(writes[0].at, '2026-12-10T18:00:00+03:00');
        assert.equal(writes[1].action, 'adminSaveHike');
        assert.equal(writes[1].date, date);
        assert.equal(writes[1].original, '');
        await adminRow.click();
        await admin.locator('#admHikeWait').getByText('Тестовый участник').waitFor();
        assert.equal(await people.getByText('Тестовый участник').count(), 0);
        assert.equal(await admin.locator('#admBookedCount').textContent(), ' · 0');
        await admin.locator('.adm-close').click();
        await page.evaluate(() => window.resetFixture());

        await page.locator('.cf-d.is-on b').filter({ hasText: /^13$/ }).waitFor();
        const waitButton = on => page.waitForFunction(([selector, on]) => {
            const el = document.querySelector(selector);
            return el.getAttribute('aria-pressed') === on && !el.disabled;
        }, [selector, String(on)]);
        for (const width of [320, 390]) {
            await page.setViewportSize({ width, height: 800 });
            const fits = await card.locator('.cf-tlab').evaluate(el => {
                const r = document.createRange();
                r.selectNodeContents(el);
                return r.getClientRects().length === 1;
            });
            assert.ok(fits, 'notification label must fit on one line at ' + width + 'px');
        }
        await topSwitch.click();
        await waitButton(true);
        assert.equal(await topSwitch.getAttribute('aria-checked'), 'true');
        assert.deepEqual(requests, [[date, 'yes']]);
        assert.equal(await card.locator('.cf-tlab').textContent(), 'напомним');
        assert.equal(await page.locator('#hikeBottomSheet').count(), 0);
        await card.click();
        await waitButton(false);
        assert.equal(await topSwitch.getAttribute('aria-checked'), 'false');
        assert.deepEqual(requests, [[date, 'yes'], [date, 'no']]);
        await spring.evaluate(el => el.parentElement.scrollTo({ left: el.offsetLeft + el.offsetWidth / 2 - el.parentElement.clientWidth / 2, behavior: 'instant' }));
        await page.locator('.cf-d.is-next.is-on').waitFor();
        await spring.click();
        await page.waitForFunction(() => {
            const n = document.querySelector('.cf-card.is-spring');
            return n.getAttribute('aria-pressed') === 'true' && !n.disabled;
        });
        assert.deepEqual(requests, [[date, 'yes'], [date, 'no'], ['2027-03-01', 'yes']]);
        assert.equal(await topSwitch.getAttribute('aria-checked'), 'false', 'spring subscription must not switch December banner');
        assert.equal(await card.getAttribute('aria-pressed'), 'false');

        await page.evaluate(() => window.renderFixture({ title: 'настоящий маршрут' }));
        assert.equal(await card.locator('.cf-title').textContent(), 'настоящий маршрут');
        assert.equal(await page.locator('#rdHero .rd-hero-title').textContent(), 'настоящий маршрут');
        assert.equal(await topSwitch.count(), 0);
        assert.equal(await card.locator('.cf-sw').count(), 0);
        await page.evaluate(() => window.renderFixture({ cancelled: true }));
        assert.equal(await card.count(), 0);
        assert.equal(await topSwitch.count(), 0, 'cancelled date must not return as a teaser');
        await page.clock.setSystemTime(new Date('2026-12-13T21:00:00Z'));
        await page.evaluate(() => window.renderFixture());
        assert.equal(await card.count(), 0, 'hide teaser after 13 Dec MSK');
        assert.equal(await topSwitch.count(), 0);
        assert.equal(await spring.count(), 1, 'keep spring teaser after December date passes');
        await page.clock.setSystemTime(new Date('2027-04-01T12:00:00Z'));
        await page.evaluate(() => window.renderFixture());
        assert.equal(await spring.count(), 0);
        assert.deepEqual(errors, []);
        console.log('13 December calendar announcement and mocked waitlist: PASS');
    } finally { await browser.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; });
