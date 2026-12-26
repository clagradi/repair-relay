import {collect,publisher} from './reads.js';
import {analyzeCapacity} from './capacity.mjs';

const $=id=>document.getElementById(id);
const line=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text});
const labels=['Example ticket','Parts bank','Tool library','Repair café'];
const shifts={'sat-1000':'10:00–10:45','sat-1100':'11:00–11:45'};
const files=[...$('receipts').children];
$('caller').textContent=location.host;
$('publisher').textContent=publisher.host;
$('source').href=publisher.href;

function renderDesk({ticket,providers}) {
  const match=analyzeCapacity(ticket,providers);
  const items=new Map(providers.flatMap(p=>p.offers.map(o=>[o.id,o])));
  const boost=match.addOne[0];
  const dial=items.get(boost?.partId);
  let experiment=false, later=false;
  function show() {
    const report=experiment?analyzeCapacity(ticket,providers,{extraPartId:boost.partId}):match;
    const {capacity,eligible}=report;
    // Both choices refer to the same slot-sized plan. Moving the only
    // invitation never reuses it and never changes the publisher's record.
    const moveable=capacity===1 && eligible.length===2;
    const plan=moveable && later ? [{slot:eligible[1].slot,...eligible[1].choices[0]}]:report.plan;
    document.querySelector('.print').dataset.filled=plan.map(p=>p.slot).join(' ');
    $('answer').hidden=false;
    $('mode').textContent=(experiment?'What if · one extra dial':'From the four receipts')+' / '+ticket.model+' · Rev '+ticket.revision;
    $('verdict').textContent=capacity===2?'Both visits fit.':capacity===1?'Only one visit fits.':'No complete kit.';
    $('reason').textContent=experiment
      ? 'With one more '+dial.partCode+' we could invite both neighbours. The published stock has not changed.'
      : moveable && dial
        ? 'Both times work on their own. They rely on the same '+dial.partCode+' dial. The bank has only one.'
        : eligible.length+' of '+report.totalSlots+' slots have a compatible part, tool and volunteer. The table can serve '+capacity+' in total.';
    $('extra').hidden=!boost;
    if(boost){
      $('extra').textContent=experiment?'Back to published stock':'Try one more '+dial.partCode+' →';
      $('extra').setAttribute('aria-pressed',String(experiment));
    }
    $('switch').hidden=!moveable;
    $('switch').textContent=later?'Move the kit to 10:00':'Move the kit to 11:00';
    $('schedule').replaceChildren();
    for(const slot of Object.keys(shifts).filter(slot=>ticket.slots.includes(slot))) {
      const row=document.createElement('li');
      const chosen=plan.find(p=>p.slot===slot);
      const option=chosen||eligible.find(p=>p.slot===slot)?.choices[0];
      row.dataset.fit=chosen?'yes':'no';
      const time=line('h3',shifts[slot]);
      const availability=line('strong',chosen?'Kit fits':option?'Dial needed':'No match');
      const heading=document.createElement('div');
      heading.append(time,availability);row.append(heading);
      if(option) {
        const part=items.get(option.partId), tool=items.get(option.toolId), person=items.get(option.volunteerId);
        const partTag=line('p',chosen?part.partCode+' · '+part.detail:part.partCode+' goes to the other visit');
        partTag.className='part';
        row.append(partTag,line('p',tool.name+' · '+person.name.split(' · ')[0]));
      } else {
        row.append(line('p','There is no matching set for this time.'));
      }
      $('schedule').append(row);
    }
    $('answer').dataset.mode=experiment?'what-if':'baseline';
    $('answer').dataset.capacity=String(capacity);
    $('status').textContent=experiment?'Local trial. No stock has been added.':moveable
      ?'One possible schedule. The kit goes to '+shifts[plan[0].slot]+'.':'Check complete. Nothing reserved.';
  }
  $('switch').onclick=()=>{later=!later;show();};
  $('extra').onclick=()=>{experiment=!experiment;show();};
  show();
}

async function start(){
  const startTime=performance.now();
  const control=new AbortController();
  const evidence={caller:location.origin,publisher:publisher.href,readAt:new Date().toISOString(),
    mode:'Four public tool reads. Synthetic stock. No model or booking.',reads:[]};
  const expose=()=>{$('details').textContent=JSON.stringify(evidence,null,2);};
  if ($('run').disabled) return;
  $('again').hidden=true;$('run').hidden=false;$('run').disabled=true;
  delete document.querySelector('.print').dataset.filled;
  $('answer').hidden=true;$('record').open=false;$('count').textContent='0 of 4 reads';
  files.forEach((f,i)=>{f.textContent=labels[i];delete f.dataset.ready;});
  $('status').textContent='Reading the ticket and three suppliers…';
  expose();
  const observe=(record,i)=>{
    const result=record.receipt.result;
    files[i].replaceChildren(line('strong','✓ '+labels[i]),line('span',i?result.name:result.exampleTicket?.model||'Demo ticket'));
    files[i].dataset.ready='yes';evidence.reads.push(record);expose();
    const count=evidence.reads.length;
    $('count').textContent=count+' of 4 reads';
    $('status').textContent=count===4?'Comparing the catalogues…':count+' of 4 public reads complete…';
  };
  let timer;
  try {
    const stop=new Promise((_,reject)=>{timer=setTimeout(()=>{
      control.abort();reject(new Error('The public reads took too long.'));
    },25000);});
    const result=await Promise.race([collect(control.signal,observe),stop]);
    evidence.reads=result.records;
    renderDesk(result);
    evidence.verified=true;
    $('verdict').focus({preventScroll:true});
    const bounds=$('verdict').getBoundingClientRect();
    if(bounds.bottom>innerHeight-65 || bounds.top<0) $('answer').scrollIntoView({block:'start'});
  } catch(error) {
    control.abort();$('answer').hidden=true;
    evidence.verified=false;evidence.error=String(error.message).slice(0,200);
    $('status').textContent='Unable to verify all four sources. No schedule proposed. Inspect the receipts or try again.';
  } finally {
    clearTimeout(timer);
    evidence.elapsedMs=Math.round(performance.now()-startTime);expose();
    $('again').hidden=false;$('run').hidden=true;$('run').disabled=false;
    if(!evidence.verified)$('again').focus({preventScroll:true});
  }
}
$('run').addEventListener('click',start);
$('again').addEventListener('click',start);

// Boot the normal SDK only after an explicit gesture. Its own settings, send
// handler and consent card own all inference and partner calls. Neither model
// text nor this independent conversation can change the capacity report.
let agent;
$('open-agent').addEventListener('click',async()=>{
  const button=$('open-agent');
  if(agent){
    if(document.querySelector('#desk-agent-app .ns-inputbar')?.dataset.turnActive==='true'){
      $('delegate-status').textContent='Finish or stop the current conversation before closing the assistant.';
      $('ns-input').focus({preventScroll:true});
      return;
    }
    const open=$('desk-agent-panel').hidden;
    $('desk-agent-panel').hidden=!open;
    button.setAttribute('aria-expanded',String(open));
    button.textContent=open?'Close the optional assistant':'Open the optional assistant';
    return;
  }
  button.disabled=true;
  $('delegate-status').textContent='Opening the optional assistant. No model request has been sent.';
  $('desk-agent-panel').hidden=false;
  button.setAttribute('aria-expanded','true');
  try{
    const {boot}=await import('./runtime/index.js');
    agent=await boot('#desk-agent-app');
    // The host gives the SDK's scrolling conversation keyboard access without
    // changing the shared runtime or using model output to build page markup.
    $('ns-msgs').tabIndex=0;
    $('ns-msgs').setAttribute('role','region');
    $('ns-msgs').setAttribute('aria-label','Parts bank conversation');
    window.SaturdayDesk={agent};
    $('ask-parts').disabled=false;
    $('delegate-status').textContent='Optional answer only. The capacity report still requires four public receipts.';
    button.textContent='Close the optional assistant';
    $('ns-input').focus({preventScroll:true});
  }catch{
    $('desk-agent-panel').hidden=true;
    button.setAttribute('aria-expanded','false');
    $('delegate-status').textContent='The optional assistant could not open. The four-read check is still available.';
  }finally{button.disabled=false;}
});
$('ask-parts').addEventListener('click',()=>{
  if(!agent || $('ns-send').disabled)return;
  const input=$('ns-input');
  input.value='Please ask Moss Parts Bank which public replacement dial matches Orbit 02 revision B, how many it has, and whether that is enough to repair two lamps. Just inspect the public catalogue; do not reserve or change anything.';
  input.dispatchEvent(new Event('input',{bubbles:true}));
  $('ns-send').click();
});
