'use strict';
const assert = require('node:assert/strict');
const { amount, cashier, call } = require('../lib/club-cashier');
const { services } = require('../lib/club-bot-store');
const { createHandler } = require('../api/dc-loyalty');
const { signCard } = require('../lib/dietcakes-loyalty/ledger');
const env = { DC_LOYALTY_MODE:'live', DC_CASHIER_IDS:'10', DC_OWNER_IDS:'10',
    DC_CASHIER_BOT_KEY:'k'.repeat(36), DC_CARD_SIGNING_KEY:'s'.repeat(36) };
let db = {}, balance = null, rev = 0, writes = 0;
const messages = [];
const s = {
    async send(id,text,keys) { messages.push({id,text,keys}); },
    async read(key) { return db[key]; },
    async put(key,value) { db[key]=value; rev++; return true; },
    async db(key,method,value,match) {
        if (!method) return {value:db[key],etag:String(rev)};
        if (String(rev)!==match) return null;
        return this.put(key,value);
    }
};
const api = createHandler({
    shopPaused:true, env, diagnostic(){}, staff:{ async members(){return {'11':{name:'test'}}} },
    activeMember:async uid=>uid==='20', store:()=>({
        async read(){return {value:balance,etag:writes}},
        async compareAndSet(uid,etag,next){assert.equal(etag,writes);writes++;balance=next;return true}
    })
});
const invoke = (uid,action,args)=>call(uid,action,args,env,api);
const run = (text,data='',uid=10)=>cashier(s,{id:uid},{text,command:text.split(' ')[0],data},invoke,env);
const card = signCard('20',env.DC_CARD_SIGNING_KEY);
const reference = () => messages.at(-1).keys.inline_keyboard[0][0].callback_data;
(async()=>{
    assert.equal(amount('1250,50'),125050);
    for (const bad of ['0','1.234','1000001','-1','1e3','']) assert.equal(amount(bad),null);
    assert.equal(await run('вопрос'),false);
    await run('/cashier','',30);
    assert.equal(db['clubBot/cashier/30'],undefined);
    await run('/cashier','',11);
    assert.equal(db['clubBot/cashier/11'].mode,'live');
    await run('/cashier_exit','',11);
    assert.equal(db['clubBot/cashier/11'],null);
    await run('/cashier');
    await run('/start '+card);
    assert.match(messages.at(-1).text,/активна/);
    await run('/start '+signCard('21',env.DC_CARD_SIGNING_KEY));
    assert.equal(db['clubBot/cashier/10'],null);
    await run('/start '+card);
    await run('1250,50');
    assert.equal(writes,1);
    const pay = reference();
    assert.match(pay,/^dc:y:[a-f0-9]{20}$/);
    await run('',pay,11); assert.equal(writes,1);
    await run('100'); assert.equal(writes,1);
    await run('',pay); assert.equal(writes,2);
    await run('',pay); assert.equal(writes,2);
    assert.equal(Object.values(balance.months)[0].usedGross,125050);
    await run('/start '+card);
    await run('100');
    await run('',reference().replace('dc:y:','dc:n:'));
    assert.equal(Object.values(balance.months)[0].usedGross,125050);
    await run('/shop','',30); assert.match(messages.at(-1).text,/владельцу/);
    const qr = services('test',async()=>'', '10',async (url,options)=>{
        assert.ok(url.endsWith('/sendDocument'));
        assert.equal(options.body.get('chat_id'),'20');
        assert.ok(options.body.get('document').size > 500);
        return {ok:true,json:async()=>({ok:true,result:{message_id:1}})};
    });
    await qr.sendQr('20','https://example.invalid/?start='+card);
    console.log('Cashier passed: live-mode isolated ledger, staff, QR, reserve, retry, confirm, cancel and stale buttons');
})().catch(e=>{console.error(e);process.exitCode=1});
