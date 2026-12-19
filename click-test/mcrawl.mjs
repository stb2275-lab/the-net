import pw from '/opt/node-tools/node_modules/playwright/index.js'; const { chromium } = pw;
import { readFileSync, writeFileSync } from 'node:fs';
import { serve } from '/home/user/mobile/apps/mobile/test/e2e/serve.mjs';
const persona=process.argv[2]; const creds=JSON.parse(readFileSync('/tmp/audit/creds.json','utf8'));
const srv=await serve('/home/user/mobile/apps/mobile/dist-web',8081); const APP='http://localhost:8081';
const routes=readFileSync('/tmp/audit/mroutes.txt','utf8').split('\n').filter(Boolean).filter(r=>!/sign-in|reset-password|verify-email/.test(r));
routes.push('/m/'+creds.roofer.slug,'/sponsors/'+creds.sponsor.slug);
const b=await chromium.launch(); const ctx=await b.newContext({viewport:{width:430,height:900}}); const p=await ctx.newPage();
let errs=[], bad=[]; p.on('console',m=>{if(m.type()==='error')errs.push(m.text().slice(0,160))}); p.on('pageerror',e=>errs.push('PAGEERROR '+e.message.slice(0,160)));
p.on('response',r=>{ if(r.status()>=400) bad.push(r.status()+' '+r.request().method()+' '+r.url().replace('http://localhost:4000','').slice(0,90)); });
if(persona!=='anon'){ await p.goto(APP+'/sign-in'); await p.waitForLoadState('networkidle');
  await p.getByTestId('sign-in-email').fill(creds[persona].email); await p.getByTestId('sign-in-password').fill(creds[persona].password); await p.getByTestId('sign-in-submit').click(); await p.waitForTimeout(3000); console.log('after sign-in', p.url()); }
const out=[]; const seen=new Set(); const q=[...routes];
while(q.length && seen.size<260){ const r=q.shift(); if(seen.has(r)) continue; seen.add(r); errs=[]; bad=[];
  await p.goto(APP+r).catch(()=>{}); await p.waitForLoadState('networkidle').catch(()=>{}); await p.waitForTimeout(600);
  const t=await p.evaluate(()=>document.body.innerText).catch(()=>'');
  const links=await p.evaluate(()=>[...document.querySelectorAll('a[href]')].map(a=>a.getAttribute('href'))).catch(()=>[]);
  const flags=[]; for(const [re,n] of [[/unmatched route|this screen doesn.t exist|not found/i,'NOT FOUND'],[/\bclub\b/i,'club'],[/buy now|add to cart|checkout/i,'buy/checkout'],[/visit (our |their )?website/i,'visit website'],[/\bundefined\b|\bNaN\b|\[object Object\]/,'raw undefined/NaN'],[/something went wrong|could not load|try again/i,'error text'],[/one-tap RSVP|confirmed by both|two-party/i,'old rule wording']]){const m=t.match(re); if(m) flags.push(n+': "'+t.slice(Math.max(0,m.index-50),m.index+60).replace(/\s+/g,' ')+'"');}
  out.push({route:r,final:p.url().replace(APP,''),flags,http:[...new Set(bad)].slice(0,5),console:[...new Set(errs)].slice(0,3),text:t.slice(0,160).replace(/\s+/g,' ')});
  for(const h of links){ if(h&&h.startsWith('/')&&!seen.has(h)&&!q.includes(h)&&!/sign-in/.test(h)) q.push(h); }
  writeFileSync(`/tmp/audit/m-${persona}.json`,JSON.stringify(out,null,1));
}
console.log(persona,'screens',out.length); await b.close(); srv.close();
