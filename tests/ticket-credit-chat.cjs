const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require('./_playwright.cjs');

const message = 'Привет, хочу учесть стоимость билета при оформлении карты';
const bundle = require('./_app-bundle.cjs');
const css = fs.readFileSync('style.css', 'utf8');

(async () => {
    const script = await bundle(`
        import { state } from './js/state.js';
        import { openCardSheet } from './js/ui/card-sheet.js';
        import { openOnboardingChat } from './js/ui/onboarding-chat.js';
        import { initFirebase } from './js/firebase.js';
        Object.assign(state, {
            user: { id: 123, first_name: 'Тест', username: 'test' }, userCard: { status: 'inactive' },
            popupConfig: {}, profiles: {}, metrics: {}, hikesWithTitle: [], _userRegs: {}
        });
        Object.assign(window, { openCardSheet, openOnboardingChat });
        const f = window.fixture = { writes: [], links: [], historyReads: 0, participantReads: 0 };
        window.Telegram = { WebApp: { initData: 'test-session' } };
        window.fetch = async (path, options) => {
            const value = JSON.parse(options.body);
            if (path !== '/api/me' || value.action !== 'support') throw new Error('unexpected request');
            if (f.pending) await new Promise(resolve => f.release = resolve);
            if (f.fail) return { ok: true, json: async () => ({ok: false}) };
            f.writes.push({path,value});
            return { ok: true, json: async () => ({ ok: true }) };
        };
        window.firebase = { initializeApp() {}, database: () => ({ ref: path => ({
            async set() { if (!path.endsWith('/read_by_user')) throw new Error('unexpected client write'); },
            orderByChild() { return this; },
            startAt() { return this; },
            on(event, handler) {
                f.replies = (msg, key) => handler({ key, val: () => ({ ...msg, from: 'admin' }) });
            },
            off() { f.replies = null; },
            async once() {
                if (path.startsWith('hikeParticipants/')) { f.participantReads++; return { val: () => ({}) }; }
                f.historyReads++;
                return { val: () => ({ reply: { from: 'admin', text: 'старый ответ', read_by_user: false } }) };
            }
        }) }) };
        initFirebase();
    `, {
        'js/api.js': 'getCardOffer = async () => null;',
        'js/utils.js': 'openLink = url => window.fixture.links.push(url);',
    });
    const browser = await chromium.launch({ channel: 'chrome', headless: true, chromiumSandbox: true });
    try {
        for (const width of [320, 390, 900]) {
            const page = await browser.newPage({ viewport: { width, height: 844 } });
            const errors = [];
            page.on('pageerror', error => errors.push(error.message));
            await page.route('**/*', route => route.request().url() === 'https://chat.local/'
                ? route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }) : route.abort());
            await page.goto('https://chat.local/');
            await page.setContent(`<style>${css}</style><main>тест окна покупки карты</main>`);
            await page.addScriptTag({ content: script });
            await page.evaluate(() => openCardSheet());
            assert.match(await page.locator('#csSupport').textContent(), /зачтём его в стоимость карты/);
            await page.waitForFunction(() => getComputedStyle(document.querySelector('.cs-sheet')).transform === 'none');
            const visible = await page.evaluate(() => {
                const scroller = document.querySelector('.cs-scroll');
                scroller.scrollTop = scroller.scrollHeight;
                const button = document.querySelector('#csSupport');
                const b = button.getBoundingClientRect();
                return b.bottom <= document.querySelector('.cs-bar').getBoundingClientRect().top
                    && document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2) === button;
            });
            assert.ok(visible, `Ticket credit is fully reachable at ${width}px`);
            await page.locator('#csSupport').evaluate(button => { button.click(); button.click(); });
            await page.locator('.chat-bubble.user').getByText(message, { exact: true }).waitFor();
            await page.getByRole('button', { name: 'ещё вопрос', exact: true }).waitFor();
            const result = await page.evaluate(() => ({
                writes: window.fixture.writes, links: window.fixture.links,
                historyReads: window.fixture.historyReads, participantReads: window.fixture.participantReads,
                chatZ: Number(getComputedStyle(document.querySelector('.bot-chat-overlay')).zIndex),
                cardZ: Number(getComputedStyle(document.querySelector('.cs-overlay')).zIndex),
                locked: document.body.style.overflow,
                overflow: document.documentElement.scrollWidth > innerWidth,
            }));
            assert.equal(result.writes.length, 1, 'Double click sends only once');
            assert.equal(result.writes[0].path, '/api/me');
            assert.equal(result.writes[0].value.text, message);
            assert.equal(result.writes[0].value.initData, 'test-session');
            assert.equal(result.writes[0].value.action, 'support');
            assert.match(result.writes[0].value.requestId, /^[a-f0-9]{32}$/);
            assert.deepEqual(result.links, [], 'No external Telegram navigation');
            assert.equal(result.historyReads, 0, 'Unread replies do not intercept the request');
            assert.equal(result.participantReads, 0, 'No unrelated hike prefetch');
            assert.ok(result.chatZ > result.cardZ, 'Chat is above card purchase');
            assert.equal(result.locked, 'hidden');
            assert.equal(result.overflow, false);
            await page.evaluate(() => window.fixture.replies({ text: 'Пришли чек билета' }, 'reply'));
            await page.getByText('Пришли чек билета', { exact: true }).waitFor();
            await page.screenshot({ path: require('./_screenshots.cjs')(`ticket-credit-chat-${width}.png`) });
            await page.locator('.bot-chat-close').click();
            await page.waitForFunction(() => !document.querySelector('.bot-chat-overlay'));
            assert.equal(await page.locator('.cs-overlay.is-on').count(), 1, 'Purchase remains open after closing chat');

            if (width === 390) {
                await page.evaluate(() => { window.fixture.fail = true; });
                await page.locator('#csSupport').click();
                await page.getByText(/не удалось подтвердить доставку/).waitFor();
                assert.equal(await page.locator('.chat-bubble.bot').filter({ hasText: 'передал' }).count(), 0);
                assert.equal(await page.evaluate(() => window.fixture.writes.length), 1);
                await page.locator('.bot-chat-close').click();
                await page.waitForFunction(() => !document.querySelector('.bot-chat-overlay'));
                await page.evaluate(() => { window.fixture.fail = false; window.fixture.pending = true; });
                await page.locator('#csSupport').click();
                await page.waitForFunction(() => window.fixture.release);
                await page.locator('.bot-chat-close').click();
                await page.waitForFunction(() => !document.querySelector('.bot-chat-overlay'));
                await page.evaluate(async () => {
                    window.fixture.pending = false;
                    const opened = openOnboardingChat();
                    window.fixture.release();
                    await opened;
                });
                await page.getByText('старый ответ', { exact: true }).waitFor();
                assert.equal(await page.locator('.chat-bubble.bot').filter({ hasText: 'передал' }).count(), 0, 'Late completion does not contaminate reopened chat');
                assert.equal(await page.locator('.chat-bubble.user').count(), 0);
            }
            assert.deepEqual(errors, [], `No runtime errors at ${width}px`);
            await page.close();
        }
        console.log('Ticket credit chat passed: 320/390/900px, exact message, single send, support write, layering, replies, failure, close/reopen');
    } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
