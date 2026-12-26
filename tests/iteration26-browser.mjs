import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import {serve} from '../scripts/serve.mjs';

const out=new URL('../artifacts/workbench-check/',import.meta.url);
await mkdir(out,{recursive:true});
const site=await serve({port:0});
const browser=await chromium.launch({headless:true});
const context=await browser.newContext({viewport:{width:1440,height:1000},reducedMotion:'reduce'});
const external=[],errors=[],checks=[];
await context.route('**/*',async route=>{
  const url=new URL(route.request().url());
  if (/^https?:$/.test(url.protocol) && !['127.0.0.1','localhost','[::1]'].includes(url.hostname)) {external.push(url.href);await route.abort();}
  else await route.continue();
});
const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
const snapshot=()=>page.evaluate(()=>window.RepairRelay.App.page.snapshot());
const state=s=>page.waitForFunction(s=>window.RepairRelay.App.page.snapshot().state===s,s);
const scenario=async id=>{await page.selectOption('#scenario',id);await page.waitForFunction(id=>window.RepairRelay.App.scenario===id&&!window.RepairRelay.App.loading,id);};
const reviewWrite=async approve=>{
  await page.locator('#write-dialog[open]').waitFor();
  assert.match(await page.locator('#write-details').innerText(),/Destination: http:\/\/127.0.0.1:/);
  assert.equal(await page.evaluate(()=>document.activeElement.id),'write-title');
  await page.getByRole('button',{name:approve?'Allow action':'Cancel action',exact:true}).click();
};
const waitProofIdle=()=>page.waitForFunction(()=>!document.querySelector('#proof-read').disabled);
const axe=async label=>{
  const result=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
  await writeFile(new URL(`axe-${label}.json`,out),JSON.stringify(result.violations,null,2));
  assert.equal(result.violations.length,0,result.violations.map(v=>`${v.id}: ${v.nodes.map(n=>n.target)}`).join('\n'));
};
try {
  await page.goto(site.url);await page.waitForFunction(()=>window.RepairRelay&&!window.RepairRelay.App.loading);
  await page.screenshot({path:new URL('first-screen.png',out).pathname,fullPage:true});
  assert.ok(await page.locator('#runtime-proof').evaluate(e=>e.getBoundingClientRect().top<innerHeight));
  await page.locator('#proof-start').click();
  await page.waitForFunction(()=>document.querySelectorAll('#proof-providers li').length===3 && window.RepairRelay.proof?.records.length>=4);
  await waitProofIdle();
  const proof=await page.evaluate(()=>({records:window.RepairRelay.proof.records,trace:window.RepairRelay.agent.trace.export(),modelCalls:[...window.RepairRelay.agent.trace.spans.values()].filter(s=>s.kind==='model_call').length}));
  assert.equal(proof.modelCalls,0);
  assert.equal(proof.records.filter(r=>r.requestedTool==='website_get_catalog').length,3);
  assert.ok(proof.records.filter(r=>r.requestedTool==='website_get_catalog').every(r=>r.receipts[0].status==='succeeded' && r.publishedFiles.manifest));
  assert.equal((await snapshot()).state,'draft');
  checks.push('First-screen proof loads three exact provider networks and executes three real bridge reads plus current-ticket ActionRegistry read. Zero model calls.');
  await writeFile(new URL('runtime-proof.json',out),JSON.stringify(proof,null,2));
  await page.locator('#proof-next').click();await reviewWrite(false);await waitProofIdle();
  assert.equal((await snapshot()).state,'draft');
  assert.match(await page.locator('#proof-status').innerText(),/Declined/);
  await page.locator('#proof-next').click();await reviewWrite(true);await state('ready');await waitProofIdle();
  await page.locator('#proof-next').click();
  await page.locator('#write-dialog[open]').waitFor();assert.match(await page.locator('#write-details').innerText(),/expectedVersion/);
  await reviewWrite(false);await waitProofIdle();assert.equal((await snapshot()).state,'ready');
  assert.equal(await page.evaluate(()=>Object.values(window.RepairRelay.App.page.providers).some(p=>p.leases.size)),false);
  await page.locator('#proof-next').click();await reviewWrite(true);await state('held');await waitProofIdle();
  await page.locator('#proof-next').click();await page.locator('#review-dialog[open]').waitFor();await page.keyboard.press('Escape');await waitProofIdle();assert.equal((await snapshot()).state,'held');
  await page.locator('#proof-next').click();await page.getByRole('button',{name:'Confirm demo session',exact:true}).click();await state('confirmed');await waitProofIdle();assert.equal((await snapshot()).receipt.bookings.length,3);
  await page.locator('#proof-release').click();await reviewWrite(true);await state('cancelled');await waitProofIdle();
  checks.push('Runtime reversible writes display exact destination and arguments; denial performs no write. Irreversible review preserves Escape cancellation and three-receipt confirmation.');
  await page.screenshot({path:new URL('runtime-tools.png',out).pathname,fullPage:true});await axe('desktop');

  await scenario('unknown-revision');await page.locator('#main-action').click();await state('blocked');
  await page.locator('#revision-label summary').click();assert.equal(await page.locator('#demo-label-text').innerText(),'Orbit 02 · REV B');
  await page.locator('#observed-revision').fill('A');await page.getByRole('button',{name:'Record observed revision',exact:true}).click();assert.match(await page.locator('#revision-result').innerText(),/Copy the revision exactly/);assert.equal((await snapshot()).ticket.revision,'');
  await page.locator('#observed-revision').fill('B');await page.getByRole('button',{name:'Record observed revision',exact:true}).click();await state('draft');
  assert.equal((await snapshot()).ticket.revisionSource.kind,'human-transcription');assert.equal((await snapshot()).ticket.partCode,'DIAL-B');
  await page.locator('#main-action').click();await state('ready');
  checks.push('Unknown revision is clarified in the same scenario from a displayed fixture label. Wrong transcription refuses; matching observation records source, resolves exact catalogue part, then replans.');
  await scenario('tool-race');await page.locator('#main-action').click();await state('ready');await page.locator('#main-action').click();await state('blocked');
  assert.equal((await snapshot()).planCurrent,false);assert.equal(await page.locator('#evidence-count').innerText(),'Previous plan · no longer current');
  await page.locator('#evidence summary').click();assert.doesNotMatch(await page.locator('#evidence-body').innerText(),/✓/);
  await page.screenshot({path:new URL('historical-plan.png',out).pathname,fullPage:true});
  await page.locator('#main-action').click();await state('ready');assert.equal((await snapshot()).plan.slot.id,'sat-1100');
  checks.push('Tool withdrawal removes current-check claims; all resources are released and a fresh plan uses the later slot.');

  for(const width of [320,390]) {
    await page.setViewportSize({width,height:844});await scenario('unknown-revision');await page.locator('#main-action').click();await state('blocked');
    await page.locator('#observed-revision').fill('B');await page.getByRole('button',{name:'Record observed revision',exact:true}).click();await state('draft');
    await page.locator('#proof-next').click();await page.locator('#write-dialog[open]').waitFor();await axe(`mobile-${width}-review`);await reviewWrite(true);await state('ready');await waitProofIdle();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.screenshot({path:new URL(`mobile-${width}.png`,out).pathname,fullPage:true});
  }
  checks.push('Clarification and runtime write review work at 320px and 390px, without horizontal overflow. Checked desktop and mobile review pass axe A/AA.');
  assert.equal(await page.evaluate(()=>[...window.RepairRelay.agent.trace.spans.values()].filter(s=>s.kind==='model_call').length),0);
  const unavailable=await context.newPage();
  unavailable.on('pageerror',e=>errors.push(e.message));
  await unavailable.route('**/providers/tools/tools_supply.network.json',route=>route.abort());
  await unavailable.goto(site.url);await unavailable.waitForFunction(()=>window.RepairRelay&&!window.RepairRelay.App.loading);
  await unavailable.locator('#proof-start').click();
  await unavailable.waitForFunction(()=>document.querySelector('#proof-status').textContent.includes('unverified'));
  assert.ok(await unavailable.evaluate(()=>window.RepairRelay.proof.records.some(r=>r.error)));
  assert.equal(await unavailable.evaluate(()=>[...window.RepairRelay.agent.trace.spans.values()].filter(s=>s.kind==='model_call').length),0);
  await unavailable.close();
  checks.push('A failed provider-network fetch remains explicitly unverified; no success or model response is fabricated.');
  assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
  await writeFile(new URL('results.json',out),JSON.stringify({checks,external,errors,modelCalls:0},null,2));
  console.log(checks.join('\n'));
} finally {await browser.close();await site.close();}
