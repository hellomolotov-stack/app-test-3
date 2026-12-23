'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { handle, processUpdate, monitor } = require('../lib/club-bot');
const { control, HOOK, hookKey } = require('../lib/club-bot-store');
const { appSupport } = require('../lib/club-support');

function mock() {
    const state = {}, sent = [], calls = [];
    const read = async path => path.split('/').reduce((v,k) => v?.[k],state) ?? null;
    const put = async (path, value) => {
        const parts = path.split('/'), key = parts.pop();
        const node = parts.reduce((v,k) => v[k] ||= {},state);
        node[key] = value;
        return true;
    };
    const patch = async (path, value) => {
        for (const [k,v] of Object.entries(value)) await put(path ? path + '/' + k : k,v);
    };
    return { state, sent, calls, read, put, patch, admin: '1',
        async claim(path, v) { if (await read(path)) return false; return put(path, v); },
        async db(path, method, v) { return method ? put(path,v) : { etag: 'tag', value: await read(path) }; },
        async send(to, text, keys) { sent.push({to,text,keys}); return {message_id:sent.length}; },
        async telegram(method, params) {
            calls.push({method,params});
            if (method === 'getMe') return {is_bot:true,username:'yaltahiking_app',id:42};
            if (method === 'getWebhookInfo') return {url:this.url || '',pending_update_count:2};
            if (method === 'setWebhook') this.url = params.url;
        }
    };
}
function response() {
    return { status(code) {this.code=code;return this;}, json(body){this.body=body;},end(){},setHeader(){} };
}
const now = () => Math.floor(Date.now()/1000);
const update = (id, uid, text) => ({ update_id:id, message:{ date:now(), text, chat:{id:uid,type:'private'}, from:{id:uid} } });
(async()=>{
    const s = mock(), r = response(), nonce = 'a'.repeat(64);
    process.env.VERCEL_ENV='production';
    await handle({method:'POST',query:{club:'webhook'},headers:{},body:update(1,2,'/start')},r,'fake',()=>{},'1');
    assert.equal(r.code,403);
    const path='clubBot/control/'+require('node:crypto').createHash('sha256').update(nonce).digest('hex');
    const approve = () => s.put(path,{action:'activate',expires:Date.now()+60000,pending:2,botId:42});
    assert.equal(await control(s,'fake',nonce),null);
    await approve(); s.url='https://other.invalid/';
    assert.ok((await control(s,'fake',nonce)).refused);
    s.url=''; await approve();
    assert.ok((await control(s,'fake',nonce)).active);
    assert.equal(await control(s,'fake',nonce),null);
    const setup=s.calls.find(c=>c.method==='setWebhook').params;
    assert.equal(setup.url,HOOK); assert.equal(setup.drop_pending_updates,false);
    assert.equal(setup.secret_token,hookKey('fake'));
    const stale=update(1,2,'old'); stale.message.date-=500;
    await processUpdate(s,stale); assert.equal(s.sent.length,0);
    const cmd=update(2,1,'/stats'); cmd.message.date-=300;
    await processUpdate(s,cmd); assert.match(s.sent[0].text,/сводка|клуб/);
    await processUpdate(s,update(3,2,'/start')); await processUpdate(s,update(3,2,'/start'));
    assert.equal(s.sent.length,2); assert.equal(s.sent.at(-1).keys.inline_keyboard[0][0].callback_data,'start');
    const body={text:'Вопрос',requestId:'d'.repeat(32),user_id:'99'};
    await appSupport(s,{id:2},body,r); assert.equal(r.body.ok,true);
    assert.equal(s.sent.at(-1).to,'1'); assert.ok(s.state.support_messages[2]);
    await appSupport(s,{id:2},body,r); assert.equal(s.sent.length,3);
    const reply=update(4,1,'ответ'); reply.message.reply_to_message={message_id:3};
    await processUpdate(s,reply); assert.equal(s.sent[3].to,'2'); assert.match(s.sent[3].text,/ответ/);
    assert.ok(Object.values(s.state.support_messages[2]).some(x=>x.from==='admin' && x.notified));
    const outsider=update(5,3,'/stats'); await processUpdate(s,outsider);
    assert.doesNotMatch(s.sent.at(-1).text,/вопросов без/);
    await processUpdate(s,{ update_id:6,callback_query:{id:'x',data:'pref:none',from:{id:3},message:outsider.message}});
    assert.equal(s.state.app_users[3].msg_pref,'none');
    await monitor(s); const n=s.sent.length; await monitor(s); assert.equal(s.sent.length,n);
    const fail=mock(); fail.send=async()=>{throw Error('offline')};
    await appSupport(fail,{id:4},body,r); assert.equal(r.code,503);
    assert.equal(Object.values(fail.state.support_messages[4])[0].forwarded,false);
    let events=[];
    const js=fs.readFileSync('js/main.js','utf8');
    const track=js.slice(js.indexOf('const cachedCard = state.userCard;'),js.indexOf('const hadCache = state.hikesWithTitle'));
    const api={addEventListener(){},removeEventListener(){}};
    vm.runInNewContext(track+'; onExit();openedOnce({status:"active"});',{state:{userCard:{status:'inactive'},user:{id:4}},window:api,document:api,log:(...x)=>events.push(x),tg:{initDataUnsafe:{start_param:'story'}},setTimeout,clearTimeout});
    assert.equal(events.length,2); assert.equal(events[0][1],true);
    const logger=fs.readFileSync('js/api.js','utf8').split('export function log(')[1].split('\n}')[0];
    let url;
    vm.runInNewContext('let logSeq=0; function log('+logger+'\n}\nlog("сторис: кнопка", true, {id:4}, {action:"gift",user_id:5});',{URLSearchParams,GUEST_API_URL:'https://example.invalid',fetch:async x=>{url=new URL(x)}});
    assert.equal(url.searchParams.get('action'),'сторис: кнопка_guest');assert.equal(url.searchParams.get('user_id'),'4');
    console.log('Club bot, delivery, owner replies, duplicate handling, monitoring and analytics passed');
})().catch(e=>{console.error(e);process.exitCode=1});
