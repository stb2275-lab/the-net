import { revalidatePath } from 'next/cache';
import Link from 'next/link';
import { api } from '@/lib/api';
import { portalContext } from '@/lib/portal';
import { dateParts, money } from '@/lib/format';
import { Stat, Title } from '@/components/portal/Title';
import { ApiNotice, Empty } from '@/components/Bits';
import { Tabs, Flash, Act, Btn, Hidden } from '@/components/portal/Kit';
import { SocialTab, FormsTab } from './tabs';
import { OfficeTab } from './office';
import { TextTab } from './texts';
import { MarketingTab } from './marketing';
import { ReferralTab } from './referral';
import { TexasTab } from './texas';
import { ContactDetail } from './contact';
import { DealsTab } from './deals';
import { ReportsTab } from './reports';
import { AppointmentsTab } from './appointments';
import { TicketsTab } from './tickets';
import { LeadershipPanel } from '../leadership/panel';

const SOURCE_LABELS: [string, string][] = [['manual', 'Added by hand'], ['import', 'Import'], ['referral', 'Referral'], ['event', 'Event'], ['directory', 'Directory'], ['storefront', 'Storefront'],
  ['spotlight', 'Spotlight'], ['social', 'Social'], ['qr', 'QR code'], ['matchmaker', 'Matchmaking'], ['email_campaign', 'Email campaign'], ['website', 'Website'], ['bring_three', 'Bring Three'],
  ['bid', 'Bid'], ['grant', 'Grant'], ['sponsor', 'Sponsor'], ['other', 'Other']];

async function addContact(form: FormData) {
  'use server';
  const b = String(form.get('businessId'));
  const v = (k: string) => { const x = String(form.get(k) ?? '').trim(); return x || undefined; };
  await api(`/v1/crm/${b}/contacts`, { method: 'POST', body: { firstName: v('firstName'), lastName: v('lastName'), email: v('email'), phone: v('phone'), source: 'manual',
    emailOk: form.get('emailOk') === 'on', smsOk: form.get('smsOk') === 'on' } });
  revalidatePath('/portal/crm');
}
async function addTask(form: FormData) {
  'use server';
  const title = String(form.get('title') ?? '').trim();
  if (title) await api(`/v1/crm/${String(form.get('businessId'))}/tasks`, { method: 'POST', body: { title } });
  revalidatePath('/portal/crm');
}
async function doneTask(form: FormData) {
  'use server';
  await api(`/v1/crm/${String(form.get('businessId'))}/tasks/${String(form.get('id'))}`, { method: 'PATCH', body: { status: 'done' } });
  revalidatePath('/portal/crm');
}

export default async function Crm({ searchParams }: { searchParams: Promise<{ q?: string; tab?: string; err?: string; ok?: string; msg?: string; month?: string; contact?: string; pipelineId?: string; tag?: string; source?: string; segment?: string }> }) {
  const { biz } = await portalContext('/portal/crm');
  const sp0 = await searchParams;
  // Administrators who can message members get the Member messages tab, with or without a business of their own.
  const office = await api<any>('/v1/admin-messages/audience-options');
  const site = (process.env.SITE_URL ?? 'https://thenetdfw.com').replace(/\/$/, '');
  const officeTab: [string, string][] = office.ok ? [['office', 'Member messages'], ['texts', 'Member texts']] : [];
  const leader = await api<{ leader: boolean }>('/v1/leadership/me');
  const leaderTab: [string, string][] = leader.ok && leader.data.leader ? [['leadership', 'Leadership']] : [];
  if (sp0.tab === 'referral') return (<><Title sub="Office view in the CRM: the new members each member brought in, and how the referral leader highlighted at events is chosen.">CRM</Title><Flash sp={sp0} />
    {biz ? <Tabs base="/portal/crm" current="referral" tabs={[['contacts', 'Contacts and deals'], ['deals', 'Deal pipeline'], ['appointments', 'Appointments'], ['tickets', 'Support tickets'], ['reports', 'Reports'], ['social', 'Social'], ['marketing', 'Marketing'], ['forms', 'Lead forms'], ['texas', 'Texas businesses'], ['referral', 'Referral tracking'], ...officeTab, ...leaderTab]} /> : null}
    <ReferralTab bizId={biz?.id ?? null} bizSlug={biz?.slug ?? null} month={(sp0 as any).month} site={site} /></>);
  if (sp0.tab === 'leadership') return (<><Title sub="Private mail between THE NET leaders, with email buttons for your own email program.">CRM</Title><Flash sp={sp0} />
    {biz ? <Tabs base="/portal/crm" current="leadership" tabs={[['contacts', 'Contacts and deals'], ['deals', 'Deal pipeline'], ['appointments', 'Appointments'], ['tickets', 'Support tickets'], ['reports', 'Reports'], ['social', 'Social'], ['marketing', 'Marketing'], ['forms', 'Lead forms'], ['texas', 'Texas businesses'], ['referral', 'Referral tracking'], ...officeTab, ...leaderTab]} /> : null}
    <LeadershipPanel base="/portal/crm?tab=leadership" sp={sp0 as any} /></>);
  if (office.ok && sp0.tab === 'texts') return (<><Title sub="Text messages to members about updates and events, in test mode. Nothing is sent.">CRM</Title><Flash sp={sp0} />
    {biz ? <Tabs base="/portal/crm" current="texts" tabs={[['contacts', 'Contacts and deals'], ['deals', 'Deal pipeline'], ['appointments', 'Appointments'], ['tickets', 'Support tickets'], ['reports', 'Reports'], ['social', 'Social'], ['marketing', 'Marketing'], ['forms', 'Lead forms'], ['texas', 'Texas businesses'], ['referral', 'Referral tracking'], ...officeTab, ...leaderTab]} /> : <Tabs base="/portal/crm" current="texts" tabs={officeTab} />}<TextTab options={office.data} /></>);
  if (office.ok && (sp0.tab === 'office' || !biz)) return (<><Title sub="Messages from the office to members, delivered in THE NET with replies back to you. No limit on how many members you reach.">CRM</Title><Flash sp={sp0} />
    {biz ? <Tabs base="/portal/crm" current="office" tabs={[['contacts', 'Contacts and deals'], ['deals', 'Deal pipeline'], ['appointments', 'Appointments'], ['tickets', 'Support tickets'], ['reports', 'Reports'], ['social', 'Social'], ['marketing', 'Marketing'], ['forms', 'Lead forms'], ['texas', 'Texas businesses'], ['referral', 'Referral tracking'], ...officeTab, ...leaderTab]} /> : null}<OfficeTab options={office.data} msg={sp0.msg} /></>);
  if (!biz) return (<><Title>CRM</Title><Empty title="Add your business first" action={{ href: '/join', label: 'Apply for membership' }}>The CRM belongs to a business on your account.</Empty></>);
  const sp = await searchParams;
  const { q = '' } = sp;
  const tab = sp.tab ?? 'contacts';
  const tabs = <Tabs base="/portal/crm" current={tab} tabs={[['contacts', 'Contacts and deals'], ['deals', 'Deal pipeline'], ['appointments', 'Appointments'], ['tickets', 'Support tickets'], ['reports', 'Reports'], ['social', 'Social'], ['marketing', 'Marketing'], ['forms', 'Lead forms'], ['texas', 'Texas businesses'], ['referral', 'Referral tracking'], ...officeTab, ...leaderTab]} />;
  if (sp.contact && tab === 'contacts') return <><Title sub={`Your private customer list for ${biz.name}. One contact, everything logged with them, and their follow-ups.`}>CRM</Title><Flash sp={sp} />{tabs}<ContactDetail bizId={biz.id} id={sp.contact} /></>;
  if (tab === 'deals') return <><Title sub={`Your private customer list for ${biz.name}. Deals by stage: add one, move it along, and see open value.`}>CRM</Title><Flash sp={sp} />{tabs}<DealsTab bizId={biz.id} pipelineId={sp.pipelineId} /></>;
  if (tab === 'tickets') return <><Title sub={`Your private customer list for ${biz.name}. Customer support tickets on your contacts.`}>CRM</Title><Flash sp={sp} />{tabs}<TicketsTab bizId={biz.id} view={(sp as any).view} /></>;
  if (tab === 'appointments') return <><Title sub={`Your private customer list for ${biz.name}. Appointments with your contacts, in Central time.`}>CRM</Title><Flash sp={sp} />{tabs}<AppointmentsTab bizId={biz.id} when={(sp as any).when} /></>;
  if (tab === 'reports') return <><Title sub={`Your private customer list for ${biz.name}. Lead conversion, follow-up activity, deal value estimates and customer retention.`}>CRM</Title><Flash sp={sp} />{tabs}<ReportsTab bizId={biz.id} /></>;
  if (tab === 'marketing') return <><Title sub={`Your private customer list for ${biz.name}. What each campaign brought in, what it cost, and your monthly plan.`}>CRM</Title><Flash sp={sp} />{tabs}<MarketingTab bizId={biz.id} /></>;
  if (tab === 'social') return <><Title sub={`Your private customer list for ${biz.name}. Campaign links, social leads and results.`}>CRM</Title><Flash sp={sp} />{tabs}<SocialTab bizId={biz.id} type={(sp as any).type} /></>;
  if (tab === 'texas') return <><Title sub={`Your private customer list for ${biz.name}. Load a Texas business list, choose businesses by county, city, ZIP, industry or region, then add them to Prospecting or download them.`}>CRM</Title><Flash sp={sp} />{tabs}<TexasTab bizId={biz.id} sp={sp as any} /></>;
  if (tab === 'forms') return <><Title sub={`Your private customer list for ${biz.name}. Build a form, share its link, and every submission becomes a contact.`}>CRM</Title><Flash sp={sp} />{tabs}<FormsTab bizId={biz.id} /></>;
  const base = `/v1/crm/${biz.id}`;
  const canSpot = await api<{ manage: boolean }>('/v1/spotlight/features/can');
  const spot = canSpot.ok && canSpot.data.manage;
  // RR-77 (S25-0430): a search by text, tag and source can be saved as a named segment and reopened from its chip.
  const tag = String(sp.tag ?? ''); const source = String(sp.source ?? ''); const segment = String(sp.segment ?? '');
  const qs = new URLSearchParams(); if (q) qs.set('q', q); if (tag) qs.set('tag', tag); if (source) qs.set('source', source); if (segment) qs.set('segment', segment);
  const cq = new URLSearchParams({ limit: '50' }); if (q) cq.set('q', q); if (tag) cq.set('tag', tag); if (source) cq.set('source', source); if (segment) cq.set('segmentId', segment);
  const [contacts, opps, tasks, camps, segs] = await Promise.all([
    api<{ contacts: any[] }>(`${base}/contacts?${cq}`),
    api<{ opportunities: any[] }>(`${base}/opportunities?status=open`),
    api<{ tasks: any[] }>(`${base}/tasks`),
    api<{ campaigns: { id: string; name: string }[] }>(`${base}/campaigns`),
    api<{ segments: { id: string; name: string; contactCount: number; filter: Record<string, string> }[] }>(`${base}/segments`),
  ]);
  const segments = segs.ok ? segs.data.segments : [];
  const activeSeg = segments.find(x => x.id === segment);
  const filtered = Boolean(q || tag || source || segment);
  // RR-56 (MT-0007): contacts and deals are assigned to a campaign on their own rows; a deal without its own campaign follows its contact.
  const campaigns = camps.ok ? camps.data.campaigns : [];
  const back = `/portal/crm${qs.size ? `?${qs}` : ''}`;
  const openValue = opps.ok ? opps.data.opportunities.reduce((s, o) => s + (o.valueCents ?? 0), 0) : 0;
  return (
    <>
      <Title sub={`Your private customer list for ${biz.name}. Contacts, deals and follow-ups.`}>CRM</Title>
      <Flash sp={sp0} />
      {tabs}
      <div className="grid g4" style={{ marginBottom: 20 }}>
        <Stat n={contacts.ok ? contacts.data.contacts.length : '—'} label={filtered ? 'Matching contacts' : 'Recent contacts'} />
        <Stat n={opps.ok ? opps.data.opportunities.length : '—'} label="Open deals" gold />
        <Stat n={opps.ok ? money(openValue) : '—'} label="Open deal value (estimate)" />
        <Stat n={tasks.ok ? tasks.data.tasks.length : '—'} label="Open tasks" gold />
      </div>
      <div className="grid g2">
        <div className="panel">
          <h2>Contacts</h2>
          {segments.length ? <div className="small" style={{ marginBottom: 8, display: 'flex', flexWrap: 'wrap', gap: 6 }} data-testid="segments">Segments:
            {segments.map(x => <Link key={x.id} data-testid="segment-chip" data-active={x.id === segment ? '1' : '0'} className={x.id === segment ? 'btn btn-gold' : 'btn btn-line'} href={`/portal/crm?segment=${x.id}`}>{x.name} ({x.contactCount})</Link>)}
            {segment ? <Link href="/portal/crm" className="btn btn-quiet">Show all</Link> : null}</div> : null}
          {activeSeg ? <div className="small muted" style={{ marginBottom: 8 }} data-testid="segment-active">Showing segment <b>{activeSeg.name}</b>: {[activeSeg.filter.q && `text "${activeSeg.filter.q}"`, activeSeg.filter.tag && `tag ${activeSeg.filter.tag}`, activeSeg.filter.source && `source ${activeSeg.filter.source.replace(/_/g, ' ')}`].filter(Boolean).join(', ')}
            {' '}<Act path={`${base}/segments/${activeSeg.id}`} method="DELETE" back="/portal/crm" inline><Btn kind="quiet">Delete segment</Btn></Act></div> : null}
          <form className="search" action="/portal/crm" style={{ marginBottom: 10, flexWrap: 'wrap' }}><input name="q" defaultValue={q} placeholder="Search name, email or company" aria-label="Search contacts" />
            <input name="tag" defaultValue={tag} placeholder="Tag" aria-label="Tag" style={{ maxWidth: 120 }} />
            <select name="source" defaultValue={source} aria-label="Source"><option value="">Any source</option>{SOURCE_LABELS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            <button className="btn btn-line">Search</button></form>
          {(q || tag || source) && !segment ? <Act path={`${base}/segments`} back={back} className="row" ><input name="name" required maxLength={80} placeholder="Segment name" aria-label="Segment name" />
            {q ? <Hidden name="filter.q" value={q} /> : null}{tag ? <Hidden name="filter.tag" value={tag} /> : null}{source ? <Hidden name="filter.source" value={source} /> : null}
            <Btn kind="line">Save this search as a segment</Btn></Act> : null}
          {!contacts.ok ? <ApiNotice error={contacts} /> : contacts.data.contacts.length ? contacts.data.contacts.map(c => (
            <div key={c.id} className="row"><div><Link href={`/portal/crm?contact=${c.id}`} data-testid="contact-link"><b>{[c.firstName, c.lastName].filter(Boolean).join(' ') || c.email || c.phone}</b></Link>
              <div className="small muted">{[c.companyName, c.email, c.phone].filter(Boolean).join(' · ')}</div></div>
              {campaigns.length ? <Act path={`${base}/contacts/${c.id}`} method="PATCH" back={back} inline><label className="small" data-contact-campaign={c.id}>Campaign <select name="sourceDetail" aria-label="Campaign for this contact" defaultValue={String(c.sourceDetail ?? '').startsWith('campaign:') ? c.sourceDetail : ''}>
                <option value="" disabled>Choose</option>{campaigns.map(x => <option key={x.id} value={`campaign:${x.id}`}>{x.name}</option>)}</select></label> <Btn kind="quiet">Save</Btn></Act> : null}
              <span className="small muted">{c.doNotContact ? 'Do not contact' : c.emailOk ? 'Email allowed' : 'No permission'}{spot && c.linkedBusinessId ? <> · <Link data-testid="make-spotlight" href={`/portal/admin?tab=spotlight&business=${c.linkedBusinessId}`}>Make Spotlight of the Month</Link></> : null}</span></div>
          )) : <p className="muted">No contacts yet.</p>}
        </div>
        <form action={addContact} className="panel">
          <h2>Add a contact</h2>
          <input type="hidden" name="businessId" value={biz.id} />
          <div className="grid g2"><input name="firstName" placeholder="First name" aria-label="First name" /><input name="lastName" placeholder="Last name" aria-label="Last name" /></div>
          <div className="grid g2" style={{ marginTop: 8 }}><input name="email" type="email" placeholder="Email" aria-label="Email" /><input name="phone" placeholder="Phone" aria-label="Phone" /></div>
          <label className="small" style={{ display: 'block', marginTop: 10 }}><input type="checkbox" name="emailOk" /> This person agreed to receive email</label>
          <label className="small" style={{ display: 'block', marginTop: 4 }}><input type="checkbox" name="smsOk" /> This person agreed to receive texts</label>
          <button className="btn btn-gold" style={{ marginTop: 12 }}>Save contact</button>
        </form>
      </div>
      <div className="grid g2">
        <div className="panel">
          <h2>Open deals</h2>
          {!opps.ok ? <ApiNotice error={opps} /> : opps.data.opportunities.length ? opps.data.opportunities.slice(0, 20).map(o => (
            <div key={o.id} className="row"><div><b>{o.name}</b><div className="small muted">Stage {o.stage}{o.expectedClose ? ` · expected ${dateParts(o.expectedClose).long}` : ''}</div>
              {campaigns.length ? <Act path={`${base}/opportunities/${o.id}`} method="PATCH" back={back}><label className="small" data-deal-campaign={o.id}>Campaign <select name="campaignId" aria-label="Campaign for this deal" defaultValue={o.campaignId ?? 'none'}>
                <option value="none">Follows its contact</option>{campaigns.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label> <Btn kind="quiet">Save</Btn></Act> : null}</div><span>{o.valueCents != null ? money(o.valueCents) : ''}</span></div>
          )) : <p className="muted">No open deals.</p>}
        </div>
        <div className="panel">
          <h2>Tasks</h2>
          <form action={addTask} className="search" style={{ marginBottom: 10 }}><input type="hidden" name="businessId" value={biz.id} /><input name="title" placeholder="New task" aria-label="New task" /><button className="btn btn-line">Add</button></form>
          {!tasks.ok ? <ApiNotice error={tasks} /> : tasks.data.tasks.length ? tasks.data.tasks.slice(0, 20).map(t => (
            <div key={t.id} className="row"><div><b>{t.title}</b><div className="small muted">{t.dueAt ? `Due ${dateParts(t.dueAt).long}` : 'No due date'}{t.origin === 'workflow' ? ' · from an automation' : ''}</div></div>
              <form action={doneTask}><input type="hidden" name="businessId" value={biz.id} /><input type="hidden" name="id" value={t.id} /><button className="btn btn-quiet">Done</button></form></div>
          )) : <p className="muted">No open tasks.</p>}
        </div>
      </div>
      <p className="small muted">Automations for this CRM are under <Link href="/portal/workflows">Automations</Link>. Messages go out only to contacts who gave permission.</p>
    </>
  );
}
