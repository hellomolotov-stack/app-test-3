const assert = require('node:assert/strict');
const fs = require('node:fs');
const { build } = require('esbuild');
const { chromium } = require('./_playwright.cjs');

(async () => {
    const { outputFiles } = await build({
        bundle: true, write: false, format: 'iife',
        plugins: [{ name: 'fixture', setup(b) {
            b.onLoad({ filter: /\/js\/config\.js$/ }, args => ({
                contents: fs.readFileSync(args.path, 'utf8').replace("REGISTRATION_API_URL = ''",
                    "REGISTRATION_API_URL = 'https://groups.local/registration'"),
            }));
        } }],
        stdin: { resolveDir: process.cwd(), contents: `
            import { state } from './js/state.js';
            import { openAdmin } from './js/ui/admin-entry.js';
            const h = { date: '2099-12-13', title: 'тестовый маршрут' };
            state.hikesData = { [h.date]: h };
            state.hikesList = state.hikesWithTitle = [h];
            state.user = { id: 123, username: window.fixtureUser };
            state.userCard = { status: 'active' };
            openAdmin('hikes');
        ` },
    });
    const browser = await chromium.launch({ channel: 'chrome', headless: true });
    try {
        for (const scenario of ['normal', 'empty', 'other', 'failure']) {
            const page = await browser.newPage({ viewport: { width: scenario === 'empty' ? 320 : 390, height: 844 }, hasTouch: true });
            page.setDefaultTimeout(5000);
            let reads = 0;
            const errors = [];
            page.on('pageerror', e => errors.push(e.message));
            await page.route('**/*', route => {
                const req = route.request(), url = new URL(req.url());
                const reply = json => route.fulfill({ json });
                if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<html class="v2"><body></body></html>' });
                if (url.pathname === '/api/me' && req.postDataJSON().action === 'next_hike_list') {
                    reads++;
                    assert.equal(req.postDataJSON().date, '2099-12-13');
                    if (scenario === 'failure') return route.fulfill({ status: 502, json: { error: 'unavailable' } });
                    return reply({ rows: scenario === 'empty' ? [] : [
                        { id: '1', name: 'уже идёт', notify: true },
                        { id: '3', name: 'Анна', username: 'test_anna', notify: true },
                        { id: '4', name: 'Дмитрий', username: 'test_dmitry', notify: true, sent: true },
                        { id: '5', name: 'Екатерина', username: 'test_kate', notify: false }
                    ] });
                }
                const params = new URLSearchParams(req.postData() || '');
                if (params.get('action') === 'adminParticipants') return reply({ status: 'ok', participants: scenario === 'empty' ? [] : [
                    { user_id: 1, name: 'Иван', username: 'test_ivan', in_app: true, has_card: true },
                    { user_id: 2, name: 'Макс', username: 'test_max', status: 'booked', purchase: 'ticket' }
                ] });
                return reply({ status: 'ok', ok: true, text: '' });
            });
            await page.goto('https://groups.local/');
            await page.clock.setFixedTime(new Date('2099-12-10T12:00:00Z'));
            await page.addStyleTag({ content: fs.readFileSync('style.css', 'utf8') });
            await page.evaluate(user => {
                window.fixtureUser = user;
                window.Telegram = { WebApp: { initData: 'fixture', HapticFeedback: { impactOccurred() {} } } };
            }, scenario === 'other' ? 'hellointelligent' : 'maxmolotov');
            await page.addScriptTag({ content: outputFiles[0].text });
            await page.locator('.adm-row[data-date="2099-12-13"]').click();
            const empty = scenario === 'empty';
            await page.locator('#admBookedCount').filter({ hasText: empty ? '0' : '2' }).waitFor();
            assert.equal(await page.locator('#admPeople .adm-person').count(), empty ? 0 : 2);
            assert.equal(await page.locator('#admWriteHike').count(), empty ? 0 : 1);
            if (scenario === 'other') {
                assert.equal(reads, 0);
                assert.equal(await page.locator('#admNextHike').count(), 0);
            } else if (scenario === 'failure') {
                await page.getByText('не удалось загрузить отметки').waitFor();
                assert.equal(await page.locator('#admNextCount').textContent(), '');
            } else {
                await page.locator('#admNextCount').filter({ hasText: empty ? '0' : '3' }).waitFor();
                assert.equal(await page.locator('#admNextHike .adm-person').count(), empty ? 0 : 3);
                assert.equal(await page.locator('#admNextHike details').count(), 0);
                if (!empty) assert.deepEqual(await page.locator('#admNextHike .adm-flag').allTextContents(), ['напомнить', 'отправлено', 'без напоминания']);
            }
            assert.deepEqual(errors, []);
            await page.close();
        }
        console.log('Admin hike groups passed');
    } finally { await browser.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; });
