const SLOTS = ['sat-1000', 'sat-1100'];
const CATALOGS = ['parts', 'tools', 'volunteers'];
const MAX_OFFERS = 32;

function fail(message) {
  throw new TypeError(`Invalid capacity input: ${message}`);
}

function record(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(`${label} must be an object`);
}

function string(value, label) {
  if (typeof value !== 'string' || !value || value.trim() !== value) fail(`${label} must be a nonempty trimmed string`);
}

function slots(value, label, required = false) {
  if (!Array.isArray(value) || value.length > SLOTS.length || (required && !value.length)) fail(`${label} must contain at most two known slots`);
  if (new Set(value).size !== value.length || value.some(slot => !SLOTS.includes(slot))) fail(`${label} contains duplicate or unknown slots`);
}

function compatible(part, ticket) {
  return part.model === ticket.model && part.revision === ticket.revision && part.partCode === ticket.partCode;
}

// Tools and volunteers can be reused across distinct turns. Only parts consume stock.
function solve(ticket, catalogs, extraPartId) {
  const stock = new Map(catalogs.parts.map(part => [part.id, part.stock + Number(part.id === extraPartId)]));
  const eligible = [];
  for (const slot of SLOTS.filter(slot => ticket.slots.includes(slot))) {
    const parts = catalogs.parts.filter(part => compatible(part, ticket) && stock.get(part.id) > 0 && part.slots.includes(slot));
    const tools = catalogs.tools.filter(tool => tool.toolCode === ticket.toolCode && tool.stock > 0 && tool.slots.includes(slot));
    const volunteers = catalogs.volunteers.filter(person => person.skill === ticket.skill && person.stock > 0 && person.slots.includes(slot));
    const choices = [];
    for (const part of parts) for (const tool of tools) for (const volunteer of volunteers) {
      choices.push({ partId: part.id, toolId: tool.id, volunteerId: volunteer.id });
    }
    if (choices.length) eligible.push({ slot, choices });
  }

  // Within a turn, choices with the same part have identical effects on later turns.
  const candidates = eligible.map(({ slot, choices }) => {
    const seen = new Set();
    return { slot, choices: choices.filter(choice => {
      if (seen.has(choice.partId)) return false;
      seen.add(choice.partId);
      return true;
    }) };
  });
  let plan = [];
  function visit(index, selected) {
    if (selected.length > plan.length) plan = selected.slice();
    if (index === candidates.length || selected.length + candidates.length - index <= plan.length) return;
    const { slot, choices } = candidates[index];
    for (const choice of choices) {
      const available = stock.get(choice.partId);
      if (!available) continue;
      stock.set(choice.partId, available - 1);
      selected.push({ slot, ...choice });
      visit(index + 1, selected);
      selected.pop();
      stock.set(choice.partId, available);
    }
    visit(index + 1, selected);
  }
  visit(0, []);
  return { eligible, plan, capacity: plan.length, totalSlots: ticket.slots.length };
}

/** Analyze at most two repair turns without changing the ticket or provider records. */
export function analyzeCapacity(ticket, providers, { extraPartId = null } = {}) {
  record(ticket, 'ticket');
  for (const key of ['model', 'revision', 'partCode', 'toolCode', 'skill']) string(ticket[key], `ticket.${key}`);
  slots(ticket.slots, 'ticket.slots', true);
  if (!Array.isArray(providers) || providers.length !== CATALOGS.length) fail('exactly parts, tools and volunteers catalogs are required');
  const catalogs = {};
  const offerIds = new Set();
  for (const provider of providers) {
    record(provider, 'provider');
    if (!CATALOGS.includes(provider.id) || Object.hasOwn(catalogs, provider.id)) fail('catalog IDs must be unique parts, tools and volunteers');
    if (!Array.isArray(provider.offers) || provider.offers.length > MAX_OFFERS) fail(`${provider.id}.offers must be an array of at most ${MAX_OFFERS} records`);
    catalogs[provider.id] = provider.offers;
    for (const offer of provider.offers) {
      record(offer, `${provider.id} offer`);
      string(offer.id, 'offer.id');
      if (offerIds.has(offer.id)) fail(`duplicate offer ID ${offer.id}`);
      offerIds.add(offer.id);
      if (!Number.isSafeInteger(offer.stock) || offer.stock < 0 || offer.stock === Number.MAX_SAFE_INTEGER) fail(`${offer.id}.stock must be a nonnegative safe integer below MAX_SAFE_INTEGER`);
      slots(offer.slots, `${offer.id}.slots`);
      const keys = provider.id === 'parts' ? ['model', 'revision', 'partCode'] : provider.id === 'tools' ? ['toolCode'] : ['skill'];
      for (const key of keys) string(offer[key], `${offer.id}.${key}`);
      const foreignKeys = provider.id === 'parts' ? ['toolCode', 'skill'] : provider.id === 'tools' ? ['model', 'revision', 'partCode', 'skill'] : ['model', 'revision', 'partCode', 'toolCode'];
      if (foreignKeys.some(key => Object.hasOwn(offer, key))) fail(`${offer.id} contradicts its catalog type`);
    }
  }
  if (extraPartId !== null) {
    string(extraPartId, 'extraPartId');
    if (!catalogs.parts.some(part => part.id === extraPartId && compatible(part, ticket))) fail('extraPartId must identify an existing compatible part');
  }
  const result = solve(ticket, catalogs, extraPartId);
  // Each recommendation is a separate +1 counterfactual against the original stock.
  const addOne = catalogs.parts.filter(part => compatible(part, ticket)).flatMap(part => {
    const capacity = solve(ticket, catalogs, part.id).capacity;
    return capacity > result.capacity ? [{ partId: part.id, capacity }] : [];
  });
  return { ...result, addOne };
}
