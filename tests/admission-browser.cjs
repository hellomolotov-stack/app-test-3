const assert = require('node:assert/strict');
const { chromium } = require('./_playwright.cjs');
const BASE = 'http://localhost:4185';
(async () => {
    const browser = await chromium.launch({ channel: 'chrome', headless: true });
    try {
        const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
        page.setDefaultTimeout(6500);
        const errors = [], calls = [];
        page.on('pageerror', e => errors.push(e.message));
        page.on('request', r => { if (new URL(r.url()).pathname === '/api/admission') calls.push(r.method()); });
        for (const suffix of ['', '/?startapp=admission']) {
            await page.goto(BASE + suffix, { waitUntil: 'domcontentloaded' });
            await page.waitForFunction(() => window.previewAdmission);
            assert.deepEqual(await page.evaluate(async () => {
                const { isAdmissionPilot } = await import('/js/admission.js');
                const { requireAdmission } = await import('/js/ui/admission.js');
                return [isAdmissionPilot(), await requireAdmission(), previewAdmission.state.userCard.status];
            }), [false, true, 'active']);
            assert.equal(await page.locator('#admissionEntry,.admission-overlay').count(), 0);
        }
        assert.deepEqual(calls, [], 'Disabled pilot must not request application data');

        // Exercise the pilot in this browser fixture only. No feature flag or account changes on the server.
        await page.route('**/js/admission.js', async route => {
            const response = await route.fetch();
            const source = await response.text();
            assert.match(source, /const ADMISSION_PILOT_ON = false;/);
            await route.fulfill({response,body:source.replace('const ADMISSION_PILOT_ON = false;', 'const ADMISSION_PILOT_ON = true;')});
        });
        await page.goto(BASE + '/?startapp=admission');
        const screen = page.locator('.admission-screen');
        async function fillForm() {
            await screen.locator('#admissionContinue').click();
            await screen.locator('input[name=name]').fill('Макс');
            await screen.locator('label:has([value="local"])').click();
            await screen.locator('label:has([value="alone"])').click();
        }
        await fillForm();
        for (const width of [320,390,430,600,1100]) {
            await page.setViewportSize({width,height:844});
            assert.equal(await screen.evaluate(el=>el.scrollWidth>el.clientWidth+1), false);
        }
        await screen.locator('button[type=submit]').click();
        await screen.getByText('анкета у нас', {exact:true}).waitFor();
        const started = await screen.locator('[data-review-created]').getAttribute('data-review-created');
        await page.reload();
        await screen.getByText('анкета у нас', {exact:true}).waitFor();
        assert.equal(await screen.locator('[data-review-created]').getAttribute('data-review-created'),started);
        const timing = await page.evaluate(async () => {
            const {reviewWindow} = await import('/js/admission.js');
            return [0,90,180].map(min=>reviewWindow(1000,1000+min*60000));
        });
        assert.deepEqual(timing.map(x=>x.countdown),['03:00:00','01:30:00','00:00:00']);
        assert.equal(timing[1].ratio,0.5);
        assert.equal(timing[2].expired,true);
        // Simulate a return after the review deadline without waiting three hours.
        await page.evaluate(async () => {
            const { admission, REVIEW_DURATION } = await import('/js/admission.js');
            admission.serverOffset += REVIEW_DURATION + 1000;
            document.dispatchEvent(new Event('visibilitychange'));
        });
        await screen.locator('.admission-review-overdue').waitFor();
        assert.equal(await screen.locator('[role=progressbar]').getAttribute('aria-valuenow'), '100');
        assert.equal(await screen.locator('[data-review-countdown]').isVisible(), false);

        async function decide(action, expected) {
            await page.goto(BASE);
            await page.waitForFunction(() => window.previewAdmission);
            await page.evaluate(() => window.previewAdmission.openAdmin('admissions'));
            await page.locator('[data-action="' + action + '"]').click();
            await page.locator('#admissionConfirmYes').click();
            await page.locator('.admission-admin-status').filter({ hasText: expected }).waitFor();
            await page.goto(BASE + '/?startapp=admission');
        }
        await decide('approve', 'одобрена');
        await screen.locator('#admissionContinue').click();
        await screen.getByText('сначала отметь, что ознакомился с правилами').waitFor();
        await screen.locator('#admissionRules').check();
        await screen.locator('#admissionContinue').click();
        await screen.waitFor({ state: 'detached' });
        assert.deepEqual(await page.evaluate(() => {
            const state = window.previewAdmission.state;
            return [state.userCard.status, state._admissionRealCard.status];
        }), ['inactive', 'active']);
        await decide('reset', 'заявок пока нет');
        await fillForm();
        await screen.locator('button[type=submit]').click();
        await screen.getByText('анкета у нас', {exact:true}).waitFor();
        await decide('reject', 'отклонена');
        await screen.getByText('спасибо, что рассказал о себе', {exact:true}).waitFor();
        assert.deepEqual(errors, []);
    } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
