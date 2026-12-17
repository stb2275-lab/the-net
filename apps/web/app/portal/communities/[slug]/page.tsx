import Link from 'next/link';
import { notFound } from 'next/navigation';
import { api } from '@/lib/api';
import { portalContext, type SP } from '@/lib/portal';
import { dateParts } from '@/lib/format';
import { Title } from '@/components/portal/Title';
import { ApiNotice } from '@/components/Bits';
import { Act, Btn, Field, Pick, Flash, Tag } from '@/components/portal/Kit';
import { AVAIL_LABELS, label } from '@/lib/match-profile';

// RR-97 (PROMPT 15): one industry community: its feed, member directory with introductions and the referrals each business wants, events,
// open opportunities, sponsors, moderators and group messages. Administrators name moderators and sponsors; moderators can remove a member.
export default async function Community({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: SP }) {
  const { slug } = await params; const sp = await searchParams;
  if (!/^[a-z0-9-]{3,80}$/.test(slug)) notFound();
  await portalContext(`/portal/communities/${slug}`);
  const r = await api<any>(`/v1/communities/${slug}`);
  if (!r.ok && r.status === 404) notFound();
  if (!r.ok) return <ApiNotice error={r} />;
  const d = r.data; const c = d.community;
  const back = `/portal/communities/${slug}`;
  const sponsors = c.canManage ? await api<{ sponsors: { businessId: string; name: string; tier: string }[] }>('/v1/spotlight/sponsors/current') : null;
  const empty = (t: string) => <p className="muted small">{t}</p>;
  return (<>
    <Title sub={c.description ?? undefined}>{c.name}</Title>
    <Flash sp={sp} />
    <div className="row" style={{ gap: 12, flexWrap: 'wrap', marginBottom: 16 }} data-testid="community-head">
      <span className="small">Industries: {c.industries.map((i: any) => i.name).join(', ')} · {c.members} {c.members === 1 ? 'member' : 'members'}</span>
      {c.status === 'archived' ? <Tag>Archived</Tag> : null}
      {c.status === 'active' ? <Act path={`/v1/communities/${c.id}/join`} back={back} inline>{c.joined ? <input type="hidden" name="leave:b" value="true" /> : null}<Btn kind={c.joined ? 'quiet' : 'gold'}>{c.joined ? 'Leave community' : 'Join community'}</Btn></Act> : null}
      {c.room ? <Link className="btn btn-line" href={c.room} data-testid="community-room">Group messages</Link> : <span className="small muted">Join to use the group messages.</span>}
      <Link className="small" href="/portal/communities">All communities</Link>
    </div>
    <div className="grid cols-2-1">
      <div>
        <section className="panel" data-testid="community-feed"><h2>Industry feed</h2>
          {d.feed.length ? d.feed.map((p: any) => (<div key={p.id} style={{ padding: '8px 0', borderBottom: '1px solid var(--ivory-200)' }}>
            <div className="small muted">{p.business ?? 'Member'} · {p.publishedAt ? dateParts(p.publishedAt).full : ''}</div><div>{p.body}</div><Link className="small" href={p.link}>Open post</Link></div>))
            : empty('No posts in these industries yet. Choose one of these industries when you post on THE NET Feed.')}
        </section>
        <section className="panel" data-testid="community-opportunities"><h2>Business opportunities</h2>
          {d.opportunities.length ? d.opportunities.map((o: any, i: number) => (<div key={i} className="row" style={{ padding: '6px 0' }}><div><Tag gold>{o.kind}</Tag> <Link href={o.link}><b>{o.title}</b></Link>
            <div className="small muted">{o.business}{o.detail ? ` · ${o.detail}` : ''}</div></div></div>)) : empty('No open requests or job openings in these industries.')}
        </section>
        <section className="panel" data-testid="community-events"><h2>Industry events</h2>
          {d.events.length ? d.events.map((e: any) => (<div key={e.id} className="row" style={{ padding: '6px 0' }}><div><Link href={e.link}><b>{e.title}</b></Link>
            <div className="small muted">{dateParts(e.startsAt).long}{e.venue ? ` · ${e.venue}` : ''}{e.organizer ? ` · ${e.organizer}` : ''}</div></div></div>)) : empty('No upcoming events in these industries.')}
        </section>
        <section className="panel" data-testid="community-directory"><h2>Members in these industries</h2>
          <p className="small muted">Ask for an introduction, or send a referral. Each business says which referrals it wants.</p>
          {d.directory.length ? d.directory.map((b: any) => (<div key={b.businessId} data-testid="community-business" style={{ padding: '8px 0', borderBottom: '1px solid var(--ivory-200)' }}>
            <div className="row"><Link href={b.actions.view}><b>{b.name}</b></Link><span className="small muted">{b.city ?? ''}</span></div>
            <div className="small">Referrals wanted: {b.referralsWanted || 'Not given'} · Availability: {label(AVAIL_LABELS, b.availability)}</div>
            <div className="small"><Link href={b.actions.requestIntroduction}>Request an introduction</Link> · <Link href={b.actions.sendReferral}>Send a referral</Link></div>
          </div>)) : empty('No member businesses in these industries yet.')}
        </section>
      </div>
      <div>
        <section className="panel" data-testid="community-sponsors"><h2>Community sponsors</h2>
          {d.sponsors.length ? d.sponsors.map((s: any) => <div key={s.businessId} className="row"><Link href={s.link}><b>{s.name}</b></Link><Tag gold>{s.label}</Tag></div>) : empty('No sponsors for this community.')}
          {c.canManage && sponsors?.ok ? (<Act path={`/v1/communities/${c.id}/sponsors`} back={back}>
            <Pick label="Add a current sponsor" name="businessId" required options={sponsors.data.sponsors.map(s => [s.businessId, `${s.name} (${s.tier})`] as [string, string])} /><Btn kind="line">Add sponsor</Btn></Act>) : null}
          {c.canManage ? d.sponsors.map((s: any) => <Act key={s.businessId} path={`/v1/communities/${c.id}/sponsors`} back={back} inline><input type="hidden" name="businessId" value={s.businessId} /><input type="hidden" name="remove:b" value="true" /><Btn kind="quiet">Remove {s.name}</Btn></Act>) : null}
        </section>
        <section className="panel" data-testid="community-moderators"><h2>Moderators</h2>
          {d.moderators.length ? d.moderators.map((m: any) => <div key={m.userId} className="row"><b>{m.name}</b>{c.canManage ? <Act path={`/v1/communities/${c.id}/moderators`} back={back} inline><input type="hidden" name="userId" value={m.userId} /><input type="hidden" name="remove:b" value="true" /><Btn kind="quiet">Remove</Btn></Act> : null}</div>) : empty('No moderators named yet.')}
          {c.canManage && d.people.some((p: any) => !p.moderator) ? (<Act path={`/v1/communities/${c.id}/moderators`} back={back}>
            <Pick label="Name a moderator from the members" name="userId" required options={d.people.filter((p: any) => !p.moderator).map((p: any) => [p.userId, p.name] as [string, string])} /><Btn kind="line">Name moderator</Btn></Act>) : null}
        </section>
        <section className="panel" data-testid="community-people"><h2>Members</h2>
          {d.people.length ? d.people.map((p: any) => (<div key={p.userId} className="row" data-testid="community-person"><span>{p.name}{p.moderator ? ' (moderator)' : ''}</span>
            {c.canModerate && !p.moderator ? <Act path={`/v1/communities/${c.id}/members/${p.userId}/remove`} back={back} inline><Btn kind="quiet">Remove</Btn></Act> : null}</div>)) : empty('No one has joined yet.')}
        </section>
        {c.canManage ? (<Act path={`/v1/communities/${c.id}`} method="PATCH" back={back} className="panel"><h2>Manage community</h2>
          <Field label="Name" name="name" defaultValue={c.name} /><Field label="Description" name="description" type="textarea" rows={2} defaultValue={c.description ?? ''} />
          <Pick label="Status" name="status" options={[['active', 'Active'], ['archived', 'Archived']]} defaultValue={c.status} /><Btn kind="line">Save</Btn></Act>) : null}
      </div>
    </div>
  </>);
}
