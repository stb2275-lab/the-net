import { api } from '@/lib/api';
import { money } from '@/lib/format';
import { Icon } from '@/components/Icon';
import { JoinForm } from './JoinForm';

export const metadata = { title: 'Apply for membership' };
export const dynamic = 'force-dynamic';

export default async function Join() {
  const [plans, inds] = await Promise.all([api<{ plans: any[] }>('/v1/membership/plans', { auth: false }), api<{ industries: any[] }>('/v1/industries', { auth: false })]);
  const plan = plans.ok ? plans.data.plans[0] : null;
  const industries = inds.ok ? inds.data.industries.filter(i => !i.parentId).map(i => ({ id: i.id, name: i.name })) : [];
  return (
    <section className="section">
      <div className="wrap narrow">
        <div className="eyebrow">Membership</div>
        <h1>Apply for membership</h1>
        <p className="lede">{plan ? <>{money(plan.priceCents, plan.currency)} a {plan.interval}, cancel any time.</> : 'Membership pricing is confirmed by the membership office when your application is approved.'}</p>
        <div className="panel">
          <h2>What you get</h2>
          {['A story page, storefront and a place in the member directory', 'Referrals, collaboration rooms and the Bring Three network', 'A private CRM with automations for your business', 'Events with one-tap RSVP, the Academy and the community', 'My Numbers: business generated, confirmed by both sides'].map(x =>
            <div key={x} className="check"><Icon name="check" size={18} /><span>{x}</span></div>)}
        </div>
        <div className="panel">
          <h2>What you commit to</h2>
          {['Give before you ask: feature and refer other members', 'Record your 45-second story and keep your page current', 'Report business generated honestly, with the other member confirming'].map(x =>
            <div key={x} className="check"><Icon name="check" size={18} /><span>{x}</span></div>)}
        </div>
        <div className="panel"><h2>Your details</h2><JoinForm industries={industries} /></div>
        <p className="small muted">Payment is set up after approval through the club&apos;s payment processor. No card is taken on this page.</p>
      </div>
    </section>
  );
}
