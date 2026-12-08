import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { chromium } from '@playwright/test';

const dist = resolve('dist');
const types = {html:'text/html',js:'text/javascript',css:'text/css',json:'application/json',svg:'image/svg+xml',ttf:'font/ttf',png:'image/png'};
const server = createServer(async (req,res) => {
  const pathname = new URL(req.url,'http://127.0.0.1').pathname;
  if (pathname === '/ops-service/') {
    res.writeHead(200,{'Content-Type':'text/html'}).end(
      '<p id="result">Waiting</p><script src="./fixture.js"></script>',
    );
    return;
  }
  if (pathname === '/ops-service/fixture.js') {
    res.writeHead(200,{'Content-Type':'text/javascript'}).end(
      "window.addEventListener('message',e=>{if(e.origin===location.origin&&e.source===parent&&e.data.type==='kaamsetu-operations-session'&&e.data.token.split('.').length===3)document.getElementById('result').textContent='Admin session received'});parent.postMessage({type:'kaamsetu-operations-ready'},location.origin);",
    );
    return;
  }
  const location = pathname === '/admin' ? '/admin/index.html' : pathname;
  const path = resolve(dist,'.' + location + (location === '/' ? 'index.html' : !location.split('/').at(-1).includes('.') ? '.html' : ''));
  if (!path.startsWith(dist+sep)) { res.writeHead(404).end(); return; }
  try {
    const content = await readFile(path);
    res.writeHead(200,{'Content-Type':types[path.split('.').at(-1)] || 'application/octet-stream'}).end(content);
  } catch {
    res.writeHead(404).end();
  }
});
server.listen(0,'127.0.0.1');
await once(server,'listening');
const origin = 'http://127.0.0.1:' + server.address().port;
let browser;
try {
  browser = await chromium.launch(process.platform === 'win32' ? {channel:'chrome'} : {});
  for (const role of ['admin','candidate','employer','none']) {
    const page = await browser.newPage({viewport:{width:390,height:844}});
    const user = {id:'11bbd0da-a234-474f-8db1-fa1369a5241e',aud:'authenticated',role:'authenticated',
      email:'staging@example.invalid',app_metadata:{provider:'email'},user_metadata:{},created_at:'2026-01-01T00:00:00Z'};
    const exp = Math.floor(Date.now()/1000)+3600;
    const json = value => Buffer.from(JSON.stringify(value)).toString('base64url');
    const token = json({alg:'HS256',typ:'JWT'}) + '.' + json({sub:user.id,role:'authenticated',exp}) + '.fixture';
    await page.route('https://staging-example.supabase.co/**',async route => {
      const headers = {
        'Access-Control-Allow-Origin':origin,
        'Access-Control-Allow-Methods':'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers':'*',
      };
      if (route.request().method() === 'OPTIONS') {
        await route.fulfill({status:204,headers});
        return;
      }
      const path = new URL(route.request().url()).pathname;
      const data = path.endsWith('/schema_version') ? '202612010002'
        : path.endsWith('/current_user_access') ? {
          account_kind:role==='employer'?'employer':'candidate',display_name:'Staging User',is_admin:role==='admin',status:'active',
        } : path.endsWith('/admin_dashboard') ? {roles:['admin']} : [];
      await route.fulfill({json:data,headers});
    });
    if (role !== 'none') {
      await page.addInitScript(session=>localStorage.setItem('sb-staging-example-auth-token',JSON.stringify(session)),
        {access_token:token,refresh_token:'fixture',expires_in:3600,expires_at:exp,token_type:'bearer',user});
    }
    if (role === 'admin') {
      await page.goto(origin+'/admin');
      await page.getByText('Trust & safety console').waitFor({timeout:30000});
      await page.getByRole('link',{name:'Business Operations'}).click();
      await page.frameLocator('iframe[title="KaamSetu founder dashboard"]').getByText('Admin session received').waitFor({timeout:30000});
    } else {
      for (const address of ['/admin','/admin/operations']) {
        await page.goto(origin+address);
        await page.waitForURL(url=>url.pathname==='/login',{timeout:30000});
        assert.equal(await page.locator('iframe[title="KaamSetu founder dashboard"]').count(),0);
      }
    }
    await page.close();
  }
  console.log('Verified the exported Expo route and iframe session handoff for admin, candidate, employer and signed-out users.');
} finally {
  if (browser) await browser.close();
  server.close();
}
