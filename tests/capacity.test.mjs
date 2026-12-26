import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeCapacity } from '../desk/capacity.mjs';
import { DEFAULT_TICKET, PROVIDERS } from '../lib/fixtures.mjs';

const copy = value => structuredClone(value);
const turns = ['sat-1000', 'sat-1100'];

test('one consumable dial supports one repair across two eligible turns', () => {
  const before = JSON.stringify([DEFAULT_TICKET, PROVIDERS]);
  const result = analyzeCapacity(DEFAULT_TICKET, PROVIDERS);
  assert.equal(result.eligible.length, 2);
  assert.equal(result.totalSlots, 2);
  assert.equal(result.capacity, 1);
  assert.equal(result.plan.length, 1);
  assert.deepEqual(result.addOne, [{ partId: 'dial-b', capacity: 2 }]);
  assert.equal(analyzeCapacity(DEFAULT_TICKET, PROVIDERS, { extraPartId: 'dial-b' }).capacity, 2);
  assert.equal(JSON.stringify([DEFAULT_TICKET, PROVIDERS]), before);
});

test('search preserves a flexible lot for the turn that needs it', () => {
  const providers = copy(PROVIDERS);
  const flexible = providers[0].offers[1];
  providers[0].offers = [flexible, { ...copy(flexible), id: 'early-only', slots: [turns[0]] }];
  const result = analyzeCapacity(DEFAULT_TICKET, providers);
  assert.equal(result.capacity, 2);
  assert.deepEqual(result.plan.map(({ slot, partId }) => [slot, partId]), [[turns[0], 'early-only'], [turns[1], 'dial-b']]);
  assert.deepEqual(result.addOne, []);
});

test('tools and volunteers are reusable, while zero stock and mismatches are excluded', () => {
  const providers = copy(PROVIDERS);
  providers[0].offers[1].stock = 2;
  providers[1].offers = [{ ...providers[1].offers[0], slots: turns }];
  providers[2].offers = [{ ...providers[2].offers[0], slots: turns }];
  assert.equal(analyzeCapacity(DEFAULT_TICKET, providers).capacity, 2);
  providers[0].offers[1].stock = 0;
  const empty = analyzeCapacity(DEFAULT_TICKET, providers);
  assert.deepEqual(empty.eligible, []);
  assert.equal(empty.capacity, 0);
  assert.deepEqual(empty.addOne, [{ partId: 'dial-b', capacity: 1 }]);
  providers[1].offers[0].stock = 0;
  assert.deepEqual(analyzeCapacity(DEFAULT_TICKET, providers).addOne, []);
});

test('invalid, missing and contradictory input fails explicitly', () => {
  const mutations = [
    p => p.pop(),
    p => { p[1].id = 'parts'; },
    p => { p[1].offers[0].id = 'dial-b'; },
    p => { p[0].offers[1].stock = -1; },
    p => { p[0].offers[1].stock = 1.5; },
    p => { p[0].offers[1].stock = NaN; },
    p => { p[0].offers[1].slots = [turns[0], turns[0]]; },
    p => { p[0].offers[1].slots = ['sat-1200']; },
    p => { delete p[0].offers[1].revision; },
    p => { p[1].offers[0].partCode = 'DIAL-B'; },
    p => { p[0].offers = Array(33).fill(p[0].offers[0]); },
  ];
  for (const mutate of mutations) {
    const providers = copy(PROVIDERS);
    mutate(providers);
    assert.throws(() => analyzeCapacity(DEFAULT_TICKET, providers), /Invalid capacity input:/);
  }
  for (const extraPartId of ['dial-a', 'missing', '']) {
    assert.throws(() => analyzeCapacity(DEFAULT_TICKET, PROVIDERS, { extraPartId }), /Invalid capacity input:/);
  }
  assert.throws(() => analyzeCapacity({ ...DEFAULT_TICKET, revision: '' }, PROVIDERS), /Invalid capacity input:/);
  assert.throws(() => analyzeCapacity({ ...DEFAULT_TICKET, slots: [] }, PROVIDERS), /Invalid capacity input:/);
});

// Independent oracle: enumerate all assignments (including no repair) for both turns.
function oracle(parts, toolMask, volunteerMask, addedId = null) {
  const available = turns.map((slot, index) => {
    if (!(toolMask & (1 << index)) || !(volunteerMask & (1 << index))) return [null];
    return [null, ...parts.filter(part => part.slots.includes(slot)).map(part => part.id)];
  });
  let best = 0;
  for (const first of available[0]) for (const second of available[1]) {
    const assigned = [first, second].filter(Boolean);
    if (parts.every(part => assigned.filter(id => id === part.id).length <= part.stock + Number(part.id === addedId))) best = Math.max(best, assigned.length);
  }
  return best;
}

test('small exhaustive domain agrees with independent assignment enumeration', () => {
  for (let stockA = 0; stockA <= 2; stockA++) for (let stockB = 0; stockB <= 2; stockB++) {
    for (let maskA = 0; maskA < 4; maskA++) for (let maskB = 0; maskB < 4; maskB++) {
      for (let toolMask = 0; toolMask < 4; toolMask++) for (let volunteerMask = 0; volunteerMask < 4; volunteerMask++) {
        const providers = copy(PROVIDERS);
        const slotList = mask => turns.filter((_, index) => mask & (1 << index));
        providers[0].offers = [
          { ...providers[0].offers[1], id: 'lot-a', stock: stockA, slots: slotList(maskA) },
          { ...providers[0].offers[1], id: 'lot-b', stock: stockB, slots: slotList(maskB) },
        ];
        providers[1].offers = [{ ...providers[1].offers[0], slots: slotList(toolMask) }];
        providers[2].offers = [{ ...providers[2].offers[0], slots: slotList(volunteerMask) }];
        const parts = providers[0].offers;
        const result = analyzeCapacity(DEFAULT_TICKET, providers);
        const expected = oracle(parts, toolMask, volunteerMask);
        assert.equal(result.capacity, expected);
        assert.equal(new Set(result.plan.map(row => row.slot)).size, expected);
        for (const row of result.plan) assert.ok(result.eligible.find(item => item.slot === row.slot)?.choices.some(choice => choice.partId === row.partId && choice.toolId === row.toolId && choice.volunteerId === row.volunteerId));
        for (const part of parts) assert.ok(result.plan.filter(row => row.partId === part.id).length <= part.stock);
        assert.deepEqual(result.addOne, parts.flatMap(part => {
          const capacity = oracle(parts, toolMask, volunteerMask, part.id);
          return capacity > expected ? [{ partId: part.id, capacity }] : [];
        }));
      }
    }
  }
});
