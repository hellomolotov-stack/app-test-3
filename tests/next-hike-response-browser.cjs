const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { build } = require('esbuild');
const { chromium } = require('./_playwright.cjs');

(async () => {
    const { outputFiles } = await build({ bundle: true, write: false, format: 'iife', stdin: {
        resolveDir: process.cwd(), contents: `
        import {state} from './js/state.js';
        import {v2HomeTopHtml, v2GuestTopHtml, wireRdHomeTop} from './js/ui/rd-home.js';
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
        window.renderHero = (owner, booked = false, teaser = false) => {
            state.userCard.status = owner ? 'active' : 'inactive';
            state.hikeBookingStatus = [booked];
            state.bookingOpens = teaser ? { [date]: '2099-01-09T12:00:00+03:00' } : {};
            document.documentElement.classList.add('v2', 'glow');
            document.getElementById('mainContent').innerHTML = owner ? v2HomeTopHtml() : v2GuestTopHtml();
            wireRdHomeTop();
        };
        renderHero(window.testOwner);`
    } });
    const browser = await chromium.launch({ channel: 'chrome', headless: true });
    try {
        for (const width of [320, 390, 600]) for (const owner of [false, true]) {
            const page = await browser.newPage({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true });
            const errors = [];
            page.on('pageerror', e => errors.push(e.message));
            const answers = new Map(), writes = [];
            let fail = false;
            await page.route('**/*', async route => {
                const u = new URL(route.request().url());
                if (u.host !== 'footer.local') return route.abort();
                if (u.pathname === '/api/me') {
                    const { action, date, choice } = route.request().postDataJSON();
                    if (action !== 'next_hike') return route.fulfill({ json: {} });
                    if (fail) return route.fulfill({ status: 502, json: { error: 'unavailable' } });
                    if (choice !== undefined) {
                        writes.push(choice);
                        answers.set(date, choice);
                    }
                    return route.fulfill({ json: { status: answers.get(date) || '' } });
                }
                if (u.pathname === '/api/going') return route.fulfill({ json: { going: {
                    '2099-01-10': [{ userId: 1, name: 'участник', timestamp: Date.now() }]
                } } });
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
            await page.evaluate(([n, member]) => { window.testCount = n; window.testOwner = member; }, [count, owner]);
            page.setDefaultTimeout(6000);
            await page.addScriptTag({ content: outputFiles[0].text });
            const cta = page.locator('#rdHeroCta');
            const home = page.locator('#rdHeroCta + .next-hike-toggle');
            const notice = page.locator('.next-hike-notice');
            assert.equal(await cta.textContent(), 'открыть хайк');
            await home.tap();
            await home.filter({ hasText: 'напоминание включено' }).waitFor();
            assert.deepEqual(writes, ['notify']);
            assert.equal(await notice.evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(31, 32, 27)');
            assert.equal(await notice.locator('b').textContent(), 'напоминание включено');
            assert.equal(await page.locator('.floating-sheet-buttons:visible').count(), 0);
            await cta.tap();
            const button = page.locator('.floating-sheet-buttons .next-hike-toggle');
            await button.waitFor({ timeout: 5000 });
            await page.waitForTimeout(600);
            assert.equal(await page.locator('.hike-intent').count(), 0);
            assert.equal(await page.locator('.spots-counter-chip').count(), 0);
            assert.equal(await button.textContent(), '✓ напоминание включено');
            await button.tap();
            await home.filter({ hasText: 'пойду в следующий раз' }).waitFor();
            assert.equal(await notice.textContent(), 'напоминание отключено');
            const track = await page.locator('.swipe-track').boundingBox();
            const rect = await button.boundingBox();
            assert.ok(rect.y >= track.y + track.height && rect.x + rect.width <= width);
            await button.tap();
            await button.filter({ hasText: 'напоминание включено' }).waitFor();
            assert.equal(await notice.locator('b').textContent(), 'напоминание включено');
            assert.equal(await notice.locator('small').textContent(), 'напишем в Телеграм, когда откроется запись на следующий хайк');
            assert.equal(await notice.locator('button').count(), 0);
            await page.evaluate(() => footerPreview.render(false, 2));
            await page.evaluate(() => footerPreview.render(false, 0));
            await button.filter({ hasText: 'напоминание включено' }).waitFor();
            await button.tap();
            await button.filter({ hasText: /^пойду в следующий раз$/ }).waitFor();
            assert.equal(await notice.textContent(), 'напоминание отключено');
            assert.deepEqual(writes, ['notify', null, 'notify', null]);
            fail = true;
            await button.tap();
            await home.filter({ hasText: 'повторить проверку' }).waitFor();
            assert.equal(await notice.locator('b').textContent(), 'не удалось подтвердить изменение');
            fail = false;
            await button.tap();
            await home.filter({ hasText: 'пойду в следующий раз' }).waitFor();
            await page.evaluate(() => footerPreview.render(true));
            assert.equal(await button.count(), 0);
            await page.evaluate(member => renderHero(member, true), owner);
            assert.equal(await page.locator('#rdHero.rd-pass').count(), 1);
            assert.equal(await page.locator('#rdHero .next-hike-toggle').count(), 0);
            await page.evaluate(member => renderHero(member, false, true), owner);
            assert.equal(await page.locator('#rdHero.rd-annrow').count(), 1);
            assert.equal(await page.locator('#rdHero .next-hike-toggle').count(), 0);
            assert.deepEqual(errors, []);
            await page.close();
        }
        console.log('Next hike passed at 320/390/600');
    } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
