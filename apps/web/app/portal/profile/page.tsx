import Link from 'next/link';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { errorText, api } from '@/lib/api';
import { HANDLE_PLATFORMS } from '@/lib/handles';
import { portalContext, bizListed } from '@/lib/portal';
import { Title } from '@/components/portal/Title';
import { ApiNotice, Empty } from '@/components/Bits';
import { Act, Btn, Field, Pick, Flash, Tag, human } from '@/components/portal/Kit';
import type { SP } from '@/lib/portal';
import { TeamPanel } from './team';
import { PageCardsForm } from '@/components/PageCards';
import { SIZE_LABELS, AVAIL_LABELS, SCOPE_LABELS } from '@/lib/match-profile';

async function save(form: FormData) {
  'use server';
  const id = String(form.get('id'));
  const r = await api(`/v1/businesses/${id}`, { method: 'PATCH', body: { displayName: String(form.get('name')).slice(0, 160), city: String(form.get('city')).slice(0, 80), summary: String(form.get('summary')).slice(0, 2000), servicesText: String(form.get('services')).slice(0, 4000) } });
  revalidatePath('/portal/profile');
  // RR-196 (click test W-07): say whether the save worked.
  redirect(r.ok ? '/portal/profile?ok=1' : `/portal/profile?err=${encodeURIComponent(((r as any).error ? errorText(r as any) : (r as any).message) ?? 'That did not go through. Check what you entered and try again.')}`);
}

const SECTION_LABELS: Record<string, string> = { who_i_am: 'Who I am', how_started: 'How I started', why_started: 'Why I started', problem_solved: 'The problem I solve', products_services: 'Products and services',
  what_makes_different: 'What makes us different', accomplishments: 'Accomplishments', community_involvement: 'Community involvement', business_goals: 'Business goals', how_members_help_me: 'How members can help me', how_i_help_members: 'How I help members' };
const BUTTONS = ['contact', 'quote', 'meeting', 'products', 'refer', 'share', 'follow', 'story'];

export default async function Profile({ searchParams }: { searchParams: Promise<Awaited<SP> & { lang?: string }> }) {
  const sp = await searchParams;
  const lang: 'en' | 'es' = sp.lang === 'es' ? 'es' : 'en';
  const { me, biz } = await portalContext('/portal/profile');
  if (!biz) return (<><Title>My Profile</Title><Empty title="No business on your account yet" action={{ href: '/join', label: 'Apply for membership' }} /></>);
  const [b, pg, pj] = await Promise.all([api<any>(`/v1/businesses/by-slug/${biz.slug}`), api<any>(`/v1/pages/${biz.id}/edit`), api<{ projects: any[] }>(`/v1/pages/${biz.id}/projects`)]);
  const back = lang === 'es' ? '/portal/profile?lang=es' : '/portal/profile';
  return (
    <>
      <Title sub="This is what members and visitors see about your business. Saving updates your public member page at once." steps={['Fill in your business details.', 'Add a logo or photo.', 'Press Preview my page to see it as visitors do.']}>My Profile</Title>
      <p><Link className="btn btn-line" href="/portal/profile/preview" data-testid="preview-top">Preview my page</Link></p>
      <Flash sp={sp} />
      {!b.ok ? <ApiNotice error={b} /> : (
        <form action={save} className="panel">
          <input type="hidden" name="id" value={biz.id} />
          <div className="grid g2" style={{ gap: 12 }}>
            <div className="field"><label>Your name</label><input value={me.user.displayName} readOnly /></div>
            <div className="field"><label htmlFor="name">Business</label><input id="name" name="name" defaultValue={b.data.business.name} required /></div>
            <div className="field"><label htmlFor="city">City</label><input id="city" name="city" defaultValue={b.data.business.city ?? ''} /></div>
            <div className="field"><label>Email</label><input value={me.user.email} readOnly /></div>
          </div>
          <div className="field"><label htmlFor="summary">Your story</label><textarea id="summary" name="summary" defaultValue={b.data.business.summary ?? ''} maxLength={2000} /></div>
          <div className="field"><label htmlFor="services">Services</label><textarea id="services" name="services" defaultValue={b.data.business.services ?? ''} maxLength={4000} /></div>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}><button className="btn btn-gold">Save</button>{bizListed(biz) ? <Link className="btn btn-quiet" href={`/m/${biz.slug}`}>View my public page</Link> : null}</div>
        </form>
      )}
      {b.ok ? <Act path={`/v1/businesses/${biz.id}`} method="PATCH" back={back} className="panel"><h2 data-testid="match-profile">How other members find me</h2>
        <p className="small muted">Find me someone like this can filter members by these. Businesses that leave one blank show Not given and only appear when that filter is Any.</p>
        <div className="grid g2"><Pick label="Business size" name="businessSize" options={SIZE_LABELS} defaultValue={b.data.business.businessSize ?? ''} />
          <Pick label="Availability" name="availabilityStatus" options={AVAIL_LABELS} defaultValue={b.data.business.availabilityStatus ?? ''} /></div>
        <Field label="Referrals I want" name="referralPreferences" type="textarea" rows={2} defaultValue={b.data.business.referralPreferences ?? ''} />
        <div className="grid g2"><Field label="Service territory" name="serviceArea" defaultValue={b.data.business.serviceArea ?? ''} />
          <Pick label="Who I serve" name="serviceScope" options={SCOPE_LABELS} defaultValue={b.data.business.serviceScope ?? 'local'} /></div>
        <Field label="Professional qualifications" name="qualifications" type="textarea" rows={2} defaultValue={b.data.business.qualifications ?? ''} />
        <Btn kind="line">Save</Btn></Act> : null}
      {b.ok ? <Act path={`/v1/businesses/${biz.id}`} method="PATCH" back={back} className="panel"><h2 data-testid="social-links-form">Social links</h2>
        <p className="small muted">Links to your business pages, such as LinkedIn, Facebook or Instagram. Separate them with commas. Each must start with https://. Up to 8.</p>
        <Field label="Social links" name="socialLinks:a" defaultValue={(b.data.business.socialLinks ?? []).join(', ')} />
        <Btn kind="line">Save social links</Btn></Act> : null}
      {b.ok ? <Act path={`/v1/businesses/${biz.id}/social-handles`} method="PUT" back={back} className="panel"><h2 data-testid="social-handles-form">Social handles</h2>
        <p className="small muted">Your account names, so other members tag the right account when they share about you. Type them without the @. Leave a box empty to remove it.</p>
        <div className="grid g2">{HANDLE_PLATFORMS.map(([k, label]) => <Field key={k} label={`${label} handle`} name={k} defaultValue={b.data.business.socialHandles?.[k] ?? ''} placeholder={k === 'linkedin' ? 'company/your-business' : 'yourbusiness'} />)}</div>
        <Btn kind="line">Save handles</Btn></Act> : null}
      <PageCardsForm businessId={biz.id} back={back} />
      <TeamPanel bizId={biz.id} back={back} />
      {pg.ok ? <Story biz={biz} data={pg.data} back={back} lang={lang} pj={pj} /> : <ApiNotice error={pg} />}
    </>
  );
}

function Story({ biz, data, back, lang, pj }: { biz: { id: string; slug: string; membershipStatus?: string | null }; data: any; back: string; lang: "en" | "es"; pj: Awaited<ReturnType<typeof api<{ projects: any[] }>>> }) {
  const p = data.page ?? {};
  const live = p.status === 'published';
  const sec = (k: string) => data.sections.find((x: any) => x.section_key === k && x.locale === lang);
  const other = (k: string) => data.sections.find((x: any) => x.section_key === k && x.locale !== lang && x.body);
  return (
    <>
      <div className="grid g2">
        <Act path={`/v1/pages/${biz.id}`} method="PUT" back={back} className="panel"><h2>My story page</h2>
          <Field label="Tagline" name="tagline" defaultValue={p.tagline ?? ''} />
          <Field label={`Buttons on my page, separated by commas (${BUTTONS.join(', ')})`} name="buttons:a" defaultValue={(p.buttons ?? []).join(', ')} />
          <Pick label="Default language" name="defaultLocale" options={[['en', 'English'], ['es', 'Spanish']]} defaultValue={p.default_locale ?? 'en'} /><Btn kind="line">Save page settings</Btn></Act>
        <div className="panel"><h2>Publish and share</h2><p className="small">Status: <Tag gold={live}>{live ? 'Published' : 'Not published'}</Tag></p>
          <div className="btns"><Act path={`/v1/pages/${biz.id}/publish`} back={back} bools={live ? ['publish'] : []}>{live ? null : <input type="hidden" name="publish:b" value="true" />}<Btn>{live ? 'Unpublish my page' : 'Publish my page'}</Btn></Act>
            {bizListed(biz) ? <a className="btn btn-line" href={`/api/pages/${biz.id}/qr`}>Download my QR code</a> : null}{bizListed(biz) ? <a className="btn btn-quiet" href={`/m/${biz.slug}`}>View my page</a> : null}
            <Link className="btn btn-line" href={`/portal/profile/preview${lang === 'es' ? '?lang=es' : ''}`} data-testid="preview-page">Preview my page</Link></div>
          {bizListed(biz) ? null : <p className="small muted" style={{ marginTop: 10 }}>Your public page goes live once your membership is in good standing. Until then it is not shown to visitors, even when published.</p>}</div>
      </div>
      <div className="panel"><h2>Story sections</h2><p className="small muted">Write each part in your own words, in English and in Spanish. Sections left empty are not shown.</p>
        <div className="chips" style={{ margin: '10px 0' }}><a className="chip" aria-current={lang === 'en' ? 'true' : undefined} href="/portal/profile">English</a><a className="chip" aria-current={lang === 'es' ? 'true' : undefined} href="/portal/profile?lang=es">Español</a></div>
        <p className="small"><b>{lang === 'es' ? 'Editing the Spanish version' : 'Editing the English version'}</b></p>
        {data.sectionKeys.map((k: string) => { const s = sec(k); return (
          <details key={k} className="row" style={{ display: 'block' }}><summary><b>{SECTION_LABELS[k] ?? human(k)}</b> {s?.body ? <Tag gold>{human(s.visibility)}</Tag> : <Tag>Empty</Tag>}</summary>
            {other(k) ? <p className="small muted">{lang === 'es' ? 'English version' : 'Spanish version'}: {other(k).body}</p> : null}
            <Act path={`/v1/pages/${biz.id}/sections/${k}`} method="PUT" back={back}><input type="hidden" name="locale" value={lang} /><Field label={lang === 'es' ? 'Text in Spanish' : 'Text in English'} name="body" type="textarea" rows={5} defaultValue={s?.body ?? ''} />
              <Pick label="Who can read it" name="visibility" options={[['public', 'Everyone'], ['members', 'Members only'], ['private', 'Only me']]} required defaultValue={s?.visibility ?? 'public'} /><Btn kind="line">Save section</Btn></Act></details>); })}</div>
      <div className="grid g2">
        <div className="panel"><h2>Testimonials</h2>{data.testimonials.length ? data.testimonials.map((x: any) => <div key={x.id} className="row" style={{ display: 'block' }}><b>{x.giver_name}</b> <Tag gold={x.status === 'approved'}>{human(x.status)}</Tag><p className="small">{x.body}</p></div>) : <p className="muted">No testimonials yet.</p>}</div>
        <Act path={`/v1/pages/${biz.id}/testimonials`} back={back} className="panel"><h2>Add a testimonial</h2>
          <div className="grid g2"><Field label="Name of the person" name="giverName" required /><Pick label="Relationship" name="relationship" options={['customer', 'client', 'partner', 'member', 'employee', 'other'].map(k => [k, human(k)] as [string, string])} required /></div>
          <Field label="What they said" name="body" type="textarea" rows={3} required /><Field label="Any material connection, such as a discount or family tie" name="materialConnection" />
          <div className="grid g2"><Field label="Date received" name="receivedAt" type="date" required /><Field label="How they gave permission to publish it" name="consentEvidence" required /></div>
          <p className="small muted">Testimonials are reviewed before they appear and must be real. Material connections are disclosed under the FTC Endorsement Guides, 16 CFR Part 255.</p><Btn kind="line">Submit for review</Btn></Act>
      </div>
      <div className="grid g2" id="portfolio">
        <div className="panel"><h2>Portfolio and completed projects</h2>{!pj.ok ? <ApiNotice error={pj} /> : pj.data.projects.length ? pj.data.projects.map((x: any) => (
          <details key={x.id} className="row" style={{ display: 'block' }}><summary><b>{x.title}</b> <Tag gold={x.visibility === 'public'}>{x.visibility === 'public' ? 'Everyone' : x.visibility === 'members' ? 'Members only' : 'Only my business'}</Tag></summary>
            <p className="small">{x.summary}</p>
            <Act path={`/v1/pages/${biz.id}/projects/${x.id}`} method="PUT" back={back + '#portfolio'} bools={['clientConsent']}>
              <Field label="Project name" name="title" defaultValue={x.title} required /><Field label="What you did" name="summary" type="textarea" rows={3} defaultValue={x.summary} required />
              <div className="grid g2"><Field label="Completed on" name="completedOn" type="date" defaultValue={x.completedOn ? String(x.completedOn).slice(0, 10) : ''} /><Field label="City" name="city" defaultValue={x.city ?? ''} /></div>
              <div className="grid g2"><Field label="Client name" name="clientName" defaultValue={x.clientName ?? ''} /><Field label="Project link" name="link" type="url" defaultValue={x.link ?? ''} /></div>
              <label className="check"><input type="checkbox" name="clientConsent:b" value="true" defaultChecked={x.clientConsent} /> The client agreed to be named</label>
              <Pick label="Who can see it" name="visibility" options={[['public', 'Everyone'], ['members', 'Members only'], ['private', 'Only my business']]} defaultValue={x.visibility} required />
              <Field label="Order on the page" name="sort:n" type="number" defaultValue={x.sort} min={0} max={999} /><Btn kind="line">Save project</Btn></Act>
            <Act path={`/v1/pages/${biz.id}/projects/${x.id}`} method="DELETE" back={back + '#portfolio'} inline><Btn kind="quiet">Remove project</Btn></Act></details>))
          : <p className="muted">No projects yet. Add your first completed project.</p>}</div>
        <Act path={`/v1/pages/${biz.id}/projects`} back={back + '#portfolio'} bools={['clientConsent']} className="panel"><h2>Add a project</h2>
          <Field label="Project name" name="title" required /><Field label="What you did" name="summary" type="textarea" rows={3} required />
          <div className="grid g2"><Field label="Completed on" name="completedOn" type="date" /><Field label="City" name="city" /></div>
          <div className="grid g2"><Field label="Client name" name="clientName" /><Field label="Project link" name="link" type="url" /></div>
          <label className="check"><input type="checkbox" name="clientConsent:b" value="true" /> The client agreed to be named</label>
          <Pick label="Who can see it" name="visibility" options={[['public', 'Everyone'], ['members', 'Members only'], ['private', 'Only my business']]} defaultValue="public" required />
          <p className="small muted">A client is shown on your page only when you record that the client agreed to be named.</p><Btn kind="line">Add project</Btn></Act>
      </div>
    </>
  );
}
