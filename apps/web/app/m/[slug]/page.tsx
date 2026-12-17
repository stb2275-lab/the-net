import Link from 'next/link';
import { notFound } from 'next/navigation';
import { api } from '@/lib/api';
import { initials } from '@/lib/format';
import { Icon } from '@/components/Icon';

export const dynamic = 'force-dynamic';
const BASE = process.env.SITE_URL ?? 'https://thenetdfw.com';

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const r = await api<any>(`/v1/businesses/by-slug/${encodeURIComponent(slug)}`, { auth: false });
  return { title: r.ok ? r.data.business.name : 'Member' };
}

export default async function MemberPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!/^[a-z0-9-]{3,80}$/.test(slug)) notFound();
  const [b, p] = await Promise.all([api<any>(`/v1/businesses/by-slug/${slug}`, { auth: false }), api<any>(`/v1/pages/by-slug/${slug}`, { auth: false })]);
  if (!b.ok && b.status === 404) notFound();
  if (!b.ok) return <section className="section"><div className="wrap"><div className="notice">This member page cannot be loaded right now.</div></div></section>;
  const biz = b.data.business;
  const page = p.ok ? p.data : null;
  const story = page?.sections?.find((s: any) => s.key === 'story')?.body ?? biz.summary;
  const testimonials = page?.testimonials ?? [];
  return (
    <section className="section">
      <div className="wrap profile">
        <div>
          <div className="frame" style={{ marginBottom: 20 }}>
            <div className="play"><Icon name="play" size={28} /></div>
            <div className="cap">{biz.name} · My 45-second story</div>
          </div>
          {page?.sections?.filter((s: any) => s.key !== 'story').map((s: any) => (
            <div key={s.key} className="panel"><h2 style={{ textTransform: 'capitalize' }}>{s.key.replace(/_/g, ' ')}</h2><p style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{typeof s.body === 'string' ? s.body : s.body?.text ?? ''}</p></div>
          ))}
          {page?.projects?.length ? (
            <div className="panel"><h2>Portfolio and completed projects</h2>
              {page.projects.map((x: any) => <div key={x.id} className="row" style={{ display: 'block' }}><b>{x.title}</b>
                <div className="small muted">{[x.completedOn ? String(x.completedOn).slice(0, 7) : null, x.city, x.client].filter(Boolean).join(' · ')}</div>
                <p style={{ margin: '4px 0 0', whiteSpace: 'pre-wrap' }}>{x.summary}</p>{x.link ? <a className="small" href={x.link} rel="noopener nofollow">View project</a> : null}</div>)}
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
                {biz.verified ? <span className="tag gold" style={{ marginTop: 8 }}>Verified member</span> : null}</div>
            </div>
            {story ? <p>{typeof story === 'string' ? story : story.text}</p> : null}
            {biz.services ? <p className="small muted">{biz.services}</p> : null}
            <div className="contact-grid">
              {page?.page?.bookingUrl ? <a className="btn btn-gold btn-block" href={page.page.bookingUrl} rel="noopener"><Icon name="calendar" size={16} />Book</a> : null}
              {biz.website ? <a className="btn btn-dark btn-block" href={biz.website} rel="noopener"><Icon name="globe" size={16} />Website</a> : null}
              <Link className="btn btn-quiet btn-block" href="/login?next=/portal/database"><Icon name="mail" size={16} />Message</Link>
              <Link className="btn btn-quiet btn-block" href="/login?next=/portal/interviews"><Icon name="mic" size={16} />Book me on a podcast</Link>
              <Link className="btn btn-line btn-block" href={`/like-this?kind=business&id=${biz.id}`}><Icon name="members" size={16} />Find me someone like this</Link>
            </div>
          </div>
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
