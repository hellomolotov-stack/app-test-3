const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('./_playwright.cjs');

const root = path.resolve(__dirname, '..');
const origin = 'https://gift-preview.local';
const hikes = { '2027-01-03': { title: 'хайк на Аю-Даг', start_time: '11:00' } };

async function check(browser, design, member, width, fallback = false) {
    const page = await browser.newPage({ viewport: { width, height: 844 }, hasTouch: true, serviceWorkers: 'block' });
    const errors = [], requests = [];
    page.setDefaultTimeout(15000);
    page.on('pageerror', e => errors.push(e.message));
    const param = 'giftpreview_' + design;
    await page.addInitScript(({ hikes, start_param }) => {
        const user = { id: 123, first_name: 'Аня', allows_write_to_pm: true };
        window.openedLinks = [];
        window.Telegram = { WebApp: {
            initData: 'test-only', initDataUnsafe: { user, start_param }, platform: 'tdesktop',
            openLink(url) { window.openedLinks.push(url); }, openTelegramLink(url) { window.openedLinks.push(url); },
            expand() {}, onEvent() {}, offEvent() {}, disableVerticalSwipes() {},
            BackButton: { hide() {}, show() {}, onClick() {}, offClick() {} },
            HapticFeedback: { impactOccurred() {}, selectionChanged() {} },
        } };
        window.firebase = { initializeApp() {}, database: () => ({ ref: key => ({
            once: async () => ({ val: () => key === 'hikes' ? hikes : null }),
            on: (event, cb) => setTimeout(() => cb({ val: () => key === 'hikes' ? hikes : null }), 2200), off() {},
        }) }), auth: () => ({ currentUser: { uid: '123' }, onAuthStateChanged(cb) { queueMicrotask(cb); return () => {}; } }) };
    }, { hikes, start_param: fallback ? '' : param });

    // Intercept even popup requests. A demo must never look up a gift, charge or redeem it.
    await page.context().route('**/*', route => {
        const req = route.request(), url = new URL(req.url());
        const match = (req.url() + ' ' + (req.postData() || '')).match(/giftInfo|giftStatus|giftClaim|gift_read|gift_save|initPayment|robokassa|"action"\s*:\s*"payment"/i);
        if (match) requests.push(match[0]);
        if (url.origin === origin) {
            if (url.pathname === '/api/hikes') return route.fulfill({ json: hikes });
            if (url.pathname === '/api/me') return route.fulfill({ json: {
                uid: '123', card: { status: member ? 'active' : 'inactive', hikes: 0, cardUrl: '' },
                regs: {}, notes: [], stories: [], collections: {}, people: [], links: [], stats: {},
            } });
            if (url.pathname.startsWith('/api/')) return route.fulfill({ json: { status: 'ok', metrics: {}, going: {}, collections: {}, created: 0 } });
            const file = path.join(root, url.pathname === '/' ? 'index.html' : url.pathname);
            if (fs.existsSync(file) && fs.statSync(file).isFile()) return route.fulfill({ path: file, ...(file.endsWith('.js') ? { contentType: 'application/javascript' } : {}) });
        }
        if (req.resourceType() === 'script') return route.fulfill({ contentType: 'application/javascript', body: '' });
        return route.fulfill({ json: { status: 'ok' } });
    });
    await page.clock.setFixedTime(new Date('2026-12-30T12:00:00Z'));
    await page.goto(origin + '/' + (fallback ? '?startapp=' + param : ''));
    const sheet = page.locator('.gw-receive');
    await sheet.locator('[data-wrap="' + design + '"]').waitFor();
    assert.match(await sheet.locator('.gw-body h2').textContent(), /Аня/);
    assert.match(await page.locator('[data-gift-demo] .gw-demo-label').textContent(), /предпросмотр|пример|тест|демо/i);
    await sheet.locator('[data-unwrap]').tap();
    const accept = sheet.locator('[data-demo-accept]');
    await accept.waitFor();
    assert.equal(await accept.textContent(), 'принять подарок');
    assert.equal(await page.locator('[data-claim]').count(), 0);
    await accept.tap();
    await sheet.locator('[data-demo-done]').waitFor();
    await sheet.locator('.gw-link').tap();
    await sheet.locator('[data-unwrap]:enabled').waitFor();
    assert.equal(await page.locator('[data-claim], #csBuy').count(), 0);
    assert.deepEqual(await page.evaluate(() => window.openedLinks), []);
    assert.deepEqual(requests, []);
    assert.deepEqual(errors, []);
    await page.close();
}

(async () => {
    const browser = await chromium.launch({ channel: 'chrome', headless: true, chromiumSandbox: true });
    try {
        await check(browser, 'letter', true, 390);
        await check(browser, 'ribbon', false, 320);
        await check(browser, 'letter', false, 390, true);
        console.log('Gift previews: Telegram member and guest, URL fallback, simulated acceptance, replay, no payment or claim');
    } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
