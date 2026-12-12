const test=require('node:test'), assert=require('node:assert/strict');
const {createHandler}=require('../../api/dc-loyalty'), {signCard}=require('../../lib/dietcakes-loyalty/ledger');
const key='a'.repeat(40), signing='b'.repeat(40), actor='163665735';
function setup(overrides={}) {
 let accesses=0, writes=0, value=null, revision=0;
 const deps={env:{DC_LOYALTY_MODE:'pilot',DC_CARD_SIGNING_KEY:signing,DC_CASHIER_BOT_KEY:key,...overrides},
 activeMember:async()=>{accesses++;return true}, now:()=>Date.parse('2026-10-20T12:00:00Z'),
 store:()=>({async read(){accesses++;return {value,etag:revision}},async compareAndSet(uid,etag,next){if(etag!==revision)return false;value=next;revision++;writes++;return true}})};
 const handler=createHandler(deps);
 return {deps,get accesses(){return accesses},get writes(){return writes}, async request(body,headers={'x-dc-bot-key':key}) { const res={setHeader(){},status(code){this.code=code;return this},json(body){this.body=body;return this}};await handler({method:'POST',body:{mode:'pilot',...body},headers},res);return res }};
}
test('disabled and unauthorized do not read or write member data',async()=>{
 const off=setup({DC_LOYALTY_MODE:'off'});assert.equal((await off.request({action:'card',actor})).code,503);assert.equal(off.accesses,0);
 const api=setup();assert.equal((await api.request({action:'card',actor},{})).code,401);assert.equal(api.accesses,0);
 assert.equal((await api.request({action:'card',actor},{'x-dc-bot-key':'я'.repeat(40)})).code,401);
});
test('pilot denies arbitrary actors and cards; refund permission explicit',async()=>{
 const api=setup();assert.equal((await api.request({action:'status',actor:'123',card:signCard(actor,signing)})).code,403);
 assert.equal((await api.request({action:'status',actor,card:signCard('123',signing)})).code,403);
 assert.equal((await api.request({action:'refund',actor,card:signCard(actor,signing)})).code,403);assert.equal(api.accesses,0);
});
test('inactive member cannot reserve; historical confirmation still works',async()=>{
 const api=setup(), card=signCard(actor,signing), body={actor,card,reference:'test1',gross:100000};
 assert.equal((await api.request({...body,action:'reserve'})).code,200);
 api.deps.activeMember=async()=>false;
 assert.equal((await api.request({...body,reference:'other',action:'reserve'})).code,403);
 assert.equal((await api.request({...body,action:'confirm'})).code,200);
 assert.equal((await api.request({...body,action:'confirm'})).body.payable,90000);
});
test('online is disabled independently and store cannot mint cards',async()=>{
 const api=setup({DC_STORE_KEY:'c'.repeat(40)}), headers={'x-dc-store-key':'c'.repeat(40)};
 assert.equal((await api.request({action:'reserve',actor},headers)).body.error,'online_disabled');
 api.deps.env.DC_ONLINE_ENABLED='1';assert.equal((await api.request({action:'card',actor},headers)).code,403);assert.equal(api.accesses,0);
});
test('app_card: only verified Telegram user with an active card gets own QR',async()=>{
 const api=setup({DC_LOYALTY_MODE:'live'}); api.deps.verifyInitData=d=>d==='ok'?{id:Number(actor)}:null;
 const r=async(b)=>api.request({...b,mode:'live'},{});
 assert.equal((await r({action:'app_card',initData:'bad'})).code,401);
 const good=await r({action:'app_card',initData:'ok'}); assert.equal(good.code,200);
 assert.ok(good.body.url.endsWith(signCard(actor,signing))); assert.equal(api.writes,0);
 api.deps.activeMember=async()=>false; assert.equal((await r({action:'app_card',initData:'ok'})).body.error,'inactive_card');
 const pilot=setup(); pilot.deps.verifyInitData=()=>({id:123});
 assert.equal((await pilot.request({action:'app_card',initData:'x'},{})).body.error,'pilot_card_only');
});
test('hike_order: store key required, notifies organizer with totals; cron summary',async()=>{
 const sk='c'.repeat(40), sent=[], audience=[], db={};
 const api=setup({DC_LOYALTY_MODE:'live',DC_STORE_KEY:sk,DC_ONLINE_ENABLED:'1',CRON_SECRET:'d'.repeat(40)});
 api.deps.notify=async (t, options)=>{sent.push(t); audience.push(options?.paidBoxOrder);};
 api.deps.hikeOrders={async save(o){(db[o.date] ||= {})[o.number]=o;return db[o.date]},async read(d){return db[d]||{}}};
 const order=n=>({number:String(n),status:'paid',date:'2026-10-25',route:'Ай-Петри',name:'Анна',phone:'+7',items:[{name:'CHIKABAR, 40 г',qty:2,total:11800},{name:'Гель <ягодный>',qty:1,total:9000}],total:120000,card_discount:0,ready_food:false});
 const r=b=>api.request({actor:'0',...b,mode:'live'},{'x-dc-store-key':sk});
 assert.equal((await api.request({actor:'0',action:'hike_order',order:order(1),mode:'live'},{})).code,401);
 assert.equal((await r({action:'hike_order',order:{bad:1}})).code,400);
 assert.equal((await r({action:'hike_order',order:order(101)})).code,200);
 assert.match(sent[0], /состав заказа<\/b>\n• CHIKABAR, 40 г × 2\n• Гель &lt;ягодный&gt;\n💳/);
 assert.match(sent[0],/Бокс на хайк 25\.10/); assert.match(sent[0],/Получить на хайке/); assert.doesNotMatch(sent[0],/забираешь в магазине/);
 await r({action:'hike_order',order:order(102)});
 assert.match(sent[1],/2 заказа на 2[\s ]400 ₽/);
 await r({action:'hike_order',order:{...order(102),status:'cancelled'}});
 assert.match(sent[2],/отменён/); assert.match(sent[2],/1 заказ на 1[\s ]200 ₽/);
 assert.deepEqual(audience,[true,true,false]);
 // cron
 const res={setHeader(){},status(c){this.code=c;return this},json(b){this.body=b;return this}};
 const h=require('../../api/dc-loyalty').createHandler(api.deps);
 await h({method:'GET',headers:{authorization:'Bearer wrong'}},res); assert.equal(res.code,401);
 api.deps.now=()=>Date.parse('2026-10-24T14:05:00Z');
});
test('hike_order: оплаченный заказ с Telegram сразу выдаёт значок «хайкинг бокс», сбой выдачи не ломает заказ',async()=>{
 const sk='c'.repeat(40), granted=[], db={}, key='k'.repeat(40);
 const api=setup({DC_LOYALTY_MODE:'live',DC_STORE_KEY:sk,DC_ONLINE_ENABLED:'1',DC_CARD_SIGNING_KEY:key});
 api.deps.notify=async()=>{};
 api.deps.hikeOrders={async save(o){(db[o.date] ||= {})[o.number]=o;return db[o.date]},async read(d){return db[d]||{}}};
 api.deps.grantBoxBadge=async(uid,name)=>{granted.push([uid,name]);};
 const ref=require('crypto').createHmac('sha256',key).update('tg1_555').digest('base64url').slice(0,28);
 const order=(n,extra={})=>({number:String(n),status:'paid',date:'2026-11-08',route:'Ай-Петри',name:'Дмитрий',phone:'+7',items:[],total:120000,card_discount:0,ready_food:false,tg:'tg1_555_'+ref,...extra});
 const r=b=>api.request({actor:'0',...b,mode:'live'},{'x-dc-store-key':sk});
 assert.equal((await r({action:'hike_order',order:order(201)})).code,200);
 assert.deepEqual(granted,[['555','Дмитрий']]);
 await r({action:'hike_order',order:order(202,{status:'cancelled'})}); assert.equal(granted.length,1);
 await r({action:'hike_order',order:order(203,{tg:''})}); assert.equal(granted.length,1);
 api.deps.grantBoxBadge=async()=>{throw new Error('boom')};
 assert.equal((await r({action:'hike_order',order:order(204)})).code,200);
});
test('shop staff: owner invites, employee joins via code, becomes cashier; others cannot manage',async()=>{
 const api=setup({DC_LOYALTY_MODE:'live',DC_OWNER_IDS:'163665735'}); const db={members:{},invites:{}};
 api.deps.staff={async members(){return db.members},async add(u,n){db.members[u]={name:n}},async remove(u){delete db.members[u]},
  async invite(exp){db.invites.abcdef1234={exp};return 'abcdef1234'},async takeInvite(c){const i=db.invites[c];delete db.invites[c];return i}};
 const r=(b)=>api.request({...b,mode:'live'});
 assert.equal((await r({action:'staff_invite',actor:'555'})).body.error,'owner_only');
 const code=(await r({action:'staff_invite',actor:'163665735'})).body.code;
 assert.equal((await r({action:'status',actor:'777',card:signCard(actor,signing)})).body.error,'cashier_forbidden');
 assert.equal((await r({action:'staff_join',actor:'777',code,name:'Ольга'})).code,200);
 assert.equal((await r({action:'staff_join',actor:'888',code})).body.error,'invite_expired');
 assert.equal((await r({action:'status',actor:'777',card:signCard(actor,signing)})).code,200);
 assert.deepEqual((await r({action:'staff_ids',actor:'777'})).body.ids,['777']);
 await r({action:'staff_remove',actor:'163665735',uid:'777'});
 assert.equal((await r({action:'status',actor:'777',card:signCard(actor,signing)})).body.error,'cashier_forbidden');
});
test('cancel participation: customer gets choice, cancel only before deadline, shop is notified',async()=>{
 const sk='c'.repeat(40), db={}, notes=[], msgs=[];
 const api=setup({DC_LOYALTY_MODE:'live',DC_STORE_KEY:sk,DC_ONLINE_ENABLED:'1'});
 api.deps.verifyInitData=d=>d==='me'?{id:42}:null;
 api.deps.notify=async t=>notes.push(t); api.deps.message=async(u,t,b)=>msgs.push({u,t,b});
 api.deps.hikeOrders={async save(o){(db[o.date] ||= {})[o.number]=o;return db[o.date]},async read(d){return db[d]||{}}};
 const app=b=>api.request({...b,mode:'live'},{});
 const ref=(await app({action:'app_ref',initData:'me'})).body.ref; assert.match(ref,/^tg1_42_/);
 const future=new Date(Date.now()+10*86400000).toISOString().slice(0,10);
 await api.request({actor:'0',mode:'live',action:'hike_order',order:{number:'7',status:'paid',date:future,route:'Ай-Петри',name:'Ира',items:[],total:50000,tg:ref}},{'x-dc-store-key':sk});
 assert.equal(db[future]['7'].tg,'42');
 await app({action:'hike_cancelled',initData:'me',date:future});
 assert.equal(msgs.length,1); assert.equal(msgs[0].u,'42'); assert.equal(msgs[0].b.length,2);
 const bot=b=>api.request({...b,mode:'live'});
 assert.equal((await bot({action:'box_choice',actor:'99',date:future,number:'7',choice:'cancel'})).body.error,'order_not_found');
 assert.equal((await bot({action:'box_choice',actor:'42',date:future,number:'7',choice:'cancel'})).body.choice,'cancel');
 assert.match(notes.at(-1),/Запрос на отмену/);
 // после срока – только «заберу сам»
 const soon=new Date(Date.now()+3*3600000).toISOString().slice(0,10);
 await api.request({actor:'0',mode:'live',action:'hike_order',order:{number:'8',status:'paid',date:soon,items:[],total:1,tg:ref}},{'x-dc-store-key':sk});
 await app({action:'hike_cancelled',initData:'me',date:soon});
 assert.equal(msgs.at(-1).b.length,1);
 assert.equal((await bot({action:'box_choice',actor:'42',date:soon,number:'8',choice:'cancel'})).body.error,'too_late');
 // отмена магазином – покупателю приходит сообщение
 await api.request({actor:'0',mode:'live',action:'hike_order',order:{number:'7',status:'cancelled',date:future,items:[],total:50000,tg:ref}},{'x-dc-store-key':sk});
 assert.match(msgs.at(-1).t,/отменён/);
});
test('box_status: only my paid, non-cancelled box orders per date',async()=>{
 const db={'2030-01-10':{'1':{number:'1',status:'paid',tg:'42',total:50000},'2':{number:'2',status:'paid',tg:'7',total:1},'3':{number:'3',status:'cancelled',tg:'42',total:1}},'2030-01-11':{'4':{number:'4',status:'paid',tg:'42',total:1,request:'cancel'}}};
 const api=setup({DC_LOYALTY_MODE:'live'}); api.deps.verifyInitData=d=>d==='me'?{id:42}:null;
 api.deps.hikeOrders={async read(d){return db[d]||{}},async save(){}};
 const app=b=>api.request({...b,mode:'live'},{});
 assert.equal((await app({action:'box_status',initData:'bad',dates:['2030-01-10']})).code,401);
 const r=(await app({action:'box_status',initData:'me',dates:['2030-01-10','2030-01-11','bad']})).body;
 assert.deepEqual(Object.keys(r.orders),['2030-01-10']); assert.equal(r.orders['2030-01-10'].number,'1');
});

test('order notices: verified Telegram profile and actual receiving method, escaped address; delivery excluded from hike totals', async()=>{
 const sk='c'.repeat(40), sent=[], db={}; const api=setup({DC_LOYALTY_MODE:'live',DC_STORE_KEY:sk});
 api.deps.notify=async t=>sent.push(t); api.deps.verifyInitData=()=>({id:42});
 api.deps.hikeOrders={async save(o){(db[o.date] ||= {})[o.number]=o;return db[o.date]},async read(d){return db[d]||{}}};
 const ref=(await api.request({action:'app_ref',mode:'live'},{})).body.ref;
 const order={number:'91',status:'paid',date:'2026-10-25',name:'Ира <К>',tg:ref,items:[],total:300000};
 const send=o=>api.request({actor:'0',mode:'live',action:'hike_order',order:o},{'x-dc-store-key':sk});
 await send({...order,fulfillment:'home',address:'Ялта, <улица> 5'});
 assert.match(sent.at(-1),/<a href="tg:\/\/user\?id=42">Ира &lt;К&gt;<\/a>/);
 assert.match(sent.at(-1),/Доставка: Ялта, &lt;улица&gt; 5/); assert.doesNotMatch(sent.at(-1),/Итого на/);
 await send({...order,number:'92',fulfillment:'pickup',tg:'42'});
 assert.match(sent.at(-1),/Самовывоз/); assert.doesNotMatch(sent.at(-1),/tg:\/\/user/);
 await send({...order,number:'93',fulfillment:'hike',total:10000});
 assert.match(sent.at(-1),/Получить на хайке/); assert.match(sent.at(-1),/1 заказ на 100 ₽/);
});

test('store links expire, stay separate from the cashier QR, and bind to one cart', async () => {
    const storeKey = 'c'.repeat(40);
    const api = setup({ DC_LOYALTY_MODE: 'live', DC_STORE_KEY: storeKey, DC_ONLINE_ENABLED: '1' });
    api.deps.verifyInitData = data => data === 'verified' ? { id: actor } : null;
    api.deps.webTickets = () => api.deps.store();
    const issue = () => api.request({ action: 'app_shop_card', initData: 'verified' }, {});
    assert.match((await issue()).body.url, /start=dc1_/);
    api.deps.env.DC_WEB_HANDOFF_ENABLED = '1';
    const ticketResponse = await issue();
    assert.equal(ticketResponse.code, 200);
    assert.match(ticketResponse.body.ticket, /^dw1_/);
    assert.equal(ticketResponse.body.url, undefined);
    const qr = await api.request({ action: 'app_card', initData: 'verified' }, {});
    assert.match(qr.body.url, /start=dc1_/);
    const command = { action: 'redeem_shop_card', actor: '0', ticket: ticketResponse.body.ticket, session: 'a'.repeat(64) };
    const headers = { 'x-dc-store-key': storeKey };
    assert.equal((await api.request(command, {})).code, 401);
    assert.equal((await api.request(command, headers)).body.card, signCard(actor, signing));
    assert.equal((await api.request(command, headers)).body.card, signCard(actor, signing));
    assert.equal((await api.request({ ...command, session: 'b'.repeat(64) }, headers)).body.error, 'web_ticket_already_used');
    api.deps.now = () => (ticketResponse.body.expiresAt + 1) * 1000;
    assert.equal((await api.request(command, headers)).body.error, 'expired_web_ticket');
});
