import assert from 'node:assert/strict';
import test from 'node:test';
import {describeWorkbench} from '../assistant-state.js';

test('A confirmation label requires all three actual reservation references', () => {
  for (const receipt of [null, {}, {reference:'RR-1',bookings:[]},
    {reference:'RR-1',bookings:[{reference:'A'},{reference:'B'},{}]}]) {
    assert.equal(describeWorkbench({state:'confirmed',receipt}).title, 'Outcome needs a check');
  }
  assert.equal(describeWorkbench({state:'confirmed',receipt:{reference:'RR-1',
    bookings:[{reference:'A'},{reference:'B'},{reference:'C'}]}}).title, 'Confirmed demo session');
});

test('An expired or incomplete lease cannot offer a confirmation action', () => {
  assert.equal(describeWorkbench({state:'held',leaseId:'lease',expiresAt:100},101).title, 'Hold expired');
  assert.equal(describeWorkbench({state:'held',leaseId:null,expiresAt:100},0).title, 'Outcome needs a check');
  assert.equal(describeWorkbench({state:'held',leaseId:'lease',expiresAt:NaN},0).title, 'Outcome needs a check');
  assert.equal(describeWorkbench({state:'held',leaseId:'lease',expiresAt:100},0).tool, 'confirm_demo_session');
});

test('Uncertain and inconsistent records never imply a completed operation', () => {
  for (const state of [{state:'needs-review'}, {state:'unexpected'}, {state:'ready'},
    {state:'cancelled',leaseId:'still-present'}, {state:'cancelled',receipt:{reference:'old'}}]) {
    assert.equal(describeWorkbench(state).title, 'Outcome needs a check');
  }
});
