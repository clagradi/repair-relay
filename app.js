import { createDemo, RepairCoordinator } from './lib/engine.mjs';
import { DemoProvider } from './lib/provider.mjs';
import { SCENARIOS, scenarioData } from './lib/fixtures.mjs';
import { mountGuidedStory } from './lib/guided-story.mjs';

export const App = { page: createDemo(), scenario: 'ready', loading: false };
const $ = selector => document.querySelector(selector);
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
const ICONS = {
  parts: '<svg viewBox="0 0 64 42" aria-hidden="true"><path d="M22 8h20l8 9v8l-8 9H22l-8-9v-8z"/><circle cx="32" cy="21" r="8"/><path d="M30 14v14h6"/><path d="m18 4 5 4M46 34l5 4"/></svg>',
  tools: '<svg viewBox="0 0 64 42" aria-hidden="true"><path d="m16 33 28-28 4 4-28 28z"/><path d="m14 29-5 5 5 5 5-5M43 6l5-4 5 5-4 5"/><path d="m37 22 11 11M44 29l-4 4 8 8 5-5zM35 21l-7-7 2-7 7-2-2 7 5 5"/></svg>',
  volunteers: '<svg viewBox="0 0 64 42" aria-hidden="true"><circle cx="32" cy="11" r="7"/><path d="M17 38v-7c0-7 7-10 15-10s15 3 15 10v7M26 23l6 8 6-8M24 37v-8M40 37v-8"/><path d="M25 38h14"/></svg>',
};
const LABELS = { parts: 'Replacement part', tools: 'Borrowed tool', volunteers: 'Repair partner' };
const NAMES = { parts: 'Moss Parts Bank', tools: 'Common Tools Library', volunteers: 'Neighbourhood Repair Café' };
const EMPTY = { parts: ['An exact revision match', 'Read the label before choosing'], tools: ['A Torx T8 driver set', 'Available for the whole session'], volunteers: ['An assembly volunteer', 'A shared 45-minute window'] };
const STATES = { draft:['Ready to start',''],checking:['Checking','caution'],ready:['A complete match','positive'],holding:['Holding the kit','caution'],held:['Kit held','positive'],confirming:['Confirming','caution'],confirmed:['Confirmed','positive'],blocked:['Needs attention','negative'],expired:['Hold expired','caution'],cancelled:['Released',''], 'needs-review':['Check the record','negative'] };

export async function loadScenario(id) {
  if (App.loading) return { ok:false, reason:'A scenario is already loading.' };
  if (App.page.busy) return { ok:false, reason:'Wait for the current operation to finish.' };
  App.loading = true;
  if (typeof document !== 'undefined') $('#main-action').disabled = true;
  try {
    const seed = scenarioData(id);
    const publicData = await Promise.all(seed.providers.map(async (p) => {
      const source = new URL(`providers/${p.id}/catalog.json`, import.meta.url);
      const response = await fetch(source, { credentials: 'omit', signal: AbortSignal.timeout(6000) });
      if (!response.ok) throw new Error('A provider catalogue could not be loaded.');
      const record = await response.json();
      if (record.id !== p.id || !Array.isArray(record.offers)) throw new Error('A provider catalogue has an invalid shape.');
      for (const offer of record.offers) {
        if (typeof offer.id !== 'string' || !Number.isInteger(offer.stock) || offer.stock < 0 || !Array.isArray(offer.slots)) throw new Error('A provider offer is invalid.');
      }
      if (id === 'wrong-revision' && p.id === 'parts') record.offers.find(o => o.id === 'dial-b').stock = 0;
      if (id === 'no-volunteer' && p.id === 'volunteers') record.offers.forEach(o => { o.slots = []; });
      return { ...record, source: source.href };
    }));
    const providers = Object.fromEntries(publicData.map(p => [p.id, new DemoProvider(p, { failReserve: id === 'tool-race' && p.id === 'tools' })]));
    App.scenario = id;
    App.page = new RepairCoordinator({ providers, ticket: seed.ticket });
    App.page.onChange = render;
    await App.page.readCatalogs();
    App.page.note('source', 'Three public catalogues loaded', 'The fixture records were fetched from the provider pages. All availability changes in this demo happen in this tab.');
    if (typeof document !== 'undefined') {$('#scenario').value = id;$('#observed-revision').value='';$('#revision-result').textContent='';}
    return { ok:true };
  } catch (error) {
    App.page.state = 'needs-review';
    App.page.note('unknown', 'A catalogue could not be read', 'Check the local server connection and reset the demonstration. No reservations were made.');
    return { ok:false, reason:error.message };
  } finally { App.loading = false; if (typeof document !== 'undefined') render(App.page.snapshot()); }
}

export function render(state) {
  if (typeof document === 'undefined' || !$('#kit-resources')) return;
  const [status, kind] = STATES[state.state] || STATES.draft;
  $('#status-pill').textContent = status; $('#status-pill').className = `status-pill ${kind}`;
  $('#ticket-revision').textContent = state.ticket.revision || 'Not yet known';
  $('#ticket-part').textContent = state.ticket.partCode || 'Need revision first';
  $('#ticket-note').textContent = state.ticket.revision ? state.ticket.note : 'Please read the revision label under the base. A look-alike part can have a different shaft.';
  $('.ticket').classList.toggle('has-unknown', !state.ticket.revision);
  const positive = ['ready','held','confirmed','holding','confirming'].includes(state.state);
  const titles = { draft:'Let’s find the whole kit.', checking:'Checking the whole kit…', ready:'Every piece has a place.', holding:'Holding the whole kit…', held:'The whole kit is waiting.', confirming:'One last check with everyone…', confirmed:'A little lamp gets another chance.', blocked:'There’s a missing piece.', expired:'The five-minute hold ended.', cancelled:'The kit has been released.', 'needs-review':'Let’s check what happened.' };
  $('#kit-title').textContent = titles[state.state] || titles.draft;
  $('#kit-resources').innerHTML = ['parts','tools','volunteers'].map(type => {
    const item = state.plan?.items.find(i => i.kind === type);
    const isBlocked = state.blockers.some(b => b.type === 'part' && type === 'parts' || b.type === 'time' || b.type === 'identity' && type === 'parts' || b.type === 'changed' && type === 'tools');
    const mode = isBlocked ? 'negative' : positive && item ? 'positive' : '';
    const resourceState = isBlocked ? '!' : positive && item ? '✓' : '–';
    const detail = item && positive ? (type === 'parts' ? `${item.partCode} · ${item.detail}` : item.detail) : EMPTY[type][1];
    return `<article class="resource ${mode}" data-resource="${type}"><div class="resource-icon">${ICONS[type]}<span class="resource-state" aria-label="${isBlocked?'Blocked':positive&&item?'Matched':'Not checked'}">${resourceState}</span></div><div class="resource-body"><p class="resource-kind">${LABELS[type]}</p><h4>${escape(item?.name || EMPTY[type][0])}</h4><p class="resource-provider">${escape(item?.provider || NAMES[type])}</p><p class="resource-detail">${escape(detail)}</p><a href="providers/${type}/" target="_blank" rel="noopener">View catalogue ↗</a></div></article>`;
  }).join('');
  $('#session').classList.toggle('positive', positive);
  $('#session-title').textContent = state.plan && positive ? state.plan.slot.label : 'A session that works for everyone';
  $('#session-description').textContent = ({ held:'All three resources are held while you review.', confirmed:`Demonstration reference ${state.receipt?.reference || ''}.`, blocked:'A partial kit would waste your trip.', expired:'Check current availability for a fresh kit.', cancelled:'No resources are held for this request.' })[state.state] || (state.plan && positive ? 'The exact part, toolkit and volunteer overlap.' : 'Check Saturday 9 January, between 10:00 and 11:45.');
  const remaining = Math.max(0, Math.ceil(((state.expiresAt || 0)-Date.now())/1000));
  $('#hold-timer').hidden = state.state !== 'held';
  $('#hold-timer').textContent = `${String(Math.floor(remaining/60)).padStart(2,'0')}:${String(remaining%60).padStart(2,'0')}`;
  const outcome = $('#outcome');
  outcome.className = `outcome ${kind}`;
  outcome.textContent = state.blockers.length ? state.blockers.map(b=>`${b.title}${/[?.!]$/.test(b.title)?'':'.'} ${b.detail}`).join(' ') : state.state === 'confirmed' ? 'The three demo reservations are confirmed. Your repair record includes each reference.' : state.state === 'expired' ? 'The hold expired. Nothing was confirmed.' : state.state === 'needs-review' ? 'An operation has an uncertain outcome. Read the record and release the current kit before trying again.' : '';
  const primary = $('#main-action');
  primary.disabled = state.busy || App.loading || state.state === 'needs-review';
  primary.innerHTML = ({ draft:'Find a complete kit <span aria-hidden="true">↗</span>', ready:'Hold the whole kit <span aria-hidden="true">↗</span>', held:'Review &amp; confirm <span aria-hidden="true">↗</span>', confirmed:'Download repair record <span aria-hidden="true">↓</span>', blocked: App.scenario === 'tool-race' ? 'Find another time <span aria-hidden="true">↗</span>' : 'Check again <span aria-hidden="true">↗</span>', expired:'Find a fresh kit <span aria-hidden="true">↗</span>', cancelled:'Find a complete kit <span aria-hidden="true">↗</span>', 'needs-review':'Outcome needs review' })[state.state] || 'Checking…';
  const secondary = $('#secondary-action'); secondary.hidden = !['held','confirmed','needs-review'].includes(state.state); secondary.disabled = state.busy;
  secondary.textContent = state.state === 'confirmed' ? 'Release reservations' : 'Release kit';
  $('#action-note').textContent = ({ ready:'All resources are still available. Holding them is a separate step.', held:'Review the three providers before confirming. The hold expires after five minutes.', confirmed:'These fictional reservations can be released. Downloaded records contain no model keys.', blocked:'No incomplete kit is confirmed. Try another situation to explore a different outcome.', expired:'Expired holds are released. A new kit needs a fresh availability check.', 'needs-review':'Do not assume success or create a duplicate. Try releasing the existing request.' })[state.state] || 'We check the part revision, availability and time overlap before holding anything.';
  const checks = state.planCurrent ? state.plan?.checks || [] : [];
  $('#evidence-count').textContent = checks.length ? `${checks.length} checks passed` : state.plan ? 'Previous plan · no longer current' : 'See the matching rules';
  $('#evidence-body').innerHTML = checks.length ? checks.map(c=>`<div class="evidence-row"><span>${escape(c.label)}</span><span>✓ ${escape(c.observed)}</span></div>`).join('') + `<p class="evidence-info">${state.plan.rejected.length ? 'The revision A dial was rejected even though its model name matches. ' : ''}Availability is checked again when held and confirmed. Provider sources are linked on each resource.</p>` : `<p class="evidence-info">${state.plan ? 'The previous plan is no longer current. Its matching checks are not evidence of present availability. Find a fresh kit. ' : ''}The solver requires an exact model, revision and part code, the specified tool, a matching volunteer skill and one shared time window. Unknown details remain unresolved.</p>`;
  const clarify = !state.ticket.revision && !['held','confirmed','needs-review'].includes(state.state);
  $('#revision-form').hidden = !clarify;
  $('#demo-label-text').textContent = `${App.page.revisionLabel.model} · REV ${App.page.revisionLabel.revision}`;
  $('#revision-form button').disabled = state.busy || App.loading;
  $('#revision-version').value = state.version;
  $('#event-list').innerHTML = [...state.events].reverse().map(e=>`<li data-event="${escape(e.type)}"><span class="event-marker ${escape(e.type)}" aria-hidden="true">${e.id}</span><div><h3>${escape(e.title)}</h3><p>${escape(e.detail)}</p></div><time datetime="${new Date(e.at).toISOString()}">${new Date(e.at).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit',second:'2-digit'})}</time></li>`).join('');
  document.dispatchEvent(new CustomEvent('repair-relay:record', {detail: state}));
}

export function downloadRecord() {
  const state = App.page.snapshot();
  const blob = new Blob([JSON.stringify({ application:'Repair Relay', version:'0.1.0', generatedAt:new Date().toISOString(), ...state },null,2)], {type:'application/json'});
  const url = URL.createObjectURL(blob); const a = document.createElement('a');
  a.href = url; a.download = `repair-relay-${state.receipt?.reference || 'demo-record'}.json`; a.click();
  setTimeout(()=>URL.revokeObjectURL(url),2000);
}

export function reviewKit(args) {
  const state = App.page.snapshot();
  if (state.state !== 'held' || state.leaseId !== args.leaseId || state.version !== args.expectedVersion) return Promise.resolve(false);
  const dialog = $('#review-dialog');
  $('#review-details').innerHTML = `<div class="review-line"><span>Session</span><strong>${escape(state.plan.slot.label)}</strong></div>` + state.plan.items.map(i=>`<div class="review-line"><span>${escape(LABELS[i.kind])}</span><strong>${escape(i.name)}<br><small>${escape(i.provider)}</small></strong></div>`).join('');
  return new Promise(resolve => {
    dialog.addEventListener('close',()=>resolve(dialog.returnValue==='confirm'),{once:true});
    dialog.returnValue='decline'; dialog.showModal(); $('#review-title').focus();
  });
}

async function primaryAction() {
  const state = App.page.snapshot();
  if (state.busy || App.loading) return;
  if (state.state === 'ready') await App.page.hold({expectedVersion:state.version});
  else if (state.state === 'held') {
    const args = {leaseId:state.leaseId,expectedVersion:state.version};
    if (await reviewKit(args)) await App.page.confirm(args);
  } else if (state.state === 'confirmed') downloadRecord();
  else if (state.state === 'expired') { await App.page.expire(); await App.page.findPlan(); }
  else await App.page.findPlan();
  render(App.page.snapshot());
}

let assistantPromise;
export function startAssistant() {
  if (!assistantPromise) assistantPromise=import('./site.js').then(({AssistantMount})=>AssistantMount.start()).then(engine=>{
    if (!engine) assistantPromise=null;
    return engine;
  }).catch(error=>{assistantPromise=null;throw error;});
  return assistantPromise;
}

if (typeof document !== 'undefined') {
  App.page.onChange = render;
  render(App.page.snapshot());
  $('#main-action').addEventListener('click',primaryAction);
  $('#secondary-action').addEventListener('click',()=>App.page.release());
  $('#download-record').addEventListener('click',downloadRecord);
  $('#scenario').addEventListener('change',async e=>{
    const selection=e.target.value;
    if (App.page.leaseId) await App.page.release();
    if (App.page.state === 'needs-review') { e.target.value=App.scenario; return; }
    await loadScenario(selection);
  });
  $('#reset-demo').addEventListener('click',async()=>{
    if (App.page.busy) return;
    if (App.page.leaseId && !(await App.page.release()).ok) return;
    await loadScenario('ready');
  });
  $('#about-demo').addEventListener('click',()=>$('#about-dialog').showModal());
  $('#agent-panel').addEventListener('toggle',async()=>{
    if ($('#agent-panel').open) await startAssistant();
  });
  $('#proof-start').addEventListener('click',async()=>{
    $('#proof-start').disabled=true; $('#proof-body').hidden=false;
    try {const engine=await startAssistant(); if (!engine) throw new Error('Runtime unavailable'); await window.RepairRelay.proof.inspect();}
    catch {$('#proof-status').textContent='The runtime proof could not load. The workbench is still available. You can try again.';}
    finally {$('#proof-start').disabled=false;}
  });
  $('#revision-form').addEventListener('submit',async e=>{
    e.preventDefault();
    const result=await App.page.recordRevision({revision:$('#observed-revision').value.trim(),sourceId:App.page.revisionLabel.id,expectedVersion:Number($('#revision-version').value)});
    $('#revision-result').textContent=result.ok ? 'Label recorded. Find a fresh complete kit.' : result.reason;
    if (result.ok) {$('#observed-revision').value=''; $('#main-action').focus();}
  });
  document.querySelectorAll('a[href="#agent"]').forEach(a=>a.addEventListener('click',()=>{$('#agent-panel').open=true;}));
  setInterval(async()=>{
    const state=App.page.snapshot();
    if (state.state==='expired' && !state.busy) await App.page.expire();
    if (state.state==='held') render(state);
  },1000);
  await loadScenario('ready');
  window.RepairRelay = { App, loadScenario, render, version:'0.1.0' };
  mountGuidedStory({ App, loadScenario });
}
