import {createDemo} from '../lib/engine.mjs';
import {cases, instrument} from './faults.mjs';

export const ids = ['parts','tools','volunteers'];
export const defaultCase = {
  operation: 'commit', provider: 'tools', fault: 'lost',
  release: {provider: 'tools', fault: 'undelivered'},
};
export const success = cases(ids).next().value;
const lease = 'fixture-RR000031';

function storeStatus(provider) {
  const count = provider.leases.size + provider.reservations.size;
  if (count === 0) return 'free';
  if (count > 1) return 'multiple';
  if (provider.reservations.has(lease)) return 'booked';
  return provider.leases.has(lease) ? 'held' : 'different';
}
const occupied = data => Object.values(data).filter(status => status !== 'free').length;
const every = (data,status) => ids.every(id => data[id] === status);

// Give each run its own isolated providers. We read their actual maps, separately
// from what the coordinator knows through its public connector methods.
export async function startCase(scenario) {
  const coordinator = createDemo('ready',{id:()=>lease, now:()=>1_800_000_000_000});
  const fakes = coordinator.providers;
  const inspect = id => storeStatus(fakes[id]);
  const stores = () => Object.fromEntries(ids.map(id => [id,inspect(id)]));
  const trace = instrument(fakes,scenario,inspect);
  coordinator.providers = trace.wrapped;
  const failures = [];
  const check = (condition,description) => {if (!condition) failures.push(description);};
  const proposed = await coordinator.findPlan();
  check(proposed.ok,'The initial kit was unavailable.');
  let answer = await coordinator.hold({expectedVersion:coordinator.version});
  if (answer.ok) {
    // This is a throwaway test fixture. It never uses the visitor's workbench.
    answer = await coordinator.confirm({leaseId:lease,expectedVersion:coordinator.version});
  }
  const events = trace.events();
  const first = {state:coordinator.state,stores:stores(),hasReceipt:Boolean(coordinator.receipt),
    success:answer.ok,code:answer.code || null};
  const seen = events.filter(row => row.fault);
  const primary = seen.find(row => row.operation !== 'release');
  const second = seen.find(row => row.operation === 'release');
  let retryRelease = null;
  if (!scenario.fault) {
    const bookings = coordinator.receipt?.bookings || [];
    check(first.success && first.state === 'confirmed' && first.hasReceipt, 'The control lacks a receipt.');
    check(every(first.stores,'booked') && bookings.length === ids.length &&
      ids.every((id,i)=>fakes[id].reservations.get(lease)?.reference === bookings[i]?.reference &&
        Boolean(bookings[i]?.reference)), 'The control does not match all three provider records.');
    check(events.length === 9 && events.every(row=>row.outcome==='acknowledged'), 'Unexpected control call.');
  } else {
    check(primary?.fault === scenario.fault && primary?.outcome === scenario.fault &&
      primary?.operation === scenario.operation && primary?.provider === scenario.provider,
      'The first fault was not reached as specified.');
    check(!first.success && !first.hasReceipt && first.state !== 'confirmed',
      'The coordinator reported an unsupported booking.');
    check(ids.every(id => events.some(row=>row.operation==='release' && row.provider===id)),
      'A connector was left out of the release.');
    if (scenario.release) {
      check(second?.fault === scenario.release.fault && second?.outcome === scenario.release.fault &&
        second?.provider === scenario.release.provider, 'The second fault was not reached as specified.');
      check(first.state === 'needs-review', 'An uncertain outcome did not stay open.');
      check(ids.every(id => first.stores[id] === (id === second?.provider && second?.fault === 'undelivered'
        ? second.before : 'free')), 'The provider state differs from the observed release outcome.');
      const next = await coordinator.findPlan();
      const blocked = !next.ok && coordinator.state === 'needs-review';
      check(blocked,'A new kit could be requested during uncertainty.');
      let pending;
      const recover = async () => {
        const result = await coordinator.release();
        const retry = {blocked,state:coordinator.state,stores:stores(),ok:result.ok,
          events:trace.events().slice(events.length)};
        check(retry.ok && retry.state === 'cancelled' && every(retry.stores,'free') && !coordinator.receipt &&
          retry.events.length === ids.length && retry.events.every(r=>r.operation==='release' && r.outcome==='acknowledged'),
          'A retry did not close the original request cleanly.');
        return retry;
      };
      retryRelease = () => pending ??= recover();
    } else {
      check(first.state === 'blocked' && every(first.stores,'free'),
        'The compensated kit left a resource or an unusable outcome.');
    }
  }
  return {scenario:structuredClone(scenario), events, first, retryRelease, failures};
}

export async function runCase(scenario) {
  const {retryRelease, ...result} = await startCase(scenario);
  return {...result, retry: retryRelease ? await retryRelease() : null};
}

export async function runMatrix() {
  const rows = [];
  for (const spec of cases(ids)) rows.push(await runCase(spec));
  const pending = rows.filter(r=>r.first.state === 'needs-review');
  return {
    summary: {
      total: rows.length, passed: rows.filter(r=>r.failures.length===0).length,
      confirmed:rows.filter(r=>r.first.state==='confirmed').length,
      released:rows.filter(r=>r.first.state==='blocked' && !occupied(r.first.stores)).length,
      pending:pending.length, pendingOccupied:pending.filter(r=>occupied(r.first.stores)>0).length,
      recovered:pending.filter(r=>r.retry?.ok && every(r.retry.stores,'free')).length,
    }, rows,
  };
}
