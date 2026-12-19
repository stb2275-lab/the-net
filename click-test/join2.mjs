import pw from '/opt/node-tools/node_modules/playwright/index.js'; const { chromium } = pw;
const b=await chromium.launch(); const p=await (await b.newContext()).newPage();
await p.goto('http://localhost:3000/join',{waitUntil:'networkidle'});
const f=p.locator('main form').first();
await f.locator('[name=name]').fill('Maria Lopez'); await f.locator('[name=business]').fill('Lopez Landscaping'); await f.locator('[name=email]').fill('maria.audit@example.org'); await f.locator('[name=city]').fill('Irving');
await f.locator('[name=industry]').selectOption({label:'Home services'}); await f.locator('[name=referrer]').selectOption({label:'Lone Star Roofing, Dallas'});
await f.locator('[name=services]').fill('Commercial landscaping and irrigation'); await f.locator('[name=password]').fill('correct horse battery staple'); await f.locator('[name=attest]').check();
await f.locator('button[type=submit], button').last().click(); await p.waitForLoadState('networkidle'); await p.waitForTimeout(1500);
console.log(p.url()); console.log((await p.locator('main').innerText()).slice(0,900));
// now go to portal
await p.goto('http://localhost:3000/portal',{waitUntil:'networkidle'}); console.log('PORTAL', p.url(), (await p.locator('main').innerText()).slice(0,300).replace(/\n/g,' | '));
await b.close();
