import { redirect } from 'next/navigation';
import { api, currentUser } from '@/lib/api';
import { dateParts, money } from '@/lib/format';
import { startCheckout } from '@/app/portal/payments/actions';
import { pageMeta } from '@/lib/seo';

export const metadata = pageMeta('Pay your first dues', 'Finish joining THE NET by paying your first membership dues.', '/join/pay');
export const dynamic = 'force-dynamic';

// Steven, 19 December 2026: membership is paid and the card is taken at sign-up. This is step 2 of joining. The amount comes from THE NET's
// own records; the card is typed on Stripe's page and never reaches THE NET. Stripe test mode only.
const every = (i: string | null) => i === 'year' ? 'a year' : i === 'quarter' ? 'a quarter' : i === 'month' ? 'a month' : 'one time';

export default async function JoinPay({ searchParams }: { searchParams: Promise<{ paid?: string; err?: string }> }) {
  const sp = await searchParams;
  const me = await currentUser();
  if (!me) redirect('/login?next=/join/pay');
  const biz = me.businesses.find(b => b.role === 'owner') ?? me.businesses[0];
  if (!biz) redirect('/join');
  if (biz.membershipStatus === 'active') redirect('/portal');
  const [mem, prog, pay] = await Promise.all([api<any>(`/v1/membership/status?businessId=${biz.id}`), api<any>('/v1/membership/program', { auth: false }), api<{ mode: string }>('/v1/payments/status', { auth: false })]);
  const app = mem.ok ? (mem.data.applications as any[]).find(a => ['submitted', 'under_review'].includes(a.status)) : null;
  const last = mem.ok ? (mem.data.applications as any[])[0] : null;
  const drive = prog.ok && prog.data.drive?.running && prog.data.drive.priceCents > 0 ? prog.data.drive : null;
  const types = prog.ok ? (prog.data.types as any[]).filter(x => x.priceCents > 0) : [];
  const on = pay.ok && pay.data.mode === 'test';
  return (
    <section className="section">
      <div className="wrap narrow">
        <div className="eyebrow">Membership</div>
        <h1>Pay your first dues</h1>
        {sp.err ? <p className="err" role="alert">{sp.err}</p> : null}
        {app && !app.paidAt && !sp.paid ? <p className="small" data-testid="pay-sponsor-instead">Joining as a sponsor? Every sponsor package includes membership, so you can skip this step and <a href="/portal/sponsors">apply to sponsor</a> instead.</p> : null}
        {!app ? (
          <div className="panel" data-testid="pay-no-application">
            <p>{last?.status === 'rejected' ? 'Your application was not approved. If you paid, the membership office refunds your card payment to the same card.' : last?.status === 'approved' ? 'Your application is approved. Your membership page has the next step.' : 'There is no open application for your business.'}</p>
            <a className="btn btn-gold" href={last?.status === 'approved' ? '/portal' : '/join'}>{last?.status === 'approved' ? 'Go to my portal' : 'Apply for membership'}</a>
          </div>
        ) : app.paidAt || sp.paid ? (
          <div className="panel" data-testid="pay-done">
            <h2>{app.paidAt ? 'Payment received' : 'Stripe is confirming your payment'}</h2>
            <p>{app.paidAt ? <>Your first dues were paid on {dateParts(app.paidAt).long}.</> : 'This takes a moment. Refresh this page to see it confirmed.'} The membership office now reviews your application for {biz.name}. Your membership starts the day you are approved and runs for the full period you paid. If you are not approved, your payment is refunded to the same card.</p>
            <p className="small muted">Stripe test mode. No real money moves.</p>
          </div>
        ) : (
          <div className="panel" data-testid="pay-step">
            <p className="small"><b>Step 2 of 2.</b> Your application for {biz.name} is saved. Membership in THE NET is paid, so your card is taken now. Your membership starts the day the membership office approves you and runs for the full period you paid. If you are not approved, your payment is refunded to the same card.</p>
            {!on ? <p className="flash err" role="note" data-testid="pay-off">Card payments are not switched on for this site yet. Your application is saved, and this page takes your card as soon as they are.</p>
              : drive ? (
                <form action={startCheckout} data-testid="pay-form">
                  <input type="hidden" name="purpose" value="application" /><input type="hidden" name="back" value="/join/pay" /><input type="hidden" name="applicationId" value={app.id} />
                  <h2>{drive.name}</h2><p>Complete access for every member, {money(drive.priceCents)} {every(drive.interval)}.</p>
                  <button className="btn btn-gold" type="submit">Pay {money(drive.priceCents)} and finish joining</button>
                </form>
              ) : types.length ? (
                <form action={startCheckout} data-testid="pay-form">
                  <input type="hidden" name="purpose" value="application" /><input type="hidden" name="back" value="/join/pay" /><input type="hidden" name="applicationId" value={app.id} />
                  <fieldset className="pay-types"><legend>Choose your membership level</legend>
                    {types.map((x, i) => <label key={x.id} className="check" data-testid="pay-type"><input type="radio" name="planId" value={x.id} defaultChecked={i === 0} required style={{ width: 'auto' }} />
                      <span><b>{x.name}</b>, {money(x.priceCents)} {every(x.interval)}{x.whoFor ? <span className="small" data-testid="pay-type-who"> For {x.whoFor.charAt(0).toLowerCase() + x.whoFor.slice(1)}.</span> : null}{x.description ? <span className="small muted"> {x.description}</span> : null}</span></label>)}
                  </fieldset>
                  <p className="small" data-testid="pay-renews">Dues renew automatically on your card each month, or each year on a yearly level. You can stop the renewal any time in Membership and Settings.</p>
                  <button className="btn btn-gold" type="submit">Pay and finish joining</button>
                </form>
              ) : <p className="flash err" role="note" data-testid="pay-no-amount">The membership office has not set the dues amounts yet. Your application is saved, and this page takes your card as soon as the amounts are set.</p>}
            <p className="small muted">Your card is typed on Stripe&apos;s own page. THE NET never sees or keeps card numbers. Stripe test mode. No real money moves.</p>
          </div>
        )}
      </div>
    </section>
  );
}
