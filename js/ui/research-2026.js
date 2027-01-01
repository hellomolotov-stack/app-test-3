export function researchDay(i) {
    return `<span class="cf-d cf-print" data-w="${i}"><span role="img" aria-label="исследование">🔎</span></span>`;
}

export function researchCard(i) {
    return `<button type="button" class="cf-card cf-research" data-i="${i}" aria-label="открыть исследование «человеческий опыт 26»" aria-haspopup="dialog">
        <span class="cf-bg"></span><span class="cf-tag">исследование</span>
        <span class="cf-tbar"><span class="cf-tlab">открыть</span></span>
    </button>`;
}
