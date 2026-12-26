/**
 * Exercise the in-memory connectors of a reversible booking workflow.
 * MIT. Pure ESM. No transport, model, UI, timers, storage or global patches.
 * Use isolated fakes only. The after-write faults actually invoke the wrapped fake.
 */
const phases = ['reserve', 'validate', 'commit'];
const losses = ['refuse', 'lost', 'mismatch'];

function providerNames(ids) {
  if (!Array.isArray(ids) || !ids.length || new Set(ids).size !== ids.length ||
      ids.some(id => typeof id !== 'string' || !id.trim())) {
    throw new TypeError('Supply distinct, non-empty connector names.');
  }
}

// A success control plus exactly one failed reply and at most one failed release.
export function* cases(ids) {
  providerNames(ids);
  yield {provider: null, operation: null, fault: null, release: null};
  for (const provider of ids) {
    for (const operation of phases) {
      for (const fault of operation === 'commit' ? [...losses, 'no-reference'] : losses) {
        const first = {provider, operation, fault};
        yield {...first, release: null};
        for (const id of ids) {
          yield {...first, release: {provider: id, fault: 'undelivered'}};
          yield {...first, release: {provider: id, fault: 'lost'}};
        }
      }
    }
  }
}

function validate(spec, ids) {
  if (!spec || (spec.provider === null
    ? [spec.operation, spec.fault, spec.release].some(v => v !== null)
    : !ids.includes(spec.provider) || !phases.includes(spec.operation) ||
      !(losses.includes(spec.fault) || (spec.operation === 'commit' && spec.fault === 'no-reference')) ||
      (spec.release !== null && (!ids.includes(spec.release?.provider) ||
        !['lost', 'undelivered'].includes(spec.release?.fault))))) {
    throw new TypeError('Invalid fault or release point.');
  }
}

function change(reply, fault) {
  if (fault === 'lost') throw new Error('Simulated connection loss.');
  if (fault === 'mismatch') return {...reply, offerId: 'other-' + reply.offerId};
  if (fault === 'no-reference') {
    const {reference, ...rest} = reply;
    return rest;
  }
  return reply;
}

// inspect(id) must be synchronous and return only a small, public status label.
// We intentionally never retain arguments, references, response bodies or error text.
export function instrument(fakes, scenario, inspect) {
  const ids = Object.keys(fakes);
  providerNames(ids);
  validate(scenario, ids);
  if (typeof inspect !== 'function') throw new TypeError('Supply an independent state reader.');
  const first = {...scenario};
  const rollback = first.release && {...first.release, operation: 'release'};
  const log = [];
  let started = 0;
  const wrapped = Object.fromEntries(ids.map(provider => {
    const target = fakes[provider];
    for (const name of [...phases, 'release']) {
      if (typeof target?.[name] !== 'function') throw new TypeError('Incomplete connector ' + provider);
    }
    const view = new Proxy(target, {
      get(object, operation) {
        const call = Reflect.get(object, operation, object);
        if (typeof call !== 'function') return call;
        if (!phases.includes(operation) && operation !== 'release') return call.bind(object);
        return async (...args) => {
          const point = operation === 'release' ? rollback : first;
          const fault = point && !point.used && point.provider === provider && point.operation === operation
            ? point.fault : null;
          if (fault) point.used = true;
          const row = {started: ++started, provider, operation, before: inspect(provider), fault};
          let native;
          try {
            if (fault === 'undelivered') throw new Error('Simulated connection loss.');
            if (fault === 'refuse') {
              row.outcome = 'refuse';
              return {ok:false, reason:'The test connector refused this operation.'};
            }
            native = await Reflect.apply(call, object, args);
            const result = change(native, fault);
            row.outcome = fault || (result?.ok === true ? 'acknowledged' : 'unsuccessful');
            return result;
          } catch (error) {
            row.outcome = fault === 'undelivered' || (fault === 'lost' && native?.ok === true) ? fault : 'threw';
            throw error;
          } finally {
            row.after = inspect(provider);
            log.push({...row, finished: log.length + 1});
          }
        };
      },
    });
    return [provider, view];
  }));
  return {wrapped, events: () => log.map(row => ({...row}))};
}
