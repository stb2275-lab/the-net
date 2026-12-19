import pw from '/opt/node-tools/node_modules/playwright/index.js'; const { chromium } = pw;
import { readFileSync } from 'node:fs';
const [persona, ...urls] = process.argv.slice(2); const tokens = JSON.parse(readFileSync('/tmp/audit/tokens.json','utf8'));
const b = await chromium.launch(); const ctx = await b.newContext();
if (persona !== 'anon') await ctx.addCookies([{ name:'thenet_session', value: tokens[persona], url: 'http://localhost:3000' }]);
const p = await ctx.newPage();
for (const u of urls) { await p.goto('http://localhost:3000'+u, { waitUntil:'networkidle' }); const t = await p.evaluate(()=>(()=>{const m=(document.querySelector('main')||document.body).cloneNode(true); m.querySelectorAll('nav,aside').forEach(n=>n.remove()); return m.innerText;})());
 console.log('=====', u, '->', p.url().replace('http://localhost:3000','')); console.log(t.replace(/\n{2,}/g,'\n').slice(0, +process.env.N || 2500)); }
await b.close();
