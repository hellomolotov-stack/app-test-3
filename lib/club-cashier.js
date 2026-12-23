'use strict';
// Private Telegram messages only. Reuse the existing loyalty handler, including
// membership, staff, mode and ledger checks. No WooCommerce traffic.
const { randomBytes } = require('node:crypto');
const currency = amount => (amount / 100).toLocaleString('ru-RU', { minimumFractionDigits: 2 }) + ' ₽';
const button = (text, callback_data) => [{ text, callback_data }];
const actions = (ref, retry = false) => ({ inline_keyboard: [
    retry ? button('проверить расчёт', 'dc:r:' + ref) : button('покупка оплачена, учесть', 'dc:y:' + ref),
    button('отменить расчёт', 'dc:n:' + ref)
] });
const cashierId = (actor, env) => String(env.DC_CASHIER_IDS || '').split(',').map(s => s.trim()).includes(actor);
function amount(text) {
    const m = /^(\d{1,7})(?:[,.](\d{1,2}))?$/.exec(text);
    if (!m) return null;
    const cents = Number(m[1])*100 + Number((m[2] || '').padEnd(2,'0'));
    return cents > 0 && cents <= 100000000 ? cents : null;
}
async function call(actor, action, args = {}, env = process.env, handler = require('../api/dc-loyalty')) {
    const res = { setHeader(){}, status(code){ this.code=code; return this; }, json(data){ this.data=data; return this; } };
    await handler({ method:'POST', headers:{'x-dc-bot-key':env.DC_CASHIER_BOT_KEY},
        body:{ ...args, mode:env.DC_LOYALTY_MODE, actor, action } }, res);
    if (res.code !== 200) throw new Error(res.data?.error || 'service_unavailable');
    return res.data;
}
async function allowed(actor, env = process.env, api = call) {
    const staff = await api(actor, 'staff_ids');
    if (staff.mode === 'pilot') return require('../api/tg-auth').ADMIN_IDS.includes(actor);
    return staff.mode === 'live' && (cashierId(actor, env) || staff.ids.includes(actor));
}

async function cashier(s, user, { text, command, data }, api = call, env = process.env) {
    const actor = String(user.id);
    const tell = (message, markup) => s.send(actor, (env.DC_LOYALTY_MODE === 'pilot' ? 'ТЕСТ\n' : '') + message, markup);
    const scan = /^(?:\/start\s+|https:\/\/t\.me\/yaltahiking_(?:app|bot)\?start=)?(dc1_\d{1,16}_[a-zA-Z0-9_-]{28})$/.exec(text);
    const tap = /^dc:([ryn]):([a-f0-9]{20})$/.exec(data);
    const box = /^dco:([cp]):(\d{4}-\d{2}-\d{2}):([\w-]{1,20})$/.exec(data);
    const key = 'clubBot/cashier/' + actor;
    const start = command === '/cashier', exit = command === '/cashier_exit';
    const input = amount(text);
    const possible = start || exit || scan || tap || box || /^dc[os]?:/.test(data) || command === '/shop' ||
        command === '/discount_card' || /^(?:\/start )?(?:shop_|dc1_)/.test(text);
    if (!possible && !input && !/^[0-9., ₽]+$/.test(text)) return false;
    const state = await s.read(key);
    if (!possible && !state) return false;
    let current = state;
    try {
        if (box) {
            const r = await api(actor,'box_choice',{date:box[2],number:box[3],choice:box[1]==='c'?'cancel':'pickup'});
            await tell(r.choice==='cancel' ? 'запрос на отмену передан магазину' : 'выбран самовывоз из магазина');
            return true;
        }
        const join = /^\/start shop_([a-z0-9]{8,24})$/.exec(text);
        if (join) {
            await api(actor,'staff_join',{ code:join[1], name:[user.first_name,user.last_name].filter(Boolean).join(' ') });
            await tell('доступ к кассе подключён, открыть /cashier');
            return true;
        }
        if (command === '/shop' || data.startsWith('dcs:')) {
            // The existing API restricts invitations and removals to shop owners.
            const { members } = await api(actor,'staff_list');
            if (data === 'dcs:invite') {
                const { code } = await api(actor,'staff_invite');
                await tell('одноразовая ссылка для сотрудника на 7 дней\nhttps://t.me/yaltahiking_bot?start=shop_' + code);
                return true;
            }
            const remove = /^dcs:([ry]):(\d{1,16})$/.exec(data);
            if (remove && Object.hasOwn(members,remove[2])) {
                if (remove[1] === 'r') {
                    await tell('отозвать доступ к кассе у сотрудника ' + (members[remove[2]].name || remove[2]) + '?',
                        { inline_keyboard: [button('отозвать доступ','dcs:y:' + remove[2]),button('оставить','dcs:list')] });
                } else {
                    await api(actor,'staff_remove',{uid:remove[2]});
                    await tell('доступ сотрудника отозван');
                }
                return true;
            }
            const rows = Object.entries(members || {}).map(([uid,o]) => button('убрать ' + (o.name || uid),'dcs:r:' + uid));
            await tell('сотрудники магазина — ' + rows.length, { inline_keyboard: [...rows,button('создать приглашение','dcs:invite')] });
            return true;
        }
        if (!await allowed(actor,env,api)) { await tell('этот QR проверяет кассир магазина'); return true; }
        if (command === '/discount_card') {
            const r = await api(actor,'card');
            await s.sendQr(actor, r.url);
            return true;
        }
        if (tap && (!state?.ref || state.ref !== tap[2] || state.mode !== env.DC_LOYALTY_MODE)) {
            await tell('это старый расчёт, учёт не изменён'); return true;
        }
        if (state?.ref && !tap) {
            await tell('сначала заверши предыдущий расчёт',actions(state.ref,true)); return true;
        }
        if (exit) {
            await s.put(key,null); await tell('касса закрыта'); return true;
        }
        if (start) {
            await s.put(key,{ at:Date.now(), mode:env.DC_LOYALTY_MODE });
            await tell('отсканируй QR карты камерой телефона или пришли ссылку на него сюда\nвыход /cashier_exit');
            return true;
        }
        if (scan) {
            // A bad or inactive second QR must never leave the previous card selected.
            await s.put(key,null);
            const r = await api(actor,'status',{card:scan[1]});
            await s.put(key,{card:scan[1], at:Date.now(), mode:r.mode});
            await tell('карта активна\nучтено до скидки — ' + currency(r.usedGross) + '\nдоступно под 10% — ' +
                currency(r.remainingGross) + '\nвведи сумму до скидки в рублях, например 1250,50\nвыход /cashier_exit');
            return true;
        }
        if (!tap) {
            if (!input || !state?.card || state.mode !== env.DC_LOYALTY_MODE || Date.now() - state.at > 600000) {
                await tell('отсканируй QR карты заново'); return true;
            }
            const next = { ...state, gross:input, ref:randomBytes(10).toString('hex') };
            const old = await s.db(key);
            if (!old.etag || old.value?.ref || old.value?.card !== state.card ||
                !await s.db(key,'PUT',next,old.etag)) {
                await tell('касса уже обновилась, проверь последний расчёт'); return true;
            }
            current = next;
        }
        const action = tap?.[1] === 'y' ? 'confirm' : tap?.[1] === 'n' ? 'cancel' : 'reserve';
        const result = await api(actor,action,{card:current.card,reference:current.ref,gross:current.gross});
        if (result.state === 'reserved') {
            await tell(['до скидки — ' + currency(result.gross), 'под 10% — ' + currency(result.highGross),
                'под 5% — ' + currency(result.lowGross), 'скидка — ' + currency(result.discount),
                'к оплате — ' + currency(result.payable), 'подтверди только после оплаты, резерв действует до 10 минут'].join('\n'), actions(current.ref));
        } else if (['confirmed','cancelled'].includes(result.state)) {
            await s.put(key,null);
            current = null;
            await tell((result.state === 'confirmed' ? 'покупка учтена' : 'расчёт отменён') + '\nдля следующей покупки отсканируй QR заново');
        } else throw new Error('unknown');
    } catch (e) {
        if (current?.ref && ['reservation_expired','operation_closed','month_changed'].includes(e.message)) {
            await s.put(key,null); await tell('резерв больше не действует, отсканируй карту заново');
        } else if (current?.ref) {
            await tell('статус не подтверждён, проверь этот же расчёт',actions(current.ref,true));
        } else {
            const message = {invite_expired:'приглашение больше не действует',cashier_forbidden:'нужен доступ кассира',owner_only:'доступно владельцу магазина',
                inactive_card:'карта неактивна',invalid_card:'не удалось проверить карту',too_late:'время отмены истекло'};
            await tell(message[e.message] || 'не удалось подтвердить результат, напиши @hellointelligent');
        }
    }
    return true;
}
module.exports = { cashier, amount, call, allowed };
