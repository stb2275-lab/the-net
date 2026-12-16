import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { api } from '@/lib/api';
import { Stat } from '@/components/portal/Title';
import { ApiNotice, Empty } from '@/components/Bits';
import { Act, Btn, Field, Tag } from '@/components/portal/Kit';

// Texas business marketing (Steven 2026-12-16: "in the CRM make sure we can market all buisness in the texas area"; card answer "Texas public list plus regions").
const BACK = '/portal/crm?tab=texas';
const FILTERS = ['state', 'county', 'city', 'zip', 'naics', 'q', 'regionId', 'listSource'] as const;
type F = Partial<Record<typeof FILTERS[number] | 'page', string>>;

async function loadList(form: FormData) {
  'use server';
  const b = String(form.get('businessId'));
  const file = form.get('file');
  const listSource = String(form.get('listSource') ?? '').trim();
  const fail = (m: string) => redirect(`${BACK}&err=${encodeURIComponent(m)}`);
  if (!(file instanceof File) || !file.size) fail('Choose a CSV file to load.');
  if (form.get('rightToUse') !== 'on') fail('Confirm that your business has the right to use this list.');
  if (!listSource) fail('Give the list a name, such as where it came from.');
  const f = file as File;
  if (f.size > 4_000_000) fail('The file is larger than 4 MB. Split it into parts of up to 5,000 rows and load each part.');
  const csv = await f.text();
  const pv = await api<any>(`/v1/crm/${b}/texas/import/preview`, { method: 'POST', body: { csv }, timeoutMs: 60_000 });
  if (!pv.ok) fail(pv.message ?? 'The file could not be read.');
  if (pv.ok && pv.data.mapping.name == null) fail(`No business name column was found. Columns in the file: ${pv.data.header.slice(0, 20).join(', ')}.`);
  const cm = await api<{ created: number; updated: number; skipped: number }>(`/v1/crm/${b}/texas/import/commit`, { method: 'POST', body: { csv, listSource, rightToUse: true }, timeoutMs: 120_000 });
  if (!cm.ok) fail(cm.message ?? 'The list could not be loaded.');
  revalidatePath('/portal/crm');
  if (cm.ok) redirect(`${BACK}&msg=${encodeURIComponent(`Loaded ${cm.data.created} new businesses and refreshed ${cm.data.updated}. ${cm.data.skipped} rows were skipped (no business name or repeated in the file).`)}`);
}

async function prospectAll(form: FormData) {
  'use server';
  const b = String(form.get('businessId'));
  const filter: Record<string, string> = {};
  for (const k of FILTERS) { const v = String(form.get(k) ?? '').trim(); if (v) filter[k] = v; }
  const r = await api<{ added: number; alreadyInProspecting: number; skippedDoNotContact: number }>(`/v1/crm/${b}/texas/prospect`, { method: 'POST', body: { filter }, timeoutMs: 60_000 });
  const qs = new URLSearchParams(filter).toString();
  if (!r.ok) redirect(`${BACK}&${qs}&err=${encodeURIComponent(r.message ?? r.error)}`);
  revalidatePath('/portal/crm');
  if (r.ok) redirect(`${BACK}&${qs}&msg=${encodeURIComponent(`Added ${r.data.added} businesses to Prospecting. ${r.data.alreadyInProspecting} were already there and ${r.data.skippedDoNotContact} are marked do not contact.`)}`);
}

export async function TexasTab({ bizId, sp }: { bizId: string; sp: F & { msg?: string } }) {
  const f: F = {}; for (const k of FILTERS) if (sp[k]) f[k] = String(sp[k]);
  const page = Math.max(0, Number(sp.page ?? 0) || 0);
  const qs = new URLSearchParams(f as Record<string, string>);
  const [list, places, regions] = await Promise.all([
    api<{ total: number; items: any[]; byCounty: { county: string; count: number }[]; byCity: { city: string; count: number }[] }>(`/v1/crm/${bizId}/texas?${qs}&limit=50&offset=${page * 50}`),
    api<{ counties: { value: string; count: number }[]; cities: { value: string; count: number }[]; zipPrefixes: { value: string; count: number }[]; listSources: { value: string; count: number }[] }>(`/v1/crm/${bizId}/texas/places?state=${encodeURIComponent(f.state ?? '')}`),
    api<{ regions: any[] }>(`/v1/crm/${bizId}/regions`),
  ]);
  const here = `${BACK}${qs.toString() ? '&' + qs : ''}`;
  const loaded = places.ok ? places.data.listSources.reduce((s, x) => s + x.count, 0) : 0;
  return (
    <>
      {sp.msg ? <div className="flash ok" role="status">{sp.msg}</div> : null}
      <div className="grid g4" style={{ marginBottom: 18 }}>
        <Stat n={places.ok ? loaded : '—'} label="Businesses loaded" gold />
        <Stat n={list.ok ? list.data.total : '—'} label="Matching the filter" />
        <Stat n={places.ok ? places.data.counties.length : '—'} label="Counties in your list" />
        <Stat n={regions.ok ? regions.data.regions.length : '—'} label="Saved regions" gold />
      </div>

      <div className="grid g2">
        <form action={loadList} className="panel">
          <input type="hidden" name="businessId" value={bizId} />
          <h2>Load a business list</h2>
          <p className="small muted">The Texas Comptroller publishes Active Sales Tax Permit Holders on the Texas Open Data Portal (data.texas.gov). Export it as CSV and load it here in parts of up to 5,000 rows. That file has business names, addresses, ZIP codes, county codes and NAICS codes. It has no email addresses or phone numbers. Any other list works too if your business has the right to use it.</p>
          <label className="fld"><span>CSV file</span><input type="file" name="file" accept=".csv,text/csv" required /></label>
          <Field label="List name" name="listSource" required />
          <label className="chk"><input type="checkbox" name="rightToUse" required /> My business has the right to use this list</label>
          <p className="small muted">Loading the same file again refreshes addresses and never clears a do-not-contact mark. Loaded businesses go into your private CRM only.</p>
          <Btn>Load the list</Btn>
        </form>

        <div className="panel">
          <h2>Saved regions</h2>
          <p className="small muted">A region is a set of counties, cities or ZIP code prefixes from your own list, such as the counties you serve.</p>
          {!regions.ok ? <ApiNotice error={regions} /> : regions.data.regions.length ? regions.data.regions.map(r => (
            <div key={r.id} className="row"><div><b>{r.name}</b><div className="small muted">{[r.counties.length ? `Counties ${r.counties.join(', ')}` : '', r.cities.length ? `Cities ${r.cities.join(', ')}` : '', r.zipPrefixes.length ? `ZIP ${r.zipPrefixes.join(', ')}` : ''].filter(Boolean).join(' · ')}</div></div>
              <span><a className="btn btn-line" href={`${BACK}&regionId=${r.id}`}>Show</a> <Act path={`/v1/crm/${bizId}/regions/${r.id}`} method="DELETE" back={BACK} inline><Btn kind="quiet">Delete</Btn></Act></span></div>
          )) : <p className="muted">No regions yet.</p>}
          <Act path={`/v1/crm/${bizId}/regions`} back={BACK}>
            <h3 style={{ marginTop: 16 }}>New region</h3>
            <Field label="Region name" name="name" required />
            <label className="fld"><span>Counties, separated by commas, as they appear in your list</span><input name="counties:a" list="tx-counties" /></label>
            <label className="fld"><span>Cities, separated by commas</span><input name="cities:a" list="tx-cities" /></label>
            <label className="fld"><span>ZIP code prefixes of 3 to 5 digits, separated by commas</span><input name="zipPrefixes:a" /></label>
            {places.ok ? <><datalist id="tx-counties">{places.data.counties.map(c => <option key={c.value} value={c.value} />)}</datalist>
              <datalist id="tx-cities">{places.data.cities.slice(0, 500).map(c => <option key={c.value} value={c.value} />)}</datalist></> : null}
            <Btn kind="line">Save region</Btn>
          </Act>
        </div>
      </div>

      <div className="panel">
        <h2>Choose the businesses</h2>
        <form action="/portal/crm" className="grid g4" style={{ alignItems: 'end' }}>
          <input type="hidden" name="tab" value="texas" />
          <label className="fld"><span>State, such as TX</span><input name="state" defaultValue={f.state ?? ''} /></label>
          <label className="fld"><span>County or county code</span><input name="county" defaultValue={f.county ?? ''} list="tx-counties" /></label>
          <label className="fld"><span>City</span><input name="city" defaultValue={f.city ?? ''} list="tx-cities" /></label>
          <label className="fld"><span>ZIP codes or prefixes, separated by commas</span><input name="zip" defaultValue={f.zip ?? ''} /></label>
          <label className="fld"><span>NAICS code or prefix</span><input name="naics" defaultValue={f.naics ?? ''} /></label>
          <label className="fld"><span>Business name contains</span><input name="q" defaultValue={f.q ?? ''} /></label>
          <label className="fld"><span>Saved region</span><select name="regionId" defaultValue={f.regionId ?? ''}><option value="">Any</option>{regions.ok ? regions.data.regions.map(r => <option key={r.id} value={r.id}>{r.name}</option>) : null}</select></label>
          <label className="fld"><span>List</span><select name="listSource" defaultValue={f.listSource ?? ''}><option value="">All lists</option>{places.ok ? places.data.listSources.map(s => <option key={s.value} value={s.value}>{s.value}</option>) : null}</select></label>
          <button className="btn btn-gold">Show businesses</button>
        </form>
        {!list.ok ? <ApiNotice error={list} /> : !list.data.total ? <Empty title={loaded ? 'No business matches this filter' : 'No business list loaded yet'}>{loaded ? 'Widen the filter or pick another region.' : 'Load a CSV file above to start.'}</Empty> : <>
          {list.data.byCounty.length > 1 ? <div className="chips" style={{ margin: '14px 0' }} aria-label="Businesses by county">
            {list.data.byCounty.slice(0, 24).map(c => <a key={c.county} className="chip" href={`${BACK}&${new URLSearchParams({ ...f, county: c.county } as Record<string, string>)}`}>{c.county || 'No county'} · {c.count}</a>)}
          </div> : null}
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', margin: '10px 0 14px' }}>
            <form action={prospectAll}><input type="hidden" name="businessId" value={bizId} />
              {Object.entries(f).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
              <button className="btn btn-gold">Add all {list.data.total} to Prospecting</button></form>
            <a className="btn btn-line" href={`/api/crm/${bizId}/business-list?${qs}`}>Download CSV for mail or ads</a>
          </div>
          <p className="small muted">Do-not-contact businesses are left out of Prospecting and every download. The list has no email permission, so nothing is sent from here. Add a person as a contact, with their permission, before you email or text them.</p>
          <div style={{ overflowX: 'auto' }}><table className="table"><thead><tr><th>Business</th><th>Address</th><th>County</th><th>NAICS</th><th>Status</th><th>Actions</th></tr></thead>
            <tbody>{list.data.items.map(c => <tr key={c.id}>
              <td><b>{c.name}</b>{c.listSource ? <div className="small muted">{c.listSource}</div> : null}</td>
              <td className="small">{[c.street, c.city, [c.state, c.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ')}</td>
              <td>{c.county ?? ''}</td><td>{c.naics ?? ''}</td>
              <td>{c.inProspecting ? <Tag gold>In Prospecting</Tag> : null}</td>
              <td style={{ whiteSpace: 'nowrap' }}>
                {!c.inProspecting ? <Act path={`/v1/crm/${bizId}/texas/prospect`} back={here} inline><input type="hidden" name="companyIds:a" value={c.id} /><Btn kind="line">Add to Prospecting</Btn></Act> : null}{' '}
                <Act path={`/v1/crm/${bizId}/texas/do-not-contact`} back={here} inline><input type="hidden" name="companyIds:a" value={c.id} /><input type="hidden" name="on:b" value="true" />
                  <label className="small">Reason <input name="reason" required aria-label={`Reason not to contact ${c.name}`} style={{ width: 120 }} /></label> <Btn kind="quiet">Do not contact</Btn></Act>
              </td></tr>)}</tbody></table></div>
          <div style={{ display: 'flex', gap: 10, marginTop: 12 }}>
            {page > 0 ? <a className="btn btn-line" href={`${here}&page=${page - 1}`}>Previous 50</a> : null}
            {(page + 1) * 50 < list.data.total ? <a className="btn btn-line" href={`${here}&page=${page + 1}`}>Next 50</a> : null}
            <span className="small muted" style={{ alignSelf: 'center' }}>Showing {page * 50 + 1} to {Math.min((page + 1) * 50, list.data.total)} of {list.data.total}</span>
          </div>
        </>}
      </div>
      <DoNotContactList bizId={bizId} />
    </>
  );
}

async function DoNotContactList({ bizId }: { bizId: string }) {
  const r = await api<{ total: number; items: any[] }>(`/v1/crm/${bizId}/texas?onlyDoNotContact=true&onlyListed=false&limit=200`);
  if (!r.ok || !r.data.total) return null;
  const dnc = r.data.items;
  return (
    <div className="panel"><h2>Do not contact ({r.data.total})</h2>
      {dnc.map(c => <div key={c.id} className="row"><div><b>{c.name}</b><div className="small muted">{c.doNotContactReason}</div></div>
        <Act path={`/v1/crm/${bizId}/texas/do-not-contact`} back={BACK} inline><input type="hidden" name="companyIds:a" value={c.id} /><input type="hidden" name="on:b" value="false" /><Btn kind="quiet">Remove the mark</Btn></Act></div>)}
    </div>
  );
}
