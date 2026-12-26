// UI regression only: scripted model responses, actual Engine/registry and browser.
// This is not real-inference evidence. No model endpoint is contacted.
import assert from 'node:assert/strict';
import {mkdir, writeFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import {serve} from '../scripts/serve.mjs';
import {GUIDE_PROMPTS} from '../assistant-guide.js';
const out = new URL('../artifacts/guide/', import.meta.url);
await mkdir(out, {recursive:true});
const site = await serve({port:0});
const browser = await chromium.launch({headless:true, executablePath:process.env.CHROME_EXECUTABLE || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
const context = await browser.newContext({viewport:{width:1440,height:1000}, reducedMotion:'reduce'});
const page = await context.newPage();
const external = [], errors = [];
page.on('pageerror', e => errors.push(e.message));
await page.route('**/*', route => {
  const u = new URL(route.request().url());
  if (!['http:','https:'].includes(u.protocol)) return route.continue();
  if (u.origin !== new URL(site.url).origin) {external.push(u.origin); return route.abort();}
  if (u.pathname === '/test-provider/v1/models') return route.fulfill({json:{data:[{id:'synthetic-model'}]}});
  if (u.pathname.includes('chat/completions')) throw new Error('No inference request is allowed in this regression test');
  return route.continue();
});
const step = () => page.locator('.agent-guide').getAttribute('data-step');
const idle = () => page.waitForFunction(() => !document.querySelector('#agent-guide-read').disabled);
const axe = async name => {
  const violations = (await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze()).violations;
  await writeFile(new URL(`axe-${name}.json`, out), JSON.stringify(violations,null,2));
  assert.deepEqual(violations.map(v=>({id:v.id,targets:v.nodes.map(n=>n.target)})), []);
};
try {
  await page.goto(site.url);
  await page.waitForFunction(()=>window.RepairRelay && !window.RepairRelay.App.loading);
  assert.equal(await page.locator('.agent-guide').count(),0,'closed workbench has no new guide');
  await page.locator('#agent-panel > summary').click();
  await page.waitForFunction(()=>window.RepairRelay.agent?.engine);
  assert.equal(await page.locator('#agent-guide-read').isDisabled(),true);
  assert.equal(await page.locator('#agent-guide-propose').isDisabled(),true);
  assert.match(await page.locator('#agent-guide-status').textContent(),/recorded two-response proof/);
  assert.match(await page.getByRole('link',{name:/both real replies/}).getAttribute('href'),/github.com\/clagradi\/repair-relay/);
  await page.locator('#agent-guide-practice').click();
  await page.waitForFunction(()=>document.querySelector('#agent-tool-result').textContent.includes('get_repair_state · succeeded'));
  assert.equal(await step(),'unread','manual practice does not substitute for conversational read');
  assert.equal(await page.evaluate(()=>[...window.RepairRelay.agent.trace.spans.values()].filter(s=>s.kind==='model_call').length),0);
  await page.locator('.agent-tools > summary').click();
  await axe('no-model');
  await page.evaluate(() => {
    const e=window.RepairRelay.agent.engine;
    e.byokKey='synthetic-key';e.mockLLM=false;e.modelOverride='synthetic-model';
    document.querySelector('#ns-key').value='synthetic-key';
    document.querySelector('#ns-router').value=location.origin+'/test-provider/v1';
    document.querySelector('#ns-model').value='synthetic-model';
    window.guideCalls=[];window.guideMode='tools';
    e.top.llm.chat=async ({messages})=>{
      const prompt=messages.filter(m=>m.role==='user').at(-1).content;
      window.guideCalls.push(prompt);
      if(window.guideMode==='error') {window.guideMode='tools';throw new Error('Synthetic recoverable error');}
      if(window.guideMode==='prose' || messages.some(m=>m.role==='tool')) return {content:'The kit is held. Synthetic misleading prose for UI regression.',toolCalls:[]};
      const name=prompt.startsWith('Which device')?'website_get_repair_state':'website_find_complete_kit';
      return {content:'',toolCalls:[{id:'synthetic-'+window.guideCalls.length,type:'function',function:{name,arguments:'{}'}}]};
    };
    document.dispatchEvent(new CustomEvent('repair-relay:record'));
  });
  await idle();
  await page.locator('#ns-input').fill('My unsent draft');
  await page.locator('#agent-guide-read').click();
  assert.equal(await page.locator('#ns-input').inputValue(),'My unsent draft');
  assert.equal(await page.evaluate(()=>window.guideCalls.length),0);
  await page.locator('#ns-input').fill('');
  await page.locator('#agent-guide-read').click();await idle();
  assert.equal(await step(),'read');
  assert.equal(await page.locator('#agent-guide-propose').isDisabled(),false);
  assert.match(await page.locator('#agent-record-title').textContent(),/No kit proposed/);
  await page.locator('#agent-guide-propose').click();
  await page.locator('#write-dialog[open]').waitFor();
  await page.getByRole('button',{name:'Allow action',exact:true}).click();await idle();
  assert.equal(await step(),'proposed');
  assert.match(await page.locator('#agent-guide-status').textContent(),/nothing held/);
  const state=await page.evaluate(()=>window.RepairRelay.App.page.snapshot());
  assert.equal(state.state,'ready');assert.equal(state.leaseId,null);assert.equal(state.receipt,null);
  assert.deepEqual(await page.evaluate(()=>[...new Set(window.guideCalls)]),GUIDE_PROMPTS);
  await axe('proposed');
  await page.locator('#ns-newchat').click();
  assert.equal(await step(),'unread');
  await page.evaluate(()=>window.guideMode='prose');
  await page.locator('#agent-guide-read').click();await idle();
  assert.equal(await step(),'unread','model prose never unlocks the second request');
  assert.match(await page.locator('#agent-guide-status').textContent(),/No verified action receipt/);
  await page.evaluate(()=>window.guideMode='error');
  await page.locator('#agent-guide-read').click();await idle();
  assert.match(await page.locator('#agent-guide-status').textContent(),/did not finish/);
  await page.locator('#agent-guide-read').click();await idle();assert.equal(await step(),'read');
  await page.evaluate(async()=>window.RepairRelay.loadScenario('ready'));
  assert.equal(await step(),'unread','fresh scenario invalidates read even at the same version');
  for(const width of [320,375,768]) {
    await page.setViewportSize({width,height:900});
    await page.locator('.ns-chat').scrollIntoViewIfNeeded();
    await page.locator('#ns-input').focus();
    const layout=await page.evaluate(()=>{
      const r=document.querySelector('.agent-record').getBoundingClientRect(),g=document.querySelector('.agent-guide').getBoundingClientRect(),c=document.querySelector('.ns-chat').getBoundingClientRect();
      return {overflow:document.documentElement.scrollWidth>innerWidth,record:r.top>=0&&r.bottom<=innerHeight,guide:g.top>=c.top&&g.bottom<c.bottom,messages:document.querySelector('#ns-msgs').getBoundingClientRect().height};
    });
    assert.equal(layout.overflow,false);assert.equal(layout.record,true);assert.equal(layout.guide,true);assert.ok(layout.messages>=60,JSON.stringify(layout));
    if(width===320) {await axe('mobile-320');await page.locator('.ns-chat').screenshot({path:new URL('mobile-320.png',out).pathname});}
  }
  // The deliberately thrown synthetic model failure is expected, not a page error.
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  await writeFile(new URL('results.json',out),JSON.stringify({kind:'scripted UI regression; no real inference',checks:['native two-step receipts','draft preservation','no-key practice','misleading prose','recoverable error','new-chat and scenario reset','mobile 320/375/768','axe A/AA'],errors,external},null,2));
  console.log('Guided chat regression passed: canonical receipts, retry, reset, no-key practice, mobile and axe. No model called.');
} finally {await browser.close();await site.close();}
