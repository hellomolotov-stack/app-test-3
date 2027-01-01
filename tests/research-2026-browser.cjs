const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('./_playwright.cjs');

const root = path.resolve(__dirname, '..');
const fixtures = {
    '2026-12-20': { title: 'хайк на Аю-Даг', start_time: '11:00' },
    '2027-01-03': { title: 'хайк на Демерджи', start_time: '11:00' },
    '2027-01-10': { title: '', emoji: '⛰️' },
};

(async () => {
    const browser = await chromium.launch({ channel: 'chrome', headless: true });
    try {
        for (const [width, member, ticket] of [[320, false, false], [390, true, true], [390, false, false], [430, true, false]]) {
            const hikes = { ...fixtures };
            if (!ticket) delete hikes['2027-01-03'];
            const page = await browser.newPage({ viewport: { width, height: 844 }, hasTouch: true });
            const errors = [], subscriptions = [];
            page.setDefaultTimeout(16000);
            page.on('pageerror', e => errors.push(e.message));
            await page.addInitScript(({ hikes, member, ticket }) => {
                const values = { hikes, 'members/123': member ? { user_id: 123, card_image_url: '/assets/card-front.jpg' } : null, 'userRegistrations/123': ticket ? { '2027-01-03': true } : {} };
                const user = { id: 123, first_name: 'Аня', allows_write_to_pm: true };
                window.Telegram = { WebApp: { initData: 'test-only', initDataUnsafe: { user, start_param: new URLSearchParams(location.search).get('startapp') || '' }, platform: 'tdesktop',
                    expand() {}, onEvent() {}, offEvent() {}, disableVerticalSwipes() {},
                    BackButton: { hide() {}, show() {}, onClick() {}, offClick() {} },
                    HapticFeedback: { impactOccurred() {}, selectionChanged() {} } } };
                window.firebase = { initializeApp() {}, database: () => ({ ref: p => ({
                    once: async () => ({ val: () => values[p] || null }),
                    on: (e, cb) => setTimeout(() => cb({ val: () => values[p] || null }), 2200), off() {},
                }) }), auth: () => ({ currentUser: { uid: '123' }, onAuthStateChanged(cb) { queueMicrotask(cb); return () => {}; } }) };
            }, { hikes, member, ticket });
            await page.route('**/*', async route => {
                const req = route.request(), u = new URL(req.url());
                if (req.postData()?.includes('hikeWaitlist')) subscriptions.push('hike');
                if (u.origin === 'https://app-startup.local') {
                    if (u.pathname === '/api/hikes') return route.fulfill({ json: hikes });
                    if (u.pathname === '/api/me' && req.postData()?.includes('"research_2026"')) subscriptions.push('research');
                    if (u.pathname === '/api/me' && req.postData()?.includes('"research_book"')) {
                        if (!member) return route.fulfill({ status: 403, json: { error: 'card required' } });
                        return route.fulfill({ json: {
                            questions: Array.from({ length: 5 }, (_, i) => `вопрос ${i + 1}?`),
                            pages: Array.from({ length: 5 }, (_, i) => `<p>страница ${i + 1}</p>`),
                        } });
                    }
                    if (u.pathname === '/api/me') return route.fulfill({ json: { uid: '123', card: { status: member ? 'active' : 'inactive', hikes: 0, cardUrl: member ? '/assets/card-front.jpg' : '' }, regs: ticket ? { '2027-01-03': true } : {}, notes: [], stories: [], collections: {}, people: [], links: [], stats: {} } });
                    if (u.pathname.startsWith('/api/')) return route.fulfill({ json: { metrics: { hikes: 34, kilometers: 420, locations: 20, meetings: 120 }, going: {}, collections: {}, created: 0 } });
                    const file = path.join(root, u.pathname === '/' ? 'index.html' : u.pathname);
                    if (fs.existsSync(file) && fs.statSync(file).isFile()) return route.fulfill({ path: file, ...(file.endsWith('.js') ? { contentType: 'application/javascript' } : {}) });
                }
                if (req.resourceType() === 'script') return route.fulfill({ contentType: 'application/javascript', body: '' });
                return route.fulfill({ json: { status: 'ok' } });
            });
            await page.clock.install({ time: new Date('2026-12-27T20:01:00Z') });
            await page.goto('https://app-startup.local/?startapp=calendar');
            const card = page.locator('.cf-research');
            const cover = page.locator('.research-book-host [data-flow="launch"]');
            const reader = page.locator('.research-reader');
            const night = reader.locator('article.volume[data-tone="night"]');
            await page.locator('.cf-print.is-on').waitFor();
            assert.equal(await page.locator('.cf-print.is-on').textContent(), '🔎');
            await page.waitForFunction(() => {
                const r = document.querySelector('.cf-research')?.getBoundingClientRect();
                return r && Math.abs(r.left + r.width / 2 - innerWidth / 2) < 1 && Math.abs(r.width - 200) < 0.2;
            });
            assert.equal(await card.count(), 1);
            assert.equal(await card.getAttribute('data-date'), null);
            assert.equal(await card.getAttribute('aria-pressed'), null);
            assert.equal(await card.locator('.cf-tlab').textContent(), 'открыть');
            assert.equal(await card.locator('.cf-sw').count(), 0);
            await page.waitForFunction(() => {
                const r = document.getElementById('calendarContainer')?.getBoundingClientRect();
                return r && !!window._keepTarget && Math.abs(r.top + r.height / 2 - innerHeight / 2) < 3;
            });
            await cover.waitFor();
            assert.equal(await cover.count(), 1);
            assert.equal(await page.locator('.research-release, .research-clock').count(), 0);
            if (ticket) {
                await page.locator('.rd-pass-open[data-ticket="2027-01-03"]').waitFor();
            } else {
                await page.locator('#v2TeaserBtn[data-date="2027-01-10"]').waitFor();
            }
            if (process.env.CALENDAR_SCREENSHOTS) await page.screenshot({ path: path.join(process.env.CALENDAR_SCREENSHOTS, 'research-' + width + '.png') });
            await card.tap();
            await night.waitFor();
            assert.equal(await reader.count(), 1);

            // Opening a fresh home after the old release deadline must still show a working book.
            await page.clock.setFixedTime(new Date('2027-01-01T00:00:00+03:00'));
            await page.goto('https://app-startup.local/');
            await page.locator('html.app-ready .research-book-host').waitFor();
            assert.equal(await cover.count(), 1);
            if (process.env.CALENDAR_SCREENSHOTS) await cover.screenshot({ path: path.join(process.env.CALENDAR_SCREENSHOTS, 'book-' + width + '.png') });
            await cover.tap();
            await night.waitFor();
            assert.equal(await reader.count(), 1);
            await reader.locator('[data-a="all"]').tap();
            const leaves = reader.locator('.page .leaf');
            await leaves.first().waitFor();
            assert.equal(await leaves.count(), 5, 'The full first chapter is open to everyone');
            await reader.locator('[data-a="chapter-0"]').tap();
            const chapter = reader.locator('.scene[data-chapter="0"]');
            if (member) {
                await chapter.waitFor();
                const questions = chapter.locator('.question-row');
                assert.equal(await questions.count(), 5);
                assert.match(await questions.first().textContent(), /вопрос\s+1\?/);
                assert.equal(await page.locator('.cs-overlay').count(), 0);
            } else {
                const sheet = page.locator('.cs-overlay');
                await sheet.waitFor();
                assert.equal(await chapter.count(), 0);
                await sheet.locator('.cs-grab').tap();
                await sheet.waitFor({ state: 'detached' });
                if (!await reader.count()) await cover.tap();
            }
            await reader.locator('[data-a="settings"]').tap();
            await reader.locator('[data-a="day"]').tap();
            await reader.locator('article.volume[data-tone="day"]').waitFor();
            await reader.locator('[data-a="close"]').tap();
            assert.equal(await reader.locator('article.volume').getAttribute('data-tone'), 'day');
            assert.deepEqual(subscriptions, [], 'Reading must not access either waitlist');
            assert.deepEqual(errors, []);
            await page.close();
        }
        console.log('Research book, guest and member chapters, reader settings: PASS');
    } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
