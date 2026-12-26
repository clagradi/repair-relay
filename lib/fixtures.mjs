/** Fictional, openly published provider records. No real service or stock is represented. */
export const DEMO_DATE = '2027-01-09';
export const SLOTS = Object.freeze([
  { id: 'sat-1000', date: DEMO_DATE, start: '10:00', end: '10:45', label: 'Saturday 9 January · 10:00–10:45' },
  { id: 'sat-1100', date: DEMO_DATE, start: '11:00', end: '11:45', label: 'Saturday 9 January · 11:00–11:45' },
]);
export const REVISION_LABEL = Object.freeze({ id:'orbit-02-base-label', model:'Orbit 02', revision:'B' });
export const DEFAULT_TICKET = Object.freeze({
  model: 'Orbit 02', revision: 'B', partCode: 'DIAL-B', toolCode: 'torx-t8',
  skill: 'small-device-assembly', slots: ['sat-1000', 'sat-1100'],
  note: 'The outer control dial is cracked. Revision B is printed under the base.',
});
export const PROVIDERS = Object.freeze([
  { id: 'parts', name: 'Moss Parts Bank', role: 'Replacement part', letter: 'P',
    description: 'Recovered parts with an exact model and revision match.',
    offers: [
      { id: 'dial-a', name: 'Orbit 02 control dial', model: 'Orbit 02', revision: 'A', partCode: 'DIAL-A', detail: '8 mm round shaft', stock: 1, slots: ['sat-1000', 'sat-1100'] },
      { id: 'dial-b', name: 'Orbit 02 control dial', model: 'Orbit 02', revision: 'B', partCode: 'DIAL-B', detail: '6 mm D-shaped shaft', stock: 1, slots: ['sat-1000', 'sat-1100'] },
    ] },
  { id: 'tools', name: 'Common Tools Library', role: 'Borrowed tool', letter: 'T',
    description: 'A reserved toolkit for the full repair session.',
    offers: [
      { id: 't8-early', name: 'Torx T8 driver set', toolCode: 'torx-t8', detail: 'Available for the full 45 minutes', stock: 1, slots: ['sat-1000'] },
      { id: 't8-late', name: 'Torx T8 driver set', toolCode: 'torx-t8', detail: 'Available for the full 45 minutes', stock: 1, slots: ['sat-1100'] },
    ] },
  { id: 'volunteers', name: 'Neighbourhood Repair Café', role: 'Repair partner', letter: 'R',
    description: 'A volunteer with the right assembly experience and time.',
    offers: [
      { id: 'jules', name: 'Jules · assembly volunteer', skill: 'small-device-assembly', detail: 'Small-device assembly, 45-minute session', stock: 1, slots: ['sat-1000'] },
      { id: 'erin', name: 'Erin · assembly volunteer', skill: 'small-device-assembly', detail: 'Small-device assembly, 45-minute session', stock: 1, slots: ['sat-1100'] },
    ] },
]);
export const SCENARIOS = Object.freeze([
  { id: 'ready', title: 'Everything lines up', description: 'Find an exact part, a tool and a volunteer in one shared time window.', short: 'A complete kit' },
  { id: 'wrong-revision', title: 'Same lamp. Wrong part.', description: 'The only dial in stock is revision A. The lamp needs revision B.', short: 'A hidden mismatch' },
  { id: 'tool-race', title: 'A tool disappears', description: 'The toolkit is taken after planning, while the other resources are being held.', short: 'A changing offer' },
  { id: 'no-volunteer', title: 'No shared time', description: 'The volunteer has no session that overlaps the available toolkit.', short: 'A schedule conflict' },
  { id: 'unknown-revision', title: 'A missing detail', description: 'The device revision is unknown. A similar-looking dial is not enough.', short: 'An honest question' },
]);

export function scenarioData(id = 'ready') {
  if (!SCENARIOS.some(s => s.id === id)) throw new TypeError('Unknown demonstration scenario.');
  const providers = structuredClone(PROVIDERS);
  const ticket = structuredClone(DEFAULT_TICKET);
  if (id === 'wrong-revision') providers[0].offers.find(x => x.id === 'dial-b').stock = 0;
  if (id === 'no-volunteer') providers[2].offers.forEach(x => { x.slots = []; });
  if (id === 'unknown-revision') { ticket.revision = ''; ticket.partCode = ''; }
  return { providers, ticket, scenario: id };
}
