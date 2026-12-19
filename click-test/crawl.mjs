import pw from '/opt/node-tools/node_modules/playwright/index.js'; const { chromium } = pw;
import { readFileSync, writeFileSync } from 'node:fs';
const persona = process.argv[2]; const BASE='http://localhost:3000';
const tokens = JSON.parse(readFileSync('/tmp/audit/tokens.json','utf8')); const creds=JSON.parse(readFileSync('/tmp/audit/creds.json','utf8'));
const routes = readFileSync('/tmp/audit/routes.txt','utf8').split('\n').filter(r=>r && !r.includes('[') && !r.startsWith('/api') && !/\.(xml|txt|webmanifest)$|image$|_not-found/.test(r));
const extra = ['/m/'+creds.roofer.slug, '/m/'+creds.caterer.slug, '/sponsors/'+creds.sponsor.slug];
const browser = await chromium.launch(); const ctx = await browser.newContext();
if (persona !== 'anon') await ctx.addCookies([{ name:'thenet_session', value: tokens[persona], url: BASE }]);
const page = await ctx.newPage();
const queue=[...routes,...extra], seen=new Set(), results=[]; let errs=[];
page.on('console', m=>{ if(m.type()==='error') errs.push(m.text().slice(0,200)); }); page.on('pageerror', e=>errs.push('PAGEERROR '+e.message.slice(0,200)));
const MAX = +(process.argv[3]||400);
while(queue.length && seen.size<MAX){
  const u=queue.shift(); const key=u.split('#')[0]; if(seen.has(key)) continue; seen.add(key);
  if (/\/logout|signout|sign-out/.test(key)) continue;
  errs=[]; let status=0;
  try { const r=await page.goto(BASE+key,{waitUntil:'networkidle',timeout:30000}); status=r?.status()??0; } catch(e){ results.push({url:key,error:String(e).slice(0,150)}); continue; }
  const info = await page.evaluate(()=>{
    const txt=document.body.innerText;
    const links=[...document.querySelectorAll('a[href]')].map(a=>({href:a.getAttribute('href'),text:a.innerText.trim().slice(0,60)}));
    const buttons=[...document.querySelectorAll('button, input[type=submit]')].map(b=>(b.innerText||b.value||b.getAttribute('aria-label')||'').trim().slice(0,50));
    const forms=[...document.querySelectorAll('form')].map(f=>f.getAttribute('action')||'(js)');
    const h1=[...document.querySelectorAll('h1')].map(h=>h.innerText.trim()).join(' | ');
    return {txt, links, buttons, forms, h1, title:document.title};
  });
  const t=info.txt;
  const flags=[];
  if (/page (could not be|not) found|404/i.test(t) && /not found/i.test(t)) flags.push('NOT_FOUND');
  for (const [re,n] of [[/\bclub\b/i,'word club'],[/buy now|add to cart|checkout/i,'buy/checkout wording'],[/visit (our |their )?website/i,'visit website'],[/\bundefined\b|\bNaN\b|\[object Object\]|\bnull\b/,'raw undefined/NaN/null'],[/lorem|placeholder|TODO|coming soon/i,'placeholder/coming soon'],[/something went wrong|internal server error|unexpected error/i,'error text']]) { const m=t.match(re); if(m) flags.push(n+': "'+t.slice(Math.max(0,m.index-50),m.index+60).replace(/\s+/g,' ')+'"'); }
  const outbound=info.links.filter(l=>/^https?:\/\//.test(l.href) && !l.href.startsWith(BASE)).map(l=>l.href+' ['+l.text+']');
  results.push({url:key,final:page.url().replace(BASE,''),status,h1:info.h1,title:info.title,flags,outbound,buttons:info.buttons,forms:info.forms,console:[...new Set(errs)].slice(0,5),links:info.links.length});
  for (const l of info.links){ const h=l.href; if(!h||!h.startsWith('/')||h.startsWith('/api/')) continue; const p=h.split('#')[0]; if(!seen.has(p) && !queue.includes(p)) { // limit query variants
      const basep=p.split('?')[0]; const variants=[...seen].filter(s=>s.split('?')[0]===basep).length; if(variants<6) queue.push(p);} }
}
writeFileSync(`/tmp/audit/crawl-${persona}.json`, JSON.stringify(results,null,1));
console.log(persona,'pages',results.length,'queue left',queue.length);
await browser.close();
