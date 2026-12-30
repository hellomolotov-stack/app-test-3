const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require('./_playwright.cjs');
const bundle = require('./_app-bundle.cjs');
const screenshot = require('./_screenshots.cjs');
const css = fs.readFileSync('style.css', 'utf8');
const checkout = 'https://auth.robokassa.ru/test?InvId=123456789';
const code = 'testgift';
const name = '<u id="testName">Я</u>';
const note = 'чай & <em id="testNote">мандарины</em>';

// The application sees two independent webviews. Only the mocked server can
// carry the gift between them, using the same link the bot would send.
async function screen(browser, script, width, errors, server) {
    const page = await browser.newPage({ viewport: { width, height: 844 } });
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', route => {
        const req = route.request();
        const url = new URL(req.url());
        if (url.origin !== 'https://gift.local') return route.abort();
        if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html>' });
        if (['/assets/card-front.jpg', '/assets/card-grey.png', '/assets/split.png'].includes(url.pathname)) {
            return route.fulfill({ path: url.pathname.slice(1) });
        }
        if (url.pathname !== '/api/me' || req.method() !== 'POST') return route.abort();
        const body = req.postDataJSON();
        if (body.initData !== 'test-session') return route.fulfill({ status: 401, json: {} });
        if (body.action === 'gift_save') {
            server.saves.push(body);
            if (server.fail) return route.fulfill({ status: 502, json: { error: 'test unavailable' } });
            server.presentation = { design: body.design, name: body.name, note: body.note, newYear: 2027 };
            return route.fulfill({ json: { ok: true } });
        }
        if (body.action === 'gift_read' && (body.code === code || String(body.inv) === '123456789')) {
            if (server.failRead) return route.fulfill({ status: 502, json: {} });
            return route.fulfill({ json: { presentation: server.presentation } });
        }
        return route.abort();
    });
    await page.clock.setFixedTime(new Date('2026-12-30T12:00:00Z'));
    await page.goto('https://gift.local/');
    await page.setContent(`<style>${css}</style><main>тест карты</main>`);
    await page.evaluate(() => { window.Telegram = { WebApp: { initData: 'test-session' } }; });
    await page.addScriptTag({ content: script });
    return page;
}

async function checkWrap(page, design) {
    await page.locator(`[data-wrap="${design}"]:visible`).first().waitFor();
    const message = page.locator('.gw-message:visible').first();
    await message.waitFor();
    assert.equal(await message.textContent(), note);
    assert.ok((await page.locator('.gw-body h2:visible').textContent()).startsWith(name + ', '));
    assert.equal(await page.locator('#testName, #testNote').count(), 0, 'Personal fields render as text');
    assert.equal(await page.locator('[data-claim]:visible').count(), 0, 'Unwrapping and claiming are separate');
    await page.locator('[data-unwrap]:visible').last().click();
}

(async () => {
    const script = await bundle(`
        import { state } from './js/state.js';
        import { openCardSheet } from './js/ui/card-sheet.js';
        import { openGiftReceiveScreen, openGiftPaidScreen } from './js/ui/gift.js';
        Object.assign(state, {
            user: { id: 123, first_name: 'Тест' }, userCard: { status: 'active' },
            popupConfig: {}, profiles: {}, metrics: {}, _userRegs: {}, hikesWithTitle: []
        });
        Object.assign(window, { state, openCardSheet, openGiftReceiveScreen, openGiftPaidScreen });
        window.fixture = { payments: [], links: [], calls: [] };
    `, {
        'js/api.js': `
            getCardOffer = async () => null;
            log = () => {};
            initPayment = async data => {
                window.fixture.payments.push(data);
                return { url: '${checkout}', inv_id: 123456789 };
            };
            inviteApi = async (action, data) => {
                window.fixture.calls.push({ action, code: data.code });
                if (action === 'giftStatus') return { ready: true, link: 'https://example.invalid/testgift', gift_card_type: window.fixture.plan };
                if (action === 'giftInfo') return { from_name: 'Тест', gift_card_type: window.fixture.plan };
                if (action === 'giftClaim') return { status: 'ok' };
                throw new Error('unexpected gift action');
            };
        `,
        'js/utils.js': 'openLink = url => window.fixture.links.push(url);',
    });
    const browser = await chromium.launch({ channel: 'chrome', headless: true, chromiumSandbox: true });
    try {
        for (const width of [320, 390, 900]) {
            const errors = [];
            for (const [plan, design] of [['permanent', 'ribbon'], ['season', 'letter']]) {
                const server = { saves: [], fail: width === 390 && plan === 'permanent' };
                const page = await screen(browser, script, width, errors, server);
                await page.evaluate(() => openCardSheet({ gift: true }));
                assert.equal(await page.locator('.cs-plan').count(), 2);
                assert.equal(await page.locator('#csTicket').count(), 0);
                assert.equal(await page.locator('[data-design=letter]').getAttribute('aria-pressed'), 'true');
                assert.equal(await page.locator('[data-plan=season]').getAttribute('aria-pressed'), 'true');
                await page.locator(`[data-plan="${plan}"]`).click();
                await page.locator(`[data-design="${design}"]`).click();
                await page.locator('[name=giftName]').fill(name);
                await page.locator('[name=giftNote]').fill(note);
                const expectedAmount = plan === 'season' ? 5500 : 15000;
                const price = expectedAmount.toLocaleString('ru-RU') + ' ₽';
                const buy = page.locator('#csBuy');
                assert.ok((await buy.textContent()).endsWith(price));
                const overflow = await page.locator('.cs-plan, [data-design], #csBuy').evaluateAll(
                    els => els.some(e => e.scrollWidth > e.clientWidth));
                assert.equal(overflow, false, `Plan or wrapping overflow at ${width}px`);
                await page.screenshot({ path: screenshot(`gift-card-${plan}-${width}.png`) });

                await page.locator('[data-preview]').click();
                await checkWrap(page, design);
                await page.locator('[data-back].gw-main').waitFor();
                assert.equal(await page.locator('[data-claim]').count(), 0);
                await page.locator('[data-back]').click();
                assert.equal(await page.locator('[data-design][aria-pressed=true]').getAttribute('data-design'), design);
                assert.equal(await page.locator('[data-plan][aria-pressed=true]').getAttribute('data-plan'), plan);
                assert.equal(await page.locator('[name=giftName]').inputValue(), name);
                assert.equal(await page.locator('[name=giftNote]').inputValue(), note);
                assert.deepEqual(await page.evaluate(() => window.fixture), { payments: [], calls: [], links: [] });
                assert.equal(server.saves.length, 0, 'Preview is read-only');

                if (server.fail) {
                    const failed = page.waitForResponse(r => r.url().endsWith('/api/me') && r.status() === 502);
                    await buy.click();
                    await failed;
                    await page.waitForFunction(() => {
                        const b = document.querySelector('#csBuy');
                        return b && !b.dataset.busy && !b.disabled;
                    });
                    assert.deepEqual(await page.evaluate(() => window.fixture.links), [], 'No checkout on save failure');
                    assert.equal(await page.locator('[name=giftNote]').inputValue(), note);
                    server.fail = false;
                }
                await buy.click();
                await page.locator('.cs-overlay').waitFor({ state: 'detached' });
                const { payments, links } = await page.evaluate(() => window.fixture);
                assert.deepEqual(links, [checkout]);
                const payload = payments.at(-1);
                assert.equal(payload.cardType, 'gift');
                assert.equal(payload.giftCardType, plan);
                assert.equal(payload.expectedAmount, expectedAmount);
                assert.equal(payload.hikeDate, '');
                const saved = server.saves.at(-1);
                assert.equal(String(saved.inv), '123456789');
                assert.deepEqual([saved.design, saved.plan, saved.name, saved.note], [design, plan, name, note]);
                await page.evaluate(plan => {
                    window.fixture.plan = plan;
                    return openGiftPaidScreen('123456789');
                }, plan);
                await page.locator('[data-share]').waitFor();
                await page.locator(`.gw-paid [data-wrap="${design}"]`).waitFor();
                assert.equal(await page.locator('.gift-link-box').textContent(), 'https://example.invalid/testgift');
                await page.close();

                server.failRead = width === 320 && plan === 'season';
                const receiver = await screen(browser, script, width, errors, server);
                await receiver.evaluate(({ plan, code }) => {
                    state.user = { id: 456 };
                    state.userCard.status = 'inactive';
                    window.fixture.plan = plan;
                    return openGiftReceiveScreen(code);
                }, { plan, code });
                if (server.failRead) {
                    await receiver.locator('[data-retry]').waitFor();
                    assert.equal(await receiver.locator('[data-claim]').count(), 0);
                    server.failRead = false;
                    await receiver.evaluate(() => { window.fixture.calls.length = 0; });
                    await receiver.locator('[data-retry]').click();
                }
                await checkWrap(receiver, design);
                await receiver.locator('[data-claim]').waitFor();
                const title = plan === 'season' ? 'годовая' : 'бессрочная';
                assert.equal(await receiver.locator('.gw-body h2').textContent(), title + ' карта интеллигента');
                const calls = () => receiver.evaluate(() => window.fixture.calls);
                assert.deepEqual(await calls(), [{ action: 'giftInfo', code }]);
                await receiver.locator('[data-claim]').click();
                assert.deepEqual(await calls(), [{ action: 'giftInfo', code }, { action: 'giftClaim', code }]);
                await receiver.getByText('перечитать поздравление').click();
                await checkWrap(receiver, design);
                await receiver.locator('.gw-action .inv-msg').waitFor();
                assert.equal(await receiver.locator('[data-claim]').count(), 0, 'Read again without a duplicate claim');
                await receiver.close();
            }
            const page = await screen(browser, script, width, errors, { saves: [] });
            await page.evaluate(() => { state.userCard.status = 'inactive'; openCardSheet(); });
            assert.equal(await page.getByRole('heading', { name: 'интеллигентное окружение', exact: true }).count(), 1);
            assert.match(await page.locator('[data-plan="season"]').textContent(), /действует год с момента оплаты/);
            assert.match(await page.locator('#csTicket').textContent(), /1\s200\s₽/);
            assert.equal(await page.locator('.cs-calc, .cs-calc-range, [data-design]').count(), 0);
            assert.equal(await page.getByText('посчитай выгоду', { exact: true }).count(), 0);
            await page.screenshot({ path: screenshot(`card-community-${width}.png`) });
            assert.deepEqual(errors, []);
            await page.close();
        }
        console.log('Gift UI passed at 320/390/900px: wrapping, preview, retry, payment, separate claim and ordinary cards');
    } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
