import {defaultCase, ids, runMatrix, startCase} from './workshop.mjs';

const $ = selector => document.querySelector(selector);
const choices = [...document.querySelectorAll('.where')];
const names = {parts:'Control dial',tools:'Driver set',volunteers:'Volunteer'};
const stages = {reserve:'Hold',validate:'Recheck',commit:'Book',release:'Release'};
const labels = {free:'Free',booked:'Booked',held:'Held'};
const glyphs = {
  parts:'<path d="M9 10h14l4 4v5l-4 4H9l-4-4v-5z"/><circle cx="16" cy="16.5" r="4.25"/><path d="M16 13v4h4M7 6l4 4M21 23l4 4"/>',
  tools:'<path d="M5 22 22 5l4 4L9 26zM5 22l-2 2 4 4 2-2M22 5l4-3 3 3-3 4M10 15l-6-4-1-6 4 4 2-2-4-4 6 1 4 6M16 21l8 8 4-4-8-8"/>',
  volunteers:'<circle cx="16" cy="9" r="6"/><path d="M5 29v-5c0-5 5-7 11-7s11 2 11 7v5M5 28h22M10 28v-5M22 28v-5"/>',
};
const node = (tag, text, cls='') => {
  const el=document.createElement(tag);
  el.textContent=text;
  if (cls) el.className=cls;
  return el;
};

let run, retry, variant='undelivered', work=0;
const selected = () => $('#connector').value;

function timeline() {
  const rows = [...run.events, ...(retry?.events || [])].filter(r=>r.provider===selected());
  $('#timeline').replaceChildren(...rows.map((event,i)=>{
    const step = document.createElement('li');
    const replay = event.finished > run.events.length;
    const label = replay ? 'Retry' : stages[event.operation];
    const reply = event.fault==='undelivered' ? 'Never arrived' :
      event.fault==='lost' ? 'Reply lost' : 'Acknowledged';
    step.className=event.fault ? 'fault' : '';
    step.append(node('span',String(i+1).padStart(2,'0'),'step'),node('strong',label),
      node('span',reply,'answer'),node('span',labels[event.before]+' → '+labels[event.after],'effect'));
    return step;
  }));
}

function draw() {
  const previous = run.first;
  const records = (retry || previous).stores;
  const occupied = records.tools==='booked';
  const restored = retry?.state==='cancelled';
  if (run.failures.length || (retry && !restored)) throw new Error('Unverified demo result.');
  const heading = restored ? 'Released' : 'Release unconfirmed';
  $('#known').textContent=heading;
  $('#decision').textContent=restored ?
    'All three providers replied. The agent can plan again.' :
    'The tool library went silent. The agent blocks a new kit until it can verify this one.';
  const reality = restored ?
    (previous.stores.tools==='booked' ? 'The retry freed the driver set. The other two providers already had nothing to release.' :
      'Everything was already free. Each provider confirmed that a second release was harmless.') :
    (occupied ? 'The library never got the release request. Its driver set is still booked.' :
      'The library released the driver set. Only its reply was lost.');
  $('#actual').textContent=reality;
  const items = ids.map(id=>{
    const row=node('div','', 'ledger '+records[id]);
    const icon=node('span','','pictogram');
    icon.innerHTML='<svg viewBox="0 0 32 32" width="32" height="32" aria-hidden="true">'+glyphs[id]+'</svg>';
    row.append(icon,node('span',names[id]),node('strong',labels[records[id]]));
    return row;
  });
  $('#states').replaceChildren(...items);
  $('#try').replaceChildren(document.createTextNode(restored ? 'Reset this case' : 'Retry the release'),
    node('span', restored?' ↻':' →'));
  $('#why').textContent=restored ? 'The retry used the existing request ID. It created no new booking.' :
    'Switch where the connection drops. The agent gets the same error either way.';
  $('#status').textContent=heading+'. '+reality;
  $('.comparison').classList.toggle('resolved',Boolean(restored));
  choices.forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.at===variant)));
  timeline();
}

function problem() {
  $('#known').textContent='Test interrupted';
  $('#decision').textContent='Reload the page to try again.';
  $('#status').textContent='The drill could not verify this outcome.';
  $('#actual').textContent='';
  $('#states').replaceChildren();
  $('#timeline').replaceChildren();
  $('#try').disabled=true;
}

async function start(fault) {
  const job=++work;
  const spec=structuredClone(defaultCase);
  spec.release.fault=fault;
  try {
    const next=await startCase(spec);
    if (job!==work) return;
    variant=fault;
    run=next; retry=null;
    draw();
    $('#try').disabled=false;
  } catch { if (job===work) problem(); }
}

choices.forEach(button=>button.addEventListener('click',()=>start(button.dataset.at)));
$('#connector').addEventListener('change',()=>{ if (run) timeline(); });
$('#try').addEventListener('click',async()=>{
  if (!run) return;
  if (retry) return start(variant);
  const job=++work;
  try {
    const next=await run.retryRelease();
    if (job!==work) return;
    retry=next;
    draw();
  } catch { if (job===work) problem(); }
});

let report;
$('#matrix-run').addEventListener('click',async event=>{
  const button=event.currentTarget;
  button.disabled=true;
  $('#export').hidden=true;
  $('#summary').textContent='Comparing the coordinator with each provider…';
  try {
    report=await runMatrix();
    const s=report.summary;
    $('#summary').textContent=s.passed+' of '+s.total+' cases passed. '+s.confirmed+
      ' confirmed, '+s.released+' released immediately. Of '+s.pending+
      ' unresolved cases, '+s.pendingOccupied+' still occupied a resource. '+s.recovered+' cleared on retry.';
    $('#export').hidden=false;
  } catch {
    report=null;
    $('#summary').textContent='The check stopped early. No complete result is available.';
  } finally { button.disabled=false; }
});
$('#export').addEventListener('click',()=>{
  if (!report) return;
  const data = new Blob([JSON.stringify(report,null,2)+'\n'], {type:'application/json'});
  const link=document.createElement('a');
  link.href=URL.createObjectURL(data);
  link.download='repair-relay-fictional-booking-drill.json';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),1000);
});

await start(variant);
