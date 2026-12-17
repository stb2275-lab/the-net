import Link from 'next/link';
import { notFound } from 'next/navigation';
import { api, currentUser } from '@/lib/api';
import { initials } from '@/lib/format';
import { Act, Btn, Field, Flash, Hidden } from '@/components/portal/Kit';

// B-08 A scanned digital business card. Each visit is checked against the card's current settings: guests see public fields, members also
// see member fields, and businesses that exchanged contacts see exchange fields. A revoked link shows nothing.
export const dynamic = 'force-dynamic';
export const metadata = { title: 'Business card', robots: { index: false } };

export default async function Card({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ ok?: string; err?: string }> }) {
  const { token } = await params; const sp = await searchParams;
  if (!/^[A-Za-z0-9_-]{24}$/.test(token)) notFound();
  const me = await currentUser();
  const mine = me?.businesses[0] ?? null;
  const r = await api<{ card: any }>(`/v1/cards/scan/${token}${mine ? `?viewerBiz=${mine.id}` : ''}`);
  if (!r.ok && r.status === 404) notFound();
  if (!r.ok) return <section className="section"><div className="wrap"><div className="notice">This card cannot be loaded right now.</div></div></section>;
  const c = r.data.card;
  const back = `/c/${token}`;
  const own = mine?.id === c.businessId;
  const canAct = !!mine && !own && ['owner', 'manager'].includes(mine.role) && ['active', 'past_due', 'grace'].includes(mine.membershipStatus ?? '');
  const rows: [string, string | null, string | null][] = [['Phone', c.phone, c.phone ? `tel:${String(c.phone).replace(/[^0-9+]/g, '')}` : null], ['Email', c.email, c.email ? `mailto:${c.email}` : null],
    ['Website', c.website, c.website], ['Address', c.address, null]];
  return (
    <section className="section">
      <div className="wrap" style={{ maxWidth: 640 }}>
        <Flash sp={sp} />
        <div className="panel bcard">
          <div className="row" style={{ alignItems: 'center', gap: 16 }}><div className="avatar lg">{initials(c.business)}</div>
            <div><h1 style={{ margin: 0 }}>{c.business}</h1><div className="small muted">{[c.city, c.region].filter(Boolean).join(', ')}</div></div></div>
          {c.personName ? <p style={{ marginTop: 16 }}><b>{c.personName}</b>{c.personTitle ? <span className="muted">, {c.personTitle}</span> : null}</p> : null}
          {c.summary ? <p className="small">{c.summary}</p> : null}
          {c.services ? <p className="small"><b>Services:</b> {c.services}</p> : null}
          <dl className="bcard-fields">{rows.filter(([, v]) => v).map(([k, v, href]) => <div key={k}><dt>{k}</dt><dd>{href ? <a href={href} rel="noopener">{v}</a> : v}</dd></div>)}</dl>
          <div className="btns">
            <a className="btn btn-gold" href={`/api/card/${token}${mine ? `?viewerBiz=${mine.id}` : ''}`}>Save contact</a>
            {c.slug ? <Link className="btn btn-line" href={`/m/${c.slug}`}>Member page</Link> : null}
          </div>
          <p className="small muted" style={{ marginTop: 12 }}>{c.viewer === 'exchange' ? 'You exchanged contacts with this business, so you see the details they share after an exchange.'
            : c.viewer === 'member' ? 'You see the details this business shares with members of THE NET.' : 'You see the details this business shares publicly.'}</p>
        </div>
        {!me ? <div className="panel"><p>Members of THE NET can exchange contacts and ask for an introduction.</p><div className="btns"><Link className="btn btn-dark" href={`/login?next=${encodeURIComponent(back)}`}>Sign in</Link><Link className="btn btn-line" href="/join">Join THE NET</Link></div></div>
          : own ? <div className="panel"><p>This is your business card. <Link href="/portal/card">Change what it shows</Link>.</p></div>
          : canAct ? <>
            {c.viewer !== 'exchange' ? <Act path={`/v1/cards/scan/${token}/exchange`} back={back} className="panel"><h2>Exchange contacts</h2><Hidden name="businessId" value={mine!.id} />
              <p className="small muted">{c.business} approves the exchange first. Then each of you is saved in the other's CRM with where you met and a reminder to follow up.</p>
              <div className="grid g2"><Field label="Where you met" name="metAt" /><Field label="Date you met" name="metOn" type="date" /></div>
              <Field label="Note" name="note" type="textarea" rows={2} /><Btn>Ask to exchange contacts</Btn></Act> : null}
            <Act path="/v1/ecosystem/intros" back={back} className="panel"><h2>Ask for an introduction</h2><Hidden name="businessId" value={mine!.id} /><Hidden name="targetBusinessId" value={c.businessId} />
              <Field label="Why you want to meet" name="reason" type="textarea" rows={3} required /><Btn kind="line">Send introduction request</Btn></Act>
          </> : <div className="panel"><p className="small muted">An owner or manager of a member business in good standing can exchange contacts and ask for an introduction.</p></div>}
      </div>
    </section>
  );
}
