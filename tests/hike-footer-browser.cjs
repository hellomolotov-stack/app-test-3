const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { build } = require('esbuild');
const { chromium } = require('./_playwright.cjs');

async function bundleFooter(paused) {
    const { outputFiles } = await build({ plugins: paused ? [] : [{ name: 'shop-reopened', setup(b) {
        b.onLoad({filter:/shop-paused\.js$/}, () => ({contents:'export const shopPaused = false;'}));
    } }], bundle: true, write: false, format: 'iife', stdin: {
        resolveDir: process.cwd(), contents: `
        import {state} from './js/state.js';
        import {initFirebase} from './js/firebase.js';
        import {showBottomSheet} from './js/ui/calendar.js';
        const date='2099-01-10';
        const people=Object.fromEntries(Array.from({length:5},(_,i)=>[i,{userId:i+1,name:'участник '+(i+1),timestamp:i+1}]));
        window.firebase={initializeApp(){},database:()=>({ref:path=>({once:async()=>({val:()=>path.startsWith('hikeParticipants/')?people:null}),on:(event,fn)=>fn({val:()=>people}),off(){}})})};
        initFirebase();state.user=null;state.userCard={status:'inactive'};
        state.hikesWithTitle=[{date,title:'тестовый хайк',tags:['12 км'],image:'/assets/box/bg-rock.jpg',features:'описание маршрута '.repeat(180),leaders:[]}];
        state.hikesWithTitle.push({...state.hikesWithTitle[0],date:'2000-01-10'}, {...state.hikesWithTitle[0],date:'2099-01-17'});
        state.hikesList=state.hikesWithTitle;state.hikesData=Object.fromEntries(state.hikesWithTitle.map(h=>[h.date,h]));
        window.footerPreview={render(booked=false,index=0,capacity=10){state.hikesWithTitle[index].capacity=capacity;state.hikeBookingStatus={[index]:booked};showBottomSheet(index);},setUser(id){state.user={id};}};
        `
    } });
    return outputFiles[0].text;
}

(async () => {
    const browser = await chromium.launch({ channel: 'chrome', headless: true });
    try {
        // Real shop pause plus a local-only simulation of a reopened shop.
        for (const paused of [true, false]) {
            const script = await bundleFooter(paused);
            for (const width of [320, 390, 430, 600]) {
                const page = await browser.newPage({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true });
                const errors = [];
                page.on('pageerror', e => errors.push(e.message));
                await page.route('**/*', async route => {
                    const u = new URL(route.request().url());
                    if (u.host !== 'footer.local') return route.abort();
                    if (u.pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<html class="v2"><meta name="viewport" content="width=device-width,initial-scale=1"><main id="mainContent"></main>' });
                    if (u.pathname.startsWith('/assets/') && !u.pathname.includes('..')) {
                        const file = path.join(process.cwd(), u.pathname);
                        if (fs.existsSync(file)) return route.fulfill({ path: file });
                    }
                    return route.abort();
                });
                await page.goto('http://footer.local/');
                await page.addStyleTag({ content: fs.readFileSync('style.css', 'utf8') });
                await page.addScriptTag({ content: `window.Telegram={WebApp:{initDataUnsafe:{},HapticFeedback:{impactOccurred(){}},BackButton:{hide(){},show(){},onClick(){},offClick(){}}}};window.toggleShareButton=()=>{};` });
                await page.addScriptTag({ content: script });
                const footer = page.locator('.floating-sheet-buttons');
                const plate = footer.locator('.box-plate');
                for (const [booked, capacity, expected] of [[false, 10, ''], [true, 10, 'уже записано 5'], [false, 7, 'осталось 2 места']]) {
                    await page.evaluate(([on, cap]) => footerPreview.render(on, 0, cap), [booked, capacity]);
                    await footer.locator('.swipe-track').waitFor();
                    await page.waitForFunction(() => window._participantCount === 5);
                    await page.waitForTimeout(450);
                    const counter = footer.locator('.spots-counter-chip');
                    assert.equal(await counter.count(), Number(!!expected));
                    if (expected) assert.ok((await counter.textContent()).includes(expected));
                    assert.ok(['none', 'normal', '""'].includes(await footer.evaluate(el => getComputedStyle(el, '::before').content)));
                    const swipe = await footer.locator('.swipe-track').boundingBox();
                    const chip = expected && await counter.boundingBox();
                    if (expected) assert.ok(chip, 'Counter must be visible');
                    assert.equal(await footer.locator('.swipe-thumb').textContent(), booked ? 'ты записан' : 'иду');
                    assert.equal(await plate.count(), paused ? 0 : 1);
                    const box = !paused && await plate.boundingBox();
                    if (!paused) {
                        assert.ok(box, 'Box must be visible when checkout is enabled');
                        await plate.locator('.hb-box-thumb').evaluate(img => img.decode());
                        assert.equal(await plate.locator('.box-plate-btn').textContent(), 'что внутри');
                        assert.equal(await plate.evaluate(el => el.scrollWidth > el.clientWidth), false);
                        assert.ok(box.y + box.height <= swipe.y, 'The hiking box stays above registration');
                    }
                    if (chip) assert.ok(chip.y + chip.height <= swipe.y, 'Counter above registration');
                    if (box && chip) assert.ok(box.y + box.height <= chip.y, 'No overlap between counter and hiking box');
                    for (const rect of [chip, box, swipe].filter(Boolean))
                        assert.ok(rect.x >= -1 && rect.x + rect.width <= width + 1, JSON.stringify({width, paused, booked, capacity, rect}));
                    await page.screenshot({path: require('./_screenshots.cjs')(`footer-${width}-${paused}-${booked}-${capacity}.png`)});
                }
                for (const id of [7845375334, 163665735]) {
                    await page.evaluate(id => footerPreview.setUser(id), id);
                    for (const index of [1, 2]) {
                        await page.evaluate(index => footerPreview.render(false, index), index);
                        assert.equal(await page.locator('.box-plate').count(), 0, 'No box on past or later hikes, including administrators');
                    }
                    await page.evaluate(() => footerPreview.render(false, 0));
                    assert.equal(await page.locator('.box-plate').count(), paused ? 0 : 1, 'Current hike follows shop availability');
                }
                assert.deepEqual(errors, []);
                await page.close();
            }
        }
        console.log('Hike footer passed at 320/390/430/600: current hike only, no past/later boxes for admins, layout and image intact, booked and unbooked');
    } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
