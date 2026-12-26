/** Add application consent for reversible writes without changing the upstream runtime. */
export function installWriteReview(actions, approve) {
  const execute = actions.execute.bind(actions);
  actions.execute = (plan, confirm, invocationId) => execute(plan, async items => {
    const writes = items.filter(item => item.effect === 'write');
    if (writes.length && !await approve(writes)) return false;
    return confirm(items);
  }, invocationId);
}

export function reviewWebsiteWrites(items) {
  const dialog = document.querySelector('#write-dialog');
  if (!dialog || dialog.open || document.querySelector('#review-dialog[open]')) return Promise.resolve(false);
  const body = document.querySelector('#write-details');
  body.replaceChildren();
  for (const item of items) {
    const row = document.createElement('section');
    const name = document.createElement('strong'); name.textContent = item.action;
    const destination = document.createElement('p'); destination.textContent = `Destination: ${item.origin}`;
    const args = document.createElement('pre'); args.textContent = JSON.stringify(item.arguments, null, 2);
    row.append(name, destination, args); body.append(row);
  }
  return new Promise(resolve => {
    const previous = document.activeElement;
    dialog.addEventListener('close', () => {
      resolve(dialog.returnValue === 'approve');
      if (previous?.isConnected) previous.focus({preventScroll:true});
    }, {once:true});
    dialog.returnValue = 'decline'; dialog.showModal(); document.querySelector('#write-title').focus();
  });
}

/** Dispatch the actual registered action. This helper never selects or simulates a model. */
export async function executeWebsiteTool(engine, name, args = {}) {
  const action = engine.actions.catalog({base:engine.top.base,network:engine.top.network.name}).find(a => a.name === name);
  if (!action) throw new Error('This website action is not connected.');
  const plan = engine.actions.prepare({kind:'action',action:action.ref,arguments:args});
  return engine.actions.execute(plan, async items => {
    if (items.some(i => i.effect === 'irreversible')) return engine.onActionConfirm(items);
    return true;
  }, crypto.randomUUID());
}
