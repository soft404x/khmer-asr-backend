import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {WebSocket} from 'ws';
import {createServer} from '../src/server.js';
import {createSpeech,maxBytes} from '../src/speech.js';

async function setup(t,decoder,key,code) {
  const server = createServer(decoder,{length:5},key,code);
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(() => {server.closeAllConnections(); server.close();});
  return 'http://127.0.0.1:'+server.address().port;
}
test('auth, browser restrictions and audio limits', async t => {
  const key=randomBytes(32).toString('hex');
  const base=await setup(t,{decode:async()=>''},key);
  const headers={authorization:'Bearer '+key,'content-type':'application/octet-stream'};
  assert.equal((await fetch(base+'/health')).status,403);
  assert.equal((await fetch(base+'/health',{headers:{...headers,origin:'https://example.invalid'}})).status,403);
  for (const [size,status] of [[1,400],[maxBytes+2,413],[32000,200]]) {
    const r=await fetch(base+'/v1/transcribe',{method:'POST',headers,body:Buffer.alloc(size)});
    assert.equal(r.status,status);
  }
  const r=await fetch(base+'/v1/stock-code',{method:'POST',headers:{...headers,'content-type':'application/json'},body:JSON.stringify({text:'០០១២៥'})});
  assert.deepEqual((await r.json()).candidates,['00125']);
  assert.equal(r.headers.get('cache-control'),'no-store');
});
test('live sends one converted text per message and no stock candidates',{timeout:6000},async t=>{
  const base=await setup(t,{decode:async()=> 'សូន្យ សូន្យ មួយ ពីរ ប្រាំ'});
  const ws=new WebSocket(base.replace('http:','ws:')+'/v1/live');
  t.after(()=>ws.terminate());
  await once(ws,'open');
  ws.send(Buffer.alloc(32000));
  const [preview]=await once(ws,'message');
  const p=JSON.parse(preview);
  assert.equal(p.type,'partial');
  assert.equal(p.candidates,undefined);
  ws.send('stop');
  const [final]=await once(ws,'message');
  const f=JSON.parse(final);
  assert.equal(f.type,'final');
  assert.equal(f.text,'00125');
  assert.equal(f.candidates,undefined);
  assert.equal(f.status,undefined);
});
test('native model rejects silence and a synthetic 80 Hz hum',{timeout:32000},async t=>{
  const engine=createSpeech();
  t.after(()=>engine.close());
  const base=await setup(t,engine);
  const pcm=Buffer.alloc(64000);
  for (let i=0;i<32000;i++) pcm.writeInt16LE(Math.round(2200*Math.sin(2*Math.PI*80*i/16000)),i*2);
  for (const body of [Buffer.alloc(64000),pcm]) {
    const r=await fetch(base+'/v1/transcribe',{method:'POST',headers:{'content-type':'application/octet-stream'},body});
    assert.equal((await r.json()).status,'no_speech');
  }
  if (process.env.PUBLIC_KM_PCM) {
    const sample=readFileSync(process.env.PUBLIC_KM_PCM);
    const start=Date.now();
    const r=await fetch(base+'/v1/transcribe',{method:'POST',headers:{'content-type':'application/octet-stream'},body:sample});
    const result=await r.json();
    assert.ok(/[ក-ឳ]/u.test(result.transcript));
    assert.equal(result.candidates.length,0);
    console.log('Public Khmer clip via HTTP, ms',Date.now()-start);
    const ws=new WebSocket(base.replace('http:','ws:')+'/v1/live');
    t.after(()=>ws.terminate());
    await once(ws,'open');
    for(let i=0;i<sample.length;i+=32000)ws.send(sample.subarray(i,i+32000));
    const [draft]=await once(ws,'message');
    assert.ok(/[ក-ឳ]/u.test(JSON.parse(draft).transcript));
    ws.send('stop');
    const [final]=await once(ws,'message');
    assert.ok(JSON.parse(final).transcript===result.transcript);
  }
});
test('non-live endpoint returns the transcript with amounts converted', async t => {
  const base=await setup(t,{decode:async()=>'ខ្ញុំទិញ មួយពាន់ប្រាំរយ ដុល្លារ'});
  const r=await fetch(base+'/v1/transcribe',{method:'POST',headers:{'content-type':'application/octet-stream'},body:Buffer.alloc(32000)});
  const body=await r.json();
  assert.equal(r.status,200);
  assert.equal(body.transcript,'ខ្ញុំទិញ មួយពាន់ប្រាំរយ ដុល្លារ');
  assert.equal(body.text,'ខ្ញុំទិញ 1500 ដុល្លារ');
});
test('digits-only endpoints return a code and never raw candidates in previews',{timeout:6000},async t=>{
  const code={decode:async()=>({text:'សូន្យសូន្យមួយពីរប្រាំ',margin:0.0123})};
  const base=await setup(t,{decode:async()=>''},undefined,code);
  const r=await fetch(base+'/v1/code',{method:'POST',headers:{'content-type':'application/octet-stream'},body:Buffer.alloc(32000)});
  const body=await r.json();
  assert.equal(r.status,200);
  assert.equal(body.code,'00125');
  assert.equal(body.text,'00125');
  assert.equal(body.margin,0.012);
  assert.equal(body.requiresConfirmation,true);
  const ws=new WebSocket(base.replace('http:','ws:')+'/v1/code/live');
  t.after(()=>ws.terminate());
  await once(ws,'open');
  ws.send(Buffer.alloc(32000));
  const [preview]=await once(ws,'message');
  const p=JSON.parse(preview);
  assert.equal(p.type,'partial');
  assert.equal(p.text,'00125');
  assert.equal(p.candidates,undefined);
  assert.equal(p.code,undefined);
  ws.send('stop');
  const [final]=await once(ws,'message');
  const f=JSON.parse(final);
  assert.equal(f.type,'final');
  assert.equal(f.code,'00125');
});
test('digits-only routes are absent unless enabled',async t=>{
  const base=await setup(t,{decode:async()=>''});
  const r=await fetch(base+'/v1/code',{method:'POST',headers:{'content-type':'application/octet-stream'},body:Buffer.alloc(32000)});
  assert.equal(r.status,404);
  const ws=new WebSocket(base.replace('http:','ws:')+'/v1/code/live');
  t.after(()=>ws.terminate());
  const [err]=await once(ws,'error');
  assert.ok(err);
});
