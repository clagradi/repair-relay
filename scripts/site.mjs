import {cp, mkdir, readdir, stat} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve,relative} from 'node:path';

const root=fileURLToPath(new URL('../',import.meta.url));
const entries = [
  '.nojekyll','.well-known','LICENSE','NOTICE','agent-manifest.json','agent-mcp.json',
  'app.js','action-policy.js','runtime-proof.js','assets','assistant-state.js','assistant-guide.js','assistant.css','bridge','deployment.json','drill',
  'index.html','lib','links.json','providers','repair_relay.hocon','repair_relay.network.json',
  'runtime','site-actions.js','site.js','styles.css'
];
const out=resolve(root,'dist');
await mkdir(out,{recursive:true});
const safe=path=>!/(?:^|\/)(?:\.env.*|\.DS_Store|node_modules|\.git|\.upstream|.*\.(?:pem|log|key|p12))$/.test(relative(root,path));
for (const name of entries) {
  await cp(resolve(root,name),resolve(out,name),{recursive:true,filter:safe});
}
let count=0;
for (const path of await readdir(out,{recursive:true})) {
  if (!entries.includes(path.split(/[\\/]/)[0]) || !safe(resolve(root,path))) {
    throw new Error('Review unexpected path in dist directory: '+path);
  }
  if ((await stat(resolve(out,path))).isFile()) count++;
}
console.log(count+' static files prepared in dist/.');
