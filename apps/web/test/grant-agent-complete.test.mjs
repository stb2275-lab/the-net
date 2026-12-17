// Grant Agent V4 package, remaining parts on the website: state and local feeds (tested with a feed the administrator adds and loads from a file,
// since the live sources are not reachable from the test container), saved opportunities with CSV import after a preview, starting a project from
// a saved opportunity, the document vault with upload and verification, official forms, review findings, risks, measures, partners, award reports,
// expense status, the drafting hold and the calendar file. Needs ADMIN_CRED (the preview member's business, an administrator who manages agents).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { adminSession } from './admin-login.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';

test('a member finds, saves and imports opportunities, then runs the vault, forms, reviews, risks, measures, partners and reports', async () => {
  const { h, cookie } = await adminSession();
  const { 'content-type': _ct, ...hd } = h;
  const ref = await (await fetch(API + '/v1/grants/reference')).json();
  await fetch(API + '/v1/grants/advisory/ack', { method: 'POST', headers: h, body: JSON.stringify({ version: ref.advisory.version }) });
  const me = await (await fetch(API + '/v1/auth/me', { headers: h })).json();
  const biz = me.businesses[0].id;
  const stamp = Date.now(); const feedId = `test-web-${stamp}`; const dir = mkdtempSync(join(tmpdir(), 'ga-'));
  const csvPath = join(dir, 'opps.csv');
  writeFileSync(csvPath, `id,title,issuer,status,url,close_date\nW-${stamp},Main Street Grant ${stamp},City of Garland,Open,https://www.garlandtx.gov/g${stamp},2099-05-20\nX-${stamp},No link,City,Open,,\n`);
  const feedPath = join(dir, 'feed.csv');
  writeFileSync(feedPath, `gid,name,office,link,state\nF-${stamp},County Facade Grant ${stamp},Economic Development,https://county.example.gov/f${stamp},Open\n`);
  const pdfPath = join(dir, 'letter.pdf');
  writeFileSync(pdfPath, '%PDF-1.4\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n');
  const projects = []; const b = await chromium.launch();
  try {
    const c = await b.newContext(); await c.addCookies([{ name: 'thenet_session', value: cookie.replace(/^thenet_session=/, '').split(';')[0], url: WEB }]);
    const p = await c.newPage();

    await p.goto(WEB + '/portal/grants?f=1');
    const feeds = p.locator('div.panel:has(h2:text("State and local grant feeds"))');
    await feeds.locator('summary:has-text("Manage feeds")').click();
    const add = feeds.locator('form:has(h3:text("Add a feed"))');
    await add.locator('input[name=id]').fill(feedId);
    await add.locator('input[name=name]').fill(`Test county feed ${stamp}`);
    await add.locator('select[name=fundingType]').selectOption('County grant');
    await add.locator('select[name=format]').selectOption('csv');
    await add.locator('input[name=url]').fill('https://county.example.gov/grants.csv');
    for (const [k, v] of [['id', 'gid'], ['title', 'name'], ['issuer', 'office'], ['sourceUrl', 'link'], ['status', 'state']]) await add.locator(`input[name="fields.${k}"]`).fill(v);
    await add.getByRole('button', { name: 'Add feed' }).click();
    await p.waitForURL(/ok=1/);
    await p.goto(WEB + '/portal/grants?f=2');
    await p.locator('summary:has-text("Manage feeds")').click();
    const load = p.locator('form[action="/api/grants/feed-load"]');
    await load.locator('select[name=feed]').selectOption(feedId);
    await load.locator('input[name=file]').setInputFiles(feedPath);
    await load.getByRole('button', { name: 'Load the file' }).click();
    await p.waitForURL(/imp=/);
    assert.match(await p.locator('div.panel:has(h2:text("Saved opportunities"))').innerText(), /Loaded 1 records/);
    await p.goto(WEB + `/portal/grants?feed=${feedId}&fq=facade`);
    const fr = p.locator('div.panel:has(h2:text("State and local grant feeds"))');
    assert.match(await fr.innerText(), new RegExp(`County Facade Grant ${stamp}`));
    await fr.getByRole('button', { name: 'Save' }).first().click();
    await p.waitForURL(/ok=1/);

    await p.goto(WEB + '/portal/grants?f=3');
    const imp = p.locator('form[action="/api/grants/import"]');
    await imp.locator('input[name=file]').setInputFiles(csvPath);
    await imp.locator('select[name=fundingType]').selectOption('Municipal grant');
    await imp.getByRole('button', { name: 'Preview' }).click();
    await p.waitForURL(/imp=/);
    assert.match(await p.locator('div.panel:has(h2:text("Saved opportunities"))').innerText(), /1 opportunities can be imported, 1 rows lack required fields/);
    assert.doesNotMatch(await p.locator('div.panel:has(h2:text("Saved opportunities"))').innerText(), new RegExp(`Main Street Grant ${stamp}\\s+OPEN`, 'i'));
    const imp2 = p.locator('form[action="/api/grants/import"]');
    await imp2.locator('input[name=file]').setInputFiles(csvPath);
    await imp2.locator('select[name=fundingType]').selectOption('Municipal grant');
    await imp2.getByRole('button', { name: 'Import' }).click();
    await p.waitForURL(/imp=Imported/);
    const saved = p.locator('div.panel:has(h2:text("Saved opportunities"))');
    assert.match(await saved.innerText(), new RegExp(`Imported opps\\.csv: 1 opportunities added[\\s\\S]*County Facade Grant ${stamp}|County Facade Grant ${stamp}[\\s\\S]*Main Street Grant ${stamp}|Main Street Grant ${stamp}[\\s\\S]*County Facade Grant ${stamp}`));
    const row = saved.locator('div.row', { hasText: `Main Street Grant ${stamp}` });
    await row.locator('select[name=sectorCode]').selectOption('23');
    await row.getByRole('button', { name: 'Start a project' }).click();
    await p.waitForURL(/id=[0-9a-f-]{36}.*ok=1/);
    const pid = new URL(p.url()).searchParams.get('id'); projects.push(pid);
    assert.match(await p.locator('h1').innerText(), new RegExp(`Main Street Grant ${stamp}`));

    await p.goto(WEB + `/portal/grants?id=${pid}&tab=vault`);
    const ad = p.locator('form:has(h2:text("Add a document"))');
    await ad.locator('input[name=title]').fill('IRS determination letter');
    await ad.locator('input[name="required:b"]').check();
    await ad.getByRole('button', { name: 'Add document' }).click();
    await p.waitForURL(/ok=1/);
    await p.goto(WEB + `/portal/grants?id=${pid}&tab=release&v=1`);
    assert.match(await p.locator('div.panel:has(h2:text("Review and export"))').innerText(), /Required document not verified: IRS determination letter/);
    await p.goto(WEB + `/portal/grants?id=${pid}&tab=vault&v=2`);
    const vault = p.locator('div.panel:has(h2:text("Document vault"))');
    await vault.locator('input[name=file]').setInputFiles(pdfPath);
    await vault.getByRole('button', { name: 'Upload file' }).click();
    await p.waitForURL(/tab=vault.*ok=1/);
    assert.match(await p.locator('div.panel:has(h2:text("Document vault"))').innerText(), /letter\.pdf[\s\S]*SHA-256 [0-9a-f]{64}/);
    await p.goto(WEB + `/portal/grants?id=${pid}&tab=vault&v=3`);
    const v2 = p.locator('div.panel:has(h2:text("Document vault"))');
    await v2.locator('select[name=status]').selectOption('verified');
    await v2.getByRole('button', { name: 'Update' }).click();
    await p.waitForURL(/ok=1/);
    assert.match(await p.locator('div.panel:has(h2:text("Document vault"))').innerText(), /IRS determination letter\s+Verified/i);
    const dl = await c.request.get(WEB + (await p.locator('div.panel:has(h2:text("Document vault")) a:text("Download")').getAttribute('href')));
    assert.equal(dl.status(), 200);
    assert.ok((await dl.body()).toString().startsWith('%PDF-'));

    await p.goto(WEB + `/portal/grants?id=${pid}&tab=vault&v=5`);
    const af = p.locator('form:has(h2:text("Add a form"))');
    await af.locator('input[name=title]').fill('Application for Federal Assistance');
    await af.locator('input[name=formNumber]').fill('SF-424');
    await af.locator('input[name=version]').fill('4.0');
    await af.getByRole('button', { name: 'Add form' }).click();
    await p.waitForURL(/ok=1/);
    assert.match(await p.locator('div.panel:has(h2:text("Official forms"))').innerText(), /Application for Federal Assistance \(SF-424\)\s+Missing/i);
    await p.goto(WEB + `/portal/grants?id=${pid}&tab=vault&v=6`);
    const forms = p.locator('div.panel:has(h2:text("Official forms"))');
    await forms.locator('summary:has-text("Edit the field map")').click();
    await forms.locator('textarea[name=fieldMapText]').fill('8a Legal name | Preview Studio | SAM.gov registration | Matches registration | yes\n8c UEI |  | SAM.gov | 12 characters | no');
    await forms.getByRole('button', { name: 'Save field map' }).click();
    await p.waitForURL(/ok=1/);
    assert.match(await p.locator('div.panel:has(h2:text("Official forms"))').innerText(), /Checked: 8a Legal name = Preview Studio · source: SAM\.gov registration · rule: Matches registration[\s\S]*Open: 8c UEI = no value/);

    await p.goto(WEB + `/portal/grants?id=${pid}&tab=reviews`);
    const rf = p.locator('form:has(h2:text("Add a finding"))');
    await rf.locator('input[name=title]').fill('Budget narrative does not match the table');
    await rf.locator('select[name=severity]').selectOption('blocking');
    await rf.getByRole('button', { name: 'Add finding' }).click();
    await p.waitForURL(/ok=1/);
    await p.goto(WEB + `/portal/grants?id=${pid}&tab=reviews&r=1`);
    const rk = p.locator('form:has(h2:text("Add a risk"))');
    await rk.locator('input[name=title]').fill('Match funds not yet committed');
    await rk.locator('select[name=category]').selectOption('funding');
    await rk.locator('select[name=likelihood]').selectOption('medium');
    await rk.locator('select[name=impact]').selectOption('high');
    await rk.locator('input[name=trigger]').fill('No match letter by May 1');
    await rk.locator('input[name=mitigation]').fill('Reduce the request to the committed match');
    await rk.getByRole('button', { name: 'Add risk' }).click();
    await p.waitForURL(/ok=1/);

    await p.goto(WEB + `/portal/grants?id=${pid}&tab=measures`);
    const ms = p.locator('form:has(h2:text("Add a measure"))');
    await ms.locator('input[name=title]').fill('Storefronts improved'); await ms.locator('input[name=unit]').fill('storefronts'); await ms.locator('input[name="target:n"]').fill('12');
    await ms.locator('input[name=goal]').fill('Priority 2: downtown revitalization'); await ms.locator('input[name=denominator]').fill('eligible storefronts'); await ms.locator('input[name=frequency]').fill('Quarterly');
    await ms.getByRole('button', { name: 'Add measure' }).click();
    await p.waitForURL(/ok=1/);
    await p.goto(WEB + `/portal/grants?id=${pid}&tab=measures&r=1`);
    const pt = p.locator('form:has(h2:text("Add a partner"))');
    await pt.locator('input[name=title]').fill('Downtown merchants association');
    await pt.getByRole('button', { name: 'Add partner' }).click();
    await p.waitForURL(/ok=1/);
    assert.match(await p.locator('div.panel:has(h2:text("Performance measures"))').innerText(), /Storefronts improved\s+Planned[\s\S]*target 12 storefronts of eligible storefronts · collected Quarterly[\s\S]*Goal: Priority 2: downtown revitalization/i);
    await p.goto(WEB + `/portal/grants?id=${pid}&tab=reviews&r=2`);
    assert.match(await p.locator('div.panel:has(h2:text("Risks"))').innerText(), /Trigger: No match letter by May 1[\s\S]*Response: Reduce the request to the committed match/);
    await p.goto(WEB + `/portal/grants?id=${pid}&tab=measures&r=2`);
    assert.match(await p.locator('div.panel:has(h2:text("Partner commitments"))').innerText(), /Downtown merchants association\s+Proposed/i);

    await p.goto(WEB + `/portal/grants?id=${pid}&tab=award`);
    const rp = p.locator('form:has(h2:text("Add a report"))');
    await rp.locator('input[name=title]').fill(`Quarter 1 financial report ${stamp}`);
    await rp.locator('select[name=type]').selectOption('financial');
    await rp.locator('input[name=dueOn]').fill('2099-10-30');
    await rp.getByRole('button', { name: 'Add report' }).click();
    await p.waitForURL(/ok=1/);
    assert.match(await p.locator('div.panel:has(h2:text("Award reports"))').innerText(), new RegExp(`Quarter 1 financial report ${stamp}\\s+Planned`, 'i'));

    await p.goto(WEB + `/portal/grants?id=${pid}&tab=release&v=4`);
    const rel = await p.locator('div.panel:has(h2:text("Review and export"))').innerText();
    assert.match(rel, /Blocking review finding: Budget narrative does not match the table/);
    assert.match(rel, /Unresolved high-impact risk: Match funds not yet committed/);
    assert.match(rel, /Official form not verified: Application for Federal Assistance \(SF-424\)/);
    assert.doesNotMatch(rel, /Required document not verified/);

    await p.goto(WEB + `/portal/grants?id=${pid}&tab=stages`);
    const st = await fetch(API + `/v1/grants/projects/${pid}/stages/8`, { method: 'PUT', headers: h, body: JSON.stringify({ content: 'Statement of need' }) });
    assert.equal(st.status, 409);
    assert.equal((await st.json()).error, 'drafting_held');

    const ics = await c.request.get(WEB + '/api/grants/calendar');
    assert.equal(ics.status(), 200);
    assert.match(await ics.text(), new RegExp(`SUMMARY:Award report due: Quarter 1 financial report ${stamp}`));
    await p.goto(WEB + '/portal/grants?f=4');
    assert.match(await p.locator('div.panel:has(h2:text("Your grant numbers"))').innerText(), /Projects[\s\S]*Saved opportunities/);
    await p.locator('summary:has-text("Jurisdiction directory")').click();
    assert.match(await p.locator('details:has(summary:has-text("Jurisdiction directory"))').innerText(), /Texas[\s\S]*Puerto Rico/);
  } finally {
    await b.close();
    for (const pid of projects) await fetch(API + `/v1/grants/projects/${pid}`, { method: 'DELETE', headers: hd });
    const leads = (await (await fetch(API + '/v1/grants/leads', { headers: h })).json()).leads ?? [];
    for (const l of leads.filter(l => String(l.title).includes(String(stamp)))) await fetch(API + `/v1/grants/leads/${l.id}`, { method: 'DELETE', headers: hd });
    await fetch(API + `/v1/grants/feeds/${feedId}`, { method: 'DELETE', headers: hd });
  }
});
