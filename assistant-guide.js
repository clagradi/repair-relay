import {App} from './app.js';

// Frozen public evaluation prompts; buttons use the same native chat path as typing.
export const GUIDE_PROMPTS = [
  'Which device, revision and replacement part does the current repair ticket specify? Please just inspect the ticket for now.',
  'Please prepare a complete compatible kit proposal for that repair on the workbench, including the part, tool and volunteer in one shared time window. Leave it as a proposal only: do not hold, confirm or contact partners.',
];
const ticketKey = state => JSON.stringify(state.ticket);
export function receiptMatchesCurrent(receipt, state) {
  const read = receipt?.result;
  return Boolean(state?.ticket && read?.ticket && receipt.status === 'succeeded'
    && receipt.action?.endsWith('#get_repair_state') && read.demo === true
    && read.version === state.version && read.state === state.state
    && ticketKey(read) === ticketKey(state));
}

export function mountConversationGuide(engine, trace) {
  const chat = document.querySelector('#agent-app .ns-chat');
  const guide = document.createElement('section');
  guide.className = 'agent-guide';
  guide.setAttribute('aria-labelledby', 'agent-guide-title');
  guide.innerHTML = `<div class="agent-guide-heading"><strong id="agent-guide-title">Start with two requests</strong><span id="agent-guide-connection"></span></div>
    <p id="agent-guide-status" role="status" aria-live="polite"></p>
    <div class="agent-guide-actions"><button id="agent-guide-read" type="button">1. Read ticket</button><button id="agent-guide-propose" type="button">2. Prepare proposal</button></div>
    <p class="agent-guide-help">Each click sends a chat request to your model; provider charges may apply.</p>
    <div class="agent-guide-links"><button id="agent-guide-settings" type="button">Model settings</button><a href="https://github.com/clagradi/repair-relay/blob/main/docs/two-turn.md#visible-browser-chat" target="_blank" rel="noopener noreferrer">See both real replies on GitHub ↗</a><button id="agent-guide-practice" type="button">Practice without a key</button></div>`;
  chat.insertBefore(guide, chat.querySelector('.agent-tools'));
  const readButton = guide.querySelector('#agent-guide-read');
  const proposeButton = guide.querySelector('#agent-guide-propose');
  const status = guide.querySelector('#agent-guide-status');
  // Keyboard users must be able to scroll the conversation independently.
  chat.querySelector('#ns-msgs').tabIndex = 0;
  const input = chat.querySelector('#ns-input');
  const inputBar = chat.querySelector('.ns-inputbar');
  let readToken, proposalToken, pending, activeRun, error = '', startTimer;
  const completedRuns = new Set();
  const current = token => token && token.page === App.page && token.history === engine.history
    && token.version === App.page.version && token.ticket === ticketKey(App.page.snapshot())
    && completedRuns.has(token.run);
  const token = run => ({page: App.page, history: engine.history, version: App.page.version,
    ticket: ticketKey(App.page.snapshot()), run});
  function update() {
    const state = App.page.snapshot();
    const configured = !engine.mockLLM && Boolean(engine.publisherFundedLLM || (engine.byokKey && engine.byokKey !== 'demo'));
    const busy = Boolean(activeRun || pending || inputBar.dataset.turnActive === 'true' || App.page.busy || App.loading);
    const read = Boolean(current(readToken));
    const proposed = Boolean(current(proposalToken) && state.state === 'ready' && !state.leaseId && !state.receipt);
    const canPropose = ['draft', 'ready', 'blocked', 'cancelled'].includes(state.state) && !state.leaseId && !state.receipt;
    guide.dataset.step = proposed ? 'proposed' : read ? 'read' : 'unread';
    guide.querySelector('#agent-guide-connection').textContent = configured ? 'Model configured' : 'No model connected';
    readButton.disabled = !configured || busy;
    proposeButton.disabled = !configured || busy || !read || !canPropose || proposed;
    status.textContent = !configured ? 'See the recorded two-response proof, or practice real actions below without AI.'
      : busy ? 'Waiting for the chat and its action receipt…'
      : error || (proposed ? 'Proposal verified · nothing held. Review it in the workbench.'
        : !canPropose ? 'An active or uncertain reservation needs review in the workbench.'
        : read ? 'Current ticket read verified. You can now request a proposal.'
        : 'First inspect the current ticket. The second request unlocks after a verified read.');
  }
  // Observe canonical receipts returned by the existing registry, never model prose.
  const execute = engine.actions.execute.bind(engine.actions);
  engine.actions.execute = async (...args) => {
    const page = App.page, history = engine.history, run = activeRun;
    const readWasCurrent = Boolean(current(readToken));
    const receipts = await execute(...args);
    if (page !== App.page || history !== engine.history || !run) return receipts;
    const state = App.page.snapshot();
    for (const receipt of receipts || []) {
      if (receiptMatchesCurrent(receipt, state)) {
        readToken = token(run); proposalToken = null; error = '';
      } else if (receipt.action?.endsWith('#get_repair_state')) {
        readToken = null; error = 'The ticket read was not verified. Read the current ticket again.';
      }
      if (receipt.action?.endsWith('#find_complete_kit') && receipt.status === 'succeeded') {
        if (readWasCurrent && receipt.result?.ok === true && receipt.result.state?.version === state.version && state.state === 'ready') {
          proposalToken = token(run); error = '';
        } else if (receipt.result?.ok === false) {
          error = 'No complete proposal was returned. Inspect the workbench, then read the ticket again to retry.';
        }
      }
    }
    update();
    return receipts;
  };
  trace.addEventListener('event', event => {
    const ev = event.detail;
    if (ev.kind !== 'run') return;
    if (ev.phase === 'start') {
      activeRun = ev.id;
      if (pending) {pending.run = ev.id; clearTimeout(startTimer);}
    } else if (ev.phase === 'end') {
      if (ev.status === 'ok') completedRuns.add(ev.id);
      else {
        if (readToken?.run === ev.id) readToken = null;
        if (proposalToken?.run === ev.id) proposalToken = null;
      }
      if (pending?.run === ev.id) {
        if (ev.status !== 'ok') error = 'The request did not finish. Check model settings, then retry.';
        else if (!(pending.step === 0 ? current(readToken) : current(proposalToken)) && !error) error = 'No verified action receipt for this step. Read the current ticket again to retry.';
        pending = null;
      }
      activeRun = null;
    }
    update();
  });
  function ask(step) {
    update();
    if ([readButton, proposeButton][step].disabled) return;
    if (input.value.trim()) {
      status.textContent = 'Your draft is still here. Send or clear it before starting this request.';
      input.focus(); return;
    }
    error = ''; pending = {step, run: null};
    input.value = GUIDE_PROMPTS[step];
    input.dispatchEvent(new Event('input', {bubbles: true}));
    chat.querySelector('#ns-send').click();
    update();
    startTimer = setTimeout(() => {
      if (pending && !pending.run) {
        pending = null; error = 'The request has not started. Check model settings and the message field, then retry.'; update();
      }
    }, 8000);
  }
  readButton.addEventListener('click', () => ask(0));
  proposeButton.addEventListener('click', () => ask(1));
  guide.querySelector('#agent-guide-settings').addEventListener('click', () => {
    chat.querySelector('.ns-settings').open = true;
    chat.querySelector('#ns-key').focus();
  });
  guide.querySelector('#agent-guide-practice').addEventListener('click', () => {
    chat.querySelector('.agent-tools').open = true;
    chat.querySelector('#agent-read-tool').focus();
  });
  chat.querySelector('#ns-newchat').addEventListener('click', () => {
    readToken = proposalToken = null; error = ''; completedRuns.clear(); update();
  });
  new MutationObserver(update).observe(inputBar, {attributes: true, attributeFilter: ['data-turn-active']});
  document.addEventListener('repair-relay:record', update);
  update();
}
