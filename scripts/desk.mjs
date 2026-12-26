import {cp, mkdir, writeFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
export const publicBase='https://clagradi.github.io/repair-relay/';

/** Build a second static site. It has no provider records or workbench code. */
export async function buildDesk({publisher=publicBase,folder='desk'}={}) {
  const base=new URL(publisher);
  if (base.href!==publicBase && !/^http:\/\/127\.0\.0\.1:[0-9]+\/repair-relay\/$/.test(base.href)) {
    throw new Error('Desk builds only support the published providers and loopback fixtures.');
  }
  if (!/^desk(?:-[a-z0-9]+)*$/.test(folder)) throw new Error('Invalid desk build name.');
  const out=resolve(root,'artifacts',folder);
  await mkdir(out,{recursive:true});
  const paths=['index.html','desk.css','desk.js','reads.js','capacity.mjs','desk.network.json','links.json'];
  for(const name of paths) await cp(resolve(root,'desk',name),resolve(out,name));
  for(const name of ['runtime','assets','NOTICE','LICENSE']) {
    await cp(resolve(root,name),resolve(out,name),{recursive:true});
  }
  const peers = ['repair_relay','providers/parts/parts_supply','providers/tools/tools_supply','providers/volunteers/volunteers_supply'];
  const {readFile}=await import('node:fs/promises');
  const network=JSON.parse(await readFile(resolve(root,'desk/desk.network.json'),'utf8'));
  const partsNetwork=new URL(peers[1],base).href;
  network.tools[0].tools=[partsNetwork];
  network.link_labels={[partsNetwork]:'Moss Parts Bank'};
  await writeFile(resolve(out,'desk.network.json'),JSON.stringify(network,null,2)+'\n');
  const manifest={
    brand:'The Saturday Desk',
    networks:[{name:'desk',front_man:'desk_agent',hocon:'./desk.network.json',description:'Optional public parts question. The four-read capacity check remains separate. No reservations.'}],
    // The upstream loader requires the caller's own model route even to
    // compile a peer. Manual reads never invoke it or supply credentials.
    llm_router:{base_url:'https://api.otari.ai/api/v1',mock:false},
    allowed_peers:[base.origin], peer_policy:{mode:'closed'}, deployment:{mode:'static'}
  };
  await writeFile(resolve(out,'agent-manifest.json'),JSON.stringify(manifest,null,2)+'\n');
  await writeFile(resolve(out,'publishers.js'),'export const networks = '+JSON.stringify(peers.map(name=>new URL(name,base).href),null,2)+';\n');
  return out;
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  if(process.argv.slice(2).includes('--local')) {
    const {serve}=await import('./serve.mjs');
    const publisher=await serve({host:'127.0.0.1',port:0});
    const root=await buildDesk({publisher:publisher.url,folder:'desk-local'});
    const caller=await serve({host:'localhost',port:0,root});
    console.log('Open the Saturday Desk at '+new URL(caller.url).origin+'/');
    console.log('Published demo providers at '+publisher.url);
    for(const sig of ['SIGINT','SIGTERM']) process.once(sig,async()=>{
      await Promise.all([caller.close(),publisher.close()]);
    });
  } else console.log('Read-only visitor site built at',await buildDesk());
}
