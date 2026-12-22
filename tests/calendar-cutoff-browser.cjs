const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const screenshots = process.env.CALENDAR_SCREENSHOTS || fs.mkdtempSync(path.join(os.tmpdir(), 'calendar-cutoff-'));
fs.mkdirSync(screenshots, {recursive:true});
const { build } = require('esbuild');
const { chromium } = require('./_playwright.cjs');

(async () => {
    const { outputFiles } = await build({ bundle: true, write: false, format: 'iife', stdin: { resolveDir: process.cwd(), contents: `
        import {state} from './js/state.js';
        import {initFirebase} from './js/firebase.js';
        import {renderCalendar,showBottomSheet,closeBottomSheet} from './js/ui/calendar.js';
        import {initPayment} from './js/api.js';
        const people=Object.fromEntries(Array.from({length:9},(_,i)=>[i,{userId:i+1,name:'участник '+(i+1),timestamp:i+1}]));
        window.firebase={initializeApp(){},database:()=>({ref:path=>({once:async()=>({val:()=>path.startsWith('hikeParticipants/')?people:null}),on:(event,fn)=>fn({val:()=>people}),off(){}})})};
        initFirebase();state.user=null;state.userCard={status:'inactive'};
        state.hikesWithTitle=[
            {date:'2026-10-18',title:'хайк на Парагильмен',start_time:'11:00'},
            {date:'2026-10-25',title:'хайк на Ат-Баш',start_time:'11:00'},
            {date:'2026-11-01',title:'хайк на Ильяс-Кая',start_time:'11:00'},
            {date:'2026-11-08',title:'хайк на Демерджи',start_time:'11:00'}
        ];state.hikesList=state.hikesWithTitle;state.hikesData=Object.fromEntries(state.hikesWithTitle.map(h=>[h.date,h]));
        state.hikePhotos={'2026-10-18':'kant-1','2026-10-25':'ayudag-1','2026-11-01':'demerdzhi-3','2026-11-08':'krestovaya-1'};
        window.calendarTest={render(){renderCalendar(document.getElementById('calendarContainer'));},open(index,member=false){state.userCard={status:member?'active':'inactive'};showBottomSheet(index);},close:closeBottomSheet,
            booked(on){state.hikeBookingStatus[1]=on;this.render();},
            placeholder(){state.hikesWithTitle[2].title='';state.hikesWithTitle[2].emoji='⛰️';state.hikesData['2026-11-01']=state.hikesWithTitle[2];this.render();},
            async payment(){try{await initPayment({userId:'123',hikeDate:'2026-10-25',cardType:'ticket'});return 'unexpected';}catch(e){return e.code;}}}; calendarTest.render();` } });
    const browser = await chromium.launch({ channel: 'chrome', headless: true });
    try {
        for (const width of [320, 390, 900]) {
            const page = await browser.newPage({ viewport: { width, height: 1000 }, timezoneId: width === 390 ? 'Europe/Moscow' : 'America/Los_Angeles', hasTouch: true });
            const errors = [];
            page.setDefaultTimeout(5000);
            page.on('pageerror', e => errors.push(e.message));
            await page.route('**/*', route => {
                const url = new URL(route.request().url());
                if (url.host !== 'calendar.local') return route.abort();
                if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<html lang="ru" class="v2"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><main id="mainContent" class="app"><div id="calendarContainer"></div></main></html>' });
                if (url.pathname === '/api/hikes' && /^[a-z]+-\d$/.test(url.searchParams.get('v'))) {
                    const file = path.join('assets/teaser', url.searchParams.get('v') + '.webp');
                    if (fs.existsSync(file)) return route.fulfill({path:file});
                }
                return route.fulfill({json:[]});
            });
            await page.goto('http://calendar.local/');
            await page.evaluate(() => localStorage.setItem('cfHinted2', '1'));
            await page.clock.install({ time: new Date('2026-10-25T11:59:00+03:00') });
            await page.clock.pauseAt(new Date('2026-10-25T11:59:55+03:00'));
            await page.addStyleTag({ content: fs.readFileSync('style.css', 'utf8') });
            await page.addScriptTag({ content: `window.Telegram={WebApp:{initDataUnsafe:{},HapticFeedback:{impactOccurred(){}},BackButton:{hide(){},show(){},onClick(){},offClick(){}}}};window.toggleShareButton=()=>{};` });
            await page.addScriptTag({ content: outputFiles[0].text });
            const card = date => page.locator('.cf-card[data-date="' + date + '"]');
            const hike = card('2026-10-25');
            const footer = page.locator('.floating-sheet-buttons');
            async function checkCard(tag, action) {
                await page.clock.runFor(100);
                assert.equal(await hike.locator('.cf-tag').textContent(), tag);
                assert.equal(await hike.locator('em').textContent(), action);
                assert.equal(await page.locator('#calendarContainer').evaluate(el => el.scrollWidth > el.clientWidth), false);
            }
            const capture = async phase => {
                const clip = await page.locator('#calendarContainer').boundingBox();
                await page.screenshot({path: path.join(screenshots, 'calendar-' + width + '-' + phase + '.png'), clip});
            };
            async function advanceTo(time) {
                const ms = Date.parse('2026-10-25T' + time + '+03:00') - await page.evaluate(() => Date.now());
                await page.clock.fastForward(ms);
            }
            async function closeSheet() {
                await page.evaluate(() => calendarTest.close());
                await page.clock.runFor(350);
            }
            await checkCard('запись открыта', 'детали и запись');
            await capture('open');
            if (width === 390) {
                await page.evaluate(() => calendarTest.open(1));
                assert.equal(await footer.locator('.swipe-track').count(), 1);
            }
            await advanceTo('11:59:59');
            await checkCard('запись открыта', 'детали и запись');
            await advanceTo('12:00:00');
            await checkCard('хайк идёт', 'детали');
            if (width === 390) {
                assert.match(await footer.textContent(), /запись закрыта/);
                assert.equal(await footer.locator('.swipe-track').count(), 0);
                await closeSheet();
            }
            await capture('underway');
            assert.equal(await page.evaluate(() => calendarTest.payment()), 'REGISTRATION_CLOSED');
            for (const member of [false, true]) {
                await page.evaluate(member => calendarTest.open(1, member), member);
                assert.equal(await footer.locator('.swipe-track').count(), 0);
                assert.match(await footer.textContent(), /запись закрыта/);
                await closeSheet();
            }
            await advanceTo('17:59:59');
            await checkCard('хайк идёт', 'детали');
            await advanceTo('18:00:00');
            await checkCard('хайк завершён', 'смотреть отчёт');
            await capture('completed');
            await page.evaluate(() => calendarTest.open(1));
            assert.match(await footer.textContent(), /хайк завершён/);
            assert.equal(await footer.locator('.swipe-track').count(), 0);
            await closeSheet();

            await page.clock.setSystemTime(new Date('2026-10-26T09:00:00+03:00'));
            await page.evaluate(() => calendarTest.render());
            await page.clock.runFor(100);
            const next = card('2026-11-01');
            assert.equal(await next.count(), 1);
            assert.equal(await next.locator('.cf-tag').textContent(), 'запись открыта');
            assert.equal(await page.locator('.cf-d.is-on').getAttribute('data-w'), await next.getAttribute('data-i'));
            await page.evaluate(() => calendarTest.placeholder());
            await page.clock.runFor(100);
            assert.equal(await next.count(), 1);
            assert.equal(await next.locator('.cf-tag').textContent(), 'готовим');
            assert.equal(await next.locator('.cf-sw').count(), 1);

            await page.clock.setSystemTime(new Date('2026-10-25T12:01:00+03:00'));
            await page.evaluate(() => calendarTest.booked(true));
            await checkCard('✓ ты записан', 'детали');
            await page.clock.setSystemTime(new Date('2026-10-25T18:01:00+03:00'));
            await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
            await checkCard('хайк завершён', 'смотреть отчёт');
            assert.deepEqual(errors, []);
            await page.close();
        }
        console.log('Calendar browser passed at 320/390/900: live Moscow cutoff, registration blocked after cutoff, member/guest footer, next-month route, no duplicates and next-day promotion');
    } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
