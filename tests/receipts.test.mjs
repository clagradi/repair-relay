import assert from 'node:assert/strict';
import test from 'node:test';
import { RepairCoordinator } from '../lib/engine.mjs';
import { scenarioData } from '../lib/fixtures.mjs';

// Independent connectors exercise the coordinator contract without DemoProvider.
// Replies are synthesized from the request actually received, never a canned receipt.
function connectorKit() {
  const data = scenarioData('ready');
  const calls = [];
  const providers = Object.fromEntries(data.providers.map(catalog => {
    const holds = new Map();
    const bookings = new Map();
    return [catalog.id, {
      holds, bookings,
      async list() {
        return { ...structuredClone(catalog), source: `connector:${catalog.id}`,
          offers: catalog.offers.map(offer => ({ ...structuredClone(offer), version: 1, available: offer.stock })) };
      },
      async reserve(request) {
        calls.push([catalog.id, 'reserve']);
        const { expectedVersion, ...lease } = request;
        assert.equal(expectedVersion, 1);
        const acknowledgement = { ok: true, providerId: catalog.id, ...lease };
        holds.set(request.leaseId, acknowledgement);
        return structuredClone(acknowledgement);
      },
      async validate(leaseId) {
        calls.push([catalog.id, 'validate']);
        return structuredClone(holds.get(leaseId));
      },
      async commit(leaseId) {
        calls.push([catalog.id, 'commit']);
        const booking = { ...holds.get(leaseId), reference: `CONNECTOR-${catalog.id}-${leaseId}` };
        holds.delete(leaseId);
        bookings.set(leaseId, booking);
        return structuredClone(booking);
      },
      async release(leaseId) {
        calls.push([catalog.id, 'release']);
        const released = holds.has(leaseId) || bookings.has(leaseId);
        holds.delete(leaseId);
        bookings.delete(leaseId);
        return { ok: true, providerId: catalog.id, released };
      },
    }];
  }));
  const coordinator = new RepairCoordinator({ providers, ticket: data.ticket, now: () => 1_000_000,
    id: () => 'connector-request-00000001' });
  return { coordinator, calls, providers };
}
const args = coordinator => ({ leaseId: coordinator.leaseId, expectedVersion: coordinator.version });
async function prepare(kit, phase) {
  assert.equal((await kit.coordinator.findPlan()).ok, true);
  if (phase !== 'reserve') assert.equal((await kit.coordinator.hold(args(kit.coordinator))).ok, true);
}
async function execute(coordinator, phase) {
  return phase === 'reserve' ? coordinator.hold(args(coordinator)) : coordinator.confirm(args(coordinator));
}
function assertCompensated(kit) {
  assert.equal(kit.coordinator.state, 'blocked');
  assert.equal(kit.coordinator.receipt, null);
  assert.deepEqual(kit.calls.filter(([, operation]) => operation === 'release').map(([id]) => id),
    ['parts', 'tools', 'volunteers']);
  for (const provider of Object.values(kit.providers)) {
    assert.equal(provider.holds.size, 0);
    assert.equal(provider.bookings.size, 0);
  }
  assert.equal(kit.coordinator.events.some(event => event.type === 'confirmed'), false);
}
function rewrite(provider, operation, transform) {
  const original = provider[operation].bind(provider);
  provider[operation] = async (...input) => transform(await original(...input));
  return original;
}

test('Connector references in a successful receipt come from the three actual commit replies', async () => {
  const kit = connectorKit();
  await prepare(kit, 'commit');
  const request = args(kit.coordinator);
  const result = await kit.coordinator.confirm(request);
  assert.equal(result.ok, true);
  assert.equal(kit.coordinator.state, 'confirmed');
  assert.deepEqual(result.receipt.bookings.map(booking => booking.reference),
    ['parts', 'tools', 'volunteers'].map(id => `CONNECTOR-${id}-${request.leaseId}`));
  assert.equal((await kit.coordinator.confirm(request)).duplicate, true);
  assert.equal(kit.calls.filter(([, operation]) => operation === 'commit').length, 3);
});

for (const phase of ['reserve', 'validate', 'commit']) {
  for (const field of ['providerId', 'leaseId', 'offerId', 'slotId', 'expiresAt']) {
    test(`${phase} rejects an acknowledgement for a different ${field} and compensates every connector`, async () => {
      const kit = connectorKit();
      await prepare(kit, phase);
      rewrite(kit.providers.volunteers, phase, response => ({ ...response,
        [field]: field === 'expiresAt' ? response.expiresAt + 1 : 'different-request' }));
      const result = await execute(kit.coordinator, phase);
      assert.equal(result.ok, false);
      assertCompensated(kit);
    });
  }
  for (const [label, transform] of [
    ['undefined', () => undefined],
    ['null', () => null],
    ['bare success', () => ({ ok: true })],
    ['nonboolean success', response => ({ ...response, ok: 'true' })],
    ['throw after a side effect', () => { throw new Error('Connector reply lost after operation'); }],
  ]) {
    test(`${phase} handles ${label} without claiming a completed kit or retaining resources`, async () => {
      const kit = connectorKit();
      await prepare(kit, phase);
      rewrite(kit.providers.volunteers, phase, transform);
      const result = await execute(kit.coordinator, phase);
      assert.equal(result.ok, false);
      assertCompensated(kit);
    });
  }
}

for (const reference of [undefined, null, '', '  ', 12, {}, [], ' reference ', 'bad\nreference', 'x'.repeat(201)]) {
  test(`A commit reference ${JSON.stringify(reference)} cannot become booking evidence`, async () => {
    const kit = connectorKit();
    await prepare(kit, 'commit');
    rewrite(kit.providers.volunteers, 'commit', response => ({ ...response, reference }));
    const result = await kit.coordinator.confirm(args(kit.coordinator));
    assert.equal(result.code, 'confirm-failed');
    assertCompensated(kit);
  });
}

test('Validation waits for every connector before compensating a rejected or thrown check', async () => {
  const kit = connectorKit();
  await prepare(kit, 'validate');
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  kit.providers.parts.validate = async () => { throw new Error('Validation failed'); };
  rewrite(kit.providers.volunteers, 'validate', async response => { await pending; return response; });
  const confirmation = kit.coordinator.confirm(args(kit.coordinator));
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(kit.calls.some(([, operation]) => operation === 'release'), false);
  finish();
  assert.equal((await confirmation).ok, false);
  assertCompensated(kit);
});

for (const [label, transform] of [
  ['undefined', () => undefined],
  ['null', () => null],
  ['bare success', () => ({ ok: true })],
  ['nonboolean success', response => ({ ...response, ok: 1 })],
  ['nonboolean released', response => ({ ...response, released: 'true' })],
  ['wrong provider', response => ({ ...response, providerId: 'other-provider' })],
  ['wrong lease', response => ({ ...response, leaseId: 'other-lease' })],
  ['wrong offer', response => ({ ...response, offerId: 'other-offer' })],
  ['wrong time', response => ({ ...response, slotId: 'other-time' })],
  ['wrong expiry', response => ({ ...response, expiresAt: 0 })],
  ['throw after release', () => { throw new Error('Release acknowledgement lost'); }],
]) {
  for (const trigger of ['compensation', 'explicit release']) {
    test(`${trigger} with ${label} release acknowledgement requires review until a verified retry`, async () => {
      const kit = connectorKit();
      await prepare(kit, 'commit');
      const oldRequest = args(kit.coordinator);
      if (trigger === 'explicit release') assert.equal((await kit.coordinator.confirm(oldRequest)).ok, true);
      else rewrite(kit.providers.volunteers, 'commit', () => undefined);
      const release = rewrite(kit.providers.parts, 'release', transform);
      const result = trigger === 'explicit release' ? await kit.coordinator.release()
        : await kit.coordinator.confirm(oldRequest);
      assert.equal(result.ok, false);
      if (trigger === 'compensation') {
        assert.equal(result.code, 'release-unconfirmed');
        assert.doesNotMatch(result.reason, /were released/);
      }
      assert.equal(kit.coordinator.state, 'needs-review');
      assert.equal(kit.coordinator.receipt, null);
      assert.equal(kit.coordinator.leaseId, oldRequest.leaseId);
      assert.equal(kit.coordinator.events.some(event => event.type === 'release'), false);
      assert.equal((await kit.coordinator.findPlan()).code, 'active-resources');
      const duplicate = await kit.coordinator.confirm(oldRequest);
      assert.equal(duplicate.ok, false);
      assert.equal(duplicate.duplicate, undefined);
      kit.providers.parts.release = release;
      assert.equal((await kit.coordinator.release()).ok, true);
      assert.equal(kit.coordinator.state, 'cancelled');
      assert.equal(kit.coordinator.leaseId, null);
      assert.equal(kit.coordinator.expiresAt, null);
      assert.equal(kit.coordinator.receipt, null);
      assert.equal((await kit.coordinator.confirm(oldRequest)).ok, false);
      assert.equal((await kit.coordinator.findPlan()).ok, true);
      assert.equal(kit.coordinator.state, 'ready');
    });
  }
}

test('An unsuccessful release keeps actual outstanding resources until manual retry', async () => {
  const kit = connectorKit();
  await prepare(kit, 'commit');
  const request = args(kit.coordinator);
  await kit.coordinator.confirm(request);
  const release = kit.providers.parts.release;
  kit.providers.parts.release = async () => ({ ok: false });
  assert.equal((await kit.coordinator.release()).ok, false);
  assert.equal(kit.providers.parts.bookings.size, 1);
  assert.equal(kit.coordinator.state, 'needs-review');
  assert.equal((await kit.coordinator.confirm(request)).ok, false);
  kit.providers.parts.release = release;
  assert.equal((await kit.coordinator.release()).ok, true);
  assert.equal(kit.providers.parts.bookings.size, 0);
  assert.equal(kit.coordinator.state, 'cancelled');
});
