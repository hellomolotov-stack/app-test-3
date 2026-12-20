const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require('./_playwright.cjs');
const bundle = require('./_app-bundle.cjs');
const css = fs.readFileSync('style.css', 'utf8');

(async () => {
    const script = await bundle(`
        import { state } from './js/state.js';
        import { openCardSheet } from './js/ui/card-sheet.js';
        import { updateFloatingSheetButtons } from './js/ui/calendar.js';
        Object.assign(state, {
            user: { id: 123 }, userCard: { status: 'inactive' }, popupConfig: {}, profiles: {},
            metrics: {}, _userRegs: {}, hikeBookingStatus: {}, hikesWithTitle: [{ date: '2099-01-02', title: 'Тестовый хайк' }]
        });
        Object.assign(window, { state, openCardSheet, updateFloatingSheetButtons });
    `, {
        'js/ui/calendar.js': 'export { updateFloatingSheetButtons };',
        'js/api.js': 'getCardOffer = async () => null;',
    });
    const browser = await chromium.launch({ channel: 'chrome', headless: true });
    try {
        for (const width of [320, 390, 900]) {
            const page = await browser.newPage({ viewport: { width, height: 844 } });
            const errors = [];
            page.on('pageerror', error => errors.push(error.message));
            await page.route('**/*', route => {
                const url = new URL(route.request().url());
                if (url.pathname === '/assets/card-front.jpg') return route.fulfill({ path: 'assets/card-front.jpg' });
                if (url.href === 'https://card.local/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html>' });
                return route.abort();
            });
            await page.goto('https://card.local/');
            await page.setContent(`<style>${css}</style><main><h1>тестовый хайк</h1></main><div class="floating-sheet-buttons"></div>`);
            await page.addScriptTag({ content: script });
            await page.evaluate(() => { window._participantCount=10;updateFloatingSheetButtons(); });
            assert.equal(await page.locator('.so-card-text b').textContent(), 'места закончились');
            assert.equal(await page.locator('.so-card-text span').textContent(), 'но с картой интеллигента можно прийти');
            await page.screenshot({ path: require('./_screenshots.cjs')(`sold-out-plate-${width}.png`) });
            await page.locator('.so-card-plate .so-full-top').click();
            await page.locator('.cs-overlay.is-on').waitFor();
            await page.waitForFunction(() => getComputedStyle(document.querySelector('.cs-sheet')).transform === 'none');
            assert.equal(await page.locator('#csTicket').count(), 0, 'No ticket offer from the sold-out plate');
            assert.equal(await page.locator('#csBuy').count(), 1, 'Card purchase remains available');
            const overflow = await page.locator('.so-card-text').evaluate(element => element.scrollWidth > element.clientWidth);
            assert.equal(overflow, false, `Sold-out label fits at ${width}px`);
            await page.screenshot({ path: require('./_screenshots.cjs')(`sold-out-card-${width}.png`) });
            await page.locator('.cs-grab').click();
            await page.waitForFunction(() => !document.querySelector('.cs-overlay'));
            await page.evaluate(() => {
                window._participantCount=9;updateFloatingSheetButtons();
                openCardSheet({source:'попап: хайк',hikeDate:state.hikesWithTitle[0].date,hikeTitle:state.hikesWithTitle[0].title});
            });
            assert.equal(await page.locator('.so-card-plate .so-full-top').count(), 0);
            assert.equal(await page.locator('#csTicket').count(), 1, 'Ticket option remains when seats are available');
            await page.locator('.cs-grab').click();
            await page.waitForFunction(() => !document.querySelector('.cs-overlay'));
            await page.evaluate(() => openCardSheet({gift:true}));
            assert.equal(await page.locator('#csTicket').count(), 0, 'Gift mode is unchanged');
            assert.deepEqual(errors, []);
            await page.close();
        }
        console.log('Sold-out card passed: 320/390/900px, new label, no ticket after sold-out plate, ticket with seats, gift unchanged');
    } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
