import { PageHead } from '@/components/Bits';
import { api } from '@/lib/api';
import { pageMeta } from '@/lib/seo';

export const metadata = pageMeta('Sponsors', 'Sponsors are recognized at every event and in every podcast interview.', '/sponsors');

const STEPS: [string, string][] = [
  ['Apply', 'A member business chooses a sponsor tier in the member portal and sends its application.'],
  ['Receive your agreement', 'The network office reviews the application and places the sponsorship agreement in your portal as a PDF.'],
  ['Sign in the portal', 'An owner or manager of your business opens the agreement and signs it in the portal.'],
  ['Approval', 'The network office approves the signed agreement and your business joins the sponsor strip.'],
  ['501(c)(3) documents', 'Your 501(c)(3) documents are released in your portal the moment the sponsorship is approved.'],
];

export default async function Sponsors() {
  const [tiers, current] = await Promise.all([api<{ tiers: any[] }>('/v1/spotlight/sponsors/tiers'), api<{ sponsors: any[] }>('/v1/spotlight/sponsors/current')]);
  const tierList = tiers.ok ? tiers.data.tiers : [];
  const sponsorList = current.ok ? current.data.sponsors : [];
  return (
    <>
      <PageHead eyebrow="Sponsors" title="Partners of THE NET" lede="Sponsors are recognized at every event and in every podcast interview." />
      <section className="section">
        <div className="wrap">
          <h2>How to become a sponsor</h2>
          <ol className="sp-steps">
            {STEPS.map(([h, p], i) => <li key={h} className="sp-step todo"><span className="num">{i + 1}</span><div><b>{h}</b><p className="small">{p}</p></div></li>)}
          </ol>
          <div className="row" style={{ justifyContent: 'flex-start', gap: 12 }}>
            <a className="btn btn-gold" href="/login?next=/portal/sponsors">Start in the member portal</a>
            <a className="btn btn-line" href="/join">Not a member yet: apply for membership</a>
          </div>
        </div>
      </section>
      <section className="section">
        <div className="wrap grid g2">
          <div className="panel">
            <h2>Sponsor tiers</h2>
            {tierList.length ? tierList.map(t => (
              <div key={t.id} className="row" style={{ alignItems: 'flex-start' }}><div><b>{t.name}</b>{(t.benefits ?? []).length ? <p className="small">{t.benefits.join('. ')}</p> : null}</div></div>))
              : <p className="muted">THE NET publishes its sponsor tiers here once the network office sets them.</p>}
          </div>
          <div className="panel" style={{ background: 'var(--emerald-900)', color: 'var(--ivory-100)', borderColor: 'var(--gold-500)' }}>
            <div className="eyebrow">Current sponsors</div>
            <h2>Put your brand in every room</h2>
            {sponsorList.length ? sponsorList.map(s => <div key={s.slug} className="row"><a href={`/sponsors/${s.slug}`} style={{ color: 'inherit' }}><b>{s.name}</b></a><span className="small" style={{ color: 'var(--gold-400)' }}>{s.tier}</span></div>)
              : <p style={{ color: 'var(--ivory-200)' }}>Recognition at events, in member media and on the sponsor strip of every public page. Sponsor results come from real attendance and engagement data.</p>}
          </div>
        </div>
      </section>
    </>
  );
}
