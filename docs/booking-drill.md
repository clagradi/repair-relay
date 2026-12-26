# A booking can survive a lost reply

[Run the experiment in a browser](https://clagradi.github.io/repair-relay/drill/) · [Portable fault injector](https://github.com/clagradi/repair-relay/blob/main/drill/faults.mjs) · [MIT](../LICENSE)

The library books its driver set. Its confirmation never reaches the agent. The agent asks all three providers to release the kit.

**Try switching the second failure.** If the release request is lost before delivery, the tool is still booked. If the reply is lost on the way back, it is free. The coordinator receives the same error in both cases. Creating another kit would be a guess. Retrying release under the same request ID resolves both cases in this simulation.

The workbench itself cannot inspect the provider databases. The drill can, because it owns independent, disposable fixtures. The panel on the left shows what the coordinator knows. On the right you can see what actually changed at each provider. On a phone the two panels stack vertically.

## What this caught

We replayed the same faults against the earlier [coordinator at 6979782](https://github.com/clagradi/repair-relay/blob/69797820dd001b70cb5ca6409a2226f551ffb6e1/lib/engine.mjs) and the corrected implementation. A connector returning a success flag with a mismatched offer or missing booking reference could lead to “confirmed”. A lost validation response could leave the kit on hold. We now check the acknowledgement against the request, attempt release at every provider and suppress stale receipts while the outcome is uncertain.

| The same 30 single faults | Earlier coordinator | Corrected |
| --- | ---: | ---: |
| Reported a booking without sufficient evidence | 12 | 0 |
| Left at least one resource held or booked after the failed operation | 15 | 0 |

The rows overlap. These are exhaustive counts within the defined cases, not real-world failure rates. In particular, a provider might actually have saved a booking without returning a valid reference. That is precisely why the agent must avoid claiming it can prove success.

## Run or reuse the drill

The CLI uses Node 22 or later. No npm install is needed for these commands. Run from the repository root or the unpacked drill kit.

```sh
node scripts/drill.mjs
node scripts/drill.mjs --json > booking-drill.json
node --test tests/drill.test.mjs
```

The CLI exits unsuccessfully if the workshop checks fail. A report contains test-case choices, method names, execution order, independent status labels and comparison results. It omits connector arguments and reply bodies. It contains no customer details or API keys. For a browser check from the full repository use `npm ci` and `node tests/drill-browser.mjs` with Chrome installed.

### Attach your own fakes

Copy [faults.mjs](../drill/faults.mjs) and the MIT license. It is a dependency-free ES module. Wrap isolated in-memory fakes **only**. A lost reply is simulated by calling the method and suppressing its result. A real system would already have been changed.

```js
import {instrument} from './drill/faults.mjs';

let state = 'free';
const library = {
  async reserve() { state = 'held'; return {ok:true, offerId:'driver'}; },
  async validate() { return {ok:state === 'held', offerId:'driver'}; },
  async commit() { state = 'booked'; return {ok:true, reference:'fixture-3'}; },
  async release() { state = 'free'; return {ok:true}; }
};
const {wrapped, events} = instrument({library}, {
  provider:'library', operation:'commit', fault:'lost',
  release:{provider:'library', fault:'undelivered'}
}, () => state);

await wrapped.library.reserve();
try {
  await wrapped.library.commit();
} catch {
  try {
    await wrapped.library.release();
  } catch {
    // The test double accepts another release for the same request.
    await wrapped.library.release();
  }
}
console.table(events());
```

Map your own connector operations to `reserve`, `validate`, `commit` and `release`. A successful reply uses `ok: true`, an offer uses `offerId` and a booking uses `reference`. The last argument to `instrument` is a synchronous function receiving the provider ID. Return a short, non-sensitive state label read independently of your assistant. The wrapper records each method's start and finish sequence and changes at most one primary reply and one release. Each fault is consumed once. Supply a fresh isolated fixture per case.

Use `cases(['parts','tools','volunteers'])` for the whole matrix. [workshop.mjs](../drill/workshop.mjs) is an example of a domain-specific comparison. Replace its assumptions with your own invariants if your connectors differ. The portable wrapper does not certify external services.

### What the 211 cases mean

* One successful control must have a matching receipt and three bookings.
* Three providers each have three operations (hold, validate, commit). Each can refuse, lose its reply after running or acknowledge a different offer. A commit can also omit its reference. That gives 3 × (3 × 3 + 1) = 30 primary failures.
* For every primary failure, try a normal release and six variants in which one provider loses the release request or its reply. That gives 1 + 30 × 7 = 211 cases.

All 30 primary failures by themselves ended with free resources. All 180 double failures blocked replanning. The independent provider stores showed 78 with an occupied resource and 102 with nothing left to release. After the simulated faults stopped, all 180 cleared on one explicit retry. The browser comparison waits for your retry. The matrix performs its own retries on separate instances.

To reproduce the earlier coordinator comparison in a full Git checkout, create an isolated directory and run the same harness there. Use the individual primary failures for a like-for-like comparison. Some earlier code paths never reached the second failure.

```sh
lab=$(mktemp -d)
mkdir -p "$lab/drill" "$lab/scripts"
git archive 69797820dd001b70cb5ca6409a2226f551ffb6e1 lib | tar -x -C "$lab"
cp drill/faults.mjs drill/workshop.mjs "$lab/drill/"
cp scripts/drill.mjs "$lab/scripts/"
for folder in "$lab" .; do
  (cd "$folder" && node --input-type=module -e '
    import {runMatrix} from "./drill/workshop.mjs";
    const single = (await runMatrix()).rows.filter(r => r.scenario.fault && !r.scenario.release);
    console.log(single.length,
      single.filter(r => r.first.success || r.first.hasReceipt || r.first.state === "confirmed").length,
      single.filter(r => Object.values(r.first.stores).some(s => s !== "free")).length);
  ')
done
```

## Boundaries

These fixtures test finite failures. They do not model a never-resolving promise, permanent loss, durable recovery after a browser closes, a malicious provider or irreversible real-world operations. No production service, model or public website is called by the drill. The browser loads this site's static files. All participants and reservations are fictional.
