import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const data = await mkdtemp(join(tmpdir(),'kaamsetu-integrated-test-'));
const id = 'ca25e9dc-2487-42c2-9733-6024620afaa1';
await mkdir(join(data,id));
await writeFile(join(data,id,'caption.txt'),'Disposable fixture');
const auth = createServer((request,response) => {
  assert.equal(request.url,'/rest/v1/rpc/current_user_access');
  assert.equal(request.headers.apikey,'sb_publishable_fixture');
  const token = request.headers.authorization;
  if (token === 'Bearer expired') { response.writeHead(401).end(); return; }
  if (token === 'Bearer interrupted') { response.writeHead(500).end(); return; }
  const role = {
    'Bearer candidate':{account_kind:'candidate',is_admin:false,status:'active'},
    'Bearer employer':{account_kind:'employer',is_admin:false,status:'active'},
    'Bearer suspended':{is_admin:true,status:'suspended'},
    'Bearer admin':{is_admin:true,status:'active'},
  }[token];
  response.setHeader('Content-Type','application/json');
  response.end(JSON.stringify(role ? [role] : []));
});
auth.listen(0,'127.0.0.1');
await once(auth,'listening');
const port = 18791;
const origin = 'http://127.0.0.1:' + port;
const server = spawn(process.execPath,[fileURLToPath(new URL('./server.mjs',import.meta.url))],{
  env:{...process.env,KAAMSETU_OPS_DATA:data,KAAMSETU_OPS_PORT:String(port),KAAMSETU_OPS_MODE:'integrated',
    KAAMSETU_OPS_SITE_ORIGIN:origin,KAAMSETU_OPS_SUPABASE_URL:'http://127.0.0.1:' + auth.address().port,
    KAAMSETU_OPS_SUPABASE_PUBLIC_KEY:'sb_publishable_fixture'},stdio:['ignore','pipe','inherit'],
});
const get = (path,token) => fetch(origin + path,{headers:token ? {Authorization:'Bearer ' + token} : {}});
const mutate = (token,requestOrigin=origin) => fetch(origin+'/api/action',{
  method:'POST',headers:{Origin:requestOrigin,Authorization:'Bearer '+token,'Content-Type':'application/json'},
  body:JSON.stringify({action:'pause',mode:'pause'}),
});
try {
  await Promise.race([
    once(server.stdout,'data'),
    once(server,'exit').then(([code])=>{throw new Error('Integrated server exited: '+code);}),
  ]);
  const shell = await get('/');
  assert.equal(shell.status,200);
  assert.match(shell.headers.get('content-security-policy'),/frame-ancestors 'self'/);
  const media = '/media/'+id+'/caption.txt';
  for (const path of ['/api/state',media]) {
    assert.equal((await get(path)).status,401);
    assert.equal((await get(path,'expired')).status,401);
    for (const token of ['candidate','employer','moderator','suspended']) {
      assert.equal((await get(path,token)).status,403);
    }
    assert.equal((await get(path,'interrupted')).status,503);
    assert.equal((await get(path,'admin')).status,200);
  }
  assert.equal((await mutate('candidate')).status,403);
  assert.equal((await mutate('admin','https://other.example')).status,403);
  assert.equal((await mutate('admin')).status,200);
  assert.equal((await (await get('/api/state','admin')).json()).paused,true);
  console.log('Verified integrated admin state, media and actions, with candidate, employer, suspended and expired sessions denied.');
} finally {
  server.kill();
  auth.close();
}
