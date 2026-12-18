import Link from 'next/link';
import { api } from '@/lib/api';
import { ApiNotice, Empty, PageHead } from '@/components/Bits';
import { Icon } from '@/components/Icon';
import { clipPlayer } from '@/lib/clips';
import { pageMeta } from '@/lib/seo';

export const metadata = pageMeta('Event Gallery', 'Clips from THE NET events and member businesses, newest first. Each clip is shown only after it is approved for public viewing.', '/media');
export const dynamic = 'force-dynamic';

export default async function Media() {
  const r = await api<{ clips: { id: string; title: string; url: string; caption: string | null; business: { name: string; slug: string } }[] }>('/v1/spotlight/clips?limit=12', { auth: false });
  return (
    <>
      <PageHead eyebrow="Media" title="Event Gallery" lede="Clips from THE NET events and member businesses, newest first. Clips from YouTube, Vimeo, Facebook, Instagram, TikTok and Loom play right here; LinkedIn and X clips open on their own site. Each clip is shown only after it is approved for public viewing." />
      <section className="section tight">
        <div className="wrap">
          {!r.ok ? <ApiNotice error={r} /> : r.data.clips.length ? (
            <div className="grid g3">
              {r.data.clips.map(c => (
                <article key={c.id} className="card">
                  {(() => { const p = clipPlayer(c.url); return p?.src ? (
                    <div style={{ position: 'relative', aspectRatio: p.tall ? '9 / 16' : '16 / 9', maxHeight: p.tall ? 560 : undefined, margin: '0 auto 16px', borderRadius: 4, overflow: 'hidden', background: 'var(--emerald-950)' }}>
                      <iframe src={p.src} title={`${c.title} on ${p.platform}`} loading="lazy" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', border: 0 }}
                        allow="autoplay; encrypted-media; picture-in-picture; fullscreen" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen />
                    </div>
                  ) : <a className="frame" href={c.url} target="_blank" rel="noopener noreferrer" style={{ marginBottom: 16 }} aria-label={`Play ${c.title}${p ? ` on ${p.platform}` : ''}`}><div className="play"><Icon name="play" size={22} /></div></a>; })()}
                  {clipPlayer(c.url) ? <span className="tag" style={{ marginBottom: 8 }}>{clipPlayer(c.url)!.platform}</span> : null}
                  <h3><Link href={`/m/${c.business.slug}`}>{c.business.name}</Link></h3><p className="small muted" style={{ margin: 0 }}>{c.title}</p>
                  {c.caption ? <p className="small" style={{ marginTop: 8 }}>{c.caption}</p> : null}
                </article>
              ))}
            </div>
          ) : <Empty title="Member clips appear here">When a member approves a clip and chooses to show it publicly, it is added to the Event Gallery.</Empty>}
          <div className="panel" style={{ marginTop: 28 }}>
            <h2>Participating shows</h2>
            <div className="row"><b>Beyond Potential Podcast</b><span className="tag">Host partner</span></div>
            <div className="row"><b>Joseph Jones Podcast</b><span className="tag">Host partner</span></div>
            <div className="row"><span>Member shows in the guest swap rotation</span><span className="small muted">Hosts decide their own guests</span></div>
          </div>
        </div>
      </section>
    </>
  );
}
