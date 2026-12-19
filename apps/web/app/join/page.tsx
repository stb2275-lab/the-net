import { api } from '@/lib/api';
import { dateParts, money } from '@/lib/format';
import { Icon } from '@/components/Icon';
import { JoinForm } from './JoinForm';
import { pageMeta } from '@/lib/seo';

export const metadata = pageMeta('Apply for membership', 'Apply to join THE NET, the Dallas–Fort Worth business network ecosystem.', '/join');
export const dynamic = 'force-dynamic';

export default async function Join({ searchParams }: { searchParams: Promise<{ ref?: string }> }) {
  const sp = await searchParams;
  const [prog, inds, refs] = await Promise.all([api<any>('/v1/membership/program', { auth: false }), api<{ industries: any[] }>('/v1/industries', { auth: false }),
    api<{ referrers: { id: string; slug: string; name: string; city: string | null }[] }>('/v1/referral-leaders/referrers', { auth: false })]);
  const referrers = refs.ok ? refs.data.referrers : [];
  const refMember = sp.ref ? referrers.find(r => r.slug === sp.ref) : undefined;
  const drive = prog.ok && prog.data.drive?.running ? prog.data.drive : null;
  const types: any[] = prog.ok ? prog.data.types : [];
  const amt = (c: number | null, i: string | null) => c == null ? 'Amount to be announced' : `${money(c)} ${i === 'year' ? 'a year' : i === 'month' ? 'a month' : 'one time'}`;
  const industries = inds.ok ? inds.data.industries.filter(i => !i.parentId).map(i => ({ id: i.id, name: i.name })) : [];
  return (
    <section className="section">
      <div className="wrap narrow">
        <div className="eyebrow">Membership</div>
        <h1>Apply for membership</h1>
        <p className="lede">{drive ? <>Our membership drive is open through {dateParts(drive.lastDay + 'T12:00:00').full}. Members who join now get complete access to everything THE NET offers.</> : 'Membership is paid monthly, with levels for businesses of every size. You apply, pay your first month by card, and your membership starts the day the membership office approves you. Dues then renew automatically each month until you stop them.'}</p>
        {drive ? <div className="panel dark"><div className="eyebrow">Membership drive</div><h2>{drive.name}</h2>
          <p>Complete access for every member, {drive.amountOpen ? 'at one set amount the membership office will confirm' : amt(drive.priceCents, drive.interval)}.</p></div> : null}
        {types.length ? <div className="grid g3">{types.map(x => (
          <div key={x.id} className="panel"><div className="eyebrow">Level {x.tierRank}</div><h3>{x.name}</h3>
            {x.whoFor ? <p className="small" data-testid="tier-who-for">For {x.whoFor.charAt(0).toLowerCase() + x.whoFor.slice(1)}</p> : null}
            <p className="small">{amt(x.priceCents, x.interval)}</p>{x.description ? <p className="small muted">{x.description}</p> : null}
            {x.products.map((p: any) => <div key={p.key} className="check"><Icon name="check" size={16} /><span className="small">{p.label}</span></div>)}</div>))}</div> : null}
        <div className="panel">
          <h2>What you get</h2>
          {['A story page, storefront and a place in the member directory', 'Referrals, collaboration rooms and the Bring Three network', 'A private CRM with automations for your business', 'THE NET events, member events you can co-host, the Academy and the community', 'Member-to-Member Revenue: members report the business they did with each other, added up for information'].map(x =>
            <div key={x} className="check"><Icon name="check" size={18} /><span>{x}</span></div>)}
        </div>
        <div className="panel">
          <h2>What you commit to</h2>
          {['Give before you ask: feature and refer other members', 'Record your 45-second story and keep your page current', 'Report the revenue you generate from relationships made in THE NET'].map(x =>
            <div key={x} className="check"><Icon name="check" size={18} /><span>{x}</span></div>)}
        </div>
        <div className="panel"><h2>Your details</h2><JoinForm industries={industries} referrers={referrers} refSlug={refMember?.slug} refName={refMember?.name} /></div>
        <p className="small muted" data-testid="join-renews">Membership in THE NET is paid. After this form you pay your first dues by card on Stripe&apos;s page. Your membership starts the day you are approved, and if you are not approved your payment is refunded. Dues then renew automatically on your card until you stop them in Membership and Settings.</p>
      </div>
    </section>
  );
}
