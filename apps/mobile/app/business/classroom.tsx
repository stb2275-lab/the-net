import React, { useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { Screen, P, H2, Chip, Row, LoadState, Card, Button, Field, Notice, Eyebrow } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { errorText } from '../../src/lib/errors';
import { PointsLine } from '../../src/components/membersline';

type Me = { points: number; level: number; levelName: string; next: { level: number; name: string; pointsNeeded: number } | null };
type Course = { id: string; title: string; summary: string; category: string; instructor: string; minLevel: number; status: string; lessons: number; completedLessons: number };
type Mentor = { userId: string; name: string; headline: string | null; topics: string; openSlots: number };
type Mentorship = { id: string; role: 'mentor' | 'mentee'; mentor: string; mentee: string; goals: string; status: string; milestones: { title: string; done: boolean }[] | null };
export type Tab = 'courses' | 'mine' | 'levels' | 'mentors';
const TABS: Tab[] = ['courses', 'mine', 'levels', 'mentors'];
export const CATS = ['starting', 'funding', 'credit', 'govcon', 'grants', 'sales_marketing', 'ai', 'social', 'real_estate', 'construction', 'leadership', 'compliance', 'accounting', 'operations'] as const;

// Classroom, the same records as the website's /portal/classroom: courses, courses I teach, levels and mentorship (/v1/classroom).
// Points and levels are shown for the member only; there is no ranking of members.
export default function Classroom() {
  const { t } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const p = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<Tab>(TABS.includes(p.tab as Tab) ? p.tab as Tab : p.tab === 'leaders' ? 'levels' : 'courses');
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [nc, setNc] = useState({ title: '', summary: '', category: 'starting' as string, access: 'member' as string, minLevel: '1' });
  const [goals, setGoals] = useState<Record<string, string>>({});
  const [mp, setMp] = useState({ topics: '', capacity: '2', accepting: true });
  const [ms, setMs] = useState<Record<string, string>>({});
  const me = useLoad(() => api<Me>('/v1/classroom/points/me'), [], 'classroom-me');
  const lv = useLoad(() => api<{ levels: { level: number; minPoints: number }[] }>('/v1/classroom/levels'), [], 'classroom-levels-line');
  const { data, error, loading, offline, reload } = useLoad(async () => {
    if (tab === 'courses' || tab === 'mine') return { courses: (await api<{ courses: Course[] }>(`/v1/classroom/courses${tab === 'mine' ? '?mine=true' : ''}`)).courses };
    if (tab === 'levels') return { levels: await api<{ levels: { level: number; name: string; minPoints: number }[]; rules: { event: string; points: number; dailyCap: number }[] }>('/v1/classroom/levels') };
    const [m, mine] = await Promise.all([api<{ mentors: Mentor[] }>('/v1/classroom/mentors'), api<{ mentorships: Mentorship[] }>('/v1/classroom/mentorships')]);
    return { mentors: m.mentors, mentorships: mine.mentorships };
  }, [tab], `classroom-${tab}`);
  const run = (f: () => Promise<unknown>) => async () => { setMsg(null); try { await f(); setMsg({ tone: 'ok', text: t.crSaved }); reload(); } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); } };
  const create = async () => {
    setMsg(null);
    try {
      const r = await api<{ id: string }>('/v1/classroom/courses', { body: { title: nc.title.trim(), summary: nc.summary.trim(), category: nc.category, access: nc.access, minLevel: Number(nc.minLevel) } });
      setNc({ title: '', summary: '', category: 'starting', access: 'member', minLevel: '1' });
      router.push(`/business/course/${r.id}`);
    } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
  };
  const lvl = Number(nc.minLevel); const cap = Number(mp.capacity);
  const st = (s: string) => tx[`crSt_${s}`] ?? s;
  const courseCard = (c: Course) => <Card key={c.id} testID="course-row" onPress={() => router.push(`/business/course/${c.id}`)} label={c.title}>
    <Eyebrow>{`${tx[`crCat_${c.category}`] ?? c.category}${tab === 'mine' ? ` · ${st(c.status)}` : ''}`}</Eyebrow>
    <P style={{ fontWeight: '700' }}>{c.title}</P>
    <P muted style={{ fontSize: 13 }}>{`${c.instructor} · ${c.lessons} ${t.crLessons}${c.minLevel > 1 ? ` · ${t.crOpensAt} ${c.minLevel}` : ''}`}</P>
    <P style={{ fontSize: 14 }}>{c.summary}</P>
    <P muted style={{ fontSize: 13 }} testID="course-progress">{`${c.completedLessons} ${t.crDoneOf} ${c.lessons}`}</P>
  </Card>;
  return (
    <Screen testID="classroom" refreshing={loading} onRefresh={() => { reload(); me.reload(); }} edges={['bottom']}>
      <P muted style={{ fontSize: 13 }}>{t.crNote}</P>
      {me.data ? <Card testID="classroom-points">
        <P style={{ fontWeight: '700' }} testID="classroom-level">{`${t.crPoints}: ${me.data.points} · ${t.crLevel} ${me.data.level} · ${me.data.levelName}`}</P>
        <P muted style={{ fontSize: 13 }}>{me.data.next ? `${t.crToNext} ${me.data.next.name}: ${me.data.next.pointsNeeded}` : t.crTop}</P>
      </Card> : null}
      {lv.data && tab !== 'levels' ? <PointsLine levels={lv.data.levels} onRules={() => { setMsg(null); setTab('levels'); }} /> : null}
      <Row style={{ marginBottom: 8 }}>
        {([['courses', t.crTabCourses], ['mine', t.crTabMine], ['levels', t.crTabLevels], ['mentors', t.crTabMentors]] as [Tab, string][]).map(([k, l]) => <Chip key={k} label={l} active={tab === k} onPress={() => { setMsg(null); setTab(k); }} testID={`classroom-tab-${k}`} />)}
      </Row>
      {msg ? <Notice tone={msg.tone} testID="classroom-msg">{msg.text}</Notice> : null}
      <LoadState loading={loading} error={error} offline={offline} onRetry={reload} hasData={!!data} />

      {(tab === 'courses' || tab === 'mine') && data && 'courses' in data ? <>
        {data.courses!.length ? data.courses!.map(courseCard) : <P muted testID="courses-none">{tab === 'mine' ? t.crNoMine : t.crNoCourses}</P>}
        {tab === 'mine' ? <Card testID="course-form">
          <H2>{t.crCreate}</H2>
          <Field label={t.crTitleField} value={nc.title} onChangeText={v => setNc({ ...nc, title: v })} maxLength={160} testID="course-title" />
          <Field label={t.crSummary} value={nc.summary} onChangeText={v => setNc({ ...nc, summary: v })} multiline maxLength={2000} testID="course-summary" />
          <P muted style={{ fontSize: 13 }}>{t.crCategory}</P>
          <Row style={{ marginBottom: 8 }}>{CATS.map(k => <Chip key={k} label={tx[`crCat_${k}`]!} active={nc.category === k} onPress={() => setNc({ ...nc, category: k })} testID={`course-cat-${k}`} />)}</Row>
          <P muted style={{ fontSize: 13 }}>{t.crWho}</P>
          <Row style={{ marginBottom: 8 }}>{(['member', 'free', 'premium'] as const).map(k => <Chip key={k} label={tx[`crAcc_${k}`]!} active={nc.access === k} onPress={() => setNc({ ...nc, access: k })} testID={`course-access-${k}`} />)}</Row>
          <Field label={t.crMinLevel} value={nc.minLevel} onChangeText={v => setNc({ ...nc, minLevel: v })} keyboardType="number-pad" maxLength={1} testID="course-min-level" />
          <P muted style={{ fontSize: 13 }}>{t.crApprovalNote}</P>
          <Button title={t.crCreateBtn} disabled={nc.title.trim().length < 3 || nc.summary.trim().length < 10 || !(lvl >= 1 && lvl <= 9)} onPress={create} testID="course-create" />
        </Card> : null}
      </> : null}

      {tab === 'levels' && data && 'levels' in data ? <Card testID="levels">
        <H2>{t.crLevels}</H2>
        {data.levels!.levels.map(l => <P key={l.level} style={{ fontSize: 14 }} testID="level-row">{`${t.crLevel} ${l.level} · ${l.name} · ${l.minPoints} ${t.crPointsWord}`}</P>)}
        <H2>{t.crHowEarned}</H2>
        {data.levels!.rules.map(r => <P key={r.event} style={{ fontSize: 14 }} testID="rule-row">{`${tx[`crRule_${r.event}`] ?? r.event.replace(/_/g, ' ')}: ${r.points} ${t.crPointsWord}, ${t.crUpTo} ${r.dailyCap} ${t.crADay}`}</P>)}
      </Card> : null}

      {tab === 'mentors' && data && 'mentors' in data ? <>
        <H2>{t.crMentors}</H2>
        {data.mentors!.length ? data.mentors!.map(m => <Card key={m.userId} testID="mentor-row">
          <P style={{ fontWeight: '700' }}>{m.name}</P>
          <P muted style={{ fontSize: 13 }}>{`${m.topics} · ${m.openSlots} ${t.crOpen}`}</P>
          {m.openSlots ? <Row style={{ alignItems: 'flex-end' }}>
            <Field label={t.crGoals} value={goals[m.userId] ?? ''} onChangeText={v => setGoals({ ...goals, [m.userId]: v })} maxLength={2000} testID="mentor-goals" />
            <Button small kind="line" title={t.crAsk} disabled={(goals[m.userId] ?? '').trim().length < 5}
              onPress={run(async () => { await api('/v1/classroom/mentorships', { body: { mentorUserId: m.userId, goals: (goals[m.userId] ?? '').trim() } }); setGoals({ ...goals, [m.userId]: '' }); })} testID="mentor-ask" />
          </Row> : null}
        </Card>) : <P muted testID="mentors-none">{t.crNoMentors}</P>}
        <Card testID="mentor-profile">
          <H2>{t.crOffer}</H2>
          <Field label={t.crTopics} value={mp.topics} onChangeText={v => setMp({ ...mp, topics: v })} multiline maxLength={1000} testID="mentor-topics" />
          <Field label={t.crCapacity} value={mp.capacity} onChangeText={v => setMp({ ...mp, capacity: v })} keyboardType="number-pad" maxLength={2} testID="mentor-capacity" />
          <Row style={{ marginBottom: 8 }}><Chip label={t.crAccepting} active={mp.accepting} onPress={() => setMp({ ...mp, accepting: !mp.accepting })} testID="mentor-accepting" /></Row>
          <Button title={t.crSave} disabled={mp.topics.trim().length < 5 || !(cap >= 1 && cap <= 10)} onPress={run(() => api('/v1/classroom/mentor-profile', { method: 'PUT', body: { topics: mp.topics.trim(), capacity: cap, accepting: mp.accepting } }))} testID="mentor-save" />
        </Card>
        <H2>{t.crYourMentorships}</H2>
        {data.mentorships!.length ? data.mentorships!.map(m => <Card key={m.id} testID="mentorship-row">
          <Eyebrow>{`${st(m.status)} · ${t.crYouAre} ${tx[`crRole_${m.role}`]}`}</Eyebrow>
          <P style={{ fontWeight: '700' }}>{m.role === 'mentor' ? m.mentee : m.mentor}</P>
          <P style={{ fontSize: 14 }}>{m.goals}</P>
          {(m.milestones ?? []).map((x, i) => <P key={i} style={{ fontSize: 13 }} testID="milestone">{`${x.done ? t.crMilestoneDone : t.crMilestoneOpen} · ${x.title}`}</P>)}
          {m.role === 'mentor' && m.status === 'requested' ? <Row>
            <Button small kind="line" title={t.nwAccept} onPress={run(() => api(`/v1/classroom/mentorships/${m.id}`, { body: { action: 'accept' } }))} testID="mentorship-accept" />
            <Button small kind="line" title={t.nwDecline} onPress={run(() => api(`/v1/classroom/mentorships/${m.id}`, { body: { action: 'decline' } }))} testID="mentorship-decline" />
          </Row> : null}
          {m.status === 'active' ? <Row style={{ alignItems: 'flex-end' }}>
            <Field label={t.crNewMilestone} value={ms[m.id] ?? ''} onChangeText={v => setMs({ ...ms, [m.id]: v })} maxLength={200} testID="milestone-title" />
            <Button small kind="line" title={t.crAdd} disabled={!(ms[m.id] ?? '').trim()} onPress={run(async () => { await api(`/v1/classroom/mentorships/${m.id}`, { body: { action: 'add_milestone', title: (ms[m.id] ?? '').trim() } }); setMs({ ...ms, [m.id]: '' }); })} testID="milestone-add" />
          </Row> : null}
        </Card>) : <P muted testID="mentorships-none">{t.crNoMentorships}</P>}
      </> : null}
    </Screen>
  );
}
