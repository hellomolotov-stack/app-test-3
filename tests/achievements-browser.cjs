const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { build } = require('esbuild');
const { chromium } = require('./_playwright.cjs');
const { createHandler } = require('../api/achievements');

process.env.TELEGRAM_BOT_TOKEN = 'browser-fixture-only';
const params = new URLSearchParams({ user: JSON.stringify({ id: 163665735, username: 'maxmolotov' }), auth_date: String(Math.floor(Date.now() / 1000)) });
const secret = crypto.createHmac('sha256', 'WebAppData').update(process.env.TELEGRAM_BOT_TOKEN).digest();
params.set('hash', crypto.createHmac('sha256', secret).update([...params.entries()].map(([k, v]) => `${k}=${v}`).sort().join('\n')).digest('hex'));
const initData = params.toString();
const people = { '101': { name: 'Анна', username: 'anna' }, '102': { name: 'Илья <script>alert(1)</script>', username: 'ilya' } };
const members = { '101': { user_id: '101' }, '103': { user_id: '103', first_name: 'Максим' } };
const roster = { '101': { name: 'Анна', timestamp: 1 }, '104': { name: 'Мария', timestamp: 2 } };
let records = {}, versions = {}, saves = 0, failList = false, failSave = false, conflict = false;
const clone = value => JSON.parse(JSON.stringify(value));
const handler = createHandler({ getAccessToken: async () => 'fixture', fetch: async (url, options = {}) => {
    const path = String(url).split('.app/')[1]?.replace(/\.json$/, '');
    if (path === 'userProfiles') return Response.json(people);
    if (path === 'hikes/2026-10-25') return Response.json({title:'хайк на Ат-Баш'});
    if (path === 'members') return Response.json(members);
    if (path?.startsWith('hikeParticipants/')) return Response.json(roster);
    if (path === 'clubAchievements') return Response.json(records);
    const id = path?.replace('clubAchievements/', '');
    const revision = versions[id] ? `v_${versions[id]}` : 'null_etag';
    if (options.method === 'PUT') {
        if (conflict) { conflict = false; return new Response('', { status: 412 }); }
        if (options.headers['If-Match'] !== revision) return new Response('', { status: 412 });
        records[id] = JSON.parse(options.body); versions[id] = (versions[id] || 0) + 1; saves++;
        return Response.json(records[id]);
    }
    return Response.json(clone(records[id] || null), { headers: { etag: revision } });
} });

(async () => {
    const { outputFiles } = await build({ bundle: true, write: false, format: 'iife', stdin: { resolveDir: process.cwd(), contents: `
        import {state} from './js/state.js';
        import {openAdmin} from './js/ui/admin.js';
        state.user={id:163665735,username:'maxmolotov'};
        state.hikesData={'2026-10-25':{title:'хайк на Ат-Баш'},'2026-11-01':{title:'хайк на Ильяс-Кая'},'2026-10-24':{title:'вечер клуба',city:'yes'}};
        window.testAdmin={open:()=>openAdmin('achievements'),guest:()=>{state.user={id:999,username:'visitor'};openAdmin('achievements');}};
        testAdmin.open();` } });
    const browser = await chromium.launch({ channel: 'chrome', headless: true });
    try {
        for (const width of [320, 390, 900]) {
            records = {}; versions = {}; saves = 0; failList = true; failSave = false; conflict = false;
            const page = await browser.newPage({ viewport: { width, height: 1050 }, timezoneId: 'America/Los_Angeles', hasTouch: true });
            const errors = [];
            page.on('pageerror', e => errors.push(e.message));
            await page.route('**/*', async route => {
                const url = new URL(route.request().url());
                if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<meta name="viewport" content="width=device-width,initial-scale=1"><main id="mainContent"></main>' });
                if (url.pathname !== '/api/achievements') return route.fulfill({ contentType: 'application/json', body: '{"status":"ok","templates":{}}' });
                const body = route.request().postDataJSON();
                if (body.action === 'list' && failList) { failList = false; return route.fulfill({ status: 502, json: { error: 'тестовая ошибка связи' } }); }
                if (body.action === 'save' && failSave) { failSave = false; return route.fulfill({ status: 502, json: { error: 'не удалось сохранить — повтори' } }); }
                const response = { status: 200 };
                await handler({ method: 'POST', body }, { setHeader() {}, status(code) { response.status = code; return this; }, json(value) { response.value = value; return this; } });
                return route.fulfill({ status: response.status, json: response.value });
            });
            await page.goto('http://localhost:4182/');
            await page.clock.install({ time: new Date('2026-10-26T10:00:00+03:00') });
            await page.addStyleTag({ content: fs.readFileSync('style.css', 'utf8') });
            await page.addScriptTag({ content: `window.Telegram={WebApp:{initData:${JSON.stringify(initData)},initDataUnsafe:{user:{id:163665735,username:'maxmolotov'}},HapticFeedback:{impactOccurred(){}},BackButton:{hide(){},show(){},onClick(){},offClick(){}}}};` });
            await page.addScriptTag({ content: outputFiles[0].text });
            await page.getByText('тестовая ошибка связи', { exact: true }).waitFor();
            await page.locator('#awRetry').click();
            await page.locator('#awWho').fill('@ilya');
            assert.equal(await page.locator('[data-who]').count(), 1);
            assert.equal(await page.locator('[data-who] script').count(), 0);
            assert.match(await page.locator('[data-who]').textContent(), /<script>/);
            await page.locator('[data-mode="hike"]').click();
            assert.equal(await page.locator('[data-hike]').count(), 1, 'Exclude future and city events');
            await page.locator('[data-hike="2026-10-25"]').click();
            await page.locator('[data-hp="101"]').waitFor();
            assert.equal(await page.locator('[data-hp]:checked').count(), 2);
            await page.locator('#awHikeNone').click();
            assert.equal(await page.locator('#awGrantHike').isDisabled(), true);
            await page.locator('[data-hp="101"]').check();
            assert.equal(await page.locator('[data-pick].is-on').count(), 1, 'Route badge suggested');
            assert.equal(await page.locator('.aw-admin').evaluate(el => el.scrollWidth > el.clientWidth + 1), false);
            await page.screenshot({path: require('./_screenshots.cjs')('achievements-admin-form-' + width + '.png')});
            failSave = true;
            await page.locator('#awGrantHike').click();
            await page.locator('.aw-error').filter({hasText:'не удалось сохранить'}).waitFor();
            assert.equal(await page.locator('[data-hp="101"]').isChecked(), true);
            assert.equal(await page.locator('[data-hp="104"]').isChecked(), false);
            assert.equal(saves, 0);
            conflict = true;
            await page.locator('#awGrantHike').click();
            await page.locator('.aw-error').filter({hasText:/изменена|обнови/}).waitFor();
            assert.equal(saves, 0);
            await page.locator('#awGrantHike').click();
            await page.locator('.aw-success').filter({hasText:'новых выдач – 1'}).waitFor();
            assert.equal(saves, 1);
            const [record] = Object.values(records);
            assert.deepEqual(Object.keys(record.grants), ['101']);
            assert.equal(record.publicationStatus, 'published');
            assert.equal(record.grants['101'].date, '2026-10-25');
            await page.screenshot({path: require('./_screenshots.cjs')('achievements-admin-saved-' + width + '.png')});
            await page.locator('.adm-close').click();
            await page.evaluate(() => testAdmin.open());
            await page.locator('[data-mode="hike"]').click();
            await page.locator('[data-hike="2026-10-25"]').click();
            await page.locator('[data-hp="104"]').uncheck();
            await page.locator('#awGrantHike').click();
            await page.locator('.aw-success').filter({hasText:'новых выдач – 0'}).waitFor();
            assert.equal(saves, 1, 'Reopening and granting twice must not duplicate a badge');
            await page.locator('.adm-close').click();
            await page.evaluate(() => testAdmin.guest());
            assert.equal(await page.locator('.adm').count(), 0, 'Visitors cannot open admin UI');
            assert.deepEqual(errors, []);
            await page.close();
        }
        console.log('Achievements: grant, retry, conflict, roster, XSS, deduplication and visitor gate passed');
    } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
