import Link from 'next/link';
import { notFound } from 'next/navigation';
import { api } from '@/lib/api';
import { PageHead } from '@/components/Bits';
import { AskBusiness, AskSent } from '@/components/AskBusiness';

export const metadata = { title: 'Ask a Spotlight business', robots: { index: false } };
export const dynamic = 'force-dynamic';
type F = { id: string; headline: string; business: { name: string; slug: string } };

// RR-86 (S25-0404): a question from a Spotlight page becomes a lead in the featured business's CRM.
export default async function AskSpotlight({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ asked?: string; err?: string }> }) {
  const { id } = await params; const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const [cur, hist] = await Promise.all([api<{ features: F[] }>('/v1/spotlight/features?limit=60', { auth: false }), api<{ features: F[] }>('/v1/spotlight/features/history?limit=120', { auth: false })]);
  const f = [...(cur.ok ? cur.data.features : []), ...(hist.ok ? hist.data.features : [])].find(x => x.id === id);
  if (!f) notFound();
  return (
    <>
      <PageHead eyebrow="Spotlight of the Month" title={`Ask ${f.business.name} a question`} lede={f.headline} />
      <section className="section tight">
        <div className="wrap" style={{ maxWidth: 720 }}>
          {sp.asked ? <AskSent name={f.business.name} /> : <AskBusiness name={f.business.name} featureId={f.id} back={`/spotlight/ask/${f.id}`} done={`/spotlight/ask/${f.id}?asked=1`} err={sp.err} />}
          <p className="small"><Link href="/spotlight">Back to Spotlight</Link> · <Link href={`/m/${encodeURIComponent(f.business.slug)}`}>Meet {f.business.name}</Link></p>
        </div>
      </section>
    </>
  );
}
