import http from 'node:http';
import { readFile,stat,realpath } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const ROOT=fileURLToPath(new URL('../',import.meta.url));
const TYPES={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.md':'text/plain; charset=utf-8','.woff2':'font/woff2','.txt':'text/plain; charset=utf-8'};
export async function serve({port=4173,host='127.0.0.1',root=ROOT}={}) {
  const canonical=await realpath(root);
  const server=http.createServer(async(req,res)=>{
    const origin=`http://${host}:${server.address().port}`;
    const url=new URL(req.url,origin);
    let rel=decodeURIComponent(url.pathname).replace(/^\/repair-relay(?=\/|$)/,'').replace(/^\//,'');
    if(rel.split('/').some(s=>s.startsWith('.') && s!=='.well-known') || /^(node_modules|vendor|tests)(\/|$)/.test(rel)) {res.writeHead(404);res.end('Not found');return;}
    let file=path.resolve(canonical,rel||'index.html');
    try {
      if((await stat(file)).isDirectory())file=path.join(file,'index.html');
      file=await realpath(file);
      if(!file.startsWith(canonical+path.sep)){res.writeHead(403);res.end('Forbidden');return;}
      let data=await readFile(file); const ext=path.extname(file);
      // Local development remaps only our published peer URLs, without editing build files.
      if(['.json','.hocon'].includes(ext))data=Buffer.from(data.toString('utf8').replaceAll('https://clagradi.github.io/repair-relay/',`${origin}/repair-relay/`).replaceAll('"https://clagradi.github.io"',`"${origin}"`));
      const headers={'Content-Type':TYPES[ext]||'application/octet-stream','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
      if(['.json','.hocon'].includes(ext))headers['Access-Control-Allow-Origin']='*';
      if(file.endsWith('sandbox-worker.js'))headers['Content-Security-Policy']="default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'";
      if(req.method==='OPTIONS'){res.writeHead(204,headers);res.end();return;}
      res.writeHead(200,headers);res.end(req.method==='HEAD'?undefined:data);
    }catch{res.writeHead(404,{'Content-Type':'text/plain'});res.end('Not found');}
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,host,resolve);});
  return {server,url:`http://${host}:${server.address().port}/repair-relay/`,close:()=>new Promise(resolve=>server.close(resolve))};
}
if(process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const index=process.argv.indexOf('--port'); const port=index>=0?Number(process.argv[index+1]):4173;
  const running=await serve({port});console.log(`Repair Relay running at ${running.url}`);
  for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>running.close().then(()=>process.exit(0)));
}
