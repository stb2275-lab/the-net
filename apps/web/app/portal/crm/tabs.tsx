import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { api } from '@/lib/api';
import { dateParts } from '@/lib/format';
import { Stat } from '@/components/portal/Title';
import { ApiNotice, Empty } from '@/components/Bits';
import { Act, Btn, Field, Pick, Tag, human } from '@/components/portal/Kit';
import { CrossPromotions } from '@/components/portal/CrossPromotions';

const SOCIAL: [string, string][] = [['facebook', 'Facebook'], ['instagram', 'Instagram'], ['linkedin', 'LinkedIn'], ['tiktok', 'TikTok'], ['youtube', 'YouTube'], ['x', 'X'], ['threads', 'Threads'],
  ['pinterest', 'Pinterest'], ['snapchat', 'Snapchat'], ['whatsapp', 'WhatsApp'], ['google_business', 'Google Business Profile']];
const SOCIAL_KEYS = new Set(SOCIAL.map(s => s[0]));
// RR-112 (S25-0364 to S25-0372): campaign types in the agreed order, matching the member app.
export const CAMPAIGN_TYPES: [string, string][] = [['product_launch', 'Product launch'], ['grand_opening', 'Grand opening'], ['business_introduction', 'Business introduction'],
  ['educational_video', 'Educational video'], ['event_promotion', 'Event promotion'], ['business_anniversary', 'Business anniversary'], ['community_initiative', 'Community initiative'],
  ['special_offer', 'Special offer'], ['new_service_announcement', 'New service announcement']];
const typeName = (k: string | null) => CAMPAIGN_TYPES.find(x => x[0] === k)?.[1] ?? null;

export async function SocialTab({ bizId, type }: { bizId: string; type?: string }) {
  const ty = type === 'none' || CAMPAIGN_TYPES.some(x => x[0] === type) ? type! : null;
  const back = `/portal/crm?tab=social${ty ? `&type=${ty}` : ''}`;
  const [camps, leads] = await Promise.all([api<{ campaigns: any[] }>(`/v1/crm/${bizId}/campaigns`), api<{ contacts: any[] }>(`/v1/crm/${bizId}/contacts?source=social&limit=100`)]);
  if (!camps.ok) return <ApiNotice error={camps} />;
  const social = camps.data.campaigns.filter(c => SOCIAL_KEYS.has(c.channel));
  const shown = ty ? social.filter(c => (ty === 'none' ? c.campaignType == null : c.campaignType === ty)) : social;
  const clicks = social.reduce((s, c) => s + c.clicks, 0), people = social.reduce((s, c) => s + c.uniqueDailyVisitors, 0), won = social.reduce((s, c) => s + c.leads, 0);
  return (
    <>
      <div className="grid g4" style={{ marginBottom: 18 }}>
        <Stat n={social.length} label="Social campaigns" gold /><Stat n={clicks} label="Link clicks (bots removed)" /><Stat n={people} label="Daily unique visitors" /><Stat n={won} label="Leads from campaigns" gold />
      </div>
      <div className="grid g2">
        <Act path={`/v1/crm/${bizId}/campaigns`} back={back} className="panel"><h2>New social campaign</h2>
          <p className="small muted">You get a tracked link with UTM tags. Post it on the platform yourself; clicks and leads are counted here.</p>
          <div className="grid g2"><Field label="Campaign name" name="name" required /><Pick label="Platform" name="channel" required options={SOCIAL} /></div>
          <label className="fld"><span>Campaign type</span><select name="campaignType" defaultValue=""><option value="">No type</option>{CAMPAIGN_TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <Field label="Where the link should go (https)" name="destinationUrl" type="url" required />
          <div className="grid g2"><Field label="Starts" name="startsOn" type="date" /><Field label="Ends" name="endsOn" type="date" /></div><Btn>Create tracked link</Btn></Act>
        <div className="panel"><h2>Social leads</h2>
          {!leads.ok ? <ApiNotice error={leads} /> : leads.data.contacts.length ? leads.data.contacts.slice(0, 20).map(c => (
            <div key={c.id} className="row"><div><b>{[c.firstName, c.lastName].filter(Boolean).join(' ') || c.email || c.phone}</b><div className="small muted">{c.sourceDetail ?? 'Social'} · added {dateParts(c.createdAt).long}</div></div>
              <span className="small muted">{c.emailOk ? 'Email allowed' : 'No permission'}</span></div>)) : <p className="muted">No social leads yet. Contacts tagged with the Social source appear here.</p>}
        </div>
      </div>
      <div className="panel"><h2>Campaign results</h2>
        <nav className="chips" aria-label="Campaign type" style={{ marginBottom: 12 }}>
          <a className="chip" aria-current={!ty ? 'true' : undefined} href="/portal/crm?tab=social">All types</a>
          {[...CAMPAIGN_TYPES, ['none', 'No type'] as [string, string]].map(([k, l]) => <a key={k} className="chip" aria-current={ty === k ? 'true' : undefined} href={`/portal/crm?tab=social&type=${k}`}>{l}</a>)}
        </nav>
        {!social.length ? <Empty title="No social campaigns yet" /> : !shown.length ? <Empty title="No campaigns of this type." /> : <div style={{ overflowX: 'auto' }}><table className="table"><thead><tr><th>Campaign</th><th>Platform</th><th>Tracked link</th><th>Clicks</th><th>Visitors</th><th>Leads</th><th>Status</th><th>Type</th></tr></thead>
          <tbody>{shown.map(c => <tr key={c.id} data-testid="social-campaign"><td>{c.name}{c.campaignType ? <> <Tag>{typeName(c.campaignType)}</Tag></> : null}</td><td>{SOCIAL.find(s => s[0] === c.channel)?.[1]}</td><td className="small">{c.trackedUrl ? <code>{c.trackedUrl}</code> : null}</td><td>{c.clicks}</td><td>{c.uniqueDailyVisitors}</td><td>{c.leads}</td><td><Tag>{human(c.status)}</Tag></td>
            <td><Act path={`/v1/crm/${bizId}/campaigns/${c.id}`} method="PATCH" back={back} inline><select name="campaignType" defaultValue={c.campaignType ?? 'none'} aria-label={`Type for ${c.name}`}>
              <option value="none">No type</option>{CAMPAIGN_TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select> <Btn kind="quiet">Save</Btn></Act></td></tr>)}</tbody></table></div>}
        <p className="small muted">Reach, impressions, followers, comments and direct messages need each platform connected through the hosted platform. None is connected, so those figures are not shown.</p>
      </div>
      <CrossPromotions bizId={bizId} back={back} />
    </>
  );
}

// ---------------------------------------------------------------- lead form builder
const TYPES: [string, string][] = [['text', 'Short text'], ['email', 'Email'], ['phone', 'Phone'], ['textarea', 'Long text'], ['select', 'Choice list'], ['checkbox', 'Checkbox'], ['date', 'Date']];
const MAPS: [string, string][] = [['first_name', 'First name'], ['last_name', 'Last name'], ['email', 'Email'], ['phone', 'Phone'], ['title', 'Job title'], ['birth_date', 'Birth date']];
const ROWS = 8;
const STARTER = [{ label: 'First name', type: 'text', mapTo: 'first_name', required: true }, { label: 'Last name', type: 'text', mapTo: 'last_name' }, { label: 'Email', type: 'email', mapTo: 'email', required: true },
  { label: 'Phone', type: 'phone', mapTo: 'phone' }, { label: 'How can we help', type: 'textarea' }];

async function createForm(form: FormData) {
  'use server';
  const bizId = String(form.get('businessId'));
  const fields: Record<string, unknown>[] = []; const used = new Set<string>();
  for (let i = 0; i < ROWS; i++) {
    const label = String(form.get(`label${i}`) ?? '').trim(); if (!label) continue;
    let key = label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').replace(/^(\d)/, 'f_$1').slice(0, 40) || `field_${i}`;
    if (!/^[a-z]/.test(key)) key = `f_${key}`.slice(0, 40);
    while (used.has(key)) key = `${key.slice(0, 36)}_${i}`; used.add(key);
    const type = String(form.get(`type${i}`) ?? 'text'), mapTo = String(form.get(`map${i}`) ?? '');
    const options = String(form.get(`options${i}`) ?? '').split(',').map(x => x.trim()).filter(Boolean).slice(0, 30);
    fields.push({ key, label, type, required: form.get(`req${i}`) === 'on', ...(mapTo ? { mapTo } : {}), ...(type === 'select' ? { options } : {}) });
  }
  const r = await api(`/v1/crm/${bizId}/forms`, { method: 'POST', body: { name: String(form.get('name') ?? '').trim(), kind: String(form.get('kind') ?? 'form'), fields, consentText: String(form.get('consentText') ?? '').trim() || undefined } });
  revalidatePath('/portal/crm');
  redirect(r.ok ? '/portal/crm?tab=forms&ok=1' : `/portal/crm?tab=forms&err=${encodeURIComponent(r.message ?? r.error)}`);
}

export async function FormsTab({ bizId }: { bizId: string }) {
  const r = await api<{ forms: { id: string; name: string; kind: string; status: string; fields: any[]; publicToken: string; submissions: number }[] }>(`/v1/crm/${bizId}/forms`);
  const site = process.env.SITE_URL ?? 'https://thenetdfw.com';
  return (
    <>
      <div className="panel"><h2>Your forms</h2>
        {!r.ok ? <ApiNotice error={r} /> : r.data.forms.length ? r.data.forms.map(f => (
          <div key={f.id} className="row"><div><b>{f.name}</b> <Tag>{human(f.kind)}</Tag> <Tag gold>{f.submissions} submissions</Tag>
            <div className="small muted">{f.fields.map(x => x.label).join(' · ')}</div><code className="small">{site}/f/{f.publicToken}</code></div>
            <a className="btn btn-line" href={`/f/${f.publicToken}`} target="_blank" rel="noopener noreferrer">Preview</a></div>
        )) : <p className="muted">No forms yet.</p>}
      </div>
      <form action={createForm} className="panel"><h2>Build a form</h2>
        <input type="hidden" name="businessId" value={bizId} />
        <div className="grid g2"><Field label="Form name" name="name" required /><Pick label="Type" name="kind" required options={[['form', 'Lead form'], ['survey', 'Survey']]} /></div>
        <p className="small muted">One field must map to Email or Phone so each submission can become a contact. Leave a row's label empty to skip it.</p>
        <div style={{ overflowX: 'auto' }}><table className="table builder"><thead><tr><th>Label</th><th>Type</th><th>Saves to</th><th>Required</th><th>Choices (comma separated)</th></tr></thead>
          <tbody>{Array.from({ length: ROWS }, (_, i) => { const s = STARTER[i]; return (
            <tr key={i}><td><input name={`label${i}`} defaultValue={s?.label ?? ''} aria-label={`Field ${i + 1} label`} /></td>
              <td><select name={`type${i}`} defaultValue={s?.type ?? 'text'} aria-label={`Field ${i + 1} type`}>{TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></td>
              <td><select name={`map${i}`} defaultValue={s?.mapTo ?? ''} aria-label={`Field ${i + 1} saves to`}><option value="">Answer only</option>{MAPS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></td>
              <td><input type="checkbox" name={`req${i}`} defaultChecked={!!s?.required} aria-label={`Field ${i + 1} required`} /></td>
              <td><input name={`options${i}`} aria-label={`Field ${i + 1} choices`} /></td></tr>); })}</tbody></table></div>
        <Field label="Consent wording shown above the submit button" name="consentText" type="textarea" rows={2} defaultValue="I agree to be contacted about my request." />
        <button className="btn btn-gold" style={{ marginTop: 10 }}>Create form</button>
      </form>
    </>
  );
}
