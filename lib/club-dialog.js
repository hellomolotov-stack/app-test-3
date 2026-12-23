'use strict';
const support = require('./club-support');
const buttons = (...rows) => ({ inline_keyboard: rows.map(row => Array.isArray(row) ? row : [row]) });
const cb = (text, callback_data) => ({ text, callback_data });
const app = (text, part) => ({ text, url: 'https://t.me/yaltahiking_bot?startapp=' + part + '&mode=fullscreen' });
const next = app('🏔 ближайший хайк', 'nearest');
const calendar = app('🗓 календарь', 'calendar');
const card = app('🌟 карта интеллигента', 'buy_card');
const bookings = app('🎫 мои записи', 'bookings');
const ask = cb('💬 задать вопрос', 'ask');
const menu = buttons(next, [calendar, bookings], card, [ask, cb('🔔 мои сообщения', 'prefs')], cb('как всё устроено', 'faq_list'));
const help = 'напиши свой вопрос прямо сюда, ответ придёт в этот чат 🤍';
const prefs = { all: 'зовите на каждую вершину', important: 'раз в неделю, самое важное', hikes: 'только анонсы хайков', none: 'давайте помолчим' };
const topics = { exp_nature: 'горы и природа', exp_social: 'хочу познакомиться с людьми', exp_curious: 'просто интересно, что за клуб' };
const doubts = {
    d_awkward: ['буду чувствовать себя неловко', 'многие приходят одни. перед стартом мы знакомимся, а в пути ты сам решаешь, поболтать или пройтись в тишине'],
    d_pace: ['вдруг не смогу идти в темпе', 'смотри длину, набор высоты и сложность в карточке хайка. если сомневаешься, напиши нам, поможем выбрать маршрут'],
    d_gear: ['нет нужной обуви и одежды', 'открой описание хайка и посмотри, что понадобится на маршруте. про обувь для конкретной тропы лучше спросить у нас заранее'],
    d_shy: ['я стеснительный', 'можешь просто идти рядом и слушать. можно начать с вопроса, кто уже бывал на этой тропе'],
    d_ordinary: ['я здесь новичок', 'первый хайк когда-то был у каждого из нас 🤍']
};
const choices = obj => buttons(...Object.entries(obj).map(([k,v]) => cb(Array.isArray(v) ? v[0] : v, k)));
const profile = uid => 'clubBot/users/' + uid;
const has = (obj, k) => Object.hasOwn(obj, k);
async function flow(s, user, data, say) {
    const m = /^fl:([a-zA-Z0-9_-]+):([a-zA-Z0-9_-]+):(\d{1,2})$/.exec(data);
    if (!m) return;
    const [, id, step, ix] = m;
    const nodes = (await s.read('flows/' + id))?.nodes;
    const btn = nodes?.[step]?.buttons?.[Number(ix)];
    if (!btn || !await s.claim('flow_clicks/' + id + '/' + step + '/' + user.id,
        { i: Number(ix), ts: Math.floor(Date.now()/1000) })) return;
    const inc = { '.sv': { increment: 1 } };
    await s.put('flow_stats/' + id + '/' + step + '/clicks/' + ix, inc);
    const node = nodes[btn.next];
    if (!node?.text || !/^[a-zA-Z0-9_-]+$/.test(btn.next)) return;
    const list = (node.buttons || []).map((b,i) => cb(b.label || '›', 'fl:' + id + ':' + btn.next + ':' + i));
    await say(String(node.text).replaceAll('[имя]', () => user.first_name || 'друг'), list.length ? buttons(...list) : undefined);
    await s.put('flow_stats/' + id + '/' + btn.next + '/sent', inc);
}
async function dialog(s, update) {
    const query = update.callback_query;
    const msg = query ? query.message : update.message;
    const user = query ? query.from : msg?.from;
    const uid = String(user?.id);
    if (msg?.chat?.type !== 'private' || String(msg.chat.id) !== uid || !/^\d+$/.test(uid) || user.is_bot) return;
    const say = (text, keys) => s.send(uid, text, keys);
    const data = query?.data || '';
    const text = query ? '' : String(msg.text || '').trim();
    const command = text.split(/\s/)[0].split('@')[0];
    const owner = uid === s.admin;
    if (query) await s.telegram('answerCallbackQuery', { callback_query_id: query.id }).catch(() => {});
    if (owner && !query && text && msg.reply_to_message && !command.startsWith('/')) return support.reply(s, msg);
    if (command === '/inbox' && owner) return support.inbox(s);
    if (command === '/stats' && owner) {
        const [appUsers, members, users, rows] = await Promise.all([
            s.read('app_users'), s.read('members'), s.read('clubBot/users'), support.pending(s)
        ]);
        const count = o => Object.keys(o || {}).length;
        return say(['📊 клуб', 'пользователей приложения — ' + count(appUsers),
            'записей в списке карт — ' + count(members), 'запускали /start после восстановления — ' + count(users),
            'вопросов без отметки о доставке — ' + rows.length, 'получить вопросы — /inbox'].join('\n'));
    }
    if (command === '/admin' && owner) return say('/stats — сводка клуба\n/inbox — получить пропущенные вопросы', menu);
    if (/^\/(cashier|cashier_exit|discount_card|shop)$/.test(command) || /^\/start (dc1_|dcs_)/.test(text) || /^dcs?:/.test(data)) {
        return say('касса временно недоступна, покупка не проведена. напиши @hellointelligent');
    }
    if (command === '/start') {
        const old = await s.read(profile(uid));
        await s.patch(profile(uid), { lastStart: Date.now() });
        const name = user.first_name ? ', ' + user.first_name : '';
        if (old?.finished) return say('с возвращением' + name + ' 🤍', menu);
        return say('привет' + name + ' 👋\n\nэто хайкинг интеллигенция. мы ходим в горы из Ялты, встречаемся в городе и знакомимся по пути\n\nрассказать, как проходит первый хайк?',
            buttons(cb('идём →', 'start'), next, calendar, ask, cb('уже с вами', 'already_in')));
    }
    if (data === 'start') return say('что тебя сюда привело?', choices(topics));
    if (has(topics, data)) {
        await s.patch(profile(uid), { experience: data });
        return say('встречаемся в Ялте, знакомимся и вместе выходим на тропу. можно прийти одному или с друзьями', buttons(cb('что происходит на хайке?', 'about_next'), next));
    }
    if (data === 'about_next') return say('идём вместе, останавливаемся на привалах, разговариваем и делаем фотографии. в календаре у каждого маршрута есть своя карточка с подробностями',
        buttons(calendar, cb('а что ещё есть в клубе?', 'hike_more'), cb('есть сомнения', 'show_doubts'), cb('как всё устроено', 'faq_list')));
    if (data === 'show_doubts') return say('что смущает?', choices(doubts));
    if (has(doubts, data)) return say(doubts[data][1], buttons(cb('отпустило', 'doubt_relieved'), cb('ещё думаю', 'show_doubts'), ask));
    if (data === 'hike_more' || data === 'doubt_relieved') return say('посмотри, какие встречи ждут нас в ближайшее время и что даёт карта клуба', buttons(card, cb('сначала попробую хайк', 'card_try_first'), ask));
    if (data === 'already_in' || data === 'card_try_first') {
        await s.patch(profile(uid), { finished: true });
        return say('тогда до встречи на тропе 🤍', menu);
    }
    if (data.startsWith('fl:')) return flow(s, user, data, say);
    if (data.startsWith('pref:') && has(prefs, data.slice(5))) {
        await s.patch('app_users/' + uid, { msg_pref: data.slice(5), msg_pref_at: Math.floor(Date.now()/1000) });
        return say('запомнили 🤍\n' + prefs[data.slice(5)], menu);
    }
    if (data === 'prefs' || text === '🔔 мои сообщения') return say('как часто тебе хочется слышать нас здесь?', buttons(...Object.keys(prefs).map(k => cb(prefs[k], 'pref:' + k))));
    if (data.startsWith('faq_') || text.includes('ℹ️  как всё устроено')) {
        const list = Object.values(await s.read('faq') || {}).filter(x => x?.q && x.a);
        const item = list[Number(data.slice(4))];
        if (item) return say((item.q + '\n\n' + item.a).slice(0,4000), buttons(cb('← к темам', 'faq_list'), next, ask));
        return say('что интересно?', buttons(...list.map((x,i) => cb(x.q, 'faq_' + i)), ask));
    }
    if (data === 'ask' || /^💬\s+задать вопрос$/.test(text)) return say(help);
    const link = [calendar, next, bookings, card].find(b => b.text === text.replace(/ +/g, ' '));
    if (link) return say('открывай 👇', buttons(link));
    if (query || command.startsWith('/') || text === '🏔  маршруты и события') return say('что хочешь сделать?', menu);
    if (owner) return say('для ответа выбери сообщение с вопросом и нажми «ответить»', menu);
    if (!text || text.length > 3400) return say('пришли вопрос текстом до 3400 знаков или напиши @hellointelligent');
    const ok = await support.forward(s, user, String(Date.now()), text, 'bot').catch(() => false);
    return say(ok ? 'передал организаторам 🤍 ответ придёт сюда' : 'не удалось подтвердить доставку, напиши @hellointelligent');
}
module.exports = { dialog };
