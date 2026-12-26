import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {ActionRegistry} from '../runtime/actions.js';
import {AgentNetwork,validateNetwork} from '../runtime/kernel.js';
import {buildToolTable,dispatchToolCall,runAgent} from '../runtime/runner.js';
import {TraceBus} from '../runtime/trace.js';
import {ScriptedModel} from './scripted_model.mjs';
import {App} from '../app.js';
import {installWriteReview} from '../action-policy.js';
import {registerActions} from '../site-actions.js';
import {registerActions as registerPublic} from '../bridge/bridge-actions.js';
import {createDemo} from '../lib/engine.mjs';

const BASE='https://clagradi.github.io/repair-relay';
async function setup({confirm=async()=>true,steps=[]}={}) {
  App.page=createDemo();
  const config=JSON.parse(await readFile(new URL('../repair_relay.network.json',import.meta.url),'utf8'));
  const manifest=JSON.parse(await readFile(new URL('../agent-manifest.json',import.meta.url),'utf8'));
  const network=new AgentNetwork(config,'repair_relay');
  const actions=new ActionRegistry();registerActions({register:actions.register.bind(actions,{base:BASE,network:'repair_relay'})});
  const llm=new ScriptedModel(steps);
  const ctx={network,manifest,actions,baseOrigin:BASE,displayOrigin:new URL(BASE).host,trace:new TraceBus(),isTop:true,
    frontMan:network.findFrontMan(),history:[],llm,confirmWebsiteActions:confirm};
  return {ctx,llm,network};
}
async function tool(ctx,name) { const t=await buildToolTable(ctx,ctx.network.getAgentSpec(ctx.frontMan),[],null);return t.toolByName.get(`website_${name}`); }

test('The generated public network passes the actual runtime validator',async()=>{
  const {network}=await setup();const result=validateNetwork(network);
  assert.deepEqual(result.errors,[],JSON.stringify(result));assert.equal(network.findFrontMan(),'repair_coordinator');
});
test('A scripted model invokes the real read tool and receives the real ticket',async()=>{
  const {ctx,llm}=await setup({steps:[{tool:'website_get_repair_state',arguments:{}},{text:'The current ticket is Orbit 02 revision B.'}]});
  const result=await runAgent(ctx,ctx.frontMan,'Which revision needs a replacement?',null,[]);
  assert.equal(llm.toolResults(1)[0].status,'succeeded');assert.equal(llm.toolResults(1)[0].result.ticket.revision,'B');
  assert.match(result.text,/revision B/);
  assert.ok(llm.calls[0].messages[0].content.length+JSON.stringify(llm.calls[0].tools).length<16000);
});
test('The real action registry dispatches the same constraint solver as the workbench',async()=>{
  const {ctx}=await setup();const entry=await tool(ctx,'find_complete_kit');
  const receipt=await dispatchToolCall(ctx,entry,{},null,[]);
  assert.equal(receipt.status,'succeeded');assert.equal(receipt.result.ok,true);assert.equal(App.page.plan.items[0].partCode,'DIAL-B');
});
test('The irreversible confirmation tool is not exposed without a review callback',async()=>{
  const {ctx}=await setup();delete ctx.confirmWebsiteActions;
  assert.equal(await tool(ctx,'confirm_demo_session'),undefined);
});
test('Declining agent confirmation leaves every hold and the ticket unchanged',async()=>{
  const {ctx}=await setup({confirm:async()=>false});await App.page.findPlan();await App.page.hold({expectedVersion:App.page.version});
  const before=App.page.snapshot();const entry=await tool(ctx,'confirm_demo_session');
  const receipt=await dispatchToolCall(ctx,entry,{leaseId:before.leaseId,expectedVersion:before.version},null,[]);
  assert.equal(receipt.status,'cancelled');assert.deepEqual(App.page.snapshot(),before);
});
test('A user-approved agent confirmation returns three actual demo references',async()=>{
  const {ctx}=await setup();await App.page.findPlan();await App.page.hold({expectedVersion:App.page.version});
  const state=App.page.snapshot();const entry=await tool(ctx,'confirm_demo_session');
  const receipt=await dispatchToolCall(ctx,entry,{leaseId:state.leaseId,expectedVersion:state.version},null,[]);
  assert.equal(receipt.status,'succeeded');assert.equal(receipt.result.receipt.bookings.length,3);assert.equal(App.page.state,'confirmed');
});
test('The runtime refuses malformed tool arguments before touching the provider',async()=>{
  const {ctx}=await setup();await App.page.findPlan();const entry=await tool(ctx,'hold_complete_kit');
  await assert.rejects(dispatchToolCall(ctx,entry,{expectedVersion:'invented'},null,[]),/Invalid arguments/);
  assert.equal(App.page.providers.parts.leases.size,0);
});
test('Public bridge reads omit the current visitor hold and reservation references',async()=>{
  const {ctx}=await setup();await App.page.findPlan();await App.page.hold({expectedVersion:App.page.version});
  const definitions=[];registerPublic({register:d=>definitions.push(d)});
  assert.equal(definitions.length,1);assert.equal(definitions[0].effect,'read');
  const publicState=await definitions[0].execute();
  assert.equal(publicState.visibility,'public-baseline-only');assert.equal(JSON.stringify(publicState).includes(App.page.leaseId),false);
  assert.equal('leaseId' in publicState,false);assert.equal('events' in publicState,false);
});

test('Application policy adds reversible-write consent at the actual upstream dispatch boundary',async()=>{
  let upstreamPrompts=0;
  const raw=await setup({confirm:async()=>{upstreamPrompts++;return false;}});
  const rawResult=await dispatchToolCall(raw.ctx,await tool(raw.ctx,'find_complete_kit'),{},null,[]);
  assert.equal(rawResult.status,'succeeded');assert.equal(upstreamPrompts,0,'Pinned upstream auto-approves reversible writes');
  const guarded=await setup();let reviewed;
  installWriteReview(guarded.ctx.actions,async items=>{reviewed=items;return false;});
  const denied=await dispatchToolCall(guarded.ctx,await tool(guarded.ctx,'find_complete_kit'),{},null,[]);
  assert.equal(denied.status,'cancelled');assert.equal(App.page.state,'draft');assert.equal(reviewed[0].action,'find_complete_kit');
});
