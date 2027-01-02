const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('./_playwright.cjs');

const root = path.resolve(__dirname, '..');
const fixtures = {
    '2026-12-20': { title: 'хайк на Аю-Даг', start_time: '11:00' },
    '2027-01-03': { title: 'хайк на Демерджи', start_time: '11:00' },
    '2027-01-10': { title: '', emoji: '⛰️' },
};

(async () => {
    const browser = await chromium.launch({ channel: 'chrome', headless: true });
    try {
        for (const [width, member, ticket] of [[320, false, false], [390, true, true], [390, false, false], [430, true, false]]) {
            const hikes = { ...fixtures };
            if (!ticket) delete hikes['2027-01-03'];
            const page = await browser.newPage({ viewport: { width, height: 844 }, hasTouch: true });
            const errors = [], subscriptions = [], privateRequests = [];
            const answer = 'private_answer_fixture', draft = 'private_question_fixture';
            page.setDefaultTimeout(16000);
            page.on('pageerror', e => errors.push(e.message));
            await page.addInitScript(({ hikes, member, ticket }) => {
                const values = { hikes, 'members/123': member ? { user_id: 123, card_image_url: '/assets/card-front.jpg' } : null, 'userRegistrations/123': ticket ? { '2027-01-03': true } : {} };
                const user = { id: 123, first_name: 'Аня', allows_write_to_pm: true };
                window.Telegram = { WebApp: { initData: 'test-only', initDataUnsafe: { user, start_param: new URLSearchParams(location.search).get('startapp') || '' }, platform: 'tdesktop',
                    expand() {}, onEvent() {}, offEvent() {}, disableVerticalSwipes() {},
                    BackButton: { hide() {}, show() {}, onClick() {}, offClick() {} },
                    HapticFeedback: { impactOccurred() {}, selectionChanged() {} } } };
                window.firebase = { initializeApp() {}, database: () => ({ ref: p => ({
                    orderByChild() { return this; }, startAt() { return this; },
                    once: async () => ({ val: () => values[p] || null }),
                    on: (e, cb) => setTimeout(() => cb({ val: () => values[p] || null }), 2200), off() {},
                }) }), auth: () => ({ currentUser: { uid: '123' }, onAuthStateChanged(cb) { queueMicrotask(cb); return () => {}; } }) };
            }, { hikes, member, ticket });
            await page.route('**/*', async route => {
                const req = route.request(), u = new URL(req.url());
                if ([answer, draft].some(text => req.url().includes(text) || req.postData()?.includes(text))) {
                    privateRequests.push(u.pathname);
                }
                if (req.postData()?.includes('hikeWaitlist')) subscriptions.push('hike');
                if (u.origin === 'https://app-startup.local') {
                    if (u.pathname === '/api/hikes') return route.fulfill({ json: hikes });
                    if (u.pathname === '/api/me' && req.postData()?.includes('"research_2026"')) subscriptions.push('research');
                    if (u.pathname === '/api/me' && req.postData()?.includes('"research_book"')) {
                        if (!member) return route.fulfill({ status: 403, json: { error: 'card required' } });
                        return route.fulfill({ json: {
                            questions: Array.from({ length: 5 }, (_, i) => `вопрос ${i + 1}?`),
                            pages: Array.from({ length: 5 }, (_, i) => i === 3
                                ? '<div class="take"><h2>вопрос 4</h2><p>пробное упражнение</p></div>'
                                : `<p>страница ${i + 1}</p>`),
                        } });
                    }
                    if (u.pathname === '/api/me') return route.fulfill({ json: { uid: '123', card: { status: member ? 'active' : 'inactive', hikes: 0, cardUrl: member ? '/assets/card-front.jpg' : '' }, regs: ticket ? { '2027-01-03': true } : {}, notes: [], stories: [], collections: {}, people: [], links: [], stats: {} } });
                    if (u.pathname.startsWith('/api/')) return route.fulfill({ json: { metrics: { hikes: 34, kilometers: 420, locations: 20, meetings: 120 }, going: {}, collections: {}, created: 0 } });
                    const file = path.join(root, u.pathname === '/' ? 'index.html' : u.pathname);
                    if (fs.existsSync(file) && fs.statSync(file).isFile()) return route.fulfill({ path: file, ...(file.endsWith('.js') ? { contentType: 'application/javascript' } : {}) });
                }
                if (req.resourceType() === 'script') return route.fulfill({ contentType: 'application/javascript', body: '' });
                return route.fulfill({ json: { status: 'ok' } });
            });
            await page.clock.install({ time: new Date('2026-12-27T20:01:00Z') });
            await page.goto('https://app-startup.local/?startapp=calendar');
            const card = page.locator('.cf-research');
            const cover = page.locator('.research-book-host [data-flow="launch"]');
            const reader = page.locator('.research-reader');
            const night = reader.locator('article.volume[data-tone="night"]');
            await page.locator('.cf-print.is-on').waitFor();
            assert.equal(await page.locator('.cf-print.is-on').textContent(), '🔎');
            await page.waitForFunction(() => {
                const r = document.querySelector('.cf-research')?.getBoundingClientRect();
                return r && Math.abs(r.left + r.width / 2 - innerWidth / 2) < 1 && Math.abs(r.width - 200) < 0.2;
            });
            assert.equal(await card.count(), 1);
            assert.equal(await card.getAttribute('data-date'), null);
            assert.equal(await card.getAttribute('aria-pressed'), null);
            assert.equal(await card.locator('.cf-tlab').textContent(), 'открыть');
            assert.equal(await card.locator('.cf-sw').count(), 0);
            await page.waitForFunction(() => {
                const r = document.getElementById('calendarContainer')?.getBoundingClientRect();
                return r && !!window._keepTarget && Math.abs(r.top + r.height / 2 - innerHeight / 2) < 3;
            });
            await cover.waitFor();
            assert.equal(await cover.count(), 1);
            assert.equal(await page.locator('.research-release, .research-clock').count(), 0);
            if (ticket) {
                await page.locator('.rd-pass-open[data-ticket="2027-01-03"]').waitFor();
            } else {
                await page.locator('#v2TeaserBtn[data-date="2027-01-10"]').waitFor();
            }
            if (process.env.CALENDAR_SCREENSHOTS) await page.screenshot({ path: path.join(process.env.CALENDAR_SCREENSHOTS, 'research-' + width + '.png') });
            await card.tap();
            await night.waitFor();
            assert.equal(await reader.count(), 1);

            // Opening a fresh home after the old release deadline must still show a working book.
            await page.clock.setFixedTime(new Date('2027-01-01T00:00:00+03:00'));
            await page.goto('https://app-startup.local/');
            await page.locator('html.app-ready .research-book-host').waitFor();
            assert.equal(await cover.count(), 1);
            if (process.env.CALENDAR_SCREENSHOTS) await cover.screenshot({ path: path.join(process.env.CALENDAR_SCREENSHOTS, 'book-' + width + '.png') });
            await cover.tap();
            await night.waitFor();
            assert.equal(await reader.count(), 1);
            assert.equal(await night.getAttribute('data-face'), 'ui');
            assert.equal(await reader.locator('.question-row').count(), 5);
            assert.equal(await reader.locator('.question-row svg').count(), 0);
            await reader.locator('[data-a="index"]').tap();
            assert.equal(await reader.locator('.index-row[data-a^="chapter-"]').count(), 16);
            assert.equal(await reader.locator('.gate-note').count(), member ? 0 : 1);
            assert.equal(await reader.locator('.index-row.locked').count(), member ? 0 : 15);
            await reader.locator('[data-a="intro"]').tap();
            await reader.locator('.preface').waitFor();
            await reader.locator('[data-a="chapter-1"]').tap();
            await reader.locator('[data-a="all"]').tap();
            const leaves = reader.locator('.page .leaf');
            await leaves.first().waitFor();
            assert.equal(await leaves.count(), 5, 'The full first chapter is open to everyone');
            const last = leaves.last();
            assert.equal(await reader.locator('.hairline').count(), 0);
            assert.equal(await reader.locator('.counter').count(), 1);
            assert.match(await last.locator('.footlinks summary').textContent(), /^о\s+встрече$/);
            assert.equal(await last.locator('.footlinks [data-a="open-3"]').count(), 1);
            assert.equal(await last.locator('.question').count(), 1);
            assert.equal(await last.locator('.prompt').count(), 0, 'Show the final question only once');
            const invite = last.locator('.research-invite');
            assert.equal(await invite.locator('.ri-read').textContent(), member ? 'читать дальше' : 'ещё 15 наблюдений с картой');
            assert.equal(await last.evaluate(leaf => {
                const face = selector => getComputedStyle(leaf.querySelector(selector)).fontFamily;
                return face('.question') === face('.ri-heading') && face('.question') === face('textarea.ri-question');
            }), true);
            assert.match(await invite.locator('.ri-intro').textContent(), /на\s+мастермайнде/);
            assert.doesNotMatch(await invite.textContent(), /привале|книг/i);
            const question = invite.locator('.ri-question');
            await invite.locator('.ri-personal').tap();
            await invite.locator('.ri-answer').fill(answer);
            await invite.locator('.ri-personal').tap();
            assert.equal(await question.inputValue(), '', 'Personal answers stay out of the question draft');
            await invite.locator('.ri-example:visible').tap();
            assert.ok((await question.inputValue()).trim());
            await invite.locator('.ri-delete:visible').tap();
            assert.equal(await question.inputValue(), '');
            await question.fill(draft);
            await reader.locator('[data-a="saved"]').tap();
            const collection = reader.locator('.ri-saved');
            assert.equal(await collection.locator('.ri-question').inputValue(), draft);
            await collection.locator('.ri-personal').tap();
            assert.equal(await collection.locator('.ri-answer').inputValue(), answer);
            await reader.locator('[data-a="resume"]').tap();
            assert.equal(await question.inputValue(), draft);
            const sheet = page.locator('.cs-overlay');
            if (member) {
                assert.match(await invite.locator('.ri-action').textContent(), /обсудить\s+дату/);
                assert.equal(await invite.locator('.ri-card').count(), 0);
            } else {
                await invite.locator('.ri-action').tap();
                assert.equal(await sheet.count(), 0, 'Explain the meeting before offering a card');
                await invite.locator('.ri-card').tap();
                await sheet.waitFor();
                assert.match(await sheet.locator('h2').first().textContent(), /своим\s+вопросом/);
                assert.doesNotMatch(await sheet.textContent(), /private_(answer|question)_fixture/);
                assert.equal(await sheet.locator('.cs-buy').count(), 1);
                assert.ok(await sheet.evaluate(el => el.querySelector('.cs-scroll').getBoundingClientRect().bottom
                    <= el.querySelector('.cs-bar').getBoundingClientRect().top + 1), 'Stay clear of the payment controls');
                const selected = sheet.locator('.cs-plan[aria-pressed="true"]');
                const checkPlan = async plan => {
                    assert.equal(await selected.getAttribute('data-plan'), plan);
                    const price = await selected.locator('b').innerText();
                    const normalize = text => text.replace(/\s+/g, ' ');
                    assert.ok(normalize(await sheet.locator('#csBuy').innerText()).includes(normalize(price)));
                };
                await checkPlan('season');
                await sheet.locator('[data-plan="permanent"]').tap();
                await checkPlan('permanent');
                await sheet.locator('.cs-grab').tap();
                await sheet.waitFor({ state: 'detached' });
                assert.equal(await question.inputValue(), draft);
            }
            await invite.locator('.ri-read').tap();
            const related = reader.locator('.scene[data-mode="related"]');
            await related.waitFor();
            assert.equal(await related.locator('details[open] [data-a="chapter-13"]').count(), 1);
            assert.equal(await related.locator('[data-a="chapter-5"]').count(), 1);
            const next = related.locator('details').filter({ has: page.locator('[data-a="chapter-0"]') });
            await next.locator('summary').tap();
            await next.locator('[data-a="chapter-0"]').tap();
            const chapter = reader.locator('.scene[data-chapter="0"]');
            if (member) {
                await chapter.waitFor();
                const questions = chapter.locator('.question-row');
                assert.equal(await questions.count(), 5);
                assert.match(await questions.first().textContent(), /вопрос\s+1\?/);
                assert.equal(await page.locator('.cs-overlay').count(), 0);
                await reader.locator('[data-a="open-3"]').tap();
                assert.equal(await reader.locator('.take h2').count(), 0, 'Do not repeat the heading in an exercise');
                await reader.locator('[data-a="keep-0"]').tap();
                await reader.locator('[data-a="saved"]').tap();
                await reader.locator('.aux .take h2').waitFor();
                await reader.locator('[data-a="resume"]').tap();
                await reader.locator('.next').tap();
                await reader.locator('.prev').tap();
                assert.match(await reader.locator('.counter').textContent(), /4\s+из\s+5/);
            } else {
                await sheet.waitFor();
                assert.equal(await chapter.count(), 0);
                await sheet.locator('.cs-grab').tap();
                await sheet.waitFor({ state: 'detached' });
                if (!await reader.count()) await cover.tap();
            }
            await reader.locator('[data-a="settings"]').tap();
            await reader.locator('[data-a="warm"]').tap();
            await reader.locator('[data-a="serif"]').tap();
            await reader.locator('[data-a="larger"]').tap();
            await reader.locator('article.volume[data-tone="warm"][data-face="serif"]').waitFor();
            assert.ok(await reader.locator('.page').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
            await reader.locator('[data-a="ui"]').tap();
            await reader.locator('[data-a="day"]').tap();
            await reader.locator('article.volume[data-tone="day"]').waitFor();
            await reader.locator('[data-a="close"]').tap();
            assert.equal(await reader.locator('article.volume').getAttribute('data-tone'), 'day');
            if (member) {
                await reader.locator('[data-a="saved"]').tap();
                await collection.locator('.ri-action').tap();
                const chat = page.locator('.bot-chat-overlay');
                const message = chat.locator('.chat-textarea');
                await message.waitFor();
                assert.equal(await reader.count(), 0, 'The reader must not cover the chat');
                const initial = await message.inputValue();
                assert.match(initial, /мастермайнд/);
                assert.ok(!initial.includes(draft) && !initial.includes(answer));
                await chat.getByRole('button', { name: 'добавить мой вопрос' }).tap();
                assert.ok((await message.inputValue()).includes(draft));
                assert.ok(!(await message.inputValue()).includes(answer));
                assert.equal(await chat.locator('.chat-bubble.user').count(), 0, 'Adding text does not send a message');
            }
            assert.deepEqual(subscriptions, [], 'Reading must not access either waitlist');
            assert.deepEqual(privateRequests, [], 'Never transmit private answers or question drafts');
            assert.deepEqual(errors, []);
            await page.close();
        }
        console.log('Research book, guest and member chapters, reader settings: PASS');
    } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
