import React from 'react';
import { router } from 'expo-router';
import { Screen, H1, P, Card, Button, Eyebrow, H2, LoadState } from '../src/components/ui';
import { api } from '../src/lib/api';
import { useLoad } from '../src/lib/useLoad';
import { useI18n } from '../src/lib/i18n';
import { useSession } from '../src/lib/session';
import { ACADEMY_CATS, catLabel, teacherLine, type Teacher } from '../src/lib/academy';
import { UnderwriterLine, useUnderwriters } from '../src/components/underwriting';

// The public Academy page, the same records and wording as the website's /academy (website RR-179): published courses by category, each
// with who teaches it ("Taught by ... of ..." or "Presented by THE NET"), the education-only line, and Teach in the Academy.
type Course = { id: string; title: string; summary: string; category: string; access?: string; instructor: string; teacher: Teacher | null; lessons: number };

export default function Academy() {
  const { t } = useI18n();
  const { me } = useSession();
  const { data, error, loading, offline, reload } = useLoad(() => api<{ courses: Course[] }>('/v1/classroom/catalog', { auth: false }), [], 'academy-courses');
  const courses = data?.courses ?? [];
  const uw = useUnderwriters('academy').data ?? [];
  const groups = ACADEMY_CATS.map(k => ({ k, list: courses.filter(c => c.category === k) })).filter(g => g.list.length);
  const take = (id: string) => router.push(me ? `/business/course/${id}` : '/sign-in');
  return (
    <Screen testID="academy" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <Eyebrow>{t.acEyebrow}</Eyebrow>
      <H1>{t.acTitle}</H1>
      <P muted>{t.acLede}</P>
      <P muted style={{ fontSize: 13 }} testID="academy-notice">{t.crEduOnly}</P>
      <LoadState loading={loading} error={error} offline={offline} onRetry={reload} hasData={!!data} />
      {data && !courses.length ? <Card testID="ac-empty"><H2>{t.acEmptyTitle}</H2><P muted>{t.acEmptyBody}</P></Card> : null}
      {groups.map(g => <React.Fragment key={g.k}>
        <H2>{catLabel(t, g.k)}</H2>
        <UnderwriterLine u={uw.find(u => u.academyCategory === g.k)} what={t.uwCategory.replace('{c}', catLabel(t, g.k))} />
        {g.list.map(c => <Card key={c.id} testID="ac-course" onPress={() => take(c.id)} label={c.title}>
          <P style={{ fontWeight: '700' }}>{c.title}</P>
          {c.access !== 'free' ? <P style={{ fontSize: 12, fontWeight: '700' }} testID="course-members">{t.acForMembers}</P> : null}
          <P muted style={{ fontSize: 13 }} testID="ac-course-teacher">{`${teacherLine(t, c.teacher, c.instructor)} · ${c.lessons === 1 ? t.acLesson1 : t.acLessons.replace('{n}', String(c.lessons))}`}</P>
          <P style={{ fontSize: 14 }}>{c.summary}</P>
          <P style={{ fontSize: 13, fontWeight: '700' }} testID="ac-course-take">{c.access === 'free' || me ? t.acTake : t.acMembersSignIn}</P>
        </Card>)}
      </React.Fragment>)}
      <Card testID="academy-teach">
        <H2>{t.acTeachTitle}</H2>
        <P>{t.acTeachBody}</P>
        <Button kind="line" title={t.tchApply} onPress={() => router.push(me ? '/business/classroom?tab=teach' : '/sign-in')} testID="ac-teach" />
      </Card>
      {me?.businesses.length ? <Button kind="line" title={t.acOpenClassroom} onPress={() => router.push('/business/classroom')} testID="ac-classroom" /> : null}
    </Screen>
  );
}
