
import { PageHead } from '@/components/Bits';
import { Icon } from '@/components/Icon';

export const metadata = { title: 'Sponsors' };

export default function Sponsors() {
  return (
    <>
      <PageHead eyebrow="Sponsors" title="Partners of the club" lede="Sponsors are recognized at every event and in every podcast interview." />
      <section className="section">
        <div className="wrap grid g2">
          <div className="panel">
            <h2>Sponsor tiers</h2>
            {['Platinum', 'Gold', 'Silver', 'Bronze'].map(t => (
              <div key={t} className="row"><span className="member"><span className="ico" style={{ width: 36, height: 36, borderRadius: 10, display: 'grid', placeItems: 'center', background: 'var(--emerald-900)', color: 'var(--gold-400)' }}><Icon name="sponsor" size={18} /></span><b>{t}</b></span>
                <span className="small muted">Annual</span></div>
            ))}
            <p className="small muted" style={{ marginTop: 12 }}>Tier prices are published in the sponsor package set by the club.</p>
          </div>
          <div className="panel" style={{ background: 'var(--emerald-900)', color: 'var(--ivory-100)', borderColor: 'var(--gold-500)' }}>
            <div className="eyebrow">Become a sponsor</div>
            <h2>Put your brand in every room</h2>
            <p style={{ color: 'var(--ivory-200)' }}>Recognition at events, in member media and on the sponsor strip of every public page. Sponsor results come from real attendance and engagement data.</p>
            <a className="btn btn-gold" href="/login?next=/portal/sponsors">Request the sponsor package</a>
          </div>
        </div>
      </section>
    </>
  );
}
