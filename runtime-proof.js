import {App,downloadRecord} from './app.js';
import {describeWorkbench} from './assistant-state.js';
import {executeWebsiteTool} from './action-policy.js';

/** A transparent manual exercise of the upstream loader, bridge and action registry. */
export function mountRuntimeProof(engine, trace) {
  const $ = selector => document.querySelector(selector);
  const records = [];
  let busy = false;
  const showReceipts = () => {$('#proof-receipts').textContent=JSON.stringify({mode:'manual runtime tools; no inference',records},null,2);};
  function update() {
    const state=App.page.snapshot(), view=describeWorkbench(state);
    $('#proof-record').textContent=`Workbench v${state.version} · ${view.title}. ${view.detail}`;
    $('#proof-next').textContent=view.action; $('#proof-next').dataset.tool=view.tool;
    $('#proof-next').disabled=busy || state.busy || App.loading || !view.tool;
    $('#proof-read').disabled=busy || state.busy || App.loading;
    $('#proof-release').hidden=!['held','confirmed','needs-review'].includes(state.state) || view.tool==='release_demo_kit';
    $('#proof-release').disabled=busy || state.busy || App.loading;
  }
  async function run(name) {
    if (busy || App.page.busy || App.loading) return;
    if (name==='download') {downloadRecord();return;}
    busy=true;update();
    let verified=false;
    try {
      if (App.page.snapshot().state==='expired' && name==='find_complete_kit') await App.page.expire();
      const state=App.page.snapshot();
      const args=name==='hold_complete_kit'?{expectedVersion:state.version}
        :name==='confirm_demo_session'?{leaseId:state.leaseId,expectedVersion:state.version}:{};
      const receipts=await executeWebsiteTool(engine,name,args);
      records.push({source:engine.top.base,network:engine.top.network.name,requestedTool:`website_${name}`,arguments:args,receipts:receipts || [],cancelled:receipts===null});
      trace.note('manual_tool_receipts',{action:name,receipts});
      const receipt=receipts?.[0];
      verified=receipt?.status==='succeeded' && receipt.result?.ok!==false;
      $('#proof-status').textContent=!receipts?'Declined. No action started.':receipt?.status==='succeeded' && receipt.result?.ok!==false
        ?`${name} returned a real tool receipt. Check the workbench outcome below.`
        :`${name} is incomplete or unverified. Inspect the receipt and workbench before trying again.`;
      showReceipts();
    } catch (error) {
      records.push({requestedTool:`website_${name}`,error:String(error.message)});showReceipts();
      $('#proof-status').textContent='The tool did not return a usable result. No success is assumed.';
    } finally {busy=false;update();}
    return verified;
  }
  async function inspect() {
    if (busy) return;
    busy=true;update();$('#proof-providers').replaceChildren();
    $('#proof-status').textContent='Loading the three published networks and their read-only bridges…';
    let complete=false;
    try {
      const front=engine.top.network.getAgentSpec(engine.top.network.findFrontMan());
      const refs=front.tools.filter(ref=>typeof ref==='string' && /^https?:/.test(ref));
      if (refs.length!==3) throw new Error('Expected exactly three published provider networks.');
      for (const ref of refs) {
        if (new URL(ref).origin!==location.origin) throw new Error('This manual proof is limited to this demonstration origin.');
        const session=await engine.resolveRemote(ref,[],null,engine.top.manifest,engine.top.base);
        const scope={base:session.base,network:session.network.name};
        const action=engine.actions.catalog(scope).find(a=>a.name==='get_catalog' && a.effect==='read');
        if (!action) throw new Error('The provider has no connected public read tool.');
        const plan=engine.actions.prepare({kind:'action',action:action.ref,arguments:{}});
        const receipts=await engine.actions.execute(plan,async()=>true,crypto.randomUUID());
        const receipt=receipts?.[0];
        records.push({source:ref,publishedFiles:session.fetchedUrls,network:session.network.name,requestedTool:'website_get_catalog',receipts});
        if (receipt?.status!=='succeeded' || !Array.isArray(receipt.result?.offers)) throw new Error('A provider read is unverified.');
        const item=document.createElement('li');
        const label=document.createElement('strong');label.textContent=receipt.result.name;
        const detail=document.createElement('span');detail.textContent=`${session.network.name} · ${receipt.result.offers.length} baseline offers · read receipt received`;
        const link=document.createElement('a');link.href=session.fetchedUrls.manifest;link.textContent='Published manifest ↗';link.target='_blank';link.rel='noopener';
        item.append(label,detail,link);$('#proof-providers').append(item);showReceipts();
      }
      complete=true;
      $('#proof-status').textContent='Three exact named networks loaded by the official runtime. Three read tools executed through their real bridges. No model called.';
    } catch (error) {
      records.push({operation:'inspect-provider-networks',error:String(error.message)});showReceipts();
      $('#proof-status').textContent='A provider load or read is unverified. Inspect the recorded error; no composition success is assumed.';
    } finally {busy=false;update();}
    if (complete) {
      const read=await run('get_repair_state');
      $('#proof-status').textContent=read?'Three exact named networks loaded; three real bridge reads and a current-ticket tool receipt received. No model called.':'Three provider reads succeeded. The current-ticket read remains unverified; inspect the receipt.';
    }
  }
  $('#proof-read').addEventListener('click',()=>run('get_repair_state'));
  $('#proof-next').addEventListener('click',()=>run($('#proof-next').dataset.tool));
  $('#proof-release').addEventListener('click',()=>run('release_demo_kit'));
  document.addEventListener('repair-relay:record',update);update();
  return {inspect,records};
}
