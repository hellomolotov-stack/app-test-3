const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { build } = require('esbuild');
const { chromium } = require('./_playwright.cjs');

(async () => {
    const { outputFiles } = await build({ bundle: true, write: false, format: 'iife',
        // Exercise the enabled checkout in isolation even during partner maintenance.
        plugins: [{name:'open-shop-fixture', setup(b) {
            b.onLoad({filter:/shop-paused\.js$/}, () => ({contents:'export const shopPaused = false;'}));
        }}], stdin: {
        resolveDir: process.cwd(), contents: `
        import {state} from './js/state.js';import {openHikingBox} from './js/ui/hiking-box.js';
        state.user=null;
        window.boxPreview={open(member){state.userCard={status:member?'active':'inactive'};openHikingBox(document.querySelector('#entry'),{date:'2099-01-10',title:'хайк на Ат-Баш'},!member);}};`
    } });
    const paused = await build({bundle:true, write:false, format:'iife', stdin:{
        resolveDir:process.cwd(),contents:`
        import {state} from './js/state.js';
        import {foodHomeHtml} from './js/ui/food-home.js';
        import {openHikingBox,mountHikingBoxPlate,hikingBoxRowHtml} from './js/ui/hiking-box.js';
        state.userCard={status:'active'};
        mountHikingBoxPlate(document.body,{},false);
        openHikingBox(document.body,{},false);
        window.pausedView=[foodHomeHtml(),hikingBoxRowHtml(),!!document.querySelector('.box-plate,.hb-buy')];`
    }});
    const browser = await chromium.launch({ channel: 'chrome', headless: true });
    try {
        const check = await browser.newPage();
        await check.route('**/*', route => route.abort());
        await check.addScriptTag({content:paused.outputFiles[0].text});
        const [shop,row,visible] = await check.evaluate(()=>window.pausedView);
        assert.equal(shop,''); assert.match(row,/ hidden /); assert.equal(visible,false);
        assert.doesNotMatch(fs.readFileSync('assets/dc/go.html','utf8'), /dietcakes\.ru|location\.replace/);
        await check.close();
        for (const width of [320, 390, 600]) {
            for (const member of [false, true]) {
                const page = await browser.newPage({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true });
                const errors = [];
                page.on('pageerror', e => errors.push(e.message));
                await page.route('**/*', route => {
                    const u = new URL(route.request().url());
                    if (u.host !== 'box.local') return route.abort();
                    if (u.pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<meta name="viewport" content="width=device-width,initial-scale=1"><button id="entry">бокс</button>' });
                    if (u.pathname === '/api/dc-loyalty') return route.fulfill({ json: {
                        ref: 'tg1_1_' + 'a'.repeat(28), url: 'https://t.me/example?start=dc1_1_' + 'b'.repeat(28)
                    } });
                    if (u.pathname.startsWith('/api/')) return route.fulfill({ json: {} });
                    if (u.pathname.startsWith('/assets/') && !u.pathname.includes('..')) {
                        const file = path.join(process.cwd(), u.pathname);
                        if (fs.existsSync(file)) return route.fulfill({ path: file });
                    }
                    return route.abort();
                });
                await page.goto('http://box.local/');
                await page.addStyleTag({ content: fs.readFileSync('style.css', 'utf8') });
                await page.addScriptTag({ content: `window.links=[];window.Telegram={WebApp:{initData:'fixture',HapticFeedback:{impactOccurred(){}},openLink:url=>links.push(url)}};` });
                await page.addScriptTag({ content: outputFiles[0].text });
                await page.evaluate(member => boxPreview.open(member), member);
                await page.waitForTimeout(500);
                for (const tab of ['light', 'optimal']) {
                    await page.locator('.hb-tab[data-box="' + tab + '"]').click();
                    const button = page.locator('.hb-bar .hb-buy');
                    assert.equal(await button.count(), 1);
                    assert.equal(await button.textContent(), 'Настроить свой бокс');
                    assert.equal(await button.evaluate(el => el.classList.contains('btn-yellow')), true);
                    assert.equal(await button.evaluate(el => getComputedStyle(el).color), 'rgb(0, 0, 0)');
                    assert.notEqual(await button.evaluate(el => getComputedStyle(el).backgroundImage), 'none');
                    assert.equal(await button.evaluate(el => el.scrollWidth > el.clientWidth), false);
                    await button.click();
                    await page.waitForFunction(n => links.length >= n, tab === 'light' ? 1 : 2);
                    const url = new URL(await page.evaluate(() => links.at(-1)));
                    assert.equal(url.hostname, 'dietcakes.ru');
                    assert.equal(url.searchParams.get('custom'), '1');
                    assert.equal(url.searchParams.get('box'), tab === 'light' ? 'light' : 'full');
                    assert.equal(url.searchParams.get('hike'), '2099-01-10');
                    assert.equal(url.searchParams.get('card'), member ? '1' : null);
                }
                await page.screenshot({ path: require('./_screenshots.cjs')(`hiking-box-single-cta-${width}-${member ? 'member' : 'guest'}.png`) });
                assert.deepEqual(errors, []);
                await page.close();
            }
        }
        console.log('Hiking box CTA passed at 320/390/600: one yellow custom button, stable label on both tabs, correct constructor/date/card URLs, no overflow or shop requests');
    } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
