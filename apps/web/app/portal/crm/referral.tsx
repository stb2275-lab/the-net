import { api } from '@/lib/api';
import { dateParts } from '@/lib/format';
import { ApiNotice } from '@/components/Bits';
import { Act, Btn, Field, Pick, Tag } from '@/components/portal/Kit';
import { Stat } from '@/components/portal/Title';
import { CopyLink } from '@/components/portal/CopyLink';
import { InviteMessages } from '@/components/portal/InviteMessages';

const SOURCE: Record<string, string> = { link: 'Referral link', chosen: 'Named on the application', bring_three: 'Bring Three invitation' };
const monthName = (m: string) => new Date(`${m}-15T12:00:00Z`).toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });

/** Referral tracking in the CRM: new members each member brought in, the referral leader rule, and the monthly event highlight. */
export async function ReferralTab({ bizId, bizSlug, month, site }: { bizId: string | null; bizSlug: string | null; month?: string; site: string }) {
  const q = month ? `?month=${month}` : '';
  const [l, mine, all] = await Promise.all([
    api<any>(`/v1/referral-leaders/leaders${q}`),
    bizId ? api<{ credits: any[] }>(`/v1/referral-leaders/credits?businessId=${bizId}`) : Promise.resolve(null),
    api<{ credits: any[] }>(`/v1/referral-leaders/credits${q}`),
  ]);
  if (!l.ok) return <ApiNotice error={l} />;
  const d = l.data; const office = d.canChoose; const back = `/portal/crm?tab=referral${month ? `&month=${month}` : ''}`;
  const prev = (() => { const [y, m] = d.month.split('-').map(Number); const p = new Date(Date.UTC(y, m - 2, 1)); return p.toISOString().slice(0, 7); })();
  const next = (() => { const [y, m] = d.month.split('-').map(Number); const p = new Date(Date.UTC(y, m, 1)); return p.toISOString().slice(0, 7); })();
  const events = office ? await api<{ events: any[] }>('/v1/events?limit=50') : null;
  const myCredits = mine && mine.ok ? mine.data.credits.filter(c => !c.revoked) : [];
  // RR-117: the invitation link, its QR code, and applications that came in through it.
  const link = bizId ? await api<{ url: string; applications: number; approved: number }>(`/v1/onboarding/invite-link?businessId=${bizId}`) : null;
  // RR-129 (S25-0393): invitation messages filled in with the member's own link.
  const msgs = bizId ? await api<any>(`/v1/onboarding/invite-messages?businessId=${bizId}`) : null;
  return (<>
    {bizSlug ? <div className="panel" data-testid="invite-link"><h2>Your invitation link</h2>
      <p className="small muted">Share this link or QR code with businesses you invite. When one applies through it and the membership office approves them, they count as a new member you brought in.</p>
      {link && link.ok ? <>
        <div className="row" style={{ alignItems: 'center', gap: 16, borderBottom: 0 }}>
          <img src={`/api/invite-qr?businessId=${bizId}`} alt="QR code for your invitation link" width={150} height={150} />
          <div><p><code>{link.data.url}</code></p>
            <div className="btns"><CopyLink text={link.data.url} /><a className="btn btn-quiet" href={`/api/invite-qr?businessId=${bizId}`} download="invitation-qr.svg">Download QR code (SVG)</a></div>
            <p className="small" data-testid="invite-link-counts">{link.data.applications} {link.data.applications === 1 ? 'application' : 'applications'} from your link, {link.data.approved} approved</p></div>
        </div></> : <p><code>{`${site}/join?ref=${bizSlug}`}</code></p>}</div> : null}
    {msgs && msgs.ok ? <InviteMessages m={msgs.data} /> : null}
    <div className="grid g3" style={{ marginBottom: 20 }}>
      <Stat n={myCredits.length} label="New members you brought in" gold />
      <Stat n={myCredits.filter(c => c.creditedAt.slice(0, 7) === d.month).length} label={`Brought in during ${monthName(d.month)}`} />
      <Stat n={d.highlight ? d.highlight.name : 'Not chosen yet'} label={`Referral leader for ${monthName(d.month)}`} gold />
    </div>
    <div className="panel"><h2>How the referral leader is chosen</h2><p>{d.rule}</p></div>
    <div className="grid g2">
      <div className="panel"><h2>New members you brought in</h2>{myCredits.length ? myCredits.map(c => (
        <div key={c.id} className="row"><div><b>{c.newMember.name}</b><div className="small muted">{SOURCE[c.source] ?? c.source} · approved {dateParts(c.creditedAt).long}</div></div></div>
      )) : <p className="muted">No new members are credited to your business yet.</p>}</div>
      <div className="panel"><h2>{monthName(d.month)}</h2>
        <p className="small"><a href={`/portal/crm?tab=referral&month=${prev}`}>Previous month</a> · <a href={`/portal/crm?tab=referral&month=${next}`}>Next month</a></p>
        {d.highlight ? (<>
          <p><b>{d.highlight.name}</b> is the referral leader, with {d.highlight.newMembers} new {d.highlight.newMembers === 1 ? 'member' : 'members'}.</p>
          <p className="small muted">Recorded by {d.highlight.chosenBy ?? 'the membership office'} on {dateParts(d.highlight.chosenAt).long}.{d.highlight.note ? ` ${d.highlight.note}` : ''}</p>
          <h3>Highlighted at</h3>{d.highlight.events.length ? d.highlight.events.map((e: any) => (
            <div key={e.id} className="row"><span>{e.title} · {dateParts(e.startsAt).long}</span>
              {office ? <Act path={`/v1/referral-leaders/highlights/${d.highlight.id}/events/${e.id}/remove`} back={back} inline><Btn kind="line">Remove</Btn></Act> : null}</div>
          )) : <p className="muted">No events picked yet.</p>}
          {office && events && events.ok && events.data.events.length ? <Act path={`/v1/referral-leaders/highlights/${d.highlight.id}/events`} back={back}>
            <Pick label="Highlight the referral leader at" name="eventId" required options={events.data.events.map((e: any) => [e.id, `${e.title}, ${dateParts(e.startsAt).long}`] as [string, string])} /><Btn>Add event</Btn></Act> : null}
        </>) : office ? (
          d.standings.some((s: any) => s.eligible) ? <Act path={`/v1/referral-leaders/leaders/${d.month}/choose`} back={back}>
            <p className="small">Recording the choice applies the rule above to the counts below and notifies the member.</p>
            <Field label="Note for the record" name="note" /><Btn>Record the referral leader for {monthName(d.month)}</Btn></Act>
            : <p className="muted">No new members were credited to a member in good standing this month.</p>
        ) : <p className="muted">The membership office records the referral leader for this month.</p>}
      </div>
    </div>
    {office ? <div className="panel"><h2>Counts for {monthName(d.month)}</h2>
      {d.standings.length ? d.standings.map((s: any) => (
        <div key={s.businessId} className="row"><div><b>{s.name}</b><div className="small muted">Reached {s.newMembers} on {dateParts(s.reachedAt).long}{s.eligible ? '' : ' · not in good standing'}</div></div><b>{s.newMembers}</b></div>
      )) : <p className="muted">No new members credited this month.</p>}
      {all.ok && all.data.credits.length ? (<><h3 style={{ marginTop: 16 }}>Every credit this month</h3>{all.data.credits.map(c => (
        <div key={c.id} className="row"><div><b>{c.newMember.name}</b> for {c.referrer.name}<div className="small muted">{SOURCE[c.source] ?? c.source} · {dateParts(c.creditedAt).long}{c.revoked ? ` · revoked: ${c.revoked.reason}` : ''}</div></div>
          {c.revoked ? <Tag>Revoked</Tag> : <Act path={`/v1/referral-leaders/credits/${c.id}/revoke`} back={back} inline><Field label="Reason to revoke" name="reason" required /><Btn kind="line">Revoke</Btn></Act>}</div>
      ))}</>) : null}
    </div> : null}
  </>);
}
