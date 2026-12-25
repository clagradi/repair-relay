/** A reference provider for the fictional demo. A real connector needs equivalent operations. */
export class DemoProvider {
  constructor(data, { now = Date.now, failReserve = false, failCommit = false, failRelease = false } = {}) {
    this.data = structuredClone(data);
    this.now = now;
    this.failReserve = failReserve;
    this.failCommit = failCommit;
    this.failRelease = failRelease;
    this.offers = new Map(this.data.offers.map(o => [o.id, { ...o, version: 1 }]));
    this.leases = new Map();
    this.reservations = new Map();
  }
  sweep() {
    for (const [leaseId, lease] of this.leases) {
      if (lease.expiresAt <= this.now()) {
        this.offers.get(lease.offerId).version++;
        this.leases.delete(leaseId);
      }
    }
  }
  available(offerId) {
    let occupied = 0;
    for (const lease of [...this.leases.values(), ...this.reservations.values()]) {
      if (lease.offerId === offerId) occupied++;
    }
    return this.offers.get(offerId).stock - occupied;
  }
  async list() {
    this.sweep();
    return { id: this.data.id, name: this.data.name, role: this.data.role,
      demo: true, source: this.data.source || `providers/${this.data.id}/catalog.json`,
      offers: [...this.offers.values()].map(o => ({ ...structuredClone(o), available: this.available(o.id) })) };
  }
  async reserve({ offerId, slotId, leaseId, expiresAt, expectedVersion }) {
    this.sweep();
    if (this.failReserve) {
      this.failReserve = false;
      const offer = this.offers.get(offerId);
      if (offer) { offer.stock = 0; offer.version++; }
      return { ok: false, code: 'offer-changed', reason: `${this.data.name} withdrew the selected offer.` };
    }
    const existing = this.leases.get(leaseId) || this.reservations.get(leaseId);
    if (existing) return existing.offerId === offerId && existing.slotId === slotId
      ? { ok: true, ...structuredClone(existing), duplicate: true }
      : { ok: false, reason: 'The request reference belongs to a different resource.' };
    const offer = this.offers.get(offerId);
    if (!offer || offer.version !== expectedVersion || this.available(offerId) < 1 || !offer.slots.includes(slotId)) {
      return { ok: false, code: 'offer-changed', reason: `${this.data.name} cannot hold that offer. Refresh availability.` };
    }
    if (!Number.isFinite(expiresAt) || expiresAt <= this.now() || expiresAt > this.now() + 300_000) {
      return { ok: false, reason: 'A hold must last between one millisecond and five minutes.' };
    }
    const lease = { offerId, slotId, leaseId, expiresAt, providerId: this.data.id };
    this.leases.set(leaseId, lease);
    offer.version++;
    return { ok: true, ...structuredClone(lease) };
  }
  async validate(leaseId) {
    this.sweep();
    const lease = this.leases.get(leaseId) || this.reservations.get(leaseId);
    return lease ? { ok: true, ...structuredClone(lease) }
      : { ok: false, reason: `${this.data.name} no longer has this hold.` };
  }
  async commit(leaseId) {
    this.sweep();
    if (this.reservations.has(leaseId)) return { ok: true, ...structuredClone(this.reservations.get(leaseId)), duplicate: true };
    if (this.failCommit) return { ok: false, reason: `${this.data.name} could not confirm its reservation.` };
    const lease = this.leases.get(leaseId);
    if (!lease) return { ok: false, reason: `${this.data.name} no longer has this hold.` };
    this.leases.delete(leaseId);
    const booking = { ...lease, reference: `DEMO-${this.data.id.toUpperCase()}-${leaseId.slice(-8)}` };
    this.reservations.set(leaseId, booking);
    return { ok: true, ...structuredClone(booking) };
  }
  async release(leaseId) {
    if (this.failRelease) return { ok: false, reason: `${this.data.name} could not confirm release.` };
    const item = this.leases.get(leaseId) || this.reservations.get(leaseId);
    this.leases.delete(leaseId);
    this.reservations.delete(leaseId);
    if (item) this.offers.get(item.offerId).version++;
    return { ok: true, providerId: this.data.id, released: Boolean(item) };
  }
}
