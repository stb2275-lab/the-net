// usage: node try.mjs persona url buttonRegex [name=value ...]
import pw from '/opt/node-tools/node_modules/playwright/index.js'; const { chromium } = pw;
import { readFileSync } from 'node:fs';
const [persona,url,btn,...kv]=process.argv.slice(2); const tokens=JSON.parse(readFileSync('/tmp/audit/tokens.json','utf8'));
const b=await chromium.launch(); const ctx=await b.newContext(); if(persona!=='anon') await ctx.addCookies([{name:'thenet_session',value:tokens[persona],url:'http://localhost:3000'}]);
const p=await ctx.newPage(); const bad=[]; p.on('response',r=>{if(r.status()>=400)bad.push(r.status()+' '+r.url())}); p.on('pageerror',e=>bad.push('PE '+e.message));
await p.goto('http://localhost:3000'+url,{waitUntil:'networkidle'});
const button=p.locator('main').getByRole('button',{name:new RegExp(btn,'i')}).first(); const form=button.locator('xpath=ancestor::form');
console.log('fields:', await form.evaluate(f=>[...f.elements].filter(e=>e.name&&!e.name.startsWith('$')).map(e=>e.name+'='+(e.type==='checkbox'?e.checked:e.value).toString().slice(0,30)).join(' | ')).catch(()=>'noform'));
for(const x of kv){ const [k,...v]=x.split('='); const el=form.locator(`[name="${k}"]`).first(); const tag=await el.evaluate(e=>e.tagName+':'+e.type);
  if(tag.startsWith('SELECT')) await el.selectOption(v.join('=')); else if(tag.endsWith('checkbox')) await el.check(); else await el.fill(v.join('=')); }
const before=await p.locator('main').innerText();
await button.click(); await p.waitForLoadState('networkidle'); await p.waitForTimeout(1200);
const after=await p.locator('main').innerText();
console.log('url:', decodeURIComponent(p.url())); console.log('http:', bad.join(', '));
console.log('new:', after.split('\n').filter(l=>l.trim()&&!before.includes(l)).slice(0,8).join(' / ').slice(0,700));
await b.close();
