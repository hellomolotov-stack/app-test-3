import { DatabaseSync } from 'node:sqlite';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads';
import assert from 'node:assert/strict';

const dir=isMainThread?mkdtempSync(tmpdir()+'/club-'):workerData.dir;
const sql=new DatabaseSync(dir+'/test.db');
sql.exec('PRAGMA busy_timeout=5000');
const source=readFileSync('tgcloud/endpoints/booking.js','utf8');
globalThis.adapter={
  run:(q,p)=>sql.prepare(q).run(p),
  get:q=>sql.prepare(q).get()
};
const {default:booking}=await import('data:text/javascript,'+encodeURIComponent(
  source.replace("import { db } from 'sdk';","const db=globalThis.adapter;")));
const call=(id,action)=>booking({action,id:999},{initData:{user:{id}}});
if(!isMainThread){
  const gate=new Int32Array(workerData.gate);
  parentPort.postMessage('ready');
  Atomics.wait(gate,0,0);
  parentPort.postMessage(await call(workerData.id,'join'));
  sql.close();
}else try{
  sql.exec('CREATE TABLE seats(slot INTEGER PRIMARY KEY, member INTEGER NOT NULL UNIQUE)');
  await assert.rejects(call(undefined,'join'));
  await assert.rejects(call(1,'reset'));
  assert.equal((await call(1,'status')).free,true);
  const gate=new Int32Array(new SharedArrayBuffer(4));
  let ready=0;
  const results=await Promise.all([1,2].map(id=>new Promise((resolve,reject)=>{
    const worker=new Worker(new URL(import.meta.url),{workerData:{id,dir,gate:gate.buffer}});
    worker.on('error',reject).on('message',m=>{
      if(m!=='ready') return resolve(m);
      if(++ready===2){Atomics.store(gate,0,1);Atomics.notify(gate,0)}
    });
  })));
  assert.equal(results.filter(x=>x.mine).length,1);
  const winner=results[0].mine?1:2, other=3-winner;
  assert.equal((await call(winner,'join')).mine,true);
  assert.deepEqual(await call(other,'leave'),{mine:false,free:false});
  assert.equal((await call(winner,'leave')).free,true);
  assert.equal((await call(other,'join')).mine,true);
  console.log('OK');
}finally{sql.close();rmSync(dir,{recursive:true})}
