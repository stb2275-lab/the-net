import Link from 'next/link';
import { Feature, PageHead } from '@/components/Bits';
import { pageMeta } from '@/lib/seo';

export const metadata = pageMeta('Community', 'Discussions, a member calendar, a member map, courses and levels. Points come only from real activity and never carry cash value.', '/community');

const LEVELS = ['New Member', 'Active Member', 'Connector', 'Collaborator', 'Business Builder', 'Network Leader', 'Business Mentor', 'Executive Ambassador', 'Founders Circle'];

export default function Community() {
  return (
    <>
      <PageHead eyebrow="Community" title="The network between meetings" lede="Discussions, a member calendar, a member map, courses and levels. Points come only from real activity and never carry cash value." />
      <section className="section">
        <div className="wrap grid g3">
          <Feature icon="feed" title="Community feed">Posts by category, photos, event posts, likes, comments and Find me someone like this.</Feature>
          <Feature icon="academy" title="Classroom" href="/academy">Courses, modules and lessons with progress and level-based access.</Feature>
          <Feature icon="calendar" title="Calendar" href="/events">THE NET events you can sign up for, and member events you can co-host or reach the host about.</Feature>
          <Feature icon="members" title="Members and Map" href="/members">Who is in the network and where they serve across the Metroplex.</Feature>
          <Feature icon="award" title="Levels">Nine levels earned from contributions members actually made.</Feature>
          <Feature icon="library" title="Resource library">Templates and guides with their source, owner and review date.</Feature>
        </div>
      </section>
      <section className="section dark">
        <div className="wrap">
          <div className="eyebrow">Nine levels</div>
          <h2 style={{ marginBottom: 28 }}>From New Member to Founders Circle</h2>
          <div className="grid g3">{LEVELS.map((l, i) => <div key={l} className="card"><div className="serif" style={{ fontSize: 34, color: 'var(--gold-500)' }}>{i + 1}</div><h3 style={{ margin: 0 }}>{l}</h3></div>)}</div>
          <div style={{ marginTop: 36 }}><Link className="btn btn-gold" href="/join">Join the community</Link></div>
        </div>
      </section>
    </>
  );
}
