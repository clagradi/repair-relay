import {Engine} from './runtime/engine.js';
import {networks} from './publishers.js';

export const publisher=new URL('./',networks[0]);
const sources=[
  ['repair_relay','get_repair_state'],
  ['parts_supply','get_catalog','parts'],
  ['tools_supply','get_catalog','tools'],
  ['volunteers_supply','get_catalog','volunteers']
];

function demand(ok,message) {
  if (!ok) throw new Error(message);
}

// Check the handoff against the independent bridge reads instead of using the
// coordinator's duplicate catalogue as a fallback when a provider disappears.
const sorted=value=>Array.isArray(value)?value.map(sorted):value&&typeof value==='object'
  ?Object.fromEntries(Object.keys(value).sort().map(key=>[key,sorted(value[key])])):value;
export function crossCheck(records) {
  const [sample,...providers]=records.map(record=>record.receipt.result);
  demand(sample?.demo===true && sample.visibility==='public-baseline-only'
    && sample.exampleTicket && sample.catalogues?.length===3 && providers.length===3,
    'The public example ticket was unavailable.');
  for(const [i,p] of providers.entries()) {
    const baseline=sample.catalogues.find(cat=>cat.id===sources[i+1][2]);
    demand(baseline && baseline.id===p?.id && p.name===baseline.name
      && JSON.stringify(sorted(p.offers))===JSON.stringify(sorted(baseline.offers)),
      'The ticket and a provider disagree. Refresh before planning.');
  }
  return {ticket:sample.exampleTicket,providers};
}

export async function collect(signal,onRead) {
  demand(publisher.origin!==location.origin, 'Use a separate site to read the workbench.');
  const engine=new Engine({originUrl:location.origin});
  await engine.loadTop();
  // The ticket and catalogues are independent reads. Keep the published
  // ordering for cross-checks even when bridge responses arrive out of order.
  // One bounded, explicit public action per source. Never execute a write or
  // a peer-selected action. A closed allowlist is also in the caller manifest.
  const records=await Promise.all(sources.map(async ([name,tool,id],i)=>{
    signal.throwIfAborted();
    const ref=networks[i], folder=new URL('./',ref).href.slice(0,-1);
    demand(new URL(ref).origin===publisher.origin && ref===folder+'/'+name, 'Unexpected source address.');
    const peer=await engine.resolveRemote(ref,[],null,engine.top.manifest,engine.top.base);
    demand(peer.base===folder && peer.network.name===name, 'Unexpected publisher or network.');
    const scope={base:peer.base,network:name};
    const catalog=engine.actions.catalog(scope);
    const action=catalog.find(a=>a.name===tool && a.effect==='read' && a.ref===ref+'#'+tool);
    demand(action,'The required public read is missing.');
    const plan=engine.actions.prepare({kind:'action',action:action.ref,arguments:{}});
    const approve=async calls=>!signal.aborted && calls.length===1 && calls[0].action===tool
      && calls[0].effect==='read' && calls[0].origin===publisher.origin && !Object.keys(calls[0].arguments).length;
    const run=crypto.randomUUID();
    const receipts=await engine.actions.execute(plan,approve,run);
    signal.throwIfAborted();
    const receipt=receipts?.[0];
    demand(receipts?.length===1 && receipt?.action===action.ref && receipt.requestId===run+':0'
      && receipt.status==='succeeded' && receipt.result && (!id || receipt.result.id===id),
      'A public read returned no usable receipt.');
    const record={network:name,source:ref,manifest:peer.fetchedUrls.manifest,action:tool,effect:'read',receipt};
    onRead(record,i);
    return record;
  }));
  return {records,...crossCheck(records)};
}
