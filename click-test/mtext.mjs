import pw from '/opt/node-tools/node_modules/playwright/index.js'; const { chromium } = pw;
import { readFileSync } from 'node:fs';
import { serve } from '/home/user/mobile/apps/mobile/test/e2e/serve.mjs';
const [persona,...urls]=process.argv.slice(2); const creds=JSON.parse(readFileSync('/tmp/audit/creds.json','utf8'));
const srv=await serve('/home/user/mobile/apps/mobile/dist-web',8081); const APP='http://localhost:8081';
const b=await chromium.launch(); const p=await (await b.newContext({viewport:{width:430,height:900}})).newPage();
if(persona!=='anon'){ await p.goto(APP+'/sign-in'); await p.waitForLoadState('networkidle'); await p.getByTestId('sign-in-email').fill(creds[persona].email); await p.getByTestId('sign-in-password').fill(creds[persona].password); await p.getByTestId('sign-in-submit').click(); await p.waitForTimeout(3000);}
for(const u of urls){ await p.goto(APP+u); await p.waitForLoadState('networkidle'); await p.waitForTimeout(800); console.log('=====',u,'->',p.url().replace(APP,'')); console.log((await p.evaluate(()=>document.body.innerText)).replace(/\n+/g,' | ').slice(0,+process.env.N||1500)); }
await b.close(); srv.close();
