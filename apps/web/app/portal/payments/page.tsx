import { api } from '@/lib/api';
import { portalContext, type SP } from '@/lib/portal';
import { dateParts, dayParts, money } from '@/lib/format';
import { Title } from '@/components/portal/Title';
import { ApiNotice } from '@/components/Bits';
import { Flash, Tag, StatusTag, human } from '@/components/portal/Kit';
import { PayButton } from './PayButton';

const PURPOSE: Record<string, string> = { dues: 'Membership dues', sponsorship: 'Sponsorship', event: 'Event ticket', application: 'First dues with your application' };
const STATUS: Record<string, string> = { created: 'Started', open: 'Waiting for Stripe', paid: 'Paid', expired: 'Not completed', failed: 'Failed' };

export default async function Payments({ searchParams }: { searchParams: SP }) {
  const sp = (await searchParams) as Awaited<SP> & { paid?: string };
  const { biz } = await portalContext('/portal/payments');
  const [mine, business] = await Promise.all([
    api<{ mode: string; payments: any[]; eventsOwed: any[] }>('/v1/payments'),
    biz ? api<{ payments: any[] }>(`/v1/payments?businessId=${biz.id}`) : null,
  ]);
  if (!mine.ok) return <><Title>Payments</Title><ApiNotice error={mine} /></>;
  const on = mine.data.mode === 'test';
  const seen = new Set<string>();
  const all = [...mine.data.payments, ...(business && business.ok ? business.data.payments : [])].filter(p => !seen.has(p.id) && seen.add(p.id))
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const just = sp.paid ? all.find(p => p.id === sp.paid) : null;
  return (
    <>
      <Title sub="Membership dues, sponsorships and event tickets paid by card. Card details are typed on Stripe's own page and never reach THE NET.">Payments</Title>
      <Flash sp={sp} />
      {on ? <p className="flash ok" role="status">Card payments run in Stripe test mode. Use a Stripe test card; no real money moves.</p>
        : <p className="flash" role="status">Card payments are not turned on yet. The membership office records payments made another way.</p>}
      {just ? <div className="panel" role="status"><h2>{just.status === 'paid' ? 'Payment received' : 'Thank you'}</h2>
        <p>{just.status === 'paid' ? `${just.description}, ${money(just.amountCents)}, is paid.` : `Stripe is confirming ${just.description}. This page shows Paid as soon as Stripe tells THE NET.`}</p></div> : null}
      {on && mine.data.eventsOwed.length ? <div className="panel"><h2>Event tickets to pay</h2>{mine.data.eventsOwed.map(e => (
        <div key={e.registrationId} className="row"><span><b>{e.title}</b><span className="small muted"> · {dateParts(e.startsAt).long} · {e.ticket}{e.quantity > 1 ? ` x ${e.quantity}` : ''} · {money(e.amountCents)}</span></span>
          <PayButton purpose="event" back="/portal/payments" label="Pay for ticket" fields={{ registrationId: e.registrationId }} /></div>))}</div> : null}
      <div className="panel"><h2>Payment history</h2>{all.length ? (
        <div style={{ overflowX: 'auto' }}><table className="table"><thead><tr><th scope="col">Date</th><th scope="col">For</th><th scope="col">Amount</th><th scope="col">Period</th><th scope="col">Status</th></tr></thead>
          <tbody>{all.map(p => <tr key={p.id}><td>{dateParts(p.createdAt).long}</td><td>{PURPOSE[p.purpose] ?? human(p.purpose)}: {p.description}</td><td>{money(p.amountCents)}</td>
            <td>{p.periodStart ? `${dayParts(p.periodStart).full}${p.periodEnd ? ` to ${dayParts(p.periodEnd).full}` : ''}` : ''}</td>
            <td><StatusTag kind="payment" status={p.status} label={STATUS[p.status] ?? human(p.status)} gold={p.status === 'paid'} />{p.testMode ? <span className="small muted"> test</span> : null}</td></tr>)}</tbody></table></div>)
        : <p className="muted">No card payments yet.</p>}</div>
    </>
  );
}
