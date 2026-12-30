// Vector wrapping. The club sample card stays separate from the folds, embossing and bow.
const common = `<defs>
<linearGradient id="edge" x1="0" y1="0" x2=".9" y2=".4">
 <stop stop-color="#ffffff"/><stop offset=".14" stop-color="#919baa"/><stop offset=".34" stop-color="#fff"/><stop offset=".55" stop-color="#d6dae4"/><stop offset=".7" stop-color="#738097"/><stop offset=".78" stop-color="#e1eaf3"/><stop offset=".89" stop-color="#fff"/><stop offset="1" stop-color="#a6b2c1"/>
</linearGradient>


<linearGradient id="glint" x1="0" y1=".1" x2=".9" y2=".55">
 <stop stop-color="#fff" stop-opacity="0"/><stop offset=".35" stop-color="#fff" stop-opacity="0"/><stop offset=".53" stop-color="#fff" stop-opacity=".55"/><stop offset=".63" stop-color="#fff" stop-opacity=".04"/><stop offset=".81" stop-color="#fff" stop-opacity=".12"/><stop offset="1" stop-color="#fff" stop-opacity="0"/>
</linearGradient>
<radialGradient id="aura">
 <stop stop-color="#ffffff"/><stop offset=".15" stop-color="#dfedff" stop-opacity=".67"/><stop offset=".42" stop-color="#b0c0ff" stop-opacity=".20"/><stop offset="1" stop-color="#8b95ff" stop-opacity="0"/>
</radialGradient>
<radialGradient id="dim">
 <stop stop-color="#02030c" stop-opacity=".73"/><stop offset="1" stop-color="#02030c" stop-opacity="0"/>
</radialGradient>
<filter id="soft" x="-50%" y="-50%" width="200%" height="200%" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="2"/></filter>
<filter id="soft8" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="7"/></filter>
<filter id="paper" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
 <feTurbulence type="fractalNoise" baseFrequency=".95" numOctaves="3" stitchTiles="stitch"/>
 <feColorMatrix type="saturate" values="0"/>
 <feComposite in2="SourceGraphic" operator="in"/>
</filter>
<path id="star" d="M0 -15 C1.15 -3 2 -1 10 0 C1.8 1.1 1 3 0 15 C-1.2 3 -1.9 1.1 -10 0 C-2 -1 -1.15 -3 0 -15" />
<g id="glitter"><circle r="21" fill="url(#aura)" opacity=".75"/><use href="#star" fill="white"/></g>
<ellipse id="orbit" cx="0" cy="0" rx="160" ry="42.03" transform="rotate(-20.85)" fill="none"/>
<clipPath id="cardMask"><rect x="-140" y="-84.28" width="280" height="168.56" rx="11"/></clipPath>
<clipPath id="nameMask"><rect x="-136" y="59" width="64" height="21"/></clipPath>
<g id="face">
 <rect x="-140" y="-82" width="280" height="169.5" rx="11" fill="#2e516c"/>
 <rect x="-140" y="-83" width="280" height="169" rx="11" fill="#95c7dc"/>
 <g clip-path="url(#cardMask)">
  <image href="assets/card-front.jpg" x="-140" y="-84.28" width="280" height="168.56" preserveAspectRatio="none"/>
  <g clip-path="url(#nameMask)"><image href="assets/card-front.jpg" x="-140" y="-60.28" width="280" height="168.56" preserveAspectRatio="none"/></g>
  <rect x="-140" y="-84.28" width="280" height="168.56" fill="url(#glint)" opacity=".24"/>
 </g>
 <rect x="-139.6" y="-83.86" width="279.2" height="167.72" rx="10.6" fill="none" stroke="#f6fcff" stroke-opacity=".6" stroke-width=".8"/>
</g>
</defs>`;

const face = `<rect x="-140" y="-78" width="280" height="169" rx="13" fill="#050e29" opacity=".34" filter="url(#soft8)"/><use href="#face"/><g clip-path="url(#cardMask)"><text x="-126" y="72.8" font-family="Georgia,serif" font-size="9.3" fill="white" letter-spacing="1.75" class="gw-personal"></text><rect class="sheen" x="-136" y="-84" width="270" height="169" fill="url(#glint)" opacity=".75" style="transform:translateX(-280px)"/></g>`;

const letter = `<defs>
<linearGradient id="lining" x1="0" y1="0" x2=".38" y2=".95">
 <stop stop-color="#b9c2d1"/><stop offset=".24" stop-color="#9aa4b2"/><stop offset=".35" stop-color="#dfe1ea"/><stop offset=".47" stop-color="#8a94a7"/><stop offset=".69" stop-color="#565c6f"/><stop offset="1" stop-color="#393e50"/>
</linearGradient>
<linearGradient id="leftFold" x1="0" y1=".58" x2="1" y2=".1">
 <stop stop-color="#b3b9c8"/><stop offset=".17" stop-color="#e4e9f1"/><stop offset=".41" stop-color="#fff"/><stop offset=".68" stop-color="#cbd1de"/><stop offset=".96" stop-color="#8c93a1"/>
</linearGradient>
<linearGradient id="rightFold" x1="0" y1="0" x2="1" y2=".43">
 <stop stop-color="#737889"/><stop offset=".25" stop-color="#d0d7e1"/><stop offset=".44" stop-color="#eaebf0"/><stop offset=".7" stop-color="#b8c2d2"/><stop offset=".91" stop-color="#8990a0"/><stop offset="1" stop-color="#ccd1dd"/>
</linearGradient>
<linearGradient id="pocket" x1="0" y1=".25" x2="1" y2=".4">
 <stop stop-color="#a1a8b7"/><stop offset=".18" stop-color="#e3e6ed"/><stop offset=".37" stop-color="#fafbfc"/><stop offset=".52" stop-color="#d3d9e5"/><stop offset=".74" stop-color="#a3aab9"/><stop offset=".94" stop-color="#e7ebf4"/><stop offset="1" stop-color="#f5f7fc"/>
</linearGradient>
<path id="back" d="M35 130 Q35 125 40 122 L168 34 Q180 26 192 34 L320 122 Q325 125 325 130 L325 295 H35Z"/>
<path id="cover" d="M35 126L170 212Q180 219 190 212L325 126V289Q325 295 319 295H41Q35 295 35 289Z"/>
<clipPath id="frontMask"><use href="#cover"/></clipPath>
<g id="imprint" fill="none" stroke-width="1.58">
 <use href="#orbit" transform="translate(179 252) scale(.51)"/>
 <use href="#star" fill="currentColor" stroke="none" transform="translate(243 224) scale(.64)"/>
 <use href="#star" fill="currentColor" stroke="none" transform="translate(115 280) scale(.37)"/>
</g>
<linearGradient id="yearSilver" x1="0" x2="1" y1=".5" y2=".68"><stop stop-color="#636b7b"/><stop offset=".27" stop-color="#9099aa"/><stop offset=".52" stop-color="#575d71"/><stop offset=".77" stop-color="#9299aa"/><stop offset="1" stop-color="#545b6f"/></linearGradient><g id="year"><text x="180" y="262" text-anchor="middle" letter-spacing="-1.65" font-family="-apple-system, BlinkMacSystemFont, Arial, sans-serif" font-size="30" font-weight="750"><tspan data-year>2027</tspan></text></g>
</defs>
<g class="e-all">
 <g class="sleeve rear">
  <ellipse cx="176" cy="291" rx="179" ry="30" fill="url(#dim)"/>
  <use href="#back" fill="url(#lining)" stroke="url(#edge)" stroke-width="1.5"/>
  <use href="#back" filter="url(#paper)" opacity=".3" style="mix-blend-mode:soft-light"/>
  <path fill="none" stroke="#fff" stroke-opacity=".63" d="M36 125L324 125M41 124L169 36Q180 29 191 36L320 124"/>
  <path fill="none" stroke="#42455a" stroke-opacity=".36" d="M36 126L324 126"/>
  <rect x="49" y="69" width="262" height="164" rx="13" fill="#030821" filter="url(#soft8)" opacity=".62"/>
 </g>
 <g class="move-card e-card"><g class="real-card"></g></g>
 <g class="sleeve front">
  <path d="M42 123L180 208L318 123V190L180 256L42 190Z" fill="#132738" opacity=".7" filter="url(#soft)"/>
  <g clip-path="url(#frontMask)">
   <path d="M35 126L200 229L35 304Z" fill="url(#leftFold)"/>
   <path d="M325 126L160 229L325 304Z" fill="url(#rightFold)"/>
   <path d="M31 293L162 200L197 200L330 293V303H31Z" fill="#2a3143" opacity=".44" filter="url(#soft)"/>
   <path d="M30 298L164 206L196 206L330 298" fill="url(#pocket)" stroke="#fff" stroke-width="1.65"/>
   <rect x="34" y="122" width="292" height="178" filter="url(#paper)" opacity=".5" style="mix-blend-mode:soft-light"/>
   <path d="M34 292H326" stroke="#606474" stroke-opacity=".28" stroke-width=".65"/>
   <g transform="translate(0 1)" color="#fff" stroke="#fff"><use href="#imprint"/></g>
   <g color="#47526a" stroke="#7a8496"><use href="#imprint"/></g>
   <use href="#year" fill="white" transform="translate(.25 1.25)"/>
   <use href="#year" fill="url(#yearSilver)"/>
   <rect class="sweep" x="-150" y="123" width="182" height="177" fill="url(#glint)"/>
  </g>
  <use href="#cover" stroke="url(#edge)" fill="none" stroke-width="1.4"/>
  <path d="M36 127L170 213Q180 220 190 213L324 127" stroke="#fff" stroke-width="1.4" opacity=".84" fill="none"/>
  <use href="#glitter" transform="translate(244 224) scale(.58)"/>
  <use href="#glitter" transform="translate(57 294) scale(.52)"/>
 </g>
</g>`;

const ribbonPaint = `<defs>
<linearGradient id="satin" x1="0" y1=".25" x2="1" y2=".15">
<stop stop-color="#a8bc09"/><stop offset=".12" stop-color="#defd12"/><stop offset=".29" stop-color="#fafda7"/><stop offset=".46" stop-color="#e4ff28"/><stop offset=".76" stop-color="#c1de03"/><stop offset=".96" stop-color="#7c9502"/><stop offset="1" stop-color="#effd31"/>
</linearGradient>
<linearGradient id="satiny" x1="0" y1="0" x2=".01" y2="1">
<stop stop-color="#eaff45"/><stop offset=".16" stop-color="#c0d907"/><stop offset=".38" stop-color="#faff90"/><stop offset=".59" stop-color="#e7fe3a"/><stop offset=".91" stop-color="#c6dd06"/><stop offset="1" stop-color="#8ca304"/>
</linearGradient>
<linearGradient id="loop" x1="0" x2="1" y1=".1" y2=".58">
 <stop stop-color="#b6d700"/><stop offset=".19" stop-color="#e0fa0f"/><stop offset=".36" stop-color="#f9ff9c"/><stop offset=".53" stop-color="#e4ff29"/><stop offset=".81" stop-color="#aec604"/><stop offset="1" stop-color="#617206"/>
</linearGradient>
<linearGradient id="inside" x1="0" x2="1" y1=".46" y2=".3">
 <stop stop-color="#e8fa30"/><stop offset=".07" stop-color="#b6cf06"/><stop offset=".21" stop-color="#687501"/><stop offset=".49" stop-color="#3b4d00"/><stop offset=".82" stop-color="#7a9d00"/><stop offset="1" stop-color="#adc501"/>
</linearGradient>
<linearGradient id="tail" x1="0" x2=".16" y1="0" y2="1">
 <stop stop-color="#566500"/><stop offset=".25" stop-color="#c8de02"/><stop offset=".45" stop-color="#f6ff7f"/><stop offset=".58" stop-color="#d7f523"/><stop offset=".84" stop-color="#829900"/><stop offset="1" stop-color="#b4d501"/>
</linearGradient>
<pattern id="weave" width="1.6" height="1.6" patternUnits="userSpaceOnUse" patternTransform="rotate(-21)"><path d="M0 0V2" stroke="#7c8400" stroke-width=".55" opacity=".56"/></pattern>
<g id="knotLoop">
 <path d="M-1 2C-32 -12 -64 -66 -83 -48C-91 -42 -91 -20 -90 -8C-87 19 -38 17 -1 9Z" fill="url(#inside)"/>
 <path d="M-88 2C-76 21 -29 7 -7 4L-2 9C-34 21 -80 27 -88 2" fill="url(#satiny)"/>
 <path d="M-88 1C-84 -15 -49 -5 -4 7L-2 -3C-23 -25 -67 -65 -82 -49C-90 -41 -93 -9 -88 1Z" fill="url(#loop)" stroke="#f0fc73" stroke-width=".6"/>
 <path d="M-88 1C-84 -15 -49 -5 -4 7L-2 -3C-23 -25 -67 -65 -82 -49C-90 -41 -93 -9 -88 1Z" fill="url(#weave)" opacity=".55"/>
 <path d="M-88 -1C-76 -20 -49 -4 -7 4M-86 5C-76 22 -48 14 -9 6" fill="none" stroke="#f9ffa0" stroke-width=".85"/>
 <path d="M-82 -47C-68 -58 -36 -33 -5 -5" stroke="#ffffa7" fill="none" opacity=".85"/>
 <path d="M-67 -20Q-46 -12 -7 4L-9 -1Q-53 -19 -67 -20" fill="#fdff72" opacity=".43"/>
</g>
<g id="knot">
 <path d="M-6 -6C-36 -4 -62 31 -69 76L-54 62L-44 78Q-46 34 12 0Z" fill="url(#tail)" stroke="#d6f016" stroke-width=".7"/>
 <path d="M-5 0C-32 11 -59 36 -63 68" stroke="#fff786" fill="none"/>
 <path d="M-4 0Q21 2 24 41L35 32L46 37Q36 6 5 -7Z" fill="url(#tail)" stroke="#eaff51" stroke-width=".75"/>
 <path d="M9 -3Q32 6 43 34" fill="none" stroke="#faff75"/>
 <g transform="translate(-1 -4) scale(.84 1) rotate(14)"><use href="#knotLoop"/></g>
 <g transform="translate(0 1) scale(-1.03 1.03) rotate(23)"><use href="#knotLoop"/></g>
 <path d="M-16 -11Q-8 -20 13 -16Q21 -4 14 13Q7 17 -14 15Q-20 2 -16 -11" fill="url(#satin)" stroke="#eaff45" stroke-width="1" transform="rotate(-14)"/>
 <path d="M-14 -9Q-6 -17 11 -15M-12 14Q-17 2 -13 -8" fill="none" stroke="#f4fd96" transform="rotate(-14)" opacity=".73"/>
</g>
</defs>`;
const ribbon = ribbonPaint + `
<ellipse cx="184" cy="295" rx="146" ry="22" fill="url(#dim)"/>
<g class="move-card b-card"><g class="real-card"></g></g>
<g class="wrap">
 <g class="bandsH"><g transform="translate(0 -14)">
  <rect x="40" y="134" width="280" height="22" fill="#0d2348" filter="url(#soft)" opacity=".7"/>
  <rect x="39" y="130" width="282" height="21" rx="2" fill="url(#satiny)"/>
  <path d="M40 132H320M40 149H320" fill="none" stroke="#faff8a" stroke-width=".85"/>
  <rect x="40" y="130" width="280" height="21" fill="url(#weave)" opacity=".45"/>
 </g>
 </g><g class="bandsV"><g transform="translate(1 0) scale(.865 1)">
  <rect x="82" y="94" width="24" height="169" fill="#0d2348" filter="url(#soft)" opacity=".68"/>
  <rect x="78" y="91.5" width="23" height="174" rx="2" fill="url(#satin)"/>
  <path d="M80 93V264M99 93V264" stroke="#faffae" stroke-width=".65"/>
  <rect x="78" y="91.5" width="23" height="174" fill="url(#weave)" opacity=".5"/>
 </g>
 </g><g class="bow">
  <g transform="translate(79 126) rotate(4) scale(.84)">
   <use href="#knot" transform="translate(3 8)" style="filter:brightness(.1) blur(5px)" opacity=".52"/>
   <use href="#knot"/>
   <use href="#glitter" transform="translate(12 -16) scale(.64)"/>
   <use href="#glitter" transform="translate(63 -61) scale(.37)"/>
  </g>
 </g>
</g>`;

// Keep the banner and real gift in separate SVG namespaces while sharing the same silk.
function scopeArt(svg, prefix) {
    return svg.replace(/(id="|href="#|url\(#)([a-zA-Z][\w-]*)/g, '$1' + prefix + '$2');
}
export const bannerRibbonPaint = scopeArt(ribbonPaint, 'foil-');

let sequence = 0;
export const holidayEnd = Date.parse('2027-01-11T00:00:00+03:00');
export function holidayYear(now = Date.now()) {
    return now >= Date.parse('2026-12-01T00:00:00+03:00') && now < holidayEnd ? 2027 : null;
}

export function giftArt(design, year = holidayYear()) {
    const bow = design === 'ribbon';
    const points = bow
        ? [[294,91,6],[278,79,3],[51,270,6],[57,283,3],[176,299,3],[204,74,4]]
        : [[40,92,5],[271,47,8],[289,54,3],[310,269,4],[88,55,3],[60,314,4]];
    const stars = points.map(([x,y,r]) =>
        `<use href="#glitter" transform="translate(${x} ${y}) scale(${r/10})"/>`).join('');
    // The banner, editor and preview can coexist. Keep local paint and clip references independent.
    const prefix = 'gw' + (++sequence) + '-';
    const shapes = (bow ? ribbon : letter)
        .replace('<g class="real-card"></g>', face)
        .replace('<tspan data-year>2027</tspan>', year === 2027 ? '2027' : '<tspan font-size="20" letter-spacing="0">для тебя</tspan>');
    const svg = scopeArt(common + shapes + stars, prefix);
    return `<svg class="gw-art" data-wrap="${bow ? 'ribbon' : 'letter'}" viewBox="0 0 360 340" focusable="false" aria-hidden="true">${svg}</svg>`;
}

export function setGiftName(element, value) {
    const name = element.querySelector('.gw-personal');
    name.textContent = value.trim();
    name.setAttribute('font-size', Math.min(9.3, 140 / Math.max(1, value.length * .8)));
}

// A tap always works, including on devices without Pointer Events.
export function wireUnwrap(area, open) {
    const envelope = !!area.querySelector('[data-wrap="letter"]');
    const part = area.querySelector(envelope ? '.e-card' : '.bow');
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let start = null;
    function reset() {
        if (!start) return;
        start = null;
        part.style.removeProperty('transition');
        part.style.removeProperty('transform');
    }
    area.onpointerdown = e => {
        if (!e.isPrimary || e.button !== 0) return;
        start = { x: e.clientX, y: e.clientY, distance: 0 };
        area.setPointerCapture?.(e.pointerId);
    };
    area.onpointermove = e => {
        if (!start || !e.isPrimary) return;
        const d = (envelope ? start.y - e.clientY : e.clientX - start.x) * 360 / area.clientWidth;
        start.distance = d;
        if (reduced) return;
        part.style.transition = 'none';
        part.style.transform = envelope
            ? `translate(180px, ${144 - Math.min(30, Math.max(0, d * .52))}px) scale(.91)`
            : `translateX(${Math.max(-23, Math.min(23, d * .35))}px) scale(${Math.max(.72, 1 - Math.abs(d) / 320)})`;
    };
    area.onpointercancel = area.onlostpointercapture = reset;
    area.onpointerup = () => {
        if (!start) return;
        const d = start.distance;
        reset();
        if (envelope ? d > 14 : Math.abs(d) > 14) open();
    };
    area.onclick = open;
}
