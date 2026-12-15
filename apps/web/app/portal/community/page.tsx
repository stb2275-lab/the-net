import { portalContext } from '@/lib/portal';
import { Title } from '@/components/portal/Title';
import { Feature } from '@/components/Bits';

export default async function Community() {
  await portalContext('/portal/community');
  return (
    <>
      <Title sub="Courses, discussions, the member map and leaderboards. Points come only from real activity.">Community</Title>
      <div className="grid g3" style={{ marginBottom: 20 }}>
        <Feature icon="feed" title="THE NET Feed" href="/portal/feed">Posts, photos and event news from members.</Feature>
        <Feature icon="academy" title="Classroom" href="/portal/classroom">Courses, modules and lessons with progress, quizzes and certificates.</Feature>
        <Feature icon="award" title="Levels and leaderboard" href="/portal/classroom?tab=leaders">Nine levels earned from real activity.</Feature>
        <Feature icon="user" title="Mentorship" href="/portal/classroom?tab=mentors">Find a mentor or offer to mentor.</Feature>
        <Feature icon="calendar" title="Calendar" href="/portal/events">THE NET events and member-hosted events with one-tap RSVP.</Feature>
        <Feature icon="members" title="Members and map" href="/portal/members">Every active member by industry and city.</Feature>
        <Feature icon="share" title="Discussions" href="/portal/network?tab=discussions">Questions and answers between members.</Feature>
        <Feature icon="library" title="Resource library" href="/portal/network?tab=resources">Templates, guides and links members share.</Feature>
        <Feature icon="exchange" title="Business Exchange" href="/portal/network?tab=wanted">Offers, Business Wanted and bartering.</Feature>
      </div>
    </>
  );
}
