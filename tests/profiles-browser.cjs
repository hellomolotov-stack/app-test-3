const assert = require('node:assert/strict');
const { chromium } = require('./_playwright.cjs');
const BASE = 'http://localhost:4185/?screen=profiles';

(async () => {
    const browser = await chromium.launch({ channel: 'chrome', headless: true });
    try {
        const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
        const errors = [];
        page.setDefaultTimeout(7500);
        const widths = [320, 390, 430, 600, 1100];
        await page.route('**/*', route => {
            const url = new URL(route.request().url());
            if (url.pathname === '/api/achievements') return route.fulfill({ json: { collections: {} } });
            if (url.origin === new URL(BASE).origin) return route.continue();
            // Serve a local fixture if the build could not download the optional external background.
            if (url.href === 'https://i.postimg.cc/CLMkCQCK/lrms-2-2.png')
                return route.fulfill({ path: require('node:fs').existsSync('dist/assets/ext/app-bg.webp') ? 'dist/assets/ext/app-bg.webp' : 'assets/card-front.jpg' });
            return route.abort();
        });
        page.on('pageerror', error => errors.push(error.message));
        for (const query of ['', '&regular', '&empty']) {
            await page.goto(BASE + query, { waitUntil: 'domcontentloaded' });
            await page.waitForFunction(() => window.previewProfiles);
            await page.evaluate(async () => {
                const match = getComputedStyle(document.body, '::before').backgroundImage.match(/url\(["']?(.+?)["']?\)/);
                if (!match) throw new Error('Shared background is missing');
                const image = new Image();
                await new Promise((resolve, reject) => {
                    image.onload = resolve;
                    image.onerror = () => reject(new Error('Shared background failed to load'));
                    image.src = match[1];
                });
            });
            const empty = query.includes('empty');
            assert.equal(await page.locator('.gp-card').count(), empty ? 0 : 5);
            assert.equal(await page.locator('.gp-card[data-uid="6"], .profile-contact-btn, #personalMapContainer').count(), 0);
            assert.equal(await page.locator('#gpEdit').textContent(), 'создать свой профиль');
            for (const width of widths) {
                await page.setViewportSize({width, height:844});
                assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
                assert.equal(await page.locator('.gp-grid').evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').length), 2);
                if (!empty) {
                    const card = page.locator('.gp-card[data-uid="3"]');
                    assert.equal(await card.locator('b').textContent(), 'Мария');
                    await card.click();
                    const dialog = page.getByRole('dialog', {name:'профиль Мария'});
                    await dialog.waitFor();
                    assert.equal(await dialog.locator('[data-gp-card]').isVisible(), true);
                    assert.equal(await dialog.locator('[data-gp-free]').isVisible(), true);
                    assert.equal(await page.locator('.admission-overlay').count(), 0);
                    await page.locator('.gp-ov').click({position:{x:4,y:4}});
                    await dialog.waitFor({state:'detached'});
                }
            }
            await page.locator('#gpEdit').click();
            await page.locator('#editProfileForm').waitFor();
        }
        // Only cardholders without a published profile see the looping preview.
        for (const query of ['&regular&member&noProfile', '&regular&member&empty']) {
            await page.goto(BASE + query, { waitUntil: 'domcontentloaded' });
            await page.waitForFunction(() => window.previewProfiles);
            await page.waitForFunction(() => [...document.querySelectorAll('.profile-avatar')].every(image => image.complete));
            assert.equal(await page.locator('#personalMapContainer').count(), 0, 'No personal map behind the member preview');
            assert.equal(await page.locator('.infinite-scroll-wrapper > .profiles-two-columns').count(), 2);
            assert.equal(await page.locator('.infinite-scroll-wrapper > .profiles-two-columns > .profiles-column').count(), 4, 'Fallback uses proper columns too');
            assert.equal(await page.locator('.infinite-scroll-container').getAttribute('aria-hidden'), 'true');
            assert.equal(await page.locator('.infinite-scroll-container').evaluate(el => el.inert), true);
            assert.match(await page.locator('.profile-blur-overlay').evaluate(el => getComputedStyle(el).backdropFilter), /blur\(/, 'Member preview without a profile is obscured');
            if (!query.includes('empty')) {
                const failed = page.locator('.profile-card[data-user-id="3"]').first();
                assert.equal(await failed.locator('.profile-name').textContent(), 'Мария', 'Broken photo keeps card content');
                assert.equal(await failed.locator('.profile-avatar-placeholder').isVisible(), true);
            }
            for (const width of widths) {
                await page.setViewportSize({ width, height: 844 });
                assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `No horizontal overflow at ${width}`);
                const layout = await page.locator('.infinite-scroll-wrapper').evaluate(el => {
                    const groups = [...el.children].map(group => group.getBoundingClientRect());
                    const banner = document.querySelector('.profile-preview-banner')?.getBoundingClientRect();
                    const button = document.querySelector('#profileActionBtn').getBoundingClientRect();
                    return { equal: Math.abs(groups[0].height - groups[1].height) < 1, contiguous: Math.abs(groups[0].bottom - groups[1].top) < 1,
                        overlap: banner ? banner.bottom > button.top : false };
                });
                assert.equal(layout.equal && layout.contiguous, true, 'Two equal seamless animation groups');
                assert.equal(layout.overlap, false, 'Preview banner does not overlap the button');
            }
            await page.setViewportSize({ width: 390, height: 844 });
            const motion = await page.locator('.infinite-scroll-wrapper').evaluate(async el => {
                await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
                const animation = el.getAnimations()[0];
                const duration = animation.effect.getComputedTiming().duration;
                animation.pause();
                animation.currentTime = duration - 1;
                const end = new DOMMatrix(getComputedStyle(el).transform).m42;
                animation.currentTime = 1;
                const start = new DOMMatrix(getComputedStyle(el).transform).m42;
                animation.play();
                return { end, start, groupHeight: el.firstElementChild.offsetHeight };
            });
            assert.ok(Math.abs(motion.end + motion.groupHeight) < 1 && Math.abs(motion.start) < 1, 'Loop wraps exactly one group');
            // Wait for an actual animation frame after resize, even on a busy runner.
            await page.waitForFunction(start => {
                const el = document.querySelector('.infinite-scroll-wrapper');
                const animation = el.getAnimations()[0];
                return animation.playState === 'running' && new DOMMatrix(getComputedStyle(el).transform).m42 < start - 1;
            }, motion.start, { timeout: 4000 });
            await page.locator('#profileActionBtn').click();
            await page.locator('#editProfileForm').waitFor();
        }
        await page.goto(BASE + '&regular&member', { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => window.previewProfiles);
        assert.equal(await page.locator('.profiles-filters').count(), 1, 'Member filters preserved');
        assert.equal(await page.locator('.infinite-scroll-container, .profile-blur-overlay').count(), 0, 'Member list remains clear and static');
        assert.equal(await page.locator('.profile-card[data-user-id="3"] .profile-name').textContent(), 'Мария');
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await page.goto(BASE + '&regular&member&noProfile', { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => window.previewProfiles);
        assert.equal(await page.locator('.infinite-scroll-wrapper').evaluate(el => getComputedStyle(el).animationName), 'none');
        assert.equal(await page.locator('.infinite-scroll-container').evaluate(el => el.inert), true);
        await page.locator('#profileActionBtn').click();
        await page.locator('#editProfileForm').waitFor();
        assert.deepEqual(errors, [], 'No JavaScript exceptions');
        console.log('Profiles browser tests passed: guest/pilot popup, neat columns, empty fallback, broken avatar, upward seamless loop, 320/390/430/600/1100px, member filters, reduced motion');
    } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
