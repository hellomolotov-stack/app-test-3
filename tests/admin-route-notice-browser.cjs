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
    const browser = await chromium.launch({ channel: 'chrome', headless: true, chromiumSandbox: true });
    try {
        for (const scenario of ['normal', 'empty']) {
            const page = await browser.newPage({ viewport: { width: scenario === 'empty' ? 320 : 390, height: 844 }, hasTouch: true });
            page.setDefaultTimeout(5000);
            let reads = 0;
            const errors = [], calls = [];
            const rows = Array.from({ length: 15 }, (_, i) => ({ id: String(i+1), name: 'участник ' + i, notified: i < 14, carried_from: i < 4 ? '2099-12-01' : '' }));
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
                if (url.pathname === '/api/club-content' && req.postDataJSON().action === 'route_subscribers') return reply({ rows });
                const params = new URLSearchParams(req.postData() || '');
                if (params.get('action') === 'adminSegmentMembers') return reply({ status:'ok', people:Object.fromEntries([...rows,{id:'16'}].map(r=>[r.id,{n:r.name || 'друг',mp:r.id==='1'?'important':'all'}])), segments:{hike:['1','16']} });
                if (params.get('action') === 'adminBroadcast') {
                    calls.push(Object.fromEntries(params));
                    return reply({status:'ok',sent:params.has('ids') ? JSON.parse(params.get('ids')).length : 1});
                }
                if (params.get('action') === 'adminParticipants') return reply({ status: 'ok', waitlist:rows, participants: scenario === 'empty' ? [] : [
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
            await page.locator('[data-k=title]').fill('новый маршрут');
            await page.locator('[data-k=prepareNotice]').check();
            await page.locator('#admSave').click();
            const panel = page.locator('#admNotice');
            await panel.locator('[data-send]').filter({hasText:'15'}).waitFor();
            assert.match(await panel.locator('textarea').inputValue(), /тестовый маршрут.*\n.*новый маршрут/);
            assert.equal(calls.length,0);
            await panel.locator('select').first().selectOption('sent');
            assert.match(await panel.locator('[data-send]').textContent(),/14/);
            await panel.locator('[data-kind]').selectOption('hike');
            assert.match(await panel.locator('[data-send]').textContent(),/13/);
            await panel.locator('[data-kind]').selectOption('important');
            await panel.locator('input').check();
            assert.match(await panel.locator('[data-send]').textContent(),/15/);
            await panel.locator('[data-test]').click();
            await panel.getByText('пример отправлен тебе').waitFor();
            assert.equal(calls[0].segment,'test');
            page.once('dialog', dialog=>dialog.dismiss());
            await panel.locator('[data-send]').click();
            assert.equal(calls.length,1);
            page.once('dialog', dialog=>dialog.accept());
            await panel.locator('[data-send]').click();
            await panel.getByText('отправлено 15 из 15').waitFor();
            assert.deepEqual(JSON.parse(calls[1].ids),[...rows.slice(0,14).map(r=>r.id),'16']);
            assert.equal(JSON.parse(calls[1].button).startapp,'hike_2099-12-13');
            assert.equal(await panel.locator('[data-send]').isDisabled(),true);
            assert.deepEqual(errors,[]);
            console.log(scenario, 'ok', await panel.evaluate(e=>[e.clientWidth,e.scrollWidth]));
            await page.close();
        }
    } finally { await browser.close(); }
})();
