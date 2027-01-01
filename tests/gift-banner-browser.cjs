const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('./_playwright.cjs');

const root = path.resolve(__dirname, '..');
const origin = 'https://gift-banner.local';
const hikes = { '2027-01-17': { title: '' } };
const deadline = Date.parse('2027-01-11T00:00:00+03:00');

async function check(browser, owner) {
    const page = await browser.newPage({
        viewport: { width: owner ? 390 : 320, height: 844 },
        hasTouch: true, serviceWorkers: 'block', timezoneId: 'America/Los_Angeles',
        reducedMotion: owner ? 'reduce' : 'no-preference',
    });
    const errors = [];
    page.setDefaultTimeout(15000);
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(({ hikes, owner }) => {
        const user = { id: 123, first_name: 'Аня', allows_write_to_pm: true };
        window.Telegram = { WebApp: {
            initData: 'test-only', initDataUnsafe: { user }, platform: 'tdesktop',
            expand() {}, onEvent() {}, offEvent() {}, disableVerticalSwipes() {},
            BackButton: { hide() {}, show() {}, onClick() {}, offClick() {} },
            HapticFeedback: { impactOccurred() {}, selectionChanged() {} },
        } };
        const value = key => {
            if (key === 'hikes') return hikes;
            if (key === 'members/123' && owner) return { user_id: 123, card_image_url: 'assets/card-front.jpg' };
            return null;
        };
        window.firebase = { initializeApp() {}, database: () => ({ ref: key => ({
            once: async () => ({ val: () => value(key) }),
            on: (event, cb) => setTimeout(() => cb({ val: () => value(key) }), 2200), off() {},
        }) }), auth: () => ({ currentUser: { uid: '123' }, onAuthStateChanged(cb) { queueMicrotask(cb); return () => {}; } }) };
    }, { hikes, owner });
    await page.context().route('**/*', route => {
        const req = route.request(), url = new URL(req.url());
        if (url.origin === origin) {
            if (url.pathname === '/api/hikes') return route.fulfill({ json: hikes });
            if (url.pathname === '/api/me') return route.fulfill({ json: {
                uid: '123', card: { status: owner ? 'active' : 'inactive', hikes: 0, cardUrl: owner ? 'assets/card-front.jpg' : '' },
                regs: {}, notes: [], collections: {}, people: [], links: [], stats: {},
                stories: owner ? [{ id: 'winter', type: 'custom', title: 'зимние хайки' }] : [],
            } });
            if (url.pathname.startsWith('/api/')) return route.fulfill({ json: { status: 'ok', metrics: {}, going: {}, collections: {}, created: 0 } });
            const file = path.join(root, url.pathname === '/' ? 'index.html' : url.pathname);
            if (file.startsWith(root + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile()) {
                return route.fulfill({ path: file, ...(file.endsWith('.js') ? { contentType: 'application/javascript' } : {}) });
            }
        }
        if (req.resourceType() === 'script') return route.fulfill({ contentType: 'application/javascript', body: '' });
        return route.fulfill({ json: {} });
    });
    await page.clock.setFixedTime(new Date('2026-12-31T12:00:00+03:00'));
    await page.goto(origin);
    const banner = page.locator('#giftBanner');
    const calendar = page.locator('#calendarContainer');
    const composer = page.locator('.cs-overlay.gw-composer');
    await page.locator(owner ? '#rdMiniCard:not(.is-guest)' : '#rdMiniCard.is-guest').waitFor();
    const underStories = page.locator('html.app-ready #clubStoriesHost + #giftBanner');
    await underStories.waitFor();
    const stories = page.locator('#clubStoriesHost .cst-row');
    if (owner) await stories.waitFor();
    else assert.equal(await stories.count(), 0);
    const book = page.locator('#giftBanner + .research-book-host');
    await book.waitFor();
    assert.equal(await banner.count(), 1);
    // App typography binds short prepositions to the next word with a non-breaking space.
    assert.equal((await banner.innerText()).trim().replace(/\s+/g, ' '), 'карта в подарок');
    const pill = banner.locator('.ny-pill');
    assert.ok(await pill.locator('.ny-card svg.ny-sky').isVisible());
    assert.match(await pill.locator('.ny-card').evaluate(el => getComputedStyle(el, '::before').backgroundImage),
        /assets\/card-front\.jpg/);
    const [hit, label, cal] = await Promise.all([banner.boundingBox(), pill.boundingBox(), calendar.boundingBox()]);
    assert.equal(Math.round(hit.height), 44);
    assert.equal(Math.round(label.height), 36);
    const above = owner ? stories : page.locator('.rd-head');
    const top = await above.boundingBox();
    assert.ok(top.y + top.height <= hit.y && hit.y + hit.height <= (await book.boundingBox()).y,
        'Gift sits between stories (or the greeting) and the book');
    assert.ok(label.width < cal.width && label.y + label.height <= cal.y);
    assert.ok(Math.abs(label.x + label.width / 2 - cal.x - cal.width / 2) < 1, 'Centered above calendar');
    assert.ok(await pill.evaluate(el => getComputedStyle(el).whiteSpace === 'nowrap' && el.scrollWidth <= el.clientWidth),
        'Gift label fits on one line');
    const openRibbon = async () => {
        await banner.tap();
        if (owner) assert.notEqual(await banner.getAttribute('aria-busy'), 'true', 'Reduced motion skips the bow');
        else await page.locator('#giftBanner[aria-busy="true"]').waitFor();
        await composer.locator('[data-design="ribbon"][aria-pressed="true"]').waitFor();
        assert.equal(await composer.count(), 1);
        await composer.locator('[data-view] [data-wrap="ribbon"]').waitFor();
    };
    const close = async () => {
        await composer.locator('.cs-grab').tap();
        await composer.waitFor({ state: 'detached' });
        await page.locator('#giftBanner:not([aria-busy="true"])').waitFor();
    };
    await openRibbon();
    await composer.locator('[data-design="letter"]').tap();
    await composer.locator('[data-view] [data-wrap="letter"]').waitFor();
    await close();

    // The gift and book remain available after midnight.
    await page.clock.setFixedTime(new Date('2027-01-01T00:00:00+03:00'));
    await book.waitFor();
    await underStories.waitFor();
    assert.equal(await banner.count(), 1);
    await openRibbon();
    await close();

    // Resume an already-open app, then check a fresh load in a non-Moscow time zone.
    const resumeAt = async time => {
        await page.clock.setFixedTime(new Date(time));
        await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    };
    await resumeAt(deadline - 1);
    assert.equal(await banner.count(), 1);
    await resumeAt(deadline);
    await banner.waitFor({ state: 'detached' });
    await page.locator('#clubStoriesHost + .research-book-host').waitFor();
    assert.ok(await calendar.isVisible());
    await page.reload();
    await page.locator('html.app-ready #calendarContainer').waitFor();
    assert.equal(await banner.count(), 0);
    await page.locator('#clubStoriesHost + .research-book-host').waitFor();
    assert.deepEqual(errors, []);
    await page.close();
}

(async () => {
    const browser = await chromium.launch({ channel: 'chrome', headless: true, chromiumSandbox: true });
    try {
        await check(browser, false);
        await check(browser, true);
        console.log('Gift banner: guest and owner, placement, repeated opening, design switch, Moscow cutoff');
    } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
