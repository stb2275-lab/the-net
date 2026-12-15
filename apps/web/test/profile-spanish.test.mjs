// F-05: a member edits story sections in Spanish on the website. Runs against a started website wired to a running API.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const WEB = process.env.WEB_URL ?? 'http://localhost:3000';
const API = process.env.API_URL ?? 'http://localhost:4000';

test('the profile editor shows and posts the Spanish version of each story section', async () => {
  const ind = (await (await fetch(API + '/v1/industries', { headers: { 'x-thenet-association': 'the-net' } })).json()).industries[0].id;
  const email = `es-test-${Date.now()}@example.org`;
  const r = await fetch(WEB + '/api/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
    email, password: 'Correct-Horse-Battery-71', name: 'Prueba Espanol', business: `Negocio Prueba ${Date.now()}`, city: 'Dallas', industry: String(ind), services: 'Pruebas', attest: 'yes' }) });
  assert.equal(r.status, 201, await r.clone().text());
  const cookie = (r.headers.get('set-cookie') ?? '').split(';')[0];
  const token = cookie.split('=')[1];
  const h = { authorization: `Bearer ${token}`, 'x-thenet-association': 'the-net', 'content-type': 'application/json' };
  const me = await (await fetch(API + '/v1/auth/me', { headers: h })).json();
  const bizId = me.businesses[0].id;

  const es = await (await fetch(WEB + '/portal/profile?lang=es', { headers: { cookie } })).text();
  assert.match(es, /Editing the Spanish version/);
  assert.match(es, /name="locale" value="es"/);
  assert.doesNotMatch(es, /name="locale" value="en"/);

  const put = await fetch(API + `/v1/pages/${bizId}/sections/who_i_am`, { method: 'PUT', headers: h, body: JSON.stringify({ locale: 'es', body: 'Soy dueña de un negocio familiar en Dallas.', visibility: 'public' }) });
  assert.ok(put.status < 300, await put.clone().text());
  const edit = await (await fetch(API + `/v1/pages/${bizId}/edit`, { headers: h })).json();
  assert.ok(edit.sections.some(s => s.section_key === 'who_i_am' && s.locale === 'es' && /negocio familiar/.test(s.body)));

  const es2 = await (await fetch(WEB + '/portal/profile?lang=es', { headers: { cookie } })).text();
  assert.match(es2, />Soy dueña de un negocio familiar en Dallas\.</);
  const en = await (await fetch(WEB + '/portal/profile', { headers: { cookie } })).text();
  assert.match(en, /Editing the English version/);
  assert.match(en, /name="locale" value="en"/);
  assert.match(en, /Spanish version(<!-- -->)?: (<!-- -->)?Soy dueña/);
});
