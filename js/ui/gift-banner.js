import { bannerRibbonPaint, holidayEnd, holidayYear } from './gift-art.js';
import { createBowMotion } from './gift-bow.js';
import { openCardSheet } from './card-sheet.js';

function bannerArt() {
    return `<span class="ny-pill">
        <span class="ny-card" aria-hidden="true">
            <svg class="ny-sky" viewBox="197 -5 154 156" focusable="false">
                ${bannerRibbonPaint}
                <defs><path id="ny-twinkle" fill="#fff" d="M0 -12Q1 -1 10 0Q1 1 0 12Q-1 1 -10 0Q-1 -1 0 -12Z"/></defs>
                <g class="ny-tie" transform="translate(274 73)">
                    <rect x="-20" y="-110" width="40" height="225" fill="url(#foil-satin)"/>
                    <rect x="-20" y="-110" width="40" height="225" fill="url(#foil-weave)" opacity=".5"/>
                    <g transform="rotate(-10) scale(.9)">
                        <use href="#foil-knot" transform="translate(4 7)" style="filter:brightness(.12) blur(4px)" opacity=".7"/>
                        <use href="#foil-knot"/>
                    </g>
                </g>
            </svg>
        </span>
        <span>карта в подарок</span>
        <svg class="ny-chevron" width="6" height="11" viewBox="0 0 7 11" fill="none" aria-hidden="true" focusable="false">
            <path stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round" d="m1.5 1.5 4 4-4 4"/>
        </svg>
    </span>`;
}

// Telegram can suspend the webview overnight. Only remove the entry point,
// never a gift that the sender is already editing.
let expiryTimer;
function syncExpiry() {
    clearTimeout(expiryTimer);
    const button = document.getElementById('giftBanner');
    const remaining = holidayEnd - Date.now();
    if (button && remaining > 0) {
        expiryTimer = setTimeout(syncExpiry, Math.min(remaining, 86400000));
        return;
    }
    button?.remove();
    document.removeEventListener('visibilitychange', syncExpiry);
    window.removeEventListener('pageshow', syncExpiry);
}

function wireBanner(button) {
    let motion;
    const open = () => openCardSheet({ source: 'новогодний баннер', gift: true, giftDesign: 'ribbon' });
    button.addEventListener('click', () => {
        if (button.hasAttribute('aria-busy') || document.querySelector('.cs-overlay')) return;
        if (!holidayYear()) return syncExpiry();
        if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return open();

        // Build the animated layers only on the first tap. Static artwork
        // and the editor stay usable even on webviews without SVG motion.
        try {
            motion ??= createBowMotion(button);
        } catch {
            return open();
        }
        if (!motion) return open();
        button.setAttribute('aria-busy', 'true');
        const start = performance.now();
        let opened = false;
        const reset = () => {
            button.removeAttribute('aria-busy');
            motion.reset();
        };
        function frame(now) {
            if (!button.isConnected || document.hidden) return reset();
            const elapsed = Math.max(0, now - start);
            if (!opened && document.querySelector('.cs-overlay, .bottom-sheet.visible, .inv-overlay')) return reset();
            if (elapsed < 930) {
                try {
                    motion.draw(elapsed);
                } catch {
                    reset();
                    if (!opened) open();
                    return;
                }
            }
            // Start the sheet as the ribbon tips leave the pill.
            if (!opened && elapsed >= 724) {
                opened = true;
                open();
            }
            if (elapsed < 1120 && (!opened || document.querySelector('.gw-composer'))) {
                requestAnimationFrame(frame);
            } else reset();
        }
        requestAnimationFrame(frame);
    });
}

export function mountGiftBanner(storiesHost, previous) {
    if (!holidayYear()) return;
    const button = previous || document.createElement('button');
    if (!previous) {
        button.id = 'giftBanner';
        button.type = 'button';
        button.className = 'ny-banner';
        button.setAttribute('aria-haspopup', 'dialog');
        button.setAttribute('aria-label', 'карта в подарок · выбрать упаковку карты');
        button.innerHTML = bannerArt();
        wireBanner(button);
    }
    storiesHost.after(button);
    document.addEventListener('visibilitychange', syncExpiry);
    window.addEventListener('pageshow', syncExpiry);
    syncExpiry();
}
