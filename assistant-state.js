import {App, downloadRecord, reviewKit} from './app.js';

/** Display facts from the workbench record, independently of model-generated text. */
export function describeWorkbench(state, now = Date.now()) {
  const base = {tone: 'neutral', title: 'No kit proposed', detail: 'Find a complete kit before holding any resources.', action: 'Find a kit', tool: 'find_complete_kit'};
  const uncertain = {tone: 'warning', title: 'Outcome needs a check', detail: 'Confirmation is unverified. Inspect the record before another action.', action: 'Release current kit', tool: 'release_demo_kit'};
  if (state.state === 'needs-review') return uncertain;
  if (state.state === 'confirmed') {
    if (!state.receipt?.reference || !Array.isArray(state.receipt.bookings) || state.receipt.bookings.length !== 3 || state.receipt.bookings.some(b => !b.reference)) return uncertain;
    return {tone: 'positive', title: 'Confirmed demo session', detail: `Three fictional reservations · ${state.receipt.reference}`, action: 'Download record', tool: 'download'};
  }
  if (state.state === 'held') {
    if (!state.leaseId || !Number.isFinite(state.expiresAt)) return uncertain;
    if (state.expiresAt <= now) return {tone: 'warning', title: 'Hold expired', detail: 'Confirmation is disabled. Find a fresh kit to continue.', action: 'Find a fresh kit', tool: 'find_complete_kit'};
    const time = new Date(state.expiresAt).toLocaleTimeString('en-GB', {hour:'2-digit', minute:'2-digit'});
    return {tone: 'caution', title: 'Held · review still required', detail: `The hold ends at ${time}. No session is confirmed.`, action: 'Review & confirm', tool: 'confirm_demo_session'};
  }
  const states = {
    ready: {tone: 'neutral', title: 'Proposed · nothing held', detail: 'All three resources match. Hold the kit, then review it.', action: 'Hold kit', tool: 'hold_complete_kit'},
    checking: {title: 'Checking the kit', detail: 'Waiting for the three resource checks.', action: 'Checking…', tool: ''},
    holding: {tone: 'caution', title: 'Hold request in progress', detail: 'Waiting for all three providers. No session is confirmed.', action: 'Holding…', tool: ''},
    confirming: {tone: 'caution', title: 'Confirmation in progress', detail: 'Waiting for three reservation receipts.', action: 'Confirming…', tool: ''},
    blocked: {tone: 'warning', title: 'Incomplete kit · not confirmed', detail: state.blockers?.[0]?.title || 'Check the missing requirement in the record.', action: 'Check again', tool: 'find_complete_kit'},
    expired: {tone: 'warning', title: 'Hold expired', detail: 'The hold ended. Find a fresh kit before confirming.', action: 'Find a fresh kit', tool: 'find_complete_kit'},
    cancelled: {title: 'Released · no active reservations', detail: 'This request has no active hold or confirmation.', action: 'Find a kit', tool: 'find_complete_kit'},
  };
  if (state.state === 'ready' && state.plan?.items?.length !== 3) return uncertain;
  if (state.state === 'cancelled' && (state.leaseId || state.receipt)) return uncertain;
  if (state.state !== 'draft' && !states[state.state]) return uncertain;
  return {...base, ...(states[state.state] || {})};
}

export function mountWorkbenchRecord(engine) {
  const chat = document.querySelector('#agent-app .ns-chat');
  if (!chat) return;
  const strip = document.createElement('section');
  strip.className = 'agent-record';
  strip.setAttribute('aria-label', 'Workbench reservation record');
  strip.innerHTML = '<div class="agent-record-source"><span>Workbench record</span><span id="agent-record-version"></span></div><div role="status" aria-live="polite" aria-atomic="true"><strong id="agent-record-title"></strong><p id="agent-record-detail"></p></div>';
  const tray = document.createElement('details');
  tray.className = 'agent-tools';
  tray.innerHTML = '<summary>Try actions without AI</summary><div class="agent-tools-body"><p>These buttons run the same registered website tools. Fictional providers only. No model is used.</p><div class="agent-tool-buttons"><button type="button" id="agent-read-tool">Read ticket</button><button type="button" id="agent-next-tool"></button><button type="button" id="agent-release-tool">Release kit</button></div><p id="agent-tool-result" role="status"></p><details class="agent-receipt"><summary>Inspect the tool receipt</summary><pre id="agent-tool-receipt"></pre></details><button type="button" id="agent-full-record">View full repair record</button></div>';
  const anchor = chat.querySelector('#ns-msgs');
  chat.insertBefore(strip, anchor);
  chat.insertBefore(tray, anchor);
  const title = strip.querySelector('#agent-record-title');
  const detail = strip.querySelector('#agent-record-detail');
  const version = strip.querySelector('#agent-record-version');
  const next = tray.querySelector('#agent-next-tool');
  const read = tray.querySelector('#agent-read-tool');
  const release = tray.querySelector('#agent-release-tool');
  const result = tray.querySelector('#agent-tool-result');
  const receiptView = tray.querySelector('#agent-tool-receipt');
  let running = false;
  let firstRead = false;
  const update = () => {
    const state = App.page.snapshot();
    const view = describeWorkbench(state);
    strip.dataset.state = state.state;
    strip.dataset.tone = view.tone;
    if (title.textContent !== view.title) title.textContent = view.title;
    if (detail.textContent !== view.detail) detail.textContent = view.detail;
    version.textContent = `Fictional session · v${state.version}`;
    next.textContent = view.action;
    next.dataset.tool = view.tool;
    const busy = running || state.busy || App.loading;
    read.disabled = busy;
    next.disabled = busy || !view.tool;
    release.hidden = !['held','confirmed','needs-review'].includes(state.state) || view.tool === 'release_demo_kit';
    release.disabled = busy;
  };
  const run = async name => {
    if (running || App.page.busy || App.loading) return;
    const state = App.page.snapshot();
    if (name === 'download') { downloadRecord(); return; }
    running = true; update();
    result.textContent = 'Running the registered action…';
    try {
      if (state.state === 'expired' && name === 'find_complete_kit') await App.page.expire();
      const current = App.page.snapshot();
      const action = engine.actions.catalog({base: engine.top.base, network: engine.top.network.name}).find(a => a.name === name);
      if (!action) throw new Error('This website action is not connected.');
      const args = name === 'hold_complete_kit' ? {expectedVersion: current.version}
        : name === 'confirm_demo_session' ? {leaseId: current.leaseId, expectedVersion: current.version} : {};
      const plan = engine.actions.prepare({kind: 'action', action: action.ref, arguments: args});
      const receipts = await engine.actions.execute(plan,
        async () => name === 'confirm_demo_session' ? reviewKit(args) : true, crypto.randomUUID());
      const receipt = receipts?.[0];
      receiptView.textContent = JSON.stringify(receipt || {status: 'cancelled'}, null, 2);
      const outcome = receipt?.status === 'succeeded' && receipt.result?.ok === false
        ? 'incomplete — inspect the record' : receipt?.status || 'cancelled';
      result.textContent = `${name} · ${outcome}. Workbench record v${App.page.version}.`;
    } catch (error) {
      receiptView.textContent = String(error.message);
      result.textContent = 'The action did not return a usable receipt. Check the workbench record.';
    } finally { running = false; update(); }
  };
  read.addEventListener('click', () => run('get_repair_state'));
  next.addEventListener('click', () => run(next.dataset.tool));
  release.addEventListener('click', () => run('release_demo_kit'));
  tray.addEventListener('toggle', () => {
    if (tray.open && !firstRead) { firstRead = true; run('get_repair_state'); }
  });
  tray.querySelector('#agent-full-record').addEventListener('click', () => {
    const heading = document.querySelector('#record-title');
    heading.tabIndex = -1;
    heading.scrollIntoView({block: 'center'});
    heading.focus({preventScroll: true});
  });
  document.addEventListener('repair-relay:record', update);
  update();
}
