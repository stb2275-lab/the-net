import pw from '/opt/node-tools/node_modules/playwright/index.js'; const { chromium } = pw;
const b=await chromium.launch(); const p=await (await b.newContext()).newPage();
await p.goto('http://localhost:3000/join',{waitUntil:'networkidle'});
const fields=await p.locator('main form input:visible, main form select:visible, main form textarea:visible').evaluateAll(es=>es.map(e=>({tag:e.tagName,type:e.type,name:e.name,label:(e.labels?.[0]?.innerText||e.placeholder||'').slice(0,60),req:e.required})));
console.log(JSON.stringify(fields));
console.log((await p.locator('main').innerText()).slice(0,1500));
await b.close();
