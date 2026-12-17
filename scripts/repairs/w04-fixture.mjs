// W-04 baseline fixture: a business with a public approved event and a public feed post whose membership then leaves standing.
// node w04-fixture.mjs setup  -> writes /home/claude/run/repairs/w04-fixture.json ; node w04-fixture.mjs clean
import { adminSession } from '/home/claude/the-net/apps/web/test/admin-login.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
const WEB = 'http://localhost:3000', API = 'http://localhost:4000', base = { 'x-thenet-association': 'the-net', 'content-type': 'application/json' };
const F = '/home/claude/run/repairs/w04-fixture.json';
const { h } = await adminSession();
const J = async (r) => { const t = await r.text(); try { return JSON.parse(t); } catch { return t; } };
if (process.argv[2] === 'setup') {
  const ind = (await (await fetch(API + '/v1/industries', { headers: base })).json()).industries[0].id;
  const stamp = Date.now(); const name = `W04 Unlisted Host ${stamp}`; const email = `w04-${stamp}@example.org`; const password = 'Correct-Horse-Battery-71';
  const j = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, name: 'W04 Host', business: name, city: 'Dallas', industry: String(ind), services: 'W-04 fixture', attest: 'yes' }) });
  if (j.status !== 201) throw new Error('join ' + await j.text());
  const ap = (await (await fetch(API + '/v1/admin/applications?status=submitted', { headers: h })).json()).applications.find(a => a.business.name === name);
  await fetch(API + `/v1/admin/applications/${ap.id}/decision`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve' }) });
  await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'W-04 fixture' }) });
  const tok = (await (await fetch(API + '/v1/auth/login', { method: 'POST', headers: base, body: JSON.stringify({ email, password, client: 'mobile' }) })).json()).token;
  const u = { ...base, authorization: `Bearer ${tok}` };
  const at = (d, hr) => { const x = new Date(Date.now() + d * 864e5); x.setUTCHours(hr, 0, 0, 0); return x.toISOString(); };
  const ev = await J(await fetch(API + '/v1/events', { method: 'POST', headers: u, body: JSON.stringify({ organizerBusinessId: ap.business.id, kind: 'networking', title: 'W04 fixture mixer', description: 'Fixture', startsAt: at(20, 18), endsAt: at(20, 20), timeZone: 'America/Chicago', address: '100 Main St, Dallas, TX', visibility: 'public' }) }));
  const eid = ev.id ?? ev.event?.id;
  await fetch(API + `/v1/events/${eid}/publish`, { method: 'POST', headers: u });
  const rv = await fetch(API + `/v1/events/${eid}/review`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'approve', reason: 'W-04 fixture' }) });
  const post = await J(await fetch(API + '/v1/social/posts', { method: 'POST', headers: u, body: JSON.stringify({ kind: 'announcement', body: 'W04 fixture post', visibility: 'public', businessId: ap.business.id }) }));
  await fetch(API + `/v1/admin/membership/complimentary/${ap.business.id}/end`, { method: 'POST', headers: h, body: JSON.stringify({ reason: 'W-04 fixture: membership leaves standing' }) });
  const st = await J(await fetch(API + `/v1/events/${eid}`, { headers: base }));
  writeFileSync(F, JSON.stringify({ tok, eid, postId: post.id, businessId: ap.business.id, slug: ap.business.slug }));
  console.log('fixture', eid, 'review', rv.status, 'event status', st.event?.status, 'visibility', st.event?.visibility, 'organizerSlug now', st.event?.organizerSlug);
} else {
  const f = JSON.parse(readFileSync(F, 'utf8')); const u = { ...base, authorization: `Bearer ${f.tok}` };
  await fetch(API + `/v1/events/${f.eid}/review`, { method: 'POST', headers: h, body: JSON.stringify({ decision: 'cancel', reason: 'W-04 fixture finished' }) });
  await fetch(API + `/v1/social/posts/${f.postId}`, { method: 'DELETE', headers: u });
  console.log('cleaned');
}
