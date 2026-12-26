const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const user = { id: 42 };
const state = { user, userCard: {status:'inactive'}, hikesWithTitle: [{date:'2026-12-20',title:'Аю-Даг'}] };
const events = [], sent = [];
const scope = {state, URLSearchParams, GUEST_API_URL:'https://example.invalid', fetch: async x=>sent.push(new URL(x).searchParams.get('action')),
    queueEvent: (a,g)=>events.push([a,g]), window:{addEventListener(){}}, document:{addEventListener(){}} };
const src = fs.readFileSync('js/api.js','utf8');
const story = fs.readFileSync('js/ui/club-stories.js','utf8');
vm.runInNewContext('let logSeq=0;'+src.slice(src.indexOf('export function log('),src.indexOf('export function logAutoSendClick')).replace('export ','')+
    story.slice(story.indexOf('function storyDetail'),story.indexOf('async function runAction')),scope);
scope.log('детали хайка',false,user,{hike_date:'2026-12-20'});
assert.equal(sent[0],'детали хайка · 20.12.2026 · Аю-Даг_guest');
assert.deepEqual(events[0],[sent[0].slice(0,-6),true]);
state.userCard.status='active';
scope.log('участники',true,user,{hike_date:'2026-12-20'});
assert.equal(sent[1],'участники · 20.12.2026 · Аю-Даг');
assert.equal(scope.storyDetail({title:'Обзор'},'mm:private'),' · Обзор → саммари');
assert.equal(scope.storyDetail({title:'Анонс'},'url:https://example.invalid/private'),' · Анонс → ссылка');
state.userCard.status='loading';
scope.log('вход',true,user);
assert.equal(sent[2],'вход · карта не определена');
