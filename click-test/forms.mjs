import pw from '/opt/node-tools/node_modules/playwright/index.js'; const { chromium } = pw;
import { readFileSync, writeFileSync } from 'node:fs';
const persona=process.argv[2]; const BASE='http://localhost:3000';
const tokens=JSON.parse(readFileSync('/tmp/audit/tokens.json','utf8'));
const crawl=JSON.parse(readFileSync(`/tmp/audit/crawl-${process.argv[3]||persona}.json`,'utf8'));
const only=process.argv[4]? new RegExp(process.argv[4]) : null;
const pages=crawl.filter(x=>!x.error && x.final===x.url && (x.forms?.length||x.buttons?.length) && (!only||only.test(x.url)));
const SKIP=/delete|remove|sign out|log ?out|cancel|\bend\b|deactivate|leave|revoke|close account|archive|block|mute|unfollow|reject|turn off|pause|disable|suspend|ban|withdraw|decline/i;
const b=await chromium.launch(); const ctx=await b.newContext({viewport:{width:1300,height:900}});
if(persona!=='anon') await ctx.addCookies([{name:'thenet_session',value:tokens[persona],url:BASE}]);
const p=await ctx.newPage(); const out=[];
let errs=[], bad=[];
p.on('console',m=>{if(m.type()==='error')errs.push(m.text().slice(0,160))}); p.on('pageerror',e=>errs.push('PAGEERROR '+e.message.slice(0,160)));
p.on('response',r=>{const u=r.url(); if(r.status()>=400 && !u.includes('_next')) bad.push(r.status()+' '+r.request().method()+' '+u.replace(BASE,'').slice(0,90));});
p.on('dialog',d=>d.dismiss());
for(const pg of pages){
  await p.goto(BASE+pg.url,{waitUntil:'networkidle'}).catch(()=>{});
  const nForms=await p.locator('main form').count();
  for(let i=0;i<nForms;i++){
    if(persona!=='anon' && /^\/(join|login|forgot-password|reset-password|verify-email|team)/.test(pg.url)) break;
    await ctx.clearCookies(); if(persona!=='anon') await ctx.addCookies([{name:'thenet_session',value:tokens[persona],url:BASE}]);
    await p.goto(BASE+pg.url,{waitUntil:'networkidle'}).catch(()=>{});
    const f=p.locator('main form').nth(i);
    const sub=f.locator('button[type=submit], button:not([type]), input[type=submit]').last();
    if(!(await sub.count())) continue;
    const label=((await sub.innerText().catch(()=>''))||(await sub.getAttribute('value'))||'').trim().slice(0,50);
    if(SKIP.test(label)||!(await sub.isVisible().catch(()=>false))) { out.push({url:pg.url,form:i,label,skipped:true}); continue; }
    // fill
    const inputs=f.locator('input:visible, textarea:visible, select:visible');
    const n=await inputs.count();
    for(let k=0;k<n;k++){ const el=inputs.nth(k); try{
      const tag=await el.evaluate(e=>e.tagName); const type=(await el.getAttribute('type')||'text').toLowerCase(); const name=(await el.getAttribute('name')||'')+(await el.getAttribute('placeholder')||'');
      if(tag==='SELECT'){ const opts=await el.locator('option').evaluateAll(o=>o.map(x=>x.value).filter(v=>v)); if(opts.length) await el.selectOption(opts[0]); continue; }
      if(await el.inputValue().catch(()=>'')) { if(type!=='checkbox') continue; }
      if(type==='checkbox'){ await el.check().catch(()=>{}); continue; } if(type==='radio'){ await el.check().catch(()=>{}); continue;}
      if(['hidden','file','submit','button'].includes(type)) continue;
      const v= type==='email'?'audit.check@example.org': type==='number'?'5': type==='date'?new Date(Date.now()+20*864e5).toISOString().slice(0,10): type==='datetime-local'?new Date(Date.now()+20*864e5).toISOString().slice(0,16): type==='time'?'10:00': type==='url'?'https://www.linkedin.com/posts/audit-check': type==='tel'?'2145550100': type==='password'?'correct horse battery staple': /price|amount|cents|\$|budget/i.test(name)?'150': tag==='TEXTAREA'?'Checking that this form saves and shows a clear result to the member.':'Audit check';
      await el.fill(v);
    }catch(e){} }
    errs=[]; bad=[]; const before=p.url();
    const t0=await p.locator('main').innerText().catch(()=>'');
    await sub.click({timeout:5000}).catch(e=>errs.push('CLICKFAIL '+String(e).slice(0,80)));
    await p.waitForLoadState('networkidle').catch(()=>{}); await p.waitForTimeout(700);
    const t1=await p.locator('main').innerText().catch(()=>'');
    const alerts=await p.locator('[role=alert], .error, .form-error, [data-error], .notice').allInnerTexts().catch(()=>[]);
    const added=t1.split('\n').filter(l=>l.trim() && !t0.includes(l)).slice(0,4).join(' / ').slice(0,250);
    out.push({url:pg.url,form:i,label,after:p.url().replace(BASE,''),changedUrl:p.url()!==before,alerts:alerts.map(a=>a.trim()).filter(Boolean).slice(0,3),newText:added,http:[...new Set(bad)].slice(0,4),console:[...new Set(errs)].slice(0,3), notFound:/not found/i.test(t1)&&/404|could not be found/i.test(t1)}); writeFileSync(`/tmp/audit/forms-${persona}.json`,JSON.stringify(out,null,1));
  }
}
writeFileSync(`/tmp/audit/forms-${persona}.json`,JSON.stringify(out,null,1)); console.log(persona,'forms',out.length);
await b.close();
