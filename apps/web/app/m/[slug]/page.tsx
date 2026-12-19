import Link from 'next/link';
import { handleUrl, tagList } from '@/lib/handles';
import { notFound } from 'next/navigation';
import { api, currentUser } from '@/lib/api';
import { Act, Btn, Flash } from '@/components/portal/Kit';
import { initials } from '@/lib/format';
import { Icon } from '@/components/Icon';
import { StorefrontPanel } from '@/components/StorefrontPanel';
import { AskBusiness, AskSent } from '@/components/AskBusiness';
import { ViewBeacon } from '@/components/ViewBeacon';
import { StoryVideo } from '@/components/StoryVideo';
import { ShareBusiness } from '@/components/ShareBusiness';
import { pageMeta } from '@/lib/seo';
import { PageCards } from '@/components/PageCards';

export const dynamic = 'force-dynamic';
const BASE = process.env.SITE_URL ?? 'https://thenetdfw.com';

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const r = await api<any>(`/v1/businesses/by-slug/${encodeURIComponent(slug)}`, { auth: false });
  if (!r.ok) return { title: 'Member', robots: { index: false, follow: false } };
  const b = r.data.business;
  const where = [b.city, b.region].filter(Boolean).join(', ');
  return pageMeta(b.name, b.summary || `${b.name}${where ? ` in ${where}` : ''}, a member business of THE NET.`, `/m/${slug}`);
}

export default async function MemberPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { slug } = await params; const sp = await searchParams;
  if (!/^[a-z0-9-]{3,80}$/.test(slug)) notFound();
  // RR-158 (S25-0093): ?preview=1 shows the business team its page as it will look, published or not, including drafts, in English or
  // Spanish (lang=es). Anyone else gets the public page. The portal shows it at desktop and phone width (Preview my page).
  const meFirst = sp.preview === '1' ? await currentUser() : null;
  const pv = meFirst?.businesses.find(x => x.slug === slug);
  const [b, p] = pv
    ? await Promise.all([api<any>(`/v1/businesses/by-slug/${slug}`), api<any>(`/v1/pages/${pv.id}/preview?locale=${sp.lang === 'es' ? 'es' : 'en'}`)])
    : await Promise.all([api<any>(`/v1/businesses/by-slug/${slug}`, { auth: false }), api<any>(`/v1/pages/by-slug/${slug}`, { auth: false })]);
  if (!b.ok && b.status === 404) notFound();
  if (!b.ok) return <section className="section"><div className="wrap"><div className="notice">This member page cannot be loaded right now.</div></div></section>;
  const biz = b.data.business;
  const page = p.ok ? p.data : null;
  const story = page?.sections?.find((s: any) => s.key === 'story')?.body ?? biz.summary;
  const testimonials = page?.testimonials?.length ? page.testimonials : (b.data.testimonials ?? []);
  const me = await currentUser();
  const fs = await api<{ following: boolean; followers: number }>(`/v1/social/following?targetType=business&targetId=${biz.id}`, { auth: !!me });
  // RR-161 (LP-0028): who from other member businesses posted about this one.
  // Steven 19 Dec 2026: contact details and hours the business chose to show, for this viewer (everyone or members). No website link.
  const ct = await api<{ contact: { personName?: string; personTitle?: string; phone?: string; email?: string; address?: string; hours?: string } | null }>(`/v1/cards/page/${biz.id}`);
  const contact = ct.ok ? ct.data.contact : null;
  const fb = await api<{ total: number; people: { firstName: string; business: { name: string; slug: string } }[] }>(`/v1/businesses/${biz.id}/featured-by`, { auth: false });
  const following = fs.ok && fs.data.following; const followers = fs.ok ? fs.data.followers : null;
  const back = `/m/${slug}`;
  const signIn = (to: string) => (me ? to : `/login?next=${encodeURIComponent(to)}`);
  const qr = sp.src === 'qr'; const mine = !!me?.businesses.some(x => x.id === biz.id);
  // RR-121: the story video uploaded in the Storytelling Studio, when the page has one. No stand-in is shown without one.
  const videoId = page?.page?.introVideoAssetId as string | undefined;
  const video = videoId ? await api<any>(`/v1/media/${videoId}`, { auth: false }) : null;
  const videoUrl = video?.ok && video.data.kind === 'video' && video.data.url ? video.data.url as string : null;
  return (
    <section className="section">
      {mine || pv ? null : <ViewBeacon kind="profile" slug={slug} />}
      {pv ? <div className="wrap"><div className="notice" data-testid="page-preview-banner">Preview of your page{p.ok && p.data.page?.status === 'published' ? '' : '. It is not published yet, so visitors cannot see it'}.</div></div> : null}
      <div className="wrap profile">
        <div>
          {videoUrl ? <StoryVideo src={videoUrl} slug={mine ? undefined : slug} name={biz.name} poster={video?.ok ? video.data.thumbnailUrl : null} /> : null}
          {page?.sections?.filter((s: any) => s.key !== 'story').map((s: any) => (
            <div key={s.key} className="panel"><h2 style={{ textTransform: 'capitalize' }}>{s.key.replace(/_/g, ' ')}</h2><p style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{typeof s.body === 'string' ? s.body : s.body?.text ?? ''}</p></div>
          ))}
          <StorefrontPanel businessId={biz.id} name={biz.name} />
          {page?.projects?.length ? (
            <div className="panel"><h2>Portfolio and completed projects</h2>
              {page.projects.map((x: any) => <div key={x.id} className="row" style={{ display: 'block' }}><b>{x.title}</b>
                <div className="small muted">{[x.completedOn ? String(x.completedOn).slice(0, 7) : null, x.city, x.client].filter(Boolean).join(' · ')}</div>
                <p style={{ margin: '4px 0 0', whiteSpace: 'pre-wrap' }}>{x.summary}</p></div>)}
            </div>
          ) : null}
          {testimonials.length ? (
            <div className="panel"><h2>What clients say</h2>
              {testimonials.map((x: any) => <div key={x.id} className="row" style={{ display: 'block' }}><p style={{ margin: '0 0 4px' }}>{x.body}</p><span className="small muted">{x.name}{x.relationship ? `, ${x.relationship}` : ''}{x.materialConnection ? ` · ${x.materialConnection}` : ''}</span></div>)}
            </div>
          ) : null}
        </div>
        <aside>
          <div className="panel">
            <div className="member" style={{ marginBottom: 16 }}>
              <div className="avatar lg">{initials(biz.name)}</div>
              <div><h2 style={{ margin: 0 }}>{biz.name}</h2><div className="small muted">{[biz.city, biz.region].filter(Boolean).join(', ')}</div>
                {biz.verified ? <span className="tag gold" style={{ marginTop: 8 }}>Verified member</span> : null}{biz.incubatorGraduate ? <> <a className="tag gold" style={{ marginTop: 8 }} href="/incubator" data-testid="incubator-graduate">THE NET Incubator graduate</a></> : null}</div>
            </div>
            {story ? <p>{typeof story === 'string' ? story : story.text}</p> : null}
            {biz.services ? <p className="small muted">{biz.services}</p> : null}
            <Flash sp={(sp.asked ? {} : sp) as any} />
            <div className="row small" data-testid="follow-state">
              <span className="muted">{followers == null ? '' : `${followers} ${followers === 1 ? 'follower' : 'followers'}`}</span>
              {me ? <Act path="/v1/social/follow" back={back} inline><input type="hidden" name="targetType" value="business" /><input type="hidden" name="targetId" value={biz.id} />
                <input type="hidden" name="follow:b" value={following ? 'false' : 'true'} /><Btn>{following ? 'Following' : 'Follow'}</Btn></Act>
                : <Link className="btn btn-line" href={`/login?next=${encodeURIComponent(back)}`}>Follow</Link>}
            </div>
            <div className="contact-grid">
              {/* Steven 19 Dec 2026: visitors stay on THE NET. No links out to the member's own website or booking page; requests come through the form on this page. */}
              {mine ? null : <a className="btn btn-gold btn-block" href="#ask" data-testid="request-booking"><Icon name="calendar" size={16} />Request a quote or booking</a>}
              <Link className="btn btn-quiet btn-block" href="/login?next=/portal/database"><Icon name="mail" size={16} />Message</Link>
              <Link className="btn btn-quiet btn-block" href="/login?next=/portal/interviews"><Icon name="mic" size={16} />Book me on a podcast</Link>
              <Link className="btn btn-line btn-block" href={`/like-this?kind=business&id=${biz.id}`}><Icon name="members" size={16} />Find me someone like this</Link>
              {/* RR-123 (S25-0100, S25-0101, S25-0211): refer, share and connect. Signed-out visitors sign in first and land on the filled-in form. */}
              {mine ? null : <Link className="btn btn-gold btn-block" data-testid="connect-business" href={signIn(`/portal/introductions?tab=ask&to=${biz.id}`)}><Icon name="members" size={16} />Connect With This Business</Link>}
              {mine ? null : <Link className="btn btn-line btn-block" data-testid="refer-business" href={signIn(`/portal/referrals?tab=new&to=${biz.id}`)}><Icon name="arrow" size={16} />Refer My Business</Link>}
              <ShareBusiness url={`${BASE}/m/${biz.slug}`} name={biz.name} />
            </div>
            {contact && Object.keys(contact).length ? <dl className="bcard-fields" data-testid="page-contact">
              {contact.personName ? <div><dt>Contact</dt><dd>{contact.personName}{contact.personTitle ? `, ${contact.personTitle}` : ''}</dd></div> : null}
              {contact.phone ? <div><dt>Phone</dt><dd><a href={`tel:${contact.phone.replace(/[^0-9+]/g, '')}`}>{contact.phone}</a></dd></div> : null}
              {contact.email ? <div><dt>Email</dt><dd><a href={`mailto:${contact.email}`}>{contact.email}</a></dd></div> : null}
              {contact.address ? <div><dt>Address</dt><dd>{contact.address}</dd></div> : null}
              {contact.hours ? <div><dt>Hours</dt><dd data-testid="page-hours">{contact.hours}</dd></div> : null}
            </dl> : null}
            {tagList(biz.socialHandles).length ? <p className="small" data-testid="social-handles">Tag us: {tagList(biz.socialHandles).map((x, i) => <span key={x.platform}>{i ? ' · ' : ''}<a href={handleUrl(x.platform, biz.socialHandles[x.platform])} rel="noopener noreferrer nofollow" target="_blank">{x.label} {x.tag}</a></span>)}</p> : null}
            {biz.socialLinks?.length ? <p className="small" data-testid="social-links">{biz.socialLinks.map((u: string, i: number) => <span key={u}>{i ? ' · ' : ''}<a href={u} rel="noopener noreferrer nofollow" target="_blank">{new URL(u).hostname.replace(/^www\./, '')}</a></span>)}</p> : null}
          </div>
          <PageCards businessId={biz.id} name={biz.name} />
          {(b.data.verifiedCredentials ?? []).length ? <div className="panel" data-testid="verified-credentials"><h2>Checked credentials</h2>
            <p className="small muted">THE NET checked each of these with the issuer or the document. A check is good through the date shown.</p>
            {b.data.verifiedCredentials.map((c: any) => <p key={c.id} data-testid="verified-credential"><b>{c.kind}</b><br /><span className="small">{c.issuer}{c.jurisdiction ? `, ${c.jurisdiction}` : ''}{c.scope ? `. ${c.scope}` : ''}. Checked through {c.validUntil}.</span></p>)}</div> : null}
          {fb.ok && fb.data.total > 0 ? (
            <div className="panel" data-testid="featured-by"><h2>Featured by</h2>
              <p className="small muted">Members who posted about {biz.name}.</p>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {fb.data.people.map((x, i) => <Link key={i} href={`/m/${x.business.slug}`} className="chip" data-testid="featured-by-pill" title={x.business.name} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <span className="avatar" style={{ width: 24, height: 24, fontSize: 11 }}>{initials(x.firstName)}</span>{x.firstName}</Link>)}
                {fb.data.total > fb.data.people.length ? <span className="chip" data-testid="featured-by-more">+ {fb.data.total - fb.data.people.length} more</span> : null}
              </div>
            </div>
          ) : null}
          {mine ? null : sp.asked ? <AskSent name={biz.name} /> : <div id="ask"><AskBusiness name={biz.name} slug={slug} via={qr ? 'qr' : undefined}
            back={qr ? `${back}?src=qr` : back} done={`${back}?asked=1`} /></div>}
          <div className="panel" style={{ background: 'var(--emerald-900)', color: 'var(--ivory-100)', borderColor: 'var(--gold-500)' }}>
            <div className="eyebrow">At the exhibit table</div>
            <p className="small" style={{ color: 'var(--ivory-200)' }}>This page is the QR code target for the member banner and table.</p>
            <p className="small" style={{ margin: 0, color: 'var(--gold-300)' }}>{BASE.replace(/^https?:\/\//, '')}/m/{biz.slug}</p>
          </div>
        </aside>
      </div>
    </section>
  );
}
