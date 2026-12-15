import { portalContext } from '@/lib/portal';
import { Title } from '@/components/portal/Title';
import { Feature, ModuleStatus } from '@/components/Bits';

export default async function Community() {
  await portalContext('/portal/community');
  return (
    <>
      <Title sub="Courses, discussions, the member map and leaderboards.">Community</Title>
      <div className="grid g3" style={{ marginBottom: 20 }}>
        <Feature icon="feed" title="THE NET Feed" href="/portal/feed">Posts, photos and event news from members.</Feature>
        <Feature icon="academy" title="Classroom" href="/academy">Courses, modules and lessons with progress and certificates.</Feature>
        <Feature icon="calendar" title="Calendar" href="/portal/events">Club events and member-hosted events with one-tap RSVP.</Feature>
        <Feature icon="members" title="Members" href="/portal/database">Find members by name, industry and city.</Feature>
        <Feature icon="award" title="Levels and leaderboard" href="/community">Nine levels earned only from real activity.</Feature>
        <Feature icon="exchange" title="Business Exchange" href="/exchange">Offers, wanted posts and bartering.</Feature>
      </div>
      <ModuleStatus name="Courses and leaderboard service" detail="Classroom, points and the member map run in the member app today. The hosted versions are scheduled in Phase 4." />
    </>
  );
}
