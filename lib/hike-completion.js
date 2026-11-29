const yes = value => value === true || ['yes', 'true', '1'].includes(String(value).trim().toLowerCase());

function isInactiveHike(hike) {
    return yes(hike?.cancelled) || /🌧/.test(hike?.emoji || '');
}

function isClubHike(hike) {
    return !!(String(hike?.title || '').trim() && !isInactiveHike(hike) && !yes(hike.city) && !yes(hike.book_club));
}

function completedClubHike(date, hike, now = Date.now()) {
    return !!(/^\d{4}-\d{2}-\d{2}$/.test(date) && isClubHike(hike)
        && now >= Date.parse(date + 'T18:00:00+03:00'));
}

// Keys change exactly at 18:00 MSK, so a warm instance cannot keep pre-completion results.
function completionKey(now) {
    return new Date(now - 15 * 3600000).toISOString().slice(0, 10);
}

module.exports = { isInactiveHike, isClubHike, completedClubHike, completionKey };
