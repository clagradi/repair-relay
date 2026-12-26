import assert from 'node:assert/strict';
import test from 'node:test';
import {ActionRegistry} from '../runtime/actions.js';
import {installWriteReview} from '../action-policy.js';

function setup(effect, approve) {
  let calls=0;
  const registry=new ActionRegistry();
  registry.register({base:'https://demo.example',network:'repair'}, {name:'operation',description:'Test operation',effect,inputSchema:{type:'object',properties:{version:{type:'integer'}},required:['version'],additionalProperties:false},execute:()=>{calls++;return {ok:true};}});
  installWriteReview(registry,approve);
  const plan=registry.prepare({kind:'action',action:registry.catalog({base:'https://demo.example',network:'repair'})[0].ref,arguments:{version:2}});
  return {registry,plan,calls:()=>calls};
}
test('A reversible write requires destination-and-argument review even when the runtime callback approves',async()=>{
  let shown; const c=setup('write',async items=>{shown=items;return false;});
  assert.equal(await c.registry.execute(c.plan,async()=>true,'test'),null); assert.equal(c.calls(),0);
  assert.equal(shown[0].origin,'https://demo.example'); assert.deepEqual(shown[0].arguments,{version:2});
});
test('An approved write executes once, and reads do not request write consent',async()=>{
  let reviews=0; const c=setup('write',async()=>{reviews++;return true;});
  assert.equal((await c.registry.execute(c.plan,async()=>true,'test'))[0].status,'succeeded');assert.equal(c.calls(),1);assert.equal(reviews,1);
  const read=setup('read',async()=>{throw new Error('Reads must not require write consent');});
  await read.registry.execute(read.plan,async()=>true,'read');assert.equal(read.calls(),1);
});
test('Irreversible confirmation retains the runtime confirmation callback',async()=>{
  const c=setup('irreversible',async()=>{throw new Error('Use the dedicated irreversible review');});
  assert.equal(await c.registry.execute(c.plan,async()=>false,'test'),null);assert.equal(c.calls(),0);
});
