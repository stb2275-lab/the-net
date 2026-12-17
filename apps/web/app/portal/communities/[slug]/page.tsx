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
  const { biz } = await portalContext(`/portal/communities/${slug}`);
  const r = await api<any>(`/v1/communities/${slug}`);
  if (!r.ok && r.status === 404) notFound();
  if (!r.ok) return <ApiNotice error={r} />;
  const d = r.data; const c = d.community;
  const back = `/portal/communities/${slug}`;
  const sponsors = c.canManage ? await api<{ sponsors: { businessId: string; name: string; tier: string }[] }>('/v1/spotlight/sponsors/current') : null;
  const topicId = typeof (sp as any).topic === 'string' && /^[0-9a-f-]{36}$/.test((sp as any).topic) ? (sp as any).topic as string : null;
  const topic = topicId ? await api<{ discussion: any; replies: any[] }>(`/v1/network/discussions/${topicId}`) : null;
  const tback = topicId ? `${back}?topic=${topicId}` : back;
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
        {topic ? (topic.ok ? (
          <section className="panel" id="topic" data-testid="community-topic"><Link className="small" href={back}>Back to the forum</Link>
            <h2>{topic.data.discussion.title} {topic.data.discussion.locked ? <Tag>Locked</Tag> : null}</h2>
            <div className="small muted">{topic.data.discussion.author} · {dateParts(topic.data.discussion.createdAt).full}</div><p>{topic.data.discussion.body}</p>
            {topic.data.replies.map((x: any) => (<div key={x.id} data-testid="topic-reply" style={{ padding: '8px 0', borderTop: '1px solid var(--ivory-200)' }}>
              <div className="small muted">{x.author} · {dateParts(x.createdAt).full}</div><div>{x.body}</div>
              {c.canModerate ? <Act path={`/v1/communities/${c.id}/replies/${x.id}/remove`} back={tback} inline><Btn kind="quiet">Remove reply</Btn></Act> : null}</div>))}
            {!topic.data.discussion.locked && c.joined ? <Act path={`/v1/network/discussions/${topicId}/replies`} back={tback}><Field label="Your reply" name="body" type="textarea" rows={3} required /><Btn>Reply</Btn></Act>
              : <p className="small muted">{topic.data.discussion.locked ? 'This topic is locked.' : 'Join the community to reply.'}</p>}
            {c.canModerate ? (<div className="row" style={{ gap: 8 }} data-testid="topic-moderation">
              <Act path={`/v1/communities/${c.id}/discussions/${topicId}/moderate`} back={tback} inline><input type="hidden" name="action" value={topic.data.discussion.locked ? 'unlock' : 'lock'} /><Btn kind="quiet">{topic.data.discussion.locked ? 'Unlock topic' : 'Lock topic'}</Btn></Act>
              <Act path={`/v1/communities/${c.id}/discussions/${topicId}/moderate`} back={back} inline><input type="hidden" name="action" value="remove" /><Btn kind="quiet">Remove topic</Btn></Act></div>) : null}
          </section>) : <section className="panel"><p className="muted">That topic is not available.</p><Link href={back}>Back to the forum</Link></section>) : null}
        <section className="panel" data-testid="community-forum"><h2>Discussion forum</h2>
          {d.forum.length ? d.forum.map((x: any) => (<div key={x.id} className="row" style={{ padding: '6px 0' }} data-testid="forum-topic"><div><Link href={`${back}?topic=${x.id}#topic`}><b>{x.title}</b></Link> {x.locked ? <Tag>Locked</Tag> : null}
            <div className="small muted">{x.author} · {x.replies} {x.replies === 1 ? 'reply' : 'replies'} · {dateParts(x.activeAt).full}</div></div></div>)) : empty('No topics yet.')}
          {c.joined ? (<Act path={`/v1/communities/${c.id}/discussions`} back={back}><Field label="Topic title" name="title" required /><Field label="What would you like to discuss" name="body" type="textarea" rows={3} required /><Btn kind="line">Start topic</Btn></Act>)
            : <p className="small muted">Join the community to start a topic or reply.</p>}
        </section>
        <section className="panel" data-testid="community-resources"><h2>Educational resources</h2>
          {d.resources.length ? d.resources.map((x: any) => (<div key={x.id} style={{ padding: '6px 0' }} data-testid="community-resource"><a href={x.url} target="_blank" rel="noopener noreferrer"><b>{x.title}</b></a> <Tag>{x.kind === 'official_source' ? 'Official source' : x.kind}</Tag>
            <div className="small muted">{x.source}{x.reviewOn ? ` · review by ${x.reviewOn}` : ''}</div>{x.description ? <div className="small">{x.description}</div> : null}
            {c.canModerate ? <Act path={`/v1/communities/${c.id}/resources/${x.id}/remove`} back={back} inline><Btn kind="quiet">Remove</Btn></Act> : null}</div>)) : empty('No resources added yet.')}
          {c.canModerate ? (<Act path={`/v1/communities/${c.id}/resources`} back={back}><h3 data-testid="resource-add">Add a resource</h3>
            <Field label="Title" name="title" required /><Pick label="Kind" name="kind" required options={[['official_source', 'Official source'], ['guide', 'Guide'], ['checklist', 'Checklist'], ['template', 'Template'], ['video', 'Video'], ['tool', 'Tool'], ['article', 'Article']]} />
            <Field label="Web address (https)" name="url" type="url" required /><Field label="Source" name="source" required /><Field label="Description" name="description" type="textarea" rows={2} />
            <Field label="Review by" name="reviewOn" type="date" required /><Btn kind="line">Add resource</Btn></Act>) : null}
        </section>
        <section className="panel" data-testid="community-opportunities"><h2>Business opportunities</h2>
          {d.opportunities.length ? d.opportunities.map((o: any, i: number) => (<div key={i} className="row" style={{ padding: '6px 0' }}><div><Tag gold>{o.kind}</Tag> <Link href={o.link}><b>{o.title}</b></Link>
            <div className="small muted">{o.business}{o.detail ? ` · ${o.detail}` : ''}</div></div></div>)) : empty('No open requests or job openings in these industries.')}
        </section>
        <section className="panel" data-testid="community-government"><h2>Government bids and grants</h2>
          <p className="small muted">Each opportunity links to its official source and shows when that source was last checked. Read the official source before you rely on any detail here.</p>
          {[['bid', 'Government bids', d.bids, 'No government bids posted for this community.'], ['grant', 'Grant opportunities', d.grants, 'No grant opportunities posted for this community.']].map(([kind, h, list, none]: any) => (
            <div key={kind}><h3>{h}</h3>
              {list.length ? list.map((o: any) => (<div key={o.id} style={{ padding: '6px 0' }} data-testid={`community-${kind}`}>
                <b>{o.title}</b> {o.status !== 'open' ? <Tag>{o.status === 'closed' ? 'Closed' : 'Withdrawn'}</Tag> : null}
                <div className="small muted">{o.issuer}{o.number ? ` · ${o.number}` : ''}{o.dueAt ? ` · due ${dateParts(o.dueAt).full} ${dateParts(o.dueAt).time}` : ''}{o.estValueCents != null ? ` · estimated $${(o.estValueCents / 100).toLocaleString('en-US')}` : ''}</div>
                {o.summary ? <div className="small">{o.summary}</div> : null}
                <div className="small"><a href={o.sourceUrl} target="_blank" rel="noopener noreferrer">Official source</a> · <span data-testid="source-checked">Source checked {dateParts(o.sourceCheckedAt).full} {dateParts(o.sourceCheckedAt).time}{o.sourceCheckedBy ? ` by ${o.sourceCheckedBy}` : ''}</span></div>
                {c.joined && biz && o.status === 'open' ? <Act path={`/v1/communities/${c.id}/opportunities/${o.id}/track`} back={back} next={kind === 'bid' ? '/portal/bids' : '/portal/grants'} inline>
                  <input type="hidden" name="businessId" value={biz.id} /><Btn kind="line">{kind === 'bid' ? 'Track in my bids' : 'Save to my grant leads'}</Btn></Act> : null}
                {c.canModerate ? <>{' '}<Act path={`/v1/communities/${c.id}/opportunities/${o.id}`} back={back} inline><input type="hidden" name="sourceChecked:b" value="true" /><Btn kind="quiet">I checked the source today</Btn></Act>
                  {o.status === 'open' ? <Act path={`/v1/communities/${c.id}/opportunities/${o.id}`} back={back} inline><input type="hidden" name="status" value="closed" /><Btn kind="quiet">Mark closed</Btn></Act> : null}</> : null}
              </div>)) : empty(none)}
            </div>))}
          {c.canModerate ? (<Act path={`/v1/communities/${c.id}/opportunities`} back={back}><h3 data-testid="opportunity-add">Post a bid or grant</h3>
            <Pick label="Type" name="kind" required options={[['bid', 'Government bid'], ['grant', 'Grant']]} /><Field label="Title" name="title" required />
            <Field label="Agency or funder" name="issuer" required /><Pick label="Government level (bids)" name="level" options={[['federal', 'Federal'], ['state', 'State'], ['county', 'County'], ['city', 'City'], ['school_district', 'School district'], ['transit', 'Transit authority'], ['other', 'Other']]} />
            <Field label="Solicitation or opportunity number" name="number" /><Field label="Official source (https)" name="sourceUrl" type="url" required />
            <Field label="Due (Central time)" name="dueAt:dt" type="datetime-local" /><Field label="Estimated value in dollars" name="estValueCents:c" />
            <Field label="Summary" name="summary" type="textarea" rows={2} /><p className="small muted">Posting records that you checked the official source now.</p><Btn kind="line">Post opportunity</Btn></Act>) : null}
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
