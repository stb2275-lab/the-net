import { notFound } from 'next/navigation';
import { PageHead } from '@/components/Bits';
import { api } from '@/lib/api';
import { longDate } from '@/lib/incubator';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Incubator certificate', robots: { index: false, follow: false } };

// Anyone can check an incubator certificate number. Only the name, business, cohort and date show.
export default async function Certificate({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  if (!/^[A-Za-z0-9]{10}$/.test(code)) notFound();
  const r = await api<{ name: string; business: string | null; cohort: string; graduatedAt: string; code: string }>(`/v1/incubator/certificate/${code}`, { auth: false });
  if (!r.ok) notFound();
  const c = r.data;
  return (
    <>
      <PageHead eyebrow="THE NET Incubator" title="Certificate of completion" lede="This certificate number is real and was issued by THE NET." />
      <section className="section"><div className="wrap">
        <div className="card" style={{ padding: 32, maxWidth: 640, textAlign: 'center' }} data-testid="incubator-certificate">
          <div className="small muted">This certifies that</div>
          <h2 style={{ margin: '8px 0' }} data-testid="cert-name">{c.name}</h2>
          {c.business ? <div className="muted">{c.business}</div> : null}
          <p style={{ marginTop: 12 }}>completed THE NET Incubator, {c.cohort}, on {longDate(c.graduatedAt)}.</p>
          <div className="small muted" data-testid="cert-code">Certificate {c.code}</div>
        </div>
      </div></section>
    </>
  );
}
