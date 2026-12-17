'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

// Sponsor strip near the bottom of every public page, from approved sponsors only. Platinum tiles carry a gold border.
export function SponsorBand({ sponsors }: { sponsors: { name: string; slug: string; tierKey: string }[] }) {
  const path = usePathname() ?? '/';
  if (path.startsWith('/portal') || path.startsWith('/f/')) return null;
  return (
    <section className="sponsors" aria-label="Sponsors">
      <div className="wrap">
        <span className="lbl">Sponsors</span>
        {sponsors.length ? sponsors.map(s => <Link key={s.slug} href={`/sponsors/${s.slug}`} className={`tile${s.tierKey === 'platinum' ? ' platinum' : ''}`}>{s.name}</Link>)
          : <><span className="small muted">Founding sponsor positions are open.</span><Link className="btn btn-line" href="/sponsors">Become a sponsor</Link></>}
      </div>
    </section>
  );
}
