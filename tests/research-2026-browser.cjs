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
            const errors = [], writes = [];
            let on = false, fail = false;
            page.setDefaultTimeout(16000);
            page.on('pageerror', e => errors.push(e.message));
            await page.addInitScript(({ hikes, member, ticket }) => {
                const values = { hikes, 'members/123': member ? { user_id: 123, card_image_url: '/assets/card-front.jpg' } : null, 'userRegistrations/123': ticket ? { '2027-01-03': true } : {} };
                const user = { id: 123, first_name: 'Аня', allows_write_to_pm: true };
                window.Telegram = { WebApp: { initData: 'test-only', initDataUnsafe: { user, start_param: 'calendar' }, platform: 'tdesktop',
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
                if (req.postData()?.includes('hikeWaitlist')) writes.push(req.postData());
                if (u.origin === 'https://app-startup.local') {
                    if (u.pathname === '/api/hikes') return route.fulfill({ json: hikes });
                    if (u.pathname === '/api/me' && req.postData()?.includes('research_2026')) {
                        const body = req.postDataJSON();
                        if (typeof body.on === 'boolean') {
                            writes.push(body.on);
                            if (fail) return route.fulfill({ status: 502, json: {} });
                            on = body.on;
                        }
                        return route.fulfill({ json: { on } });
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
            const centered = async (active) => {
                await page.locator('.cf-print.is-on').waitFor();
                assert.equal(await page.locator('.cf-print.is-on').textContent(), '🔎');
                await page.locator(`.cf-research[aria-pressed="${active}"]:enabled`).waitFor();
                await page.waitForFunction(() => {
                    const r = document.querySelector('.cf-research')?.getBoundingClientRect();
                    return r && Math.abs(r.left + r.width / 2 - innerWidth / 2) < 1 && Math.abs(r.width - 200) < 0.2;
                });
                assert.equal(await card.count(), 1);
                assert.equal(await card.getAttribute('data-date'), null);
            };
            await centered(false).catch(async error => {
                console.error(width, await card.allTextContents(), writes, errors);
                throw error;
            });
            await page.waitForFunction(() => {
                const r = document.getElementById('calendarContainer')?.getBoundingClientRect();
                return r && !!window._keepTarget && Math.abs(r.top + r.height / 2 - innerHeight / 2) < 3;
            });
            const banner = page.locator('.research-release');
            if (ticket) {
                await page.locator('.rd-pass-open[data-ticket="2027-01-03"]').waitFor();
                assert.equal(await banner.count(), 0);
            } else {
                await banner.waitFor();
                assert.equal(await page.locator('#v2TeaserBtn').count(), 0);
                assert.equal(await banner.locator('time').getAttribute('datetime'), '2027-01-01T00:00:00+03:00');
                assert.deepEqual((await banner.locator('.research-clock b').allTextContents()).slice(0, 2), ['04', '00']);
                assert.equal(await banner.locator('button b').textContent(), 'с картой интеллигента');
                assert.ok(await banner.locator('button span').evaluate(el => el.offsetHeight < 45));
                if (process.env.CALENDAR_SCREENSHOTS) {
                    await banner.screenshot({ path: path.join(process.env.CALENDAR_SCREENSHOTS, 'banner-' + width + '.png') });
                }
            }
            assert.deepEqual(writes, []);
            if (process.env.CALENDAR_SCREENSHOTS) await page.screenshot({ path: path.join(process.env.CALENDAR_SCREENSHOTS, 'research-' + width + '.png') });
            await card.tap();
            await centered(true);
            assert.deepEqual(writes, [true]);
            await page.reload();
            await centered(true);
            fail = true;
            await card.tap();
            await page.locator('.ef-toast').filter({ hasText: 'не удалось' }).waitFor();
            await centered(true);
            fail = false;
            await card.tap();
            await centered(false);
            assert.deepEqual(writes, [true, false, false]);
            if (width === 320) {
                await page.clock.setFixedTime(new Date('2026-12-31T12:00:00+03:00'));
                await page.waitForFunction(() => document.querySelector('.research-clock span:nth-child(2) b')?.textContent === '12');
                assert.deepEqual(await banner.locator('.research-clock b').allTextContents(), ['00', '12', '00', '00']);
                await page.clock.setFixedTime(new Date('2026-12-31T23:59:59.500+03:00'));
                await page.waitForFunction(() => document.querySelector('.research-clock span:last-child small')?.textContent === 'секунда');
                assert.deepEqual(await banner.locator('.research-clock b').allTextContents(), ['00', '00', '00', '01']);
                await page.clock.setFixedTime(new Date('2027-01-01T00:00:00+03:00'));
                await banner.waitFor({ state: 'detached' });
                await centered(false);
            } else if (!ticket) {
                await banner.locator('button').tap();
                await page.locator(member ? '.pv-wallet' : '.cs-sheet').waitFor();
            }
            assert.deepEqual(errors, []);
            await page.close();
        }
        console.log('Research calendar, guest and member with ticket: PASS');
    } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
