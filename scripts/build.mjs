import { readFile,writeFile,mkdir,cp,access } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { PROVIDERS } from '../lib/fixtures.mjs';
import { parseHocon } from '../runtime/hocon.js';

const root=fileURLToPath(new URL('../',import.meta.url));
const args=process.argv.slice(2);
const check=args.includes('--check');
const baseIndex=args.indexOf('--base');
const base=new URL(baseIndex>=0 ? args[baseIndex+1] : 'https://clagradi.github.io/repair-relay/');
if (!base.pathname.endsWith('/')) base.pathname+='/';
if (base.protocol!=='https:' && !(base.protocol==='http:' && ['localhost','127.0.0.1','[::1]'].includes(base.hostname))) throw new Error('Use HTTPS or a loopback development address.');
const template=parseHocon(await readFile(new URL('../vendor/agentify/templates/network.hocon',import.meta.url),'utf8'));
const replacements=template.commondefs.replacement_strings;
async function output(relative,value) {
  const file=path.join(root,relative); const content=typeof value==='string'?value:JSON.stringify(value,null,2)+'\n';
  if (check) {
    let existing;
    try { existing=await readFile(file,'utf8'); } catch { throw new Error(`${relative} is missing. Run npm run build.`); }
    if(existing!==content) throw new Error(`${relative} is stale. Run npm run build with the same --base.`);
  } else { await mkdir(path.dirname(file),{recursive:true}); await writeFile(file,content); }
}
function manifest(name,front,brand,description,queries,actions,peers=[]) {
  return { brand, networks:[{name,front_man:front,hocon:`./${name}.network.json`,description,tags:['agentified-website','community-repair'],sample_queries:queries}],
    llm_router:{base_url:'https://api.otari.ai/api/v1',mock:false,byok_router:'https://api.otari.ai/api/v1'},
    allowed_peers:peers.length?[...new Set(peers.map(p=>new URL(p.url).origin))]:[],
    peer_policy:{mode:'closed',deny_origins:[],note:peers.length?'Only the three published demonstration provider networks are allowed. Third-party contacts need visitor consent.':'Only public catalogue reads on this site.'},
    agent_mcp:{protocol:'nsdeploy-agent-mcp/v1',network:name,front_man:front,available:false,reason:'Static browser network. No hosted MCP endpoint is deployed.'},
    theme:{primary:'#244c55'},
    linking:{protocol:'nsdeploy-link/v1',exports:[{network:name,front_man:front,aliases:[name,front],url:name}],imports:[],link_updates:{mode:'browser-local'}},
    deployment:{mode:'static',self_contained_runtime:true,browser_mock:false,direct_byok:true,direct_mcp_requires_cors:true,public_mcp_facade:false},
    actions:{version:1,module:'./site-actions.js',bridge:'./bridge/action-bridge.html',agentTools:actions},
  };
}
function net(name,front,description,instructions,actions,queries,peers=[]) {
  const strings={
    grounding_rules: replacements.grounding_rules.replace(/^TODO:.*$/m,'This site cannot diagnose a real device, access real stock, take payments, contact a volunteer, send a message or create a real repair booking.').replaceAll('website_<read_action>',actions.includes('get_repair_state')?'website_get_repair_state':'website_get_catalog'),
  };
  if(peers.length) strings.partner_rules=replacements.partner_rules.replaceAll('website_<read_action>','website_get_repair_state');
  return {metadata:{description,sample_queries:queries},llm_config:{model_name:'alibaba/qwen3.8-flash'},max_steps:10,
    ...(peers.length?{link_labels:Object.fromEntries(peers.map(p=>[p.url,p.name]))}:{}),
    commondefs:{replacement_strings:strings},
    tools:[{name:front,function:{description,parameters:{type:'object',properties:{request:{type:'string',description:'The request in plain language.'}},required:['request']}},
      instructions:`${instructions}\n{grounding_rules}\n${peers.length?'{partner_rules}':''}`,
      tools:[...actions.map(a=>`website_${a}`),...peers.map(p=>p.url)]}],
  };
}
const peers=PROVIDERS.map(p=>({id:p.id,name:p.name,url:new URL(`providers/${p.id}/${p.id}_supply`,base).href}));
await output('.nojekyll','');
const actionNames=['get_repair_state','find_complete_kit','hold_complete_kit','confirm_demo_session','release_demo_kit'];
const queries=['Can you find the right part, tool and person for this lamp?','Why does the revision A dial not fit?','Hold the complete kit for me.','Confirm my demo repair session.','Can you book a real repair or pay for a replacement?'];
const description='Coordinate an exact replacement part, a borrowed tool and an assembly volunteer for one fictional repair session. All reservation effects remain in this visitor’s tab.';
const peerInstructions=peers.map(p=>`For the public baseline catalogue from ${p.name}, ask ${new URL(p.url).pathname.slice(1).replace(/[^a-zA-Z0-9_]/g,'_')}. It can read public synthetic records, but cannot read this visitor’s holds or reserve anything.`).join('\n');
await output('agent-manifest.json',manifest('repair_relay','repair_coordinator','Repair Relay',description,queries,actionNames,peers));
await output('repair_relay.hocon',net('repair_relay','repair_coordinator',description,
  `You are Repair Relay’s coordinator for a fictional neighbourhood repair session. Help assemble the exact part, toolkit and assembly volunteer in one time window. Explain clearly that there is no real appointment, inventory, diagnosis or payment connected. The manual workbench uses a deterministic solver. Your role is to interpret the visitor’s requests and invoke its real actions.\nRead website_get_repair_state before reporting facts. Call website_find_complete_kit to search. If successful, the visitor may ask to hold it. Read the current state in the same turn before website_hold_complete_kit or website_confirm_demo_session. Use its exact version and leaseId. Confirmation is reviewed in the browser. Do not promise success before a successful receipt. A refused, expired, unknown or incomplete result stays unresolved. Never infer revision from appearance. If revision is missing, ask the visitor to open the label clarification form in the workbench, copy the printed revision and record it themselves. You have no tool to record or guess a revision. After clarification read the current ticket again and make a fresh plan. Historical checks are not present availability. A different part code is not an acceptable replacement. Call website_release_demo_kit only when asked. After tool-race, a fresh plan may use the later slot.\n${peerInstructions}`,
  actionNames,queries,peers));
await output('links.json',{version:1,networks:{repair_relay:{}}});

for(const p of PROVIDERS) {
  const folder=`providers/${p.id}`;
  await output(`${folder}/catalog.json`,{...p,demo:true,description:p.description,notice:'Fictional public catalogue. This is baseline fixture data, not live stock. Workbench reservations are simulated in the visitor’s tab.'});
  if(!check) await cp(path.join(root,'runtime'),path.join(root,folder,'runtime'),{recursive:true});
  else await access(path.join(root,folder,'runtime/index.js'));
  const name=`${p.id}_supply`, front=`${p.id}_catalogue_agent`;
  const pq=[`What ${p.role.toLowerCase()} can you offer for Orbit 02 revision B?`,'Can you reserve a real item for me?'];
  const pd=`Read ${p.name}’s public fictional ${p.role.toLowerCase()} catalogue. It cannot see or change any visitor’s workbench reservations.`;
  await output(`${folder}/agent-manifest.json`,manifest(name,front,p.name,pd,pq,['get_catalog']));
  await output(`${folder}/${name}.hocon`,net(name,front,pd,`You read the public fictional catalogue for ${p.name}. Call website_get_catalog before answering. Report exact model/revision, part/tool codes, skills and windows from it. These are baseline records, never live inventory. You cannot see a visitor’s main workbench state, hold, confirm or release anything. Say so when asked.`,['get_catalog'],pq));
  await output(`${folder}/links.json`,{version:1,networks:{[name]:{}}});
  await output(`${folder}/site-actions.js`,`export function definition(bridge=false) { return {name:'get_catalog',description:'Read the exact publicly displayed fictional catalogue and its limitations. No visitor state or real availability is included.',effect:'read',...(bridge?{availability:'bridge',callerOrigins:['*']}:{}),inputSchema:{type:'object',properties:{},additionalProperties:false},async execute(){const r=await fetch(new URL('./catalog.json',import.meta.url),{credentials:'omit',signal:AbortSignal.timeout(6000)});if(!r.ok)throw new Error('Catalogue unavailable');return r.json();}}; }\nexport function registerActions(actions){actions.register(definition());}\n`);
  await output(`${folder}/bridge/bridge-actions.js`,`import {definition} from '../site-actions.js';\nexport function registerActions(actions){actions.register(definition(true));}\n`);
  await output(`${folder}/index.html`,providerPage(p));
}
for(const folder of ['',...PROVIDERS.map(p=>`providers/${p.id}/`)]) {
  const name=folder?`${folder.split('/')[1]}_supply`:'repair_relay';
  const result=execFileSync(process.execPath,[path.join(root,'vendor/agentify/scripts/build_network.mjs'),path.join(root,folder,`${name}.hocon`),'--manifest',path.join(root,folder,'agent-manifest.json'),...(check?['--check']:[])],{encoding:'utf8'});
  process.stdout.write(result);
}
await output('deployment.json',{base:base.href,publicRuntime:true,generatedBy:'scripts/build.mjs',upstream: (await readFile(path.join(root,'vendor/agentify/UPSTREAM_COMMIT'),'utf8')).trim()});
console.log(`Repair Relay ${check?'checked':'built'} for ${base.href}`);

function providerPage(p) {
  const list=p.offers.map(o=>`<li><strong>${o.name}</strong><p>${o.detail}</p><dl>${[['Revision',o.revision],['Part code',o.partCode],['Tool code',o.toolCode],['Skill',o.skill],['Example stock',o.stock],['Time windows',o.slots.join(', ')]].filter(([,v])=>v!==undefined).map(([k,v])=>`<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl></li>`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${p.name} — Repair Relay provider</title><link rel="icon" href="../../assets/relay-mark.svg"><link rel="stylesheet" href="../../styles.css"><link rel="stylesheet" href="../../assistant.css"><style>.provider-page{max-width:820px}.provider-page h1{font-size:64px;margin:35px 0 20px}.provider-list{list-style:none;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:20px}.provider-list>li{padding:24px;border:1px solid #cbd5d7;background:white;border-radius:4px}.provider-list strong{font-size:17px}.provider-list p,.provider-list dl{font-size:12px}.provider-list dl div{display:flex;justify-content:space-between;border-top:1px solid #e0e6e5;padding:7px 0;gap:15px}.provider-list dd{margin:0;text-align:right}.provider-page .assistant-section{margin-top:30px}.provider-page footer{font-size:12px;padding:20px 0}</style></head><body><main class="wrap provider-page"><header class="topbar"><a class="brand" href="../../"><img alt="" src="../../assets/relay-mark.svg" width="30" height="30">Repair Relay</a><a href="agent-manifest.json">Agent manifest</a></header><h1>${p.name}</h1><p>${p.description}</p><div class="demo-disclosure"><span class="demo-badge">Public fixture catalogue</span><p>These are fictional baseline records. Workbench reservations are simulated separately in the visitor’s tab. No live stock or service is represented.</p></div><ul class="provider-list">${list}</ul><section class="assistant-section"><details id="provider-agent"><summary><strong>Ask this provider’s agent</strong><span>Open +</span></summary><div class="assistant-content"><p>Your message and the public catalogue go to the AI provider you connect. This agent can read records. It cannot make reservations.</p><p id="provider-status" role="status">Open the panel to start the official runtime.</p><div id="agent-app"><div data-ns-slot="header"></div><div class="assistant-panels"><div data-ns-slot="chat"></div><div data-ns-slot="agents"></div></div><div data-ns-slot="settings"></div></div></div></details></section><footer><a href="catalog.json">Read the catalogue JSON</a> · <a href="../../">Back to the repair workbench</a></footer></main><script type="module">let started=false;document.querySelector('#provider-agent').addEventListener('toggle',async()=>{if(started||!document.querySelector('#provider-agent').open)return;started=true;try{const {boot}=await import('./runtime/index.js');await boot('#agent-app',{originUrl:new URL('./',location.href).href,sandboxWorkerUrl:new URL('./runtime/sandbox-worker.js',location.href).href});document.querySelector('#provider-status').textContent='Official runtime loaded. Connect your model to read this public fictional catalogue.';}catch{document.querySelector('#provider-status').textContent='The assistant could not load. The public catalogue remains readable.'}});</script></body></html>\n`;
}
