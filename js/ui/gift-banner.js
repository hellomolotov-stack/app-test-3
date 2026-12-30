import { bannerRibbonPaint, holidayEnd, holidayYear } from './gift-art.js';
import { createBowMotion } from './gift-bow.js';
import { openCardSheet } from './card-sheet.js';

const orbit = (x, y, rx, ry) => `
    <g transform="rotate(-20.85 ${x} ${y})" fill="none">
        <ellipse cx="${x}" cy="${y + 1}" rx="${rx}" ry="${ry}" stroke="#ffffffbe" stroke-width="1.1"/>
        <ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" stroke="#5e6d854f" stroke-width=".85"/>
    </g>`;

function bannerArt() {
    return `<span class="ny-decor" aria-hidden="true">
        <svg class="ny-sky" viewBox="0 0 358 148" preserveAspectRatio="xMidYMid slice" focusable="false">
            ${bannerRibbonPaint}
            <defs>
                <linearGradient id="ny-quiet" gradientUnits="userSpaceOnUse" x1="40" x2="244">
                    <stop stop-color="white" stop-opacity=".12"/><stop offset=".6" stop-color="white" stop-opacity=".14"/>
                    <stop offset=".85" stop-color="white" stop-opacity=".87"/><stop offset="1" stop-color="white"/>
                </linearGradient>
                <mask id="ny-orbits" maskUnits="userSpaceOnUse" x="0" y="0" width="358" height="148">
                    <rect width="358" height="148" fill="url(#ny-quiet)"/>
                </mask>
                <radialGradient id="ny-star">
                    <stop stop-color="white" stop-opacity=".96"/><stop offset=".14" stop-color="#fffeeb" stop-opacity=".68"/>
                    <stop offset="1" stop-color="#e9faff" stop-opacity="0"/>
                </radialGradient>
                <g id="ny-twinkle"><circle r="21" fill="url(#ny-star)" opacity=".6"/>
                    <path fill="#fff" d="M0 -14 Q1 -1 10 0Q1 1 0 14Q-1 1 -10 0Q-1 -1 0 -14"/>
                </g>
                <filter id="foil-soft" x="-50%" y="-50%" width="200%" height="200%" color-interpolation-filters="sRGB">
                    <feGaussianBlur stdDeviation="2"/>
                </filter>
                <filter id="ny-grain"><feTurbulence baseFrequency=".82" numOctaves="3" stitchTiles="stitch"/><feColorMatrix type="saturate" values="0"/></filter>
            </defs>
            <g mask="url(#ny-orbits)">${orbit(229,118,211,48)}${orbit(225,114,202,44)}${orbit(276,80,164,41)}</g>
            <g class="ny-tie" transform="translate(274 73) rotate(14)">
                <rect x="-19" y="-111" width="44" height="226" fill="#242820" opacity=".28" filter="url(#foil-soft)"/>
                <rect x="-20" y="-112" width="40" height="225" fill="url(#foil-satin)"/>
                <rect x="-20" y="-112" width="40" height="225" fill="url(#foil-weave)" opacity=".58"/>
                <path d="M-18 -110V108 M18 -110V108" fill="none" stroke="#fbff9d" stroke-width=".7"/>
                <g transform="rotate(-18) scale(.74)">
                    <use href="#foil-knot" transform="translate(4 8)" style="filter:brightness(.15) blur(4px)" opacity=".46"/>
                    <use href="#foil-knot"/>
                </g>
            </g>
            ${[[284,60,.67],[324,37,.42],[212,81,.34],[226,121,.42]].map(([x,y,s],i) => `
                <g transform="translate(${x} ${y}) scale(${s})">
                    <use class="ny-glint" style="animation-delay:${-i*1.34}s" href="#ny-twinkle"/>
                </g>`).join('')}
            <rect width="358" height="148" filter="url(#ny-grain)" style="mix-blend-mode:soft-light" opacity=".32"/>
        </svg>
    </span>
    <span class="ny-text"><strong>подари карту<br>на Новый год</strong>
        <span class="ny-action">выбрать упаковку
            <svg width="16" height="16" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 9h13M10 4l5 5-5 5"/></svg>
        </span>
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
            // Start the sheet while the tips still slide over the silver.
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

export function mountGiftBanner(calendar, previous) {
    if (!holidayYear()) return;
    const button = previous || document.createElement('button');
    if (!previous) {
        button.id = 'giftBanner';
        button.type = 'button';
        button.className = 'ny-banner';
        button.setAttribute('aria-haspopup', 'dialog');
        button.innerHTML = bannerArt();
        wireBanner(button);
    }
    calendar.before(button);
    document.addEventListener('visibilitychange', syncExpiry);
    window.addEventListener('pageshow', syncExpiry);
    syncExpiry();
}
