import assert from 'node:assert/strict';
import test from 'node:test';
import { createDemo } from '../lib/engine.mjs';

const counts = c => Object.fromEntries(Object.entries(c.providers).map(([id,p])=>[id,{holds:p.leases.size,reservations:p.reservations.size}]));
const empty = {parts:{holds:0,reservations:0},tools:{holds:0,reservations:0},volunteers:{holds:0,reservations:0}};
async function held(options={}) { const c=createDemo('ready',options);await c.findPlan();await c.hold({expectedVersion:c.version});return c; }
const confirmArgs = c => ({leaseId:c.leaseId,expectedVersion:c.version});

test('A matching model name never makes a revision A part fit a revision B device',async()=>{
  const c=createDemo();const result=await c.findPlan();
  assert.equal(result.ok,true);assert.equal(c.plan.items[0].partCode,'DIAL-B');
  assert.equal(c.plan.rejected[0].id,'dial-a');assert.deepEqual(counts(c),empty);
});
test('An unknown revision blocks planning without reserving or guessing',async()=>{
  const c=createDemo('unknown-revision');const result=await c.findPlan();
  assert.equal(result.code,'identity-missing');assert.equal(c.state,'blocked');assert.equal(c.plan,null);assert.deepEqual(counts(c),empty);
});
test('The wrong part is refused even when the tool and volunteer are available',async()=>{
  const c=createDemo('wrong-revision');const result=await c.findPlan();
  assert.equal(result.ok,false);assert.equal(c.plan,null);assert.match(c.blockers[0].detail,/Revision A/);assert.deepEqual(counts(c),empty);
});
test('Separate available resources with no shared window form no kit',async()=>{
  const c=createDemo('no-volunteer');await c.findPlan();
  assert.equal(c.state,'blocked');assert.equal(c.blockers[0].type,'time');assert.deepEqual(counts(c),empty);
});
test('A stale plan version causes no provider write',async()=>{
  const c=createDemo();await c.findPlan();const result=await c.hold({expectedVersion:c.version-1});
  assert.equal(result.code,'stale-plan');assert.deepEqual(counts(c),empty);
});
test('A changed offer version is checked again when holding, and earlier holds are released',async()=>{
  const c=createDemo();await c.findPlan();c.providers.tools.offers.get('t8-early').version++;
  const result=await c.hold({expectedVersion:c.version});
  assert.equal(result.code,'offer-changed');assert.equal(c.state,'blocked');assert.deepEqual(counts(c),empty);
  assert.ok(c.events.some(e=>e.type==='release'));
});
test('An offer withdrawn during holding leaves no orphan reservation and the next plan recovers',async()=>{
  const c=createDemo('tool-race');await c.findPlan();assert.equal(c.plan.slot.id,'sat-1000');
  await c.hold({expectedVersion:c.version});assert.equal(c.state,'blocked');assert.deepEqual(counts(c),empty);
  await c.findPlan();assert.equal(c.plan.slot.id,'sat-1100');
  await c.hold({expectedVersion:c.version});assert.equal(c.state,'held');
});
test('All resources are held before confirmation and a duplicate confirmation reuses one receipt',async()=>{
  const c=await held({id:()=> 'example-request-00000001'});const args=confirmArgs(c);
  for(const p of Object.values(c.providers)){assert.equal(p.leases.size,1);assert.equal(p.reservations.size,0);}
  const first=await c.confirm(args);const second=await c.confirm(args);
  assert.equal(c.state,'confirmed');assert.equal(first.receipt.bookings.length,3);assert.equal(second.duplicate,true);
  assert.equal(second.receipt.reference,first.receipt.reference);
  for(const p of Object.values(c.providers)){assert.equal(p.leases.size,0);assert.equal(p.reservations.size,1);}
});
test('Confirmation with no arguments cannot report a nonexistent receipt as success',async()=>{
  const c=createDemo();const result=await c.confirm();assert.equal(result.ok,false);assert.equal(c.receipt,null);assert.deepEqual(counts(c),empty);
});
test('Expired holds cannot be confirmed and all three are released',async()=>{
  let time=1_000_000;const c=await held({now:()=>time});const args=confirmArgs(c);time+=300_001;
  assert.equal(c.snapshot().state,'expired');const result=await c.confirm(args);
  assert.equal(result.code,'expired');assert.equal(c.state,'expired');assert.deepEqual(counts(c),empty);assert.equal(c.receipt,null);
});
test('A failed third confirmation compensates the already confirmed demo reservations',async()=>{
  const c=await held();c.providers.volunteers.failCommit=true;const result=await c.confirm(confirmArgs(c));
  assert.equal(result.code,'confirm-failed');assert.equal(c.state,'blocked');assert.equal(c.receipt,null);assert.deepEqual(counts(c),empty);
});
test('Unconfirmed rollback is kept open, and new planning is refused until release succeeds',async()=>{
  const c=createDemo('tool-race');await c.findPlan();c.providers.parts.failRelease=true;
  const result=await c.hold({expectedVersion:c.version});assert.equal(result.code,'release-unconfirmed');assert.equal(c.state,'needs-review');
  assert.equal((await c.findPlan()).code,'active-resources');assert.equal(c.providers.parts.leases.size,1);
  c.providers.parts.failRelease=false;assert.equal((await c.release()).ok,true);assert.equal(c.state,'cancelled');assert.deepEqual(counts(c),empty);
});
test('A timed-out reserve is compensated before any further planning',async()=>{
  const c=createDemo();await c.findPlan();c.providers.tools.reserve=async()=>{throw new Error('simulated unavailable provider');};
  const result=await c.hold({expectedVersion:c.version});assert.equal(result.ok,false);assert.deepEqual(counts(c),empty);assert.equal(c.state,'blocked');
});
test('Two concurrent hold requests cannot create two kits',async()=>{
  const c=createDemo();await c.findPlan();const args={expectedVersion:c.version};const results=await Promise.all([c.hold(args),c.hold(args)]);
  assert.equal(results.filter(r=>r.ok).length,1);assert.equal(results.find(r=>!r.ok).code,'busy');
  for(const p of Object.values(c.providers))assert.equal(p.leases.size,1);
});
test('Release clears confirmed simulation resources and preserves a readable audit trail',async()=>{
  const c=await held();await c.confirm(confirmArgs(c));const count=c.events.length;
  await c.release();assert.equal(c.state,'cancelled');assert.equal(c.receipt,null);assert.deepEqual(counts(c),empty);assert.ok(c.events.length>count);
});
test('Snapshots are copies and cannot be used to rewrite the ticket or evidence',()=>{
  const c=createDemo();const state=c.snapshot();state.ticket.revision='A';state.events[0].title='forged';
  assert.equal(c.ticket.revision,'B');assert.equal(c.events[0].title,'Repair ticket opened');
});
test('A provider refuses leases with an invalid expiry and unknown offer',async()=>{
  const c=createDemo();const p=c.providers.parts;
  assert.equal((await p.reserve({offerId:'invented',slotId:'sat-1000',leaseId:'x',expiresAt:Date.now()+1000,expectedVersion:1})).ok,false);
  assert.equal((await p.reserve({offerId:'dial-b',slotId:'sat-1000',leaseId:'x',expiresAt:Infinity,expectedVersion:1})).ok,false);
  assert.equal(p.leases.size,0);
});
