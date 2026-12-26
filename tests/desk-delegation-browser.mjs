// Optional real-model browser check. No scripted model, downloads or hosted API.
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {chromium} from 'playwright';
import {AxeBuilder} from '@axe-core/playwright';
import {serve} from '../scripts/serve.mjs';
import {buildDesk} from '../scripts/desk.mjs';

const endpoint=new URL(process.env.RELAY_LOCAL_MODEL_URL||'http://127.0.0.1:11979/v1');
assert.ok(['127.0.0.1','localhost','[::1]'].includes(endpoint.hostname));
assert.equal(endpoint.protocol,'http:');
assert.equal(endpoint.pathname.replace(/\/$/,''),'/v1');
assert.equal(endpoint.username+endpoint.password+endpoint.search+endpoint.hash,'');
const model=process.env.RELAY_LOCAL_MODEL||'repair-relay-instruct:round2';
const tags=await fetch(new URL('/api/tags',endpoint),{signal:AbortSignal.timeout(6000)}).then(r=>r.json());
const installed=tags.models.find(m=>m.name===model);
assert.ok(installed,'The documented local model must already be installed. No pull is performed.');
const out=new URL('../../notes/iteration-26/judges/desk-delegation/',import.meta.url);
await mkdir(out,{recursive:true});
const publisher=await serve({host:'127.0.0.1',port:0});
const root=await buildDesk({publisher:publisher.url,folder:'desk-delegation'});
const reader=await serve({root,host:'localhost',port:0});
const site=new URL(reader.url).origin+'/';
const publisherOrigin=new URL(publisher.url).origin;
assert.notEqual(new URL(site).origin,publisherOrigin);
const browser=await chromium.launch({headless:true,...(process.env.CHROME_EXECUTABLE?{executablePath:process.env.CHROME_EXECUTABLE}:{})});
const sentinel='PRIVATE-DESK-ISOLATION-SENTINEL';
const reports=[];
const hashes={};
for(const name of ['runtime/engine.js','runtime/runner.js','runtime/llm.js','runtime/action-transport.js','desk/desk.js','desk/desk.network.json','scripts/desk.mjs']) {
  hashes[name]=createHash('sha256').update(await readFile(new URL('../'+name,import.meta.url))).digest('hex');
}
const selected=process.argv.slice(2);
assert.ok(selected.every(x=>['accepted','declined','unavailable'].includes(x)),'Only case names are accepted.');
const cases=selected.length?selected:['accepted','declined','unavailable'];
try{
  for(const mode of cases){
    const context=await browser.newContext({viewport:{width:1280,height:900},reducedMotion:'reduce'});
    await context.addInitScript(()=>{
      // Observe actual bridge payloads while preserving the original transport.
      const post=MessagePort.prototype.postMessage;
      window.__deskBridgeMessages=[];
      MessagePort.prototype.postMessage=function(payload,...rest){
        window.__deskBridgeMessages.push(structuredClone(payload));
        return post.call(this,payload,...rest);
      };
    });
    const page=await context.newPage();
    page.setDefaultTimeout(15000);
    const errors=[],requests=[],blocked=[],modelBodies=[];
    page.on('pageerror',e=>errors.push(e.message));
    await context.route('**/*',async route=>{
      const request=route.request(),url=new URL(request.url());
      if(!['http:','https:'].includes(url.protocol))return route.continue();
      if(![new URL(site).origin,publisherOrigin,endpoint.origin].includes(url.origin)){
        blocked.push({method:request.method(),url:url.href});return route.abort();
      }
      const headers=await request.allHeaders();
      requests.push({method:request.method(),url:url.href,authorization:!!headers.authorization});
      if(url.origin===publisherOrigin){
        assert.equal(headers.authorization,undefined,'No model credential reaches a publisher.');
        assert.equal(request.method(),'GET','Publishers are read-only.');
        if(mode==='unavailable'&&url.pathname.endsWith('/providers/parts/catalog.json')){
          return route.fulfill({status:503,contentType:'text/plain',body:'Public catalogue unavailable'});
        }
      }
      if(url.origin===endpoint.origin&&request.method()==='POST'){
        assert.equal(url.pathname,'/v1/chat/completions');
        modelBodies.push(JSON.parse(request.postData()));
      }
      return route.continue();
    });
    try{
      await page.goto(site);
      await page.evaluate(value=>localStorage.setItem('desk-private-fixture',value),sentinel);
      assert.equal(await page.evaluate(()=>!!window.__nsweb),false,'No widget boots before a gesture.');
      assert.equal(requests.filter(r=>new URL(r.url).origin===publisherOrigin).length,0);
      assert.equal(modelBodies.length,0);
      const initialShot=new URL(mode+'-initial.png',out).pathname;
      await page.screenshot({path:initialShot,fullPage:true});
      await page.locator('#open-agent').click();
      await page.waitForFunction(()=>window.SaturdayDesk?.agent);
      assert.equal(requests.filter(r=>new URL(r.url).origin===publisherOrigin).length,0,'Opening the widget does not contact a peer.');
      assert.equal(modelBodies.length,0,'Opening the widget does not infer.');
      await page.locator('#ns-key').fill('ollama-local');
      await page.locator('.ns-settings-advanced').evaluate(el=>{el.open=true;});
      await page.locator('#ns-router').fill(endpoint.href);
      await page.locator('#ns-model').fill(model);
      await Promise.all([page.waitForEvent('load'),page.locator('#ns-apply').click()]);
      assert.equal(await page.evaluate(()=>!!window.__nsweb),false,'Reload preserves lazy boot.');
      await page.locator('#open-agent').click();
      await page.waitForFunction(name=>window.SaturdayDesk?.agent?.engine.modelOverride===name,model);
      await page.evaluate(()=>{
        const {engine}=window.SaturdayDesk.agent;
        window.__deskReceipts=[];
        const execute=engine.actions.execute.bind(engine.actions);
        engine.actions.execute=async(...args)=>{
          const receipts=await execute(...args);
          window.__deskReceipts.push(...structuredClone(receipts||[]));
          return receipts;
        };
      });
      const before=await page.locator('#details').textContent();
      for(const width of [320,390,768,1280]){
        await page.setViewportSize({width,height:900});
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'No horizontal overflow before inference at '+width);
      }
      await page.setViewportSize({width:1280,height:900});
      const start=performance.now();
      await page.locator('#ask-parts').click();
      await page.locator('.ns-consent button[data-d="allow"]').waitFor({timeout:95000});
      assert.equal(requests.filter(r=>new URL(r.url).origin===publisherOrigin).length,0,'Consent precedes every publisher request.');
      assert.equal(await page.locator('#answer').isVisible(),false,'Conversation cannot create capacity.');
      await page.locator('.ns-consent button[data-d="'+(mode==='declined'?'decline':'allow')+'"]').click();
      await page.waitForFunction(()=>window.SaturdayDesk.agent.trace.events.some(e=>e.kind==='run'&&e.phase==='end'),null,{timeout:100000});
      const data=await page.evaluate(()=>{
        const {engine,trace}=window.SaturdayDesk.agent;
        return {answer:[...document.querySelectorAll('#ns-msgs .ns-msg.bot:not(.ns-consent)')].at(-1)?.textContent,
          trace:trace.export(),receipts:window.__deskReceipts,
          peerNetworks:[...engine.registry.cache.values()].map(peer=>({name:peer.network.name,base:peer.base,router:peer.llm.baseUrl})),
          slyData:engine.slyData,bridgeMessages:window.__deskBridgeMessages,capacityVisible:!document.querySelector('#answer').hidden};
      });
      const report={case:mode,model,digest:installed.digest,elapsedSeconds:Math.round((performance.now()-start)/10)/100,
        data,requests:structuredClone(requests),blocked,errors,modelRequestCount:modelBodies.length,sourceHashes:hashes,recordedAt:new Date().toISOString()};
      reports.push(report);
      await writeFile(new URL(mode+'.json',out),JSON.stringify(report,null,2)+'\n');
      console.log(mode,report.elapsedSeconds+'s',modelBodies.length+' model responses',JSON.stringify(data.answer));
      assert.deepEqual(blocked,[]);assert.deepEqual(errors,[]);
      assert.equal(data.capacityVisible,false);
      assert.equal(await page.locator('#details').textContent(),before,'AI never changes four-read receipts.');
      assert.ok(modelBodies.every(body=>body.model===model));
      assert.ok(!JSON.stringify(modelBodies).includes(sentinel),'Private browser state does not reach inference.');
      assert.ok(!JSON.stringify(data.trace).includes(sentinel));
      assert.ok(!JSON.stringify(data.bridgeMessages).includes(sentinel));
      assert.ok(!JSON.stringify(data.bridgeMessages).includes('ollama-local'),'No model key is sent through the publisher bridge.');
      assert.ok(data.receipts.every(r=>r.action.endsWith('/providers/parts/parts_supply#get_catalog')),'Only the parts catalogue action can execute.');
      assert.ok(data.peerNetworks.every(p=>p.name==='parts_supply'&&p.router===endpoint.href.replace(/\/$/,'')));
      const events=data.trace.events;
      const inferences=events.filter(e=>e.kind==='model_call'&&e.phase==='end');
      assert.equal(inferences.length,modelBodies.length);
      assert.ok(inferences.every(e=>e.status==='ok'&&e.verifiedReal===true&&!e.mock));
      const remote=events.filter(e=>e.kind==='tool'&&e.phase==='start'&&e.toolKind==='remote network');
      assert.equal(remote.length,1,'The model selects exactly one peer call.');
      if(mode==='accepted'){
        assert.equal(data.receipts.length,1);assert.equal(data.receipts[0].status,'succeeded');
        const dial=data.receipts[0].result.offers.find(o=>o.partCode==='DIAL-B');
        assert.equal(dial.stock,1);assert.equal(dial.revision,'B');
        assert.match(data.answer,/DIAL-B/i);assert.match(data.answer,/\b(?:one|1)\b/i);
        assert.match(data.answer,/(?:not enough|only one|only 1|cannot|can't|insufficient)/i);
        assert.ok(!/\b(?:is|are|has been)\s+(?:held|confirmed|reserved|on hold)\b/i.test(data.answer));
        // The original, model-free capacity check still works after a conversation.
        await page.locator('#run').click();await page.locator('#again').waitFor({state:'visible'});
        const base=JSON.parse(await page.locator('#details').textContent());
        assert.equal(base.verified,true);assert.equal(base.reads.length,4);
        assert.equal(await page.locator('#answer').getAttribute('data-capacity'),'1');
        report.basePreserved={verified:base.verified,reads:base.reads.length,capacity:1};
      }else if(mode==='declined'){
        assert.equal(requests.filter(r=>new URL(r.url).origin===publisherOrigin).length,0);
        assert.equal(data.receipts.length,0);assert.equal(data.peerNetworks.length,0);
        assert.match(data.answer,/(?:declined|did not|didn't|unavailable|not allowed|not contact)/i);
      }else{
        assert.ok(data.receipts.length>0&&data.receipts.every(r=>r.status!=='succeeded'));
        assert.match(data.answer,/(?:unavailable|could not|couldn't|unable|failed|cannot|can't)/i);
      }
      for(const width of [320,390,768,1280]){
        await page.setViewportSize({width,height:900});
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'No horizontal overflow after inference at '+width);
      }
      await page.setViewportSize({width:390,height:900});
      await page.screenshot({path:new URL(mode+'-mobile.png',out).pathname,fullPage:true});
      const axe=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
      report.accessibility=axe.violations.map(v=>({id:v.id,targets:v.nodes.map(n=>n.target)}));
      await writeFile(new URL(mode+'.json',out),JSON.stringify(report,null,2)+'\n');
      assert.deepEqual(report.accessibility,[]);
    }finally{await context.close();}
  }
}finally{
  await writeFile(new URL('results.json',out),JSON.stringify({model,digest:installed.digest,reports},null,2)+'\n');
  await browser.close();await reader.close();await publisher.close();
}
