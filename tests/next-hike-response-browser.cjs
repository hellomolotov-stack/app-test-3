const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { build } = require('esbuild');
const { chromium } = require('./_playwright.cjs');

(async () => {
    const { outputFiles } = await build({ bundle: true, write: false, format: 'iife', stdin: {
        resolveDir: process.cwd(), contents: `
        import {state} from './js/state.js';
        import {initFirebase} from './js/firebase.js';
        import {showBottomSheet} from './js/ui/calendar.js';
        const date='2099-01-10';
        const people=Object.fromEntries(Array.from({length:window.testCount},(_,i)=>[i,{userId:i+1,name:'участник '+(i+1),timestamp:i+1}]));
        window.firebase={initializeApp(){},database:()=>({ref:path=>({once:async()=>({val:()=>path.startsWith('hikeParticipants/')?people:null}),on:(event,fn)=>fn({val:()=>people}),off(){}})})};
        initFirebase();state.user={id:123};state.userCard={status:'inactive'};
        state.hikesWithTitle=[{date,title:'тестовый хайк',tags:['12 км'],image:'/assets/box/bg-rock.jpg',features:'описание маршрута '.repeat(180),leaders:[]}];
        state.hikesWithTitle.push({...state.hikesWithTitle[0],date:'2000-01-10'}, {...state.hikesWithTitle[0],date:'2099-01-17'});
        state.hikesList=state.hikesWithTitle;state.hikesData=Object.fromEntries(state.hikesWithTitle.map(h=>[h.date,h]));
        window.footerPreview={render(booked=false,index=0){state.hikeBookingStatus={[index]:booked};showBottomSheet(index);},setUser(id){state.user={id};}};
        footerPreview.render();`
    } });
    const browser = await chromium.launch({ channel: 'chrome', headless: true });
    try {
        for (const width of [320, 390, 600]) {
            const page = await browser.newPage({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true });
            const errors = [];
            page.on('pageerror', e => errors.push(e.message));
            let status = "";
            await page.route('**/*', async route => {
                const u = new URL(route.request().url());
                if (u.host !== 'footer.local') return route.abort();
                if (u.pathname === '/api/me') {
                    const { choice } = route.request().postDataJSON();
                    if (choice !== undefined) status = choice || '';
                    return route.fulfill({ json: { status } });
                }
                if (u.pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<meta name="viewport" content="width=device-width,initial-scale=1"><main id="mainContent"></main>' });
                if (u.pathname.startsWith('/assets/') && !u.pathname.includes('..')) {
                    const file = path.join(process.cwd(), u.pathname);
                    if (fs.existsSync(file)) return route.fulfill({ path: file });
                }
                return route.abort();
            });
            await page.goto('http://footer.local/');
            await page.addStyleTag({ content: fs.readFileSync('style.css', 'utf8') });
            await page.addScriptTag({ content: `window.Telegram={WebApp:{initData:"fixture",initDataUnsafe:{},HapticFeedback:{impactOccurred(){}},BackButton:{hide(){},show(){},onClick(){},offClick(){}}}};window.toggleShareButton=()=>{};` });
            const count = width === 320 ? 1 : width === 390 ? 2 : 5;
            await page.evaluate(n => { window.testCount = n; }, count);
            await page.addScriptTag({ content: outputFiles[0].text });
            const button = page.locator('.next-hike-toggle');
            await button.waitFor({ timeout: 5000 });
            await page.waitForTimeout(600);
            assert.equal(await page.locator('.hike-intent').count(), 0);
            const chip = await page.locator('.spots-counter-chip').boundingBox();
            assert.equal(await page.locator('.spots-counter-chip').textContent(), `⛰️ ${count} ${count === 1 ? 'идёт' : 'идут'}`);
            assert.equal(await button.textContent(), 'пойду в другой раз');
            const rect = await button.boundingBox();
            assert.ok(chip.x + chip.width <= rect.x && Math.abs(chip.y - rect.y) < 10);
            assert.ok(rect.x + rect.width <= width);
            await button.click();
            await page.locator('.next-primary').waitFor();
            assert.equal(await page.locator('.next-hike-details p').textContent(), 'сообщить в Телеграм об открытии записи на следующий хайк?');
            await page.locator('.next-primary').click();
            await button.filter({ hasText: 'напомним' }).waitFor();
            await page.evaluate(() => footerPreview.render(false, 2));
            await page.evaluate(() => footerPreview.render(false, 0));
            await button.filter({ hasText: 'напомним' }).waitFor();
            await button.click();
            await page.getByText('отключить напоминание').click();
            await button.filter({ hasText: '✓ пойду в другой раз' }).waitFor();
            await button.click();
            await page.getByText('убрать отметку', { exact: true }).click();
            await button.filter({ hasText: /^пойду в другой раз$/ }).waitFor();
            await page.evaluate(() => footerPreview.render(true));
            assert.equal(await button.count(), 0);
            assert.deepEqual(errors, []);
            await page.close();
        }
        console.log('Next hike passed at 320/390/600');
    } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
