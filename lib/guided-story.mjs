/** A guided view of the existing workbench. Every action still uses its normal controls. */
export function mountGuidedStory({ App, loadScenario }) {
  const $ = selector => document.querySelector(selector);
  const guide = $('#guided-story');
  let active = false;
  let starting = false;
  const set = (id, value) => { if ($(id).textContent !== value) $(id).textContent = value; };
  function update(state) {
    const elsewhere = App.scenario !== 'tool-race' && (state.leaseId || state.state === 'needs-review');
    const label = elsewhere ? 'Review your current kit first' :
      App.scenario === 'tool-race' && state.state !== 'draft' ? 'Resume the guided repair' : 'Try the chain reaction';
    const link = $('#story-link-label');
    if (link.firstChild.nodeValue !== label + ' ') link.firstChild.nodeValue = label + ' ';
    if (!active) return;
    if (App.scenario !== 'tool-race') { exit(false); return; }
    const attempt = state.events.slice(state.events.findLastIndex(e => e.type === 'hold'));
    const changed = attempt.findIndex(e => e.type === 'changed');
    const released = changed >= 0 && attempt.some((e, i) => i > changed && e.type === 'release');
    const partHeld = attempt.slice(0,changed).some(e => e.type === 'held' && e.title.startsWith('Moss Parts Bank'));
    const rollback = released && partHeld && attempt[changed].detail.includes('Common Tools Library');
    const later = state.planCurrent && state.plan?.slot.id === 'sat-1100';
    const complete = state.state === 'confirmed' && Boolean(state.receipt);
    const volunteer = state.plan?.items.find(i => i.kind === 'volunteers')?.name.split(' · ')[0] || 'the volunteer';
    let view = {
      stage:'start', kicker:'ORBIT 02 · REVISION B', title:'Could you fix this lamp at ten?',
      description:'You need a replacement dial, a T8 driver and someone to fit it. Find a time when all three are free.',
      action:'Find the first match', object:'Moss has two similar dials. Only DIAL-B fits this lamp.',
      source:'Three fictional providers · No requests yet'
    };
    if (state.state === 'ready') view = later ? {
      stage:'recovery', kicker:'AN HOUR LATER', title:'A second driver set is free at 11:00.',
      description:`${volunteer} can take over for the full 45 minutes. Ask all three providers to hold the new slot.`,
      action:'Hold the 11:00 kit', object:'DIAL-B is available again.',
      source:state.events.filter(e => e.type === 'match').at(-1)?.detail || ''
    } : {
      stage:'proposal', kicker:'SATURDAY · 10:00–10:45', title:'There’s a 45-minute window.',
      description:`Moss has the dial and ${volunteer} is free. The library lists a T8 driver set. Is it still there?`,
      action:'Try holding the 10:00 kit', object:'DIAL-B is a match. Nobody has set it aside yet.',
      source:state.events.filter(e => e.type === 'match').at(-1)?.detail || ''
    };
    if (state.state === 'blocked' && rollback) view = {
      stage:'release', kicker:'10:00 · TOOL WITHDRAWN', title:'Who gets the dial now?',
      description:'Moss had already set it aside when the library pulled the toolkit. Now another repairer can borrow the dial while you look for a later slot.',
      action:'Look for another time', object:'DIAL-B released to Moss Parts Bank.',
      source:attempt.filter(e => ['held','changed','release'].includes(e.type)).map(e => '#' + e.id + ' ' + ({held:'Part held',changed:'Tool withdrawn',release:'All holds cleared'})[e.type]).join('    →    ')
    };
    if (state.state === 'held') view = {
      stage:'held', kicker:'FIVE-MINUTE HOLD', title:'Can you make it at 11:00?',
      description:'Check the time and the three providers. You can close the review and keep the hold until it expires.',
      action:'Review the three reservations', object:'The dial is on hold at your table.',
      source:'Pending your approval · ' + state.plan.slot.label
    };
    if (complete) view = {
      stage:'receipt', kicker:'CONFIRMED BY YOU', title:`Meet ${volunteer} at 11:00.`,
      description:'The dial and the driver set will be waiting. Take the receipt with the three booking references.',
      action:'Download demo receipt', object:'Your kit includes DIAL-B and the replacement T8 set.',
      source:state.receipt.reference + ' · ' + state.receipt.slot.label + ' · ' + state.receipt.bookings.length + ' provider references'
    };
    if (['expired','cancelled','needs-review'].includes(state.state) || (state.state === 'blocked' && !rollback)) view = {
      stage:'paused', kicker:'THE CURRENT RECORD', title:state.state === 'needs-review' ? 'The outcome needs a check.' : 'The kit is no longer held.',
      description:$('#outcome').textContent || 'Use the workbench to check availability again. Earlier steps are a record, not a current reservation.',
      action:$('#main-action').textContent.trim(), object:'Read the workbench and repair record for the current resource state.',
      source:state.events.at(-1)?.detail || ''
    };
    // While an operation runs, keep its previous illustration; never imply an unacknowledged release.
    if (!state.busy) {
      guide.dataset.stage = view.stage;
      set('#story-kicker', view.kicker); set('#story-title', view.title);
      set('#story-description', view.description); set('#story-action', view.action);
      set('#story-object-caption', view.object); set('#story-source', view.source);
    }
    $('#story-action').disabled = state.busy || App.loading || $('#main-action').disabled;
    $('#story-start').disabled = state.busy || App.loading;
    const progress = complete ? 3 : later || state.state === 'held' ? 2 : rollback ? 1 : 0;
    guide.querySelectorAll('.story-rail li').forEach((item, index) => {
      item.classList.toggle('is-past', index < progress);
      if (index === progress) item.setAttribute('aria-current', 'step'); else item.removeAttribute('aria-current');
    });
  }
  function exit(focus = true) {
    active = false; guide.hidden = true;
    if (location.hash === '#chain-reaction') history.replaceState(null, '', location.pathname + location.search);
    if (focus) $('#story-start').focus();
  }
  async function start() {
    if (starting || App.loading || App.page.busy) return;
    starting = true; $('#story-start').disabled = true;
    try {
      if (App.scenario !== 'tool-race') {
        // A shared URL must never release the visitor's existing holds or clear a receipt.
        if (App.page.leaseId || App.page.state === 'needs-review') {
          if (location.hash === '#chain-reaction') history.replaceState(null, '', location.pathname + location.search);
          $('#workbench').scrollIntoView({block:'start'});
          ($('#main-action').disabled ? $('#secondary-action') : $('#main-action')).focus({preventScroll:true});
          return;
        }
        const result = await loadScenario('tool-race');
        if (!result.ok) { $('#workbench').scrollIntoView({block:'start'}); return; }
      }
      active = true; guide.hidden = false;
      history.replaceState(null, '', '#chain-reaction');
      update(App.page.snapshot());
      guide.scrollIntoView({block:'start'}); $('#story-title').focus({preventScroll:true});
    } finally { starting = false; $('#story-start').disabled = false; }
  }
  $('#story-start').addEventListener('click', start);
  $('#story-exit').addEventListener('click', () => exit());
  $('#story-action').addEventListener('click', () => $('#main-action').click());
  document.addEventListener('repair-relay:record', event => update(event.detail));
  window.addEventListener('hashchange', () => {
    if (location.hash === '#chain-reaction' && !active) start();
  });
  update(App.page.snapshot());
  if (location.hash === '#chain-reaction') start();
}
