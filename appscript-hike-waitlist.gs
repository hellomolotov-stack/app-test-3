// Reference for the existing Apps Script function; replace it rather than adding a duplicate.
function readWaitlistNoticeValue_(path) {
  const response = UrlFetchApp.fetch(FIREBASE_URL + path + '.json?auth=' + FIREBASE_SECRET, { muteHttpExceptions: true });
  if (response.getResponseCode() !== 200) throw new Error('waitlist: cannot read ' + path + ' (' + response.getResponseCode() + ')');
  return JSON.parse(response.getContentText());
}

function notifyHikeWaitlist_(dates, date, title, startTime) {
  const people = {};
  dates.forEach(d => {
    const list = loadHikeWaitlist_(d);
    Object.keys(list).forEach(uid => {
      if (!/^\d+$/.test(uid) || !list[uid] || list[uid].notified_at || people[uid]) return;
      people[uid] = { from: d, name: list[uid].name || '', username: list[uid].username || '' };
    });
  });
  const ids = Object.keys(people);
  if (!ids.length) return 0;

  const template = String(readWaitlistNoticeValue_('booking_open_text/' + date) || '').trim();
  if (!template) {
    Logger.log('waitlist: no saved invitation for ' + date);
    return 0;
  }
  const button = String(readWaitlistNoticeValue_('booking_open_button/' + date) || '').trim().slice(0, 40) || 'открыть хайк';
  const WD = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];
  const MG = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
  const [y, m, d] = date.split('-').map(Number);
  const when = WD[new Date(Date.UTC(y, m - 1, d)).getUTCDay()] + ', ' + d + ' ' + MG[m - 1] + (startTime ? ' · ' + startTime : '');
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  const marks = {};
  let sent = 0;
  let failed = 0;
  ids.forEach(uid => {
    const p = people[uid];
    const greeting = p.name ? esc(template).split('{имя}').join(esc(p.name)) : esc(template).replace(/\{имя\}[,!]?\s*/g, '');
    const text = greeting.split('{название}').join('<b>' + esc(title || 'хайк') + '</b>').split('{дата}').join(esc(when)).trim();
    const res = sendAutoMessage({ userId: uid, text: text, messageKey: 'waitlist_open', username: p.username, firstName: p.name, hikeDate: date, startapp: 'hike_' + date, buttonText: button });
    if (!res || !res.ok) { failed++; return; }
    sent++;
    marks[p.from + '/' + uid + '/notified_at'] = Math.floor(Date.now() / 1000);
  });
  if (Object.keys(marks).length) {
    const saved = UrlFetchApp.fetch(FIREBASE_URL + 'hike_waitlist.json?auth=' + FIREBASE_SECRET, {
      method: 'patch', contentType: 'application/json', payload: JSON.stringify(marks), muteHttpExceptions: true
    });
    if (saved.getResponseCode() !== 200) Logger.log('waitlist: delivery marks write returned ' + saved.getResponseCode());
  }
  Logger.log('waitlist ' + date + ': ' + JSON.stringify({ total: ids.length, sent: sent, failed: failed }));
  return sent;
}
