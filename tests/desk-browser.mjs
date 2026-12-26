import assert from 'node:assert/strict';
import {writeFile,mkdir} from 'node:fs/promises';
import {chromium,webkit} from 'playwright';
import {AxeBuilder} from '@axe-core/playwright';
import {serve} from '../scripts/serve.mjs';
import {buildDesk,publicBase} from '../scripts/desk.mjs';

// With DESK_URL, exercise the production sites without injecting a failure.
const live=process.env.DESK_URL;
if (live && !/^https:\/\/repair-relay-desk[a-z0-9-]*\.vercel\.app\/$/.test(live)) throw new Error('Unsupported reader host');
const output=new URL('../artifacts/desk-evidence'+(live?'-public':'')+'/',import.meta.url);
await mkdir(output,{recursive:true});
const publisher=live?null:await serve({host:'127.0.0.1',port:0});
const published=publisher?.url||publicBase;
const reader=live?null:await serve({root:await buildDesk({publisher:published,folder:'desk-local'}),host:'localhost',port:0});
const site=live||new URL(reader.url).origin+'/';
assert.notEqual(new URL(site).origin,new URL(published).origin);
const allowed=[site,published].map(u=>new URL(u).origin);
async function exercise(kind) {
  const b=await kind.launch();
  try {
    const name=kind.name();
    const context=await b.newContext({viewport:{width:1280,height:840},reducedMotion:'reduce'});
    const p=await context.newPage();
    const errors=[],requested=[];
    p.setDefaultTimeout(32000);
    p.on('pageerror',err=>errors.push(err.message));
    p.on('response',r=>{if(r.status()>=400) errors.push([r.status(),r.url()])});
    await context.route('**/*',route=>{
      const r=route.request(),u=new URL(r.url());
      if(!allowed.includes(u.origin)||r.method()!=='GET') {errors.push([r.method(),r.url()]);return route.abort();}
      requested.push(r.url());
      return route.continue();
    });
    const checkAxe=async()=>{
      if(kind!==chromium)return;
      const scan=await new AxeBuilder({page:p}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
      assert.deepEqual(scan.violations.map(v=>[v.id,v.nodes.map(n=>n.target)]),[]);
    };
    const shot=async label=>p.screenshot({path:new URL(name+'-'+label+'.png',output).pathname,fullPage:true});
    const byId=id=>p.locator('#'+id);
    const start=async()=>{
      await byId('run').click();
      await byId('again').waitFor({state:'visible'});
      return JSON.parse(await byId('details').textContent());
    };
    await p.goto(site);
    await p.evaluate(()=>document.fonts.ready);
    await shot('invite');await checkAxe();
    assert.ok(!requested.some(u=>u.startsWith(published)),'User initiates cross-site reads');
    if(!live) await p.route(published+'agent-manifest.json',async route=>{
      const response=await route.fetch();
      await new Promise(resolve=>setTimeout(resolve,300));
      await route.fulfill({response});
    });
    const record=await start();
    await writeFile(new URL(name+'-reads.json',output),JSON.stringify({site,published,record,requests:requested,browser:b.version()},null,2));
    await shot('capacity');
    console.log(name,record.reads.length,record.elapsedMs,record.error||'verified',errors.slice(0,4));
    assert.equal(record.verified,true);
    assert.equal(await byId('count').textContent(),'4 of 4 reads');
    if(!live)await p.unroute(published+'agent-manifest.json');
    assert.deepEqual(record.reads.map(r=>r.network),['repair_relay','parts_supply','tools_supply','volunteers_supply']);
    assert.ok(record.reads.every(r=>r.receipt.status==='succeeded' && r.effect==='read' && r.source.startsWith(published)));
    assert.equal(new Set(record.reads.map(r=>r.receipt.requestId)).size,4);
    assert.equal(await byId('answer').getAttribute('data-capacity'),'1');
    assert.equal(await p.locator('[data-fit="yes"] h3').textContent(),'10:00–10:45');
    assert.equal(await p.locator('.print').getAttribute('data-filled'),'sat-1000');
    await byId('switch').click();
    assert.equal(await p.locator('.print').getAttribute('data-filled'),'sat-1100');
    assert.equal(await p.locator('[data-fit="yes"] h3').textContent(),'11:00–11:45');
    await checkAxe();
    const n=requested.length;
    await byId('extra').click();
    assert.equal(await byId('answer').getAttribute('data-capacity'),'2');
    assert.equal(await p.locator('[data-fit="yes"]').count(),2);
    assert.equal(await byId('switch').isVisible(),false);
    assert.equal(JSON.parse(await byId('details').textContent()).reads[1].receipt.result.offers.find(o=>o.id==='dial-b').stock,1);
    assert.equal(await p.locator('.print').getAttribute('data-filled'),'sat-1000 sat-1100');
    await shot('what-if');
    await byId('extra').click();
    assert.equal(await byId('answer').getAttribute('data-capacity'),'1');
    assert.equal(await p.locator('[data-fit="yes"] h3').textContent(),'11:00–11:45');
    assert.equal(requested.length,n,'No provider calls to adjust the allocation or run the simulation');
    await p.locator('summary').click();
    for(const width of [320,390,768,1024,1440]) {
      await p.setViewportSize({width,height:844});
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'layout at '+width);
      if(width===390)await shot('phone');
    }
    await checkAxe();
    assert.deepEqual(errors,[]);
    if(!live) {
      // Return inconsistent parts from the public bridge. A stale report and
      // the copy in the coordinator must both be ignored.
      await p.route(published+'providers/parts/catalog.json',async route=>{
        const upstream=await route.fetch(), changed=await upstream.json();
        changed.offers[1].stock=4;
        await route.fulfill({response:upstream,json:changed});
      });
      await byId('again').click();await byId('again').waitFor({state:'visible'});
      const bad=JSON.parse(await byId('details').textContent());
      assert.equal(bad.verified,false);assert.match(bad.error,/disagree/);
      assert.equal(await byId('answer').isVisible(),false);
      await shot('stale');await checkAxe();
      await p.unroute(published+'providers/parts/catalog.json');
      await byId('again').click();await byId('again').waitFor({state:'visible'});
      const fresh=JSON.parse(await byId('details').textContent());
      assert.ok(fresh.verified);
      assert.notEqual(fresh.reads[0].receipt.requestId,record.reads[0].receipt.requestId);
      assert.equal(await p.locator('iframe').count(),0);
    }
    assert.deepEqual(errors,[]);
    console.log(name,'passed',site,'←',published);
  } finally {await b.close();}
}
try {for(const engine of [chromium,webkit]) await exercise(engine);}
finally {await Promise.all([reader?.close(),publisher?.close()]);}
