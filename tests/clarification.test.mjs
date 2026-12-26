import assert from 'node:assert/strict';
import test from 'node:test';
import {createDemo, RepairCoordinator} from '../lib/engine.mjs';
import {DemoProvider} from '../lib/provider.mjs';
import {scenarioData} from '../lib/fixtures.mjs';

const observation = c => ({revision:'B', sourceId:'orbit-02-base-label', expectedVersion:c.version});
const occupied = c => Object.values(c.providers).some(p => p.leases.size || p.reservations.size);

test('A human transcription from the demo label completes the unknown ticket without guessing a part', async () => {
  const c=createDemo('unknown-revision'); await c.findPlan();
  const r=await c.recordRevision(observation(c));
  assert.equal(r.ok,true); assert.equal(c.ticket.revision,'B'); assert.equal(c.ticket.partCode,'DIAL-B');
  assert.equal(c.ticket.revisionSource.id,'orbit-02-base-label'); assert.equal(c.plan,null);
  assert.equal(occupied(c),false); await c.findPlan(); assert.equal(c.state,'ready');
});
test('An incorrect transcription or missing source cannot rewrite a ticket', async () => {
  const c=createDemo('unknown-revision'); await c.findPlan(); const before=c.snapshot();
  for(const args of [{...observation(c),revision:'A'},{...observation(c),sourceId:''}]) {
    assert.equal((await c.recordRevision(args)).ok,false); assert.deepEqual(c.snapshot(),before);
  }
});
test('A source-backed revision with no catalogue mapping remains unresolved, never invents DIAL-C', async () => {
  const seed=scenarioData('unknown-revision');
  const c=new RepairCoordinator({ticket:seed.ticket,providers:Object.fromEntries(seed.providers.map(p=>[p.id,new DemoProvider(p)])),revisionLabel:{id:'orbit-02-base-label',model:'Orbit 02',revision:'C'}});
  assert.equal((await c.recordRevision({...observation(c),revision:'C'})).ok,true);
  assert.equal(c.ticket.revision,'C'); assert.equal(c.ticket.partCode,'');
  assert.equal((await c.findPlan()).code,'no-compatible-part'); assert.equal(occupied(c),false);
});
test('Reading the correct label cannot manufacture unavailable stock', async () => {
  const c=createDemo('unknown-revision'); c.providers.parts.offers.get('dial-b').stock=0;
  await c.recordRevision(observation(c)); const r=await c.findPlan();
  assert.equal(r.ok,false); assert.equal(c.state,'blocked'); assert.equal(occupied(c),false);
});
test('Clarification rejects stale versions and active reservations', async () => {
  const c=createDemo('unknown-revision'); const args=observation(c); await c.findPlan();
  assert.equal((await c.recordRevision(args)).code,'stale-ticket');
  const ready=createDemo(); await ready.findPlan(); await ready.hold({expectedVersion:ready.version});
  assert.equal((await ready.recordRevision(observation(ready))).code,'active-resources'); assert.equal(ready.state,'held');
});
test('A compensated plan is historical and cannot be held again', async () => {
  const c=createDemo('tool-race'); await c.findPlan(); await c.hold({expectedVersion:c.version});
  assert.equal(c.snapshot().planCurrent,false); assert.equal((await c.hold({expectedVersion:c.version})).ok,false);
  await c.findPlan(); assert.equal(c.snapshot().planCurrent,true); assert.equal(c.plan.slot.id,'sat-1100');
});
test('A ticket changed after planning is refused even if the caller passes the latest version', async () => {
  const c=createDemo(); await c.findPlan(); c.ticket.revision='A';
  assert.equal((await c.hold({expectedVersion:c.version})).code,'stale-plan');
  assert.equal(occupied(c),false); assert.equal(c.snapshot().planCurrent,false);
});
