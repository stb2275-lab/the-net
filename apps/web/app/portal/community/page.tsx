import Link from 'next/link';
import { api } from '@/lib/api';
import { portalContext, type SP } from '@/lib/portal';
import { Title } from '@/components/portal/Title';
import { Feature } from '@/components/Bits';
import { Act, Btn, Field, Flash, Tag } from '@/components/portal/Kit';

export default async function Community({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  await portalContext('/portal/community');
  const cats = await api<{ categories: { id: string; key: string; name: string; nameEs: string | null; isDefault: boolean; archived: boolean; posts: number }[] }>('/v1/social/categories?includeArchived=true');
  const back = '/portal/community';
  return (
    <>
      <Title sub="Courses, discussions, the map and levels for the whole network. Points come only from real activity. For groups by industry, see Industry Communities.">Community hub</Title>
      <Flash sp={sp} />
      <PointsLine />
      <div className="grid g3" style={{ marginBottom: 20 }}>
        <Feature icon="feed" title="THE NET Feed" href="/portal/feed">Posts by category, photos and event news from members.</Feature>
        <Feature icon="academy" title="Classroom" href="/portal/classroom">Courses, modules and lessons with progress, quizzes and certificates.</Feature>
        <Feature icon="award" title="Levels" href="/portal/classroom?tab=levels">Nine levels earned from real activity.</Feature>
        <Feature icon="user" title="Mentorship" href="/portal/classroom?tab=mentors">Find a mentor or offer to mentor.</Feature>
        <Feature icon="calendar" title="Calendar" href="/portal/events">THE NET events to sign up for, and member events to co-host or ask the host about.</Feature>
        <Feature icon="members" title="Members and Map" href="/portal/members">Every active member by industry and city.</Feature>
        <Feature icon="share" title="Discussions" href="/portal/network?tab=discussions">Questions and answers between members.</Feature>
        <Feature icon="library" title="Resource library" href="/portal/network?tab=resources">Templates and guides with their source, owner, usage rights and review date.</Feature>
        <Feature icon="exchange" title="Business Exchange" href="/portal/network?tab=wanted">Offers, Business Wanted and bartering.</Feature>
      </div>
      {cats.ok ? (
        <div className="grid g2">
          <div className="panel"><h2>Feed categories</h2>
            {cats.data.categories.map(c => (
              <div key={c.id} className="row"><div><b>{c.name}</b>{c.nameEs ? <span className="small muted"> · {c.nameEs}</span> : null} {c.archived ? <Tag>Archived</Tag> : null}
                <div className="small muted">{c.posts} posts{c.isDefault ? ' · founding category' : ''}</div></div>
                <Act path={`/v1/social/categories/${c.id}`} method="PATCH" back={back} inline><input type="hidden" name="archived:b" value={c.archived ? 'false' : 'true'} /><Btn kind="quiet">{c.archived ? 'Restore' : 'Archive'}</Btn></Act>
              </div>
            ))}
          </div>
          <Act path="/v1/social/categories" back={back} className="panel"><h2>Add a category</h2>
            <p className="small muted">Community administrators can add as many categories as the network needs.</p>
            <Field label="Name" name="name" required /><Field label="Spanish name" name="nameEs" /><Btn>Add category</Btn>
          </Act>
        </div>
      ) : null}
    </>
  );
}

// RR-168 (audit F-18): the points rule and the points each level needs, read from the same rules the Classroom uses.
async function PointsLine() {
  const lv = await api<{ levels: { level: number; name: string; minPoints: number }[]; rules: { event: string; points: number; dailyCap: number }[] }>('/v1/classroom/levels');
  if (!lv.ok) return null;
  const levels = lv.data.levels.filter(l => l.level > 1).map(l => `level ${l.level} at ${l.minPoints}`).join(', ');
  return <p className="small" data-testid="points-line" style={{ margin: '0 0 16px' }}><b>How points work.</b> You earn points only from real activity, such as finishing a lesson or coming to an event, with a daily limit for each kind. {levels ? `Levels open as points add up: ${levels}.` : ''} <Link href="/portal/classroom?tab=levels">See every rule</Link></p>;
}
