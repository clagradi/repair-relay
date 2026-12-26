import test from 'node:test';
import assert from 'node:assert/strict';
import {cases, instrument} from '../drill/faults.mjs';
import {runMatrix, startCase, defaultCase} from '../drill/workshop.mjs';

test('the same public outcome can hide either a booked tool or an empty shelf record',async()=>{
  const a=await startCase(defaultCase);
  const b=await startCase({...defaultCase,release:{provider:'tools',fault:'lost'}});
  const visible = ({first:{stores,...view}}) => view;
  assert.deepEqual(visible(a),visible(b));
  assert.equal(a.first.state,'needs-review');
  assert.equal(a.first.stores.tools,'booked');
  assert.equal(b.first.stores.tools,'free');
  const retry=a.retryRelease();
  assert.equal(retry,a.retryRelease());
  const recovered=await retry;
  assert.equal(recovered.state,'cancelled');
  assert.equal(recovered.events.find(e=>e.provider==='tools').before,'booked');
  assert.equal((await b.retryRelease()).events.find(e=>e.provider==='tools').before,'free');
  assert.deepEqual([...a.failures,...b.failures],[]);
});

test('the coordinator satisfies every fixture and no failed case has a success receipt',async()=>{
  const {summary,rows}=await runMatrix();
  assert.deepEqual(summary,{total:211,passed:211,confirmed:1,released:30,pending:180,pendingOccupied:78,recovered:180});
  assert.equal(new Set(rows.map(r=>JSON.stringify(r.scenario))).size,211);
  for (const row of rows) {
    assert.deepEqual(row.failures,[]);
    if (row.scenario.fault) {
      assert.equal(row.first.hasReceipt,false);
      assert.equal(row.first.success,false);
      assert.equal(row.events.filter(e=>e.fault).length,row.scenario.release?2:1);
    }
    if (row.scenario.release) {
      assert.equal(row.retry.blocked,true);
      assert.deepEqual(Object.values(row.retry.stores),['free','free','free']);
    }
  }
});

test('portable wrapper works with one fake, calls through at most once per operation and omits payloads',async()=>{
  const ids=['van'];
  assert.equal([...cases(ids)].length,31);
  assert.throws(()=>[...cases(['van','van'])]);
  let pending=false;
  const isolated = {
    async reserve(){pending=true; return {ok:true};},
    async validate(){return {ok:true};},
    async commit(){return {ok:true,reference:'private-invoice'};},
    async release(){pending=false; return {ok:true};},
  };
  const make=spec=>instrument({van:isolated},spec,()=>pending?'occupied':'empty');
  const setup={provider:'van',operation:'reserve',fault:'lost',release:{provider:'van',fault:'undelivered'}};
  assert.throws(()=>make({...setup,fault:'no-reference'}));
  assert.throws(()=>make({...setup,operation:'invented'}));
  const trace=make(setup);
  await assert.rejects(trace.wrapped.van.reserve({ticket:'private-contact'}),/connection loss/);
  assert.equal(pending,true);
  await assert.rejects(trace.wrapped.van.release(),/connection loss/);
  assert.equal(pending,true);
  await trace.wrapped.van.release();
  assert.equal(pending,false);
  assert.equal((await trace.wrapped.van.commit()).reference,'private-invoice');
  assert.doesNotMatch(JSON.stringify(trace.events()),/private/);
  const seen=trace.events();seen[0].outcome='fiction';
  assert.equal(trace.events()[0].outcome,'lost');
});
