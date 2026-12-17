import { revalidatePath } from 'next/cache';
import Link from 'next/link';
import { api } from '@/lib/api';
import { portalContext } from '@/lib/portal';
import { dateParts, money } from '@/lib/format';
import { Stat, Title } from '@/components/portal/Title';
import { ApiNotice, Empty } from '@/components/Bits';
import { Tabs, Flash, Act, Btn } from '@/components/portal/Kit';
import { SocialTab, FormsTab } from './tabs';
import { OfficeTab } from './office';
import { TextTab } from './texts';
import { MarketingTab } from './marketing';
import { ReferralTab } from './referral';
import { TexasTab } from './texas';
import { ContactDetail } from './contact';
import { DealsTab } from './deals';
import { LeadershipPanel } from '../leadership/panel';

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

export default async function Crm({ searchParams }: { searchParams: Promise<{ q?: string; tab?: string; err?: string; ok?: string; msg?: string; month?: string; contact?: string; pipelineId?: string }> }) {
  const { biz } = await portalContext('/portal/crm');
  const sp0 = await searchParams;
  // Administrators who can message members get the Member messages tab, with or without a business of their own.
  const office = await api<any>('/v1/admin-messages/audience-options');
  const site = (process.env.SITE_URL ?? 'https://thenetdfw.com').replace(/\/$/, '');
  const officeTab: [string, string][] = office.ok ? [['office', 'Member messages'], ['texts', 'Member texts']] : [];
  const leader = await api<{ leader: boolean }>('/v1/leadership/me');
  const leaderTab: [string, string][] = leader.ok && leader.data.leader ? [['leadership', 'Leadership']] : [];
  if (sp0.tab === 'referral') return (<><Title sub="New members each member brought in, and how the referral leader highlighted at events is chosen.">CRM</Title><Flash sp={sp0} />
    {biz ? <Tabs base="/portal/crm" current="referral" tabs={[['contacts', 'Contacts and deals'], ['deals', 'Deal pipeline'], ['social', 'Social'], ['marketing', 'Marketing'], ['forms', 'Lead forms'], ['texas', 'Texas businesses'], ['referral', 'Referral tracking'], ...officeTab, ...leaderTab]} /> : null}
    <ReferralTab bizId={biz?.id ?? null} bizSlug={biz?.slug ?? null} month={(sp0 as any).month} site={site} /></>);
  if (sp0.tab === 'leadership') return (<><Title sub="Private mail between THE NET leaders, with email buttons for your own email program.">CRM</Title><Flash sp={sp0} />
    {biz ? <Tabs base="/portal/crm" current="leadership" tabs={[['contacts', 'Contacts and deals'], ['deals', 'Deal pipeline'], ['social', 'Social'], ['marketing', 'Marketing'], ['forms', 'Lead forms'], ['texas', 'Texas businesses'], ['referral', 'Referral tracking'], ...officeTab, ...leaderTab]} /> : null}
    <LeadershipPanel base="/portal/crm?tab=leadership" sp={sp0 as any} /></>);
  if (office.ok && sp0.tab === 'texts') return (<><Title sub="Text messages to members about updates and events, in test mode. Nothing is sent.">CRM</Title><Flash sp={sp0} />
    {biz ? <Tabs base="/portal/crm" current="texts" tabs={[['contacts', 'Contacts and deals'], ['deals', 'Deal pipeline'], ['social', 'Social'], ['marketing', 'Marketing'], ['forms', 'Lead forms'], ['texas', 'Texas businesses'], ['referral', 'Referral tracking'], ...officeTab, ...leaderTab]} /> : <Tabs base="/portal/crm" current="texts" tabs={officeTab} />}<TextTab options={office.data} /></>);
  if (office.ok && (sp0.tab === 'office' || !biz)) return (<><Title sub="Messages from the office to members, delivered in THE NET with replies back to you. No limit on how many members you reach.">CRM</Title><Flash sp={sp0} />
    {biz ? <Tabs base="/portal/crm" current="office" tabs={[['contacts', 'Contacts and deals'], ['deals', 'Deal pipeline'], ['social', 'Social'], ['marketing', 'Marketing'], ['forms', 'Lead forms'], ['texas', 'Texas businesses'], ['referral', 'Referral tracking'], ...officeTab, ...leaderTab]} /> : null}<OfficeTab options={office.data} msg={sp0.msg} /></>);
  if (!biz) return (<><Title>CRM</Title><Empty title="Add your business first" action={{ href: '/join', label: 'Apply for membership' }}>The CRM belongs to a business on your account.</Empty></>);
  const sp = await searchParams;
  const { q = '' } = sp;
  const tab = sp.tab ?? 'contacts';
  const tabs = <Tabs base="/portal/crm" current={tab} tabs={[['contacts', 'Contacts and deals'], ['deals', 'Deal pipeline'], ['social', 'Social'], ['marketing', 'Marketing'], ['forms', 'Lead forms'], ['texas', 'Texas businesses'], ['referral', 'Referral tracking'], ...officeTab, ...leaderTab]} />;
  if (sp.contact && tab === 'contacts') return <><Title sub={`Private to ${biz.name}. One contact, everything logged with them, and their follow-ups.`}>CRM</Title><Flash sp={sp} />{tabs}<ContactDetail bizId={biz.id} id={sp.contact} /></>;
  if (tab === 'deals') return <><Title sub={`Private to ${biz.name}. Deals by stage: add one, move it along, and see open value.`}>CRM</Title><Flash sp={sp} />{tabs}<DealsTab bizId={biz.id} pipelineId={sp.pipelineId} /></>;
  if (tab === 'marketing') return <><Title sub={`Private to ${biz.name}. What each campaign brought in, what it cost, and your monthly plan.`}>CRM</Title><Flash sp={sp} />{tabs}<MarketingTab bizId={biz.id} /></>;
  if (tab === 'social') return <><Title sub={`Private to ${biz.name}. Campaign links, social leads and results.`}>CRM</Title><Flash sp={sp} />{tabs}<SocialTab bizId={biz.id} /></>;
  if (tab === 'texas') return <><Title sub={`Private to ${biz.name}. Load a Texas business list, choose businesses by county, city, ZIP, industry or region, then add them to Prospecting or download them.`}>CRM</Title><Flash sp={sp} />{tabs}<TexasTab bizId={biz.id} sp={sp as any} /></>;
  if (tab === 'forms') return <><Title sub={`Private to ${biz.name}. Build a form, share its link, and every submission becomes a contact.`}>CRM</Title><Flash sp={sp} />{tabs}<FormsTab bizId={biz.id} /></>;
  const base = `/v1/crm/${biz.id}`;
  const canSpot = await api<{ manage: boolean }>('/v1/spotlight/features/can');
  const spot = canSpot.ok && canSpot.data.manage;
  const [contacts, opps, tasks, camps] = await Promise.all([
    api<{ contacts: any[] }>(`${base}/contacts?limit=50${q ? `&q=${encodeURIComponent(q)}` : ''}`),
    api<{ opportunities: any[] }>(`${base}/opportunities?status=open`),
    api<{ tasks: any[] }>(`${base}/tasks`),
    api<{ campaigns: { id: string; name: string }[] }>(`${base}/campaigns`),
  ]);
  // RR-56 (MT-0007): contacts and deals are assigned to a campaign on their own rows; a deal without its own campaign follows its contact.
  const campaigns = camps.ok ? camps.data.campaigns : [];
  const back = `/portal/crm${q ? `?q=${encodeURIComponent(q)}` : ''}`;
  const openValue = opps.ok ? opps.data.opportunities.reduce((s, o) => s + (o.valueCents ?? 0), 0) : 0;
  return (
    <>
      <Title sub={`Private to ${biz.name}. Contacts, deals and follow-ups.`}>CRM</Title>
      <Flash sp={sp0} />
      {tabs}
      <div className="grid g4" style={{ marginBottom: 20 }}>
        <Stat n={contacts.ok ? contacts.data.contacts.length : '—'} label={q ? 'Matching contacts' : 'Recent contacts'} />
        <Stat n={opps.ok ? opps.data.opportunities.length : '—'} label="Open deals" gold />
        <Stat n={opps.ok ? money(openValue) : '—'} label="Open deal value (estimate)" />
        <Stat n={tasks.ok ? tasks.data.tasks.length : '—'} label="Open tasks" gold />
      </div>
      <div className="grid g2">
        <div className="panel">
          <h2>Contacts</h2>
          <form className="search" action="/portal/crm" style={{ marginBottom: 10 }}><input name="q" defaultValue={q} placeholder="Search name, email or company" aria-label="Search contacts" /><button className="btn btn-line">Search</button></form>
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
