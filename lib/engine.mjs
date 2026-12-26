import { DEFAULT_TICKET, REVISION_LABEL, SLOTS, scenarioData } from './fixtures.mjs';
import { DemoProvider } from './provider.mjs';

const copy = value => structuredClone(value);
const problem = (code, reason, extra = {}) => ({ ok: false, code, reason, ...extra });
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const validReference = value => typeof value === 'string' && value.length > 0 && value.length <= 200
  && value === value.trim() && !/[\u0000-\u001f\u007f]/.test(value);
const ticketFingerprint = ticket => JSON.stringify([ticket.model,ticket.revision,ticket.partCode,ticket.toolCode,ticket.skill,ticket.slots]);
const freshId = () => globalThis.crypto?.randomUUID?.() || `demo-${Date.now()}-${Math.random().toString(36).slice(2)}`;

export class RepairCoordinator {
  constructor({ providers, ticket = DEFAULT_TICKET, revisionLabel = REVISION_LABEL, now = Date.now, id = freshId, onChange = () => {} } = {}) {
    this.providers = providers;
    this.ticket = copy(ticket);
    this.revisionLabel = copy(revisionLabel);
    this.now = now;
    this.id = id;
    this.onChange = onChange;
    this.state = 'draft';
    this.version = 0;
    this.plan = null;
    this.leaseId = null;
    this.expiresAt = null;
    this.receipt = null;
    this.blockers = [];
    this.catalogs = [];
    this.events = [];
    this.busy = false;
    this.note('ticket', 'Repair ticket opened', 'Every record in this demonstration is fictional.');
  }
  note(type, title, detail) {
    this.events.push({ id: this.events.length + 1, type, title, detail, at: this.now() });
    this.onChange(this.snapshot());
  }
  snapshot() {
    return copy({ demo: true, state: this.state === 'held' && this.expiresAt <= this.now() ? 'expired' : this.state,
      version: this.version, ticket: this.ticket, plan: this.plan,
      planCurrent: Boolean(this.plan && this.plan.valid !== false && this.plan.ticketFingerprint === ticketFingerprint(this.ticket)
        && ['ready','held','holding','confirming','confirmed'].includes(this.state)
        && !(this.state === 'held' && this.expiresAt <= this.now())), blockers: this.blockers,
      catalogs: this.catalogs, leaseId: this.leaseId, expiresAt: this.expiresAt,
      receipt: this.receipt, events: this.events, busy: this.busy });
  }
  async locked(operation) {
    if (this.busy) return problem('busy', 'Another operation is still running. Wait for its result.');
    this.busy = true;
    try { return await operation(); }
    catch (error) {
      this.state = 'needs-review';
      this.note('unknown', 'Outcome needs a check', 'A provider did not return a usable response. No success is assumed.');
      return problem('unknown', 'A provider did not return a usable response. Read the record before trying again.');
    } finally { this.busy = false; this.onChange(this.snapshot()); }
  }
  async readCatalogs() {
    this.catalogs = await Promise.all(['parts', 'tools', 'volunteers'].map(id => this.providers[id].list()));
    return this.catalogs;
  }
  async recordRevision({revision, sourceId, expectedVersion} = {}) {
    if (expectedVersion !== this.version) return problem('stale-ticket', 'The ticket changed. Read the label and current ticket again.');
    if (this.leaseId || this.receipt || ['held','confirmed','needs-review'].includes(this.state)) return problem('active-resources', 'Release the current kit before changing the ticket.');
    if (sourceId !== this.revisionLabel.id || this.ticket.model !== this.revisionLabel.model
      || revision !== this.revisionLabel.revision) return problem('source-mismatch', 'Copy the revision exactly from the demonstration label. Nothing changed.');
    return this.locked(async () => {
      const catalogs = await this.readCatalogs();
      const codes = [...new Set(catalogs.find(c => c.id === 'parts').offers
        .filter(o => o.model === this.ticket.model && o.revision === revision).map(o => o.partCode))];
      this.ticket.revision = revision;
      this.ticket.partCode = codes.length === 1 ? codes[0] : '';
      this.ticket.revisionSource = {id:sourceId, kind:'human-transcription', revision, recordedAt:this.now()};
      this.ticket.note = `Revision ${revision} was copied from the fictional label under the base. The part code comes from the provider catalogue.`;
      this.plan = null; this.blockers = []; this.state = 'draft'; this.version++;
      this.note('clarified', 'Device label recorded by the visitor', `Revision ${revision}; source ${sourceId}. A fresh complete-kit check is required.`);
      return {ok:true, state:this.snapshot()};
    });
  }
  async findPlan() {
    return this.locked(async () => {
      if (['held', 'confirmed', 'needs-review'].includes(this.state)) {
        return problem('active-resources', 'Release the current kit before planning another one.');
      }
      this.state = 'checking'; this.blockers = []; this.plan = null; this.version++;
      this.note('read', 'Checking three providers', 'Matching the exact part, a full-session toolkit and an assembly volunteer.');
      if (!this.ticket.revision) {
        this.state = 'blocked';
        this.blockers = [{ type: 'identity', title: 'Which revision is under the lamp?',
          detail: 'The model name alone cannot identify the matching dial. Check the revision label before choosing a part.' }];
        this.note('blocked', 'A detail is missing', 'No part was guessed and no resource was held.');
        return problem('identity-missing', this.blockers[0].detail, { state: this.snapshot() });
      }
      if (!this.ticket.partCode) {
        this.state = 'blocked';
        this.blockers = [{type:'part',title:'No verified part mapping',detail:`The public catalogue has no unique part code for ${this.ticket.model} revision ${this.ticket.revision}. No replacement was guessed.`}];
        this.note('blocked', 'A compatible part is unresolved', this.blockers[0].detail);
        return problem('no-compatible-part', this.blockers[0].detail, {state:this.snapshot()});
      }
      const catalogs = await this.readCatalogs();
      const partCatalog = catalogs.find(c => c.id === 'parts');
      const matches = {
        parts: partCatalog.offers.filter(o => o.model === this.ticket.model && o.revision === this.ticket.revision && o.partCode === this.ticket.partCode && o.available > 0),
        tools: catalogs.find(c => c.id === 'tools').offers.filter(o => o.toolCode === this.ticket.toolCode && o.available > 0),
        volunteers: catalogs.find(c => c.id === 'volunteers').offers.filter(o => o.skill === this.ticket.skill && o.available > 0),
      };
      const compatible = this.ticket.slots.map(slotId => {
        const selected = {};
        for (const kind of ['parts', 'tools', 'volunteers']) selected[kind] = matches[kind].find(o => o.slots.includes(slotId));
        return { slotId, selected };
      }).find(p => Object.values(p.selected).every(Boolean));
      const wrong = partCatalog.offers.filter(o => o.model === this.ticket.model && o.revision !== this.ticket.revision && o.available > 0);
      if (!compatible) {
        this.state = 'blocked';
        if (!matches.parts.length) this.blockers.push({ type: 'part', title: 'The available dial does not fit',
          detail: wrong.length ? `Revision ${wrong[0].revision} uses ${wrong[0].detail}. This ticket requires revision ${this.ticket.revision}, ${this.ticket.partCode}.`
            : `No ${this.ticket.partCode} is available for this device revision.` });
        else this.blockers.push({ type: 'time', title: 'No time works for the whole kit',
          detail: 'The part, toolkit and volunteer never overlap in the selected windows. No partial reservation was made.' });
        this.note('blocked', 'The kit is incomplete', this.blockers[0].detail);
        return problem('no-complete-kit', this.blockers[0].detail, { state: this.snapshot() });
      }
      const { slotId, selected } = compatible;
      this.plan = { slot: SLOTS.find(s => s.id === slotId), version: this.version, valid:true, ticketFingerprint:ticketFingerprint(this.ticket),
        items: ['parts', 'tools', 'volunteers'].map(kind => ({ ...selected[kind], kind,
          provider: catalogs.find(c => c.id === kind).name, source: catalogs.find(c => c.id === kind).source })),
        rejected: wrong.map(o => ({ id: o.id, reason: `Revision ${o.revision} is incompatible with revision ${this.ticket.revision}.` })),
        checks: [
          { label: 'Device revision', expected: this.ticket.revision, observed: selected.parts.revision, passed: true },
          { label: 'Exact part', expected: this.ticket.partCode, observed: selected.parts.partCode, passed: true },
          { label: 'Tool', expected: this.ticket.toolCode, observed: selected.tools.toolCode, passed: true },
          { label: 'Volunteer skill', expected: this.ticket.skill, observed: selected.volunteers.skill, passed: true },
          { label: 'Shared time window', expected: slotId, observed: slotId, passed: true },
        ] };
      this.state = 'ready';
      this.note('match', 'One complete kit found', `${this.plan.slot.label}. The similar revision A dial was excluded.`);
      return { ok: true, plan: copy(this.plan), state: this.snapshot() };
    });
  }
  acknowledges(response, item) {
    return record(response) && response.ok === true
      && response.providerId === item.kind && response.leaseId === this.leaseId
      && response.offerId === item.id && response.slotId === this.plan.slot.id
      && response.expiresAt === this.expiresAt;
  }
  async compensate(leaseId) {
    // A previous receipt is no longer evidence of an active, complete kit.
    this.receipt = null;
    if (this.plan) this.plan.valid = false;
    this.state = 'needs-review';
    const results = await Promise.all(Object.entries(this.providers).map(async ([providerId, provider]) => {
      try {
        const response = await provider.release(leaseId);
        const item = this.plan?.items.find(i => i.kind === providerId);
        // DemoProvider acknowledges absence with released:false, including retries.
        // It does not echo leaseId; connectors that do must echo this request.
        return record(response) && response.ok === true && response.providerId === providerId
          && typeof response.released === 'boolean'
          && (!('leaseId' in response) || response.leaseId === leaseId)
          && (!('offerId' in response) || response.offerId === item?.id)
          && (!('slotId' in response) || response.slotId === this.plan?.slot.id)
          && (!('expiresAt' in response) || response.expiresAt === this.expiresAt);
      } catch { return false; }
    }));
    const complete = results.every(result => result === true);
    this.note(complete ? 'release' : 'unknown', complete ? 'All kit resources released' : 'A release is unconfirmed',
      complete ? 'No part, tool or volunteer remains reserved for this request.' : 'The record stays open. It is unsafe to create a duplicate request.');
    return complete;
  }
  async hold({ expectedVersion } = {}) {
    return this.locked(async () => {
      if (this.state === 'held' && this.expiresAt > this.now()) return { ok: true, duplicate: true, state: this.snapshot() };
      if (this.state !== 'ready' || !this.plan || expectedVersion !== this.version) return problem('stale-plan', 'Read the current plan before holding it.');
      if (this.plan.valid === false || this.plan.version !== this.version || this.plan.ticketFingerprint !== ticketFingerprint(this.ticket)) {
        this.plan.valid = false; this.state = 'blocked'; this.version++;
        this.blockers = [{type:'changed',title:'The plan is out of date',detail:'The ticket or plan changed. Find a fresh complete kit before holding anything.'}];
        return problem('stale-plan', this.blockers[0].detail);
      }
      this.leaseId = this.id(); this.expiresAt = this.now() + 300_000;
      this.state = 'holding';
      this.note('hold', 'Asking each provider to hold', 'Every hold uses the offer version checked during planning.');
      for (const item of this.plan.items) {
        let response;
        try { response = await this.providers[item.kind].reserve({ offerId: item.id, slotId: this.plan.slot.id,
          leaseId: this.leaseId, expiresAt: this.expiresAt, expectedVersion: item.version }); }
        catch { response = problem('unknown', `${item.provider} did not confirm its hold.`); }
        if (!this.acknowledges(response, item)) {
          const reason = typeof response?.reason === 'string' ? response.reason : `${item.provider} did not acknowledge the requested hold.`;
          this.blockers = [{ type: 'changed', title: 'An offer changed during the hold', detail: reason }];
          this.note('changed', 'The toolkit could not be completed', reason);
          const released = await this.compensate(this.leaseId);
          this.state = released ? 'blocked' : 'needs-review'; this.version++;
          // A catalog read failure must not undo the known compensation outcome.
          try { await this.readCatalogs(); } catch { /* Availability can be refreshed by the next plan. */ }
          return problem(released ? 'offer-changed' : 'release-unconfirmed', reason, { state: this.snapshot() });
        }
        this.note('held', `${item.provider} is holding its resource`, `${item.name}. Hold expires in five minutes.`);
      }
      this.state = 'held'; this.version++;
      this.note('ready', 'Your whole kit is held', 'Nothing is confirmed until you review the three reservations.');
      return { ok: true, state: this.snapshot() };
    });
  }
  async confirm({ leaseId, expectedVersion } = {}) {
    return this.locked(async () => {
      if (this.state === 'confirmed' && this.receipt && this.receipt.leaseId === leaseId) return { ok: true, duplicate: true, receipt: copy(this.receipt) };
      if (this.state !== 'held' || leaseId !== this.leaseId || expectedVersion !== this.version) return problem('stale-hold', 'Read and review the current hold before confirming it.');
      if (this.expiresAt <= this.now()) {
        const released = await this.compensate(this.leaseId);
        this.state = released ? 'expired' : 'needs-review'; this.version++;
        return problem(released ? 'expired' : 'release-unconfirmed', released
          ? 'The five-minute hold expired. Find a fresh kit.'
          : 'The hold expired, but release is unconfirmed. Retry release before finding another kit.');
      }
      this.state = 'confirming';
      const checks = await Promise.all(this.plan.items.map(async item => {
        try { return this.acknowledges(await this.providers[item.kind].validate(leaseId), item); }
        catch { return false; }
      }));
      if (checks.some(confirmed => !confirmed)) {
        const released = await this.compensate(leaseId);
        this.state = released ? 'blocked' : 'needs-review'; this.version++;
        return problem(released ? 'hold-lost' : 'release-unconfirmed', released
          ? 'A provider could not validate the requested hold. The kit was not confirmed and all resources were released.'
          : 'A provider could not validate the requested hold. Release is unconfirmed; retry release before planning again.');
      }
      const bookings = [];
      for (const item of this.plan.items) {
        let result;
        try { result = await this.providers[item.kind].commit(leaseId); }
        catch { result = { ok: false }; }
        if (!this.acknowledges(result, item) || !validReference(result.reference)) {
          const released = await this.compensate(leaseId);
          this.state = released ? 'blocked' : 'needs-review'; this.version++;
          return problem(released ? 'confirm-failed' : 'release-unconfirmed', released
            ? 'A provider could not confirm the requested reservation. All kit resources were released.'
            : 'A provider could not confirm the requested reservation. Release is unconfirmed; retry release before planning again.');
        }
        bookings.push({ provider: item.provider, item: item.name, reference: result.reference });
      }
      this.receipt = { demo: true, reference: `RR-${leaseId.slice(-8).toUpperCase()}`, leaseId,
        confirmedAt: this.now(), slot: this.plan.slot, ticket: copy(this.ticket), bookings };
      this.state = 'confirmed'; this.version++;
      this.note('confirmed', 'Three matching reservations confirmed', 'This is a fictional repair session. No real provider was contacted or paid.');
      return { ok: true, receipt: copy(this.receipt), state: this.snapshot() };
    });
  }
  async release() {
    return this.locked(async () => {
      if (!this.leaseId) return { ok: true, state: this.snapshot() };
      const released = await this.compensate(this.leaseId);
      this.state = released ? 'cancelled' : 'needs-review'; this.version++;
      if (released) { this.leaseId = null; this.expiresAt = null; this.receipt = null; }
      return { ok: released, state: this.snapshot() };
    });
  }
  async expire() {
    if (this.state !== 'held' || this.expiresAt > this.now()) return { ok: true, state: this.snapshot() };
    return this.locked(async () => {
      const released = await this.compensate(this.leaseId);
      this.state = released ? 'expired' : 'needs-review'; this.version++;
      this.note('expired', 'The hold expired', 'No reservation was confirmed. Check availability again.');
      return { ok: released, state: this.snapshot() };
    });
  }
}

export function createDemo(scenario = 'ready', options = {}) {
  const data = scenarioData(scenario);
  const providers = Object.fromEntries(data.providers.map(p => [p.id, new DemoProvider(p, {
    now: options.now, failReserve: scenario === 'tool-race' && p.id === 'tools',
  })]));
  return new RepairCoordinator({ ...options, providers, ticket: data.ticket });
}
