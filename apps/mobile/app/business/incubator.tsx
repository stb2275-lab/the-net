import React, { useState } from 'react';
import { View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Screen, H1, H2, P, Chip, Row, LoadState, Card, Button, Field, Notice, Eyebrow } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { useSession } from '../../src/lib/session';
import { errorText } from '../../src/lib/errors';
import { day, dateTime } from '../../src/lib/format';
import { STAGES, stageLabel, cohortStatus, appStatus, mentorStatus, type Overview } from '../../src/lib/incubator';
import { withMember } from '../../src/components/membergate';

// Website RR-188: the Incubator inside the member area, the same records and actions as the website's /portal/incubator (GET /v1/incubator/me).
// Entrepreneurs see their training, sessions, mentor and certificate and apply; members volunteer to mentor or teach, and approved
// volunteers sign off training and mark attendance. The incubator office's own work (cohorts, decisions, matching, graduation) stays on the website.
type Item = { id: string; position: number; title: string; description: string | null; done: boolean; doneAt: string | null; signedBy: string | null; note: string | null };
type Sess = { id: string; title: string; description: string | null; startsAt: string; endsAt: string; location: string | null; trainer: string | null; present: boolean | null };
type Standing = { track: Item[]; sessions: Sess[]; itemsDone: number; itemsTotal: number; sessionsEnded: number; sessionsAttended: number; attendancePct: number };
type Me = {
  applications: { id: string; status: string; cohort: string | null; stage: string; appliedAt: string; reviewNote: string | null; needsFreeMembership: boolean }[];
  enrollment: (Standing & { id: string; status: string; cohort: { id: string; name: string; startsOn: string; endsOn: string; status: string }; attendanceRequired: number;
    mentor: { name: string; business: string | null } | null; graduatedAt: string | null; certificateCode: string | null }) | null;
  mentor: { id: string; status: string; expertise: string[]; bio: string; availability: string | null; reviewNote: string | null } | null;
  mentees: (Standing & { enrollmentId: string; name: string; business: string | null; cohort: string; status: string; attendanceRequired: number })[];
  teaching: { id: string; title: string; cohort: string; startsAt: string; endsAt: string; location: string | null; roster: { enrollmentId: string; name: string; present: boolean | null }[] }[];
};
type Tab = 'program' | 'apply' | 'mentor';

function IncubatorPortal() {
  const { t, locale } = useI18n();
  const { me } = useSession();
  const p = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<Tab>(p.tab === 'apply' || p.tab === 'mentor' ? p.tab : 'program');
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const { data: m, error, loading, offline, reload } = useLoad(() => api<Me>('/v1/incubator/me'), [me?.user.id], 'incubator-me');
  const ov = useLoad(() => tab === 'apply' ? api<Overview>('/v1/incubator/overview', { auth: false }) : Promise.resolve(null), [tab]);
  const bizs = me?.businesses ?? [];
  const [form, setForm] = useState({ stage: '', cohortId: '', businessId: '', businessIdea: '', goals: '', needsFree: false });
  const [vol, setVol] = useState<{ businessId: string; expertise: string; bio: string; availability: string } | null>(null);
  const run = async (key: string, f: () => Promise<unknown>, ok: string, after?: () => void) => {
    setMsg(null); setBusy(key);
    try { await f(); setMsg({ tone: 'ok', text: ok }); after?.(); reload(); }
    catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
    finally { setBusy(null); }
  };
  if (!me) return <Screen testID="incubator-portal" edges={['bottom']}><Notice>{t.errorSignIn}</Notice><Button title={t.signIn} onPress={() => router.push('/sign-in')} testID="ip-sign-in" /></Screen>;
  const dates = (a: string, b: string) => t.ipDates.replace('{a}', day(a, locale)).replace('{b}', day(b, locale));
  const e = m?.enrollment ?? null;
  const v = vol ?? { businessId: bizs[0]?.id ?? '', expertise: m?.mentor?.expertise.join(', ') ?? '', bio: m?.mentor?.bio ?? '', availability: m?.mentor?.availability ?? '' };
  const steps = t.ipSteps.split('\n');
  return (
    <Screen testID="incubator-portal" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <H1>{t.ipTitle}</H1>
      <P muted style={{ fontSize: 13 }} testID="page-purpose">{t.ipSub}</P>
      <View testID="how-steps" style={{ marginBottom: 10 }}>{steps.map((s, i) => <P key={i} style={{ fontSize: 13 }} testID="how-step">{`${i + 1}. ${s}`}</P>)}</View>
      <Row style={{ marginBottom: 10 }}>
        <Chip label={t.ipTabProgram} active={tab === 'program'} onPress={() => { setTab('program'); setMsg(null); }} testID="ip-tab-program" />
        <Chip label={t.ipTabApply} active={tab === 'apply'} onPress={() => { setTab('apply'); setMsg(null); }} testID="ip-tab-apply" />
        <Chip label={m?.mentor?.status === 'approved' ? t.ipTabMentoring : t.ipTabMentor} active={tab === 'mentor'} onPress={() => { setTab('mentor'); setMsg(null); }} testID="ip-tab-mentor" />
      </Row>
      {msg ? <Notice tone={msg.tone} testID="ip-msg">{msg.text}</Notice> : null}
      <LoadState loading={loading} error={error} offline={offline} onRetry={reload} hasData={!!m} />
      {m && tab === 'program' ? (!e ? <Card testID="inc-no-enrollment">
        {m.applications[0] ? (() => { const a = m.applications[0]; return <>
          <P style={{ fontWeight: '700' }}>{`${t.ipYourApp} · ${appStatus(t, a.status)}`}</P>
          <P muted style={{ fontSize: 13 }} testID="inc-app-line">{[t.ipSent.replace('{date}', day(a.appliedAt, locale)), stageLabel(t, a.stage), a.cohort].filter(Boolean).join(' · ')}</P>
          {a.reviewNote ? <P style={{ fontSize: 14 }}>{a.reviewNote}</P> : null}
          {a.status === 'applied' ? <Button small kind="line" title={t.ipWithdraw} busy={busy === 'wd'} onPress={() => run('wd', () => api(`/v1/incubator/applications/${a.id}/withdraw`, { body: {} }), t.ipSaved)} testID="inc-withdraw" /> : null}
        </>; })() : <><P>{t.ipNotIn}</P><Button small title={t.ipTabApply} onPress={() => setTab('apply')} testID="inc-go-apply" /></>}
      </Card> : <>
        <Card testID="inc-enrollment">
          <P style={{ fontWeight: '700' }}>{`${e.cohort.name} · ${e.status === 'graduated' ? t.ipGraduated : e.status === 'withdrawn' ? t.ipWithdrawn : cohortStatus(t, e.cohort.status)}`}</P>
          <P muted style={{ fontSize: 13 }}>{dates(e.cohort.startsOn, e.cohort.endsOn)}</P>
          <P style={{ fontSize: 14 }} testID="inc-progress">{t.ipProgress.replace('{d}', String(e.itemsDone)).replace('{n}', String(e.itemsTotal)).replace('{p}', String(e.attendanceRequired))
            .replace('{att}', e.sessionsEnded ? t.ipAttSoFar.replace('{pct}', String(e.attendancePct)).replace('{n}', String(e.sessionsEnded)) : t.ipAttNone)}</P>
          <P style={{ fontSize: 14 }} testID="inc-mentor">{e.mentor ? t.ipMentor.replace('{name}', e.mentor.name + (e.mentor.business ? `, ${e.mentor.business}` : '')) : t.ipNoMentor}</P>
          {e.certificateCode ? <Row><Button small title={t.ipCert} onPress={() => router.push(`/incubator/certificate/${e.certificateCode}`)} testID="inc-cert-link" /><P muted style={{ fontSize: 13 }}>{t.ipCertNo.replace('{code}', e.certificateCode)}</P></Row> : null}
        </Card>
        <Card testID="inc-training"><H2>{t.ipTraining}</H2>
          {e.track.length ? e.track.map((i, n) => <View key={i.id} testID="inc-item" style={{ marginBottom: 8 }}>
            <P style={{ fontWeight: '700' }}>{`${n + 1}. ${i.title} · ${i.done ? t.ipSignedOff : t.ipNotYet}`}</P>
            {i.description ? <P style={{ fontSize: 13 }}>{i.description}</P> : null}
            {i.done && i.doneAt ? <P muted style={{ fontSize: 13 }}>{t.ipSignedOn.replace('{date}', day(i.doneAt, locale)) + (i.signedBy ? t.ipSignedBy.replace('{name}', i.signedBy) : '') + (i.note ? `: ${i.note}` : '')}</P> : null}
          </View>) : <P muted>{t.ipNoTrack}</P>}
        </Card>
        <Card testID="inc-sessions"><H2>{t.ipSessions}</H2>
          {e.sessions.length ? e.sessions.map(s => <View key={s.id} testID="inc-session" style={{ marginBottom: 8 }}>
            <P style={{ fontWeight: '700' }}>{s.title}</P>
            <P muted style={{ fontSize: 13 }}>{[dateTime(s.startsAt, locale), s.location, s.trainer ? t.ipTaughtBy.replace('{name}', s.trainer) : null].filter(Boolean).join(' · ')}</P>
            <P style={{ fontSize: 13 }} testID="inc-session-state">{s.present === true ? t.ipThere : s.present === false ? t.ipMissed : new Date(s.endsAt) < new Date() ? t.ipNotMarked : t.ipComing}</P>
          </View>) : <P muted>{t.ipNoSessions}</P>}
        </Card>
      </>) : null}
      {m && tab === 'apply' ? (e?.status === 'enrolled' ? <P muted testID="inc-in-cohort">{t.ipInCohort}</P>
        : m.applications.some(a => a.status === 'applied') ? <P muted testID="inc-already-applied">{t.ipAlready}</P>
        : <Card testID="inc-apply">
          <P style={{ fontSize: 13, fontWeight: '700' }}>{t.ipStage}</P>
          <Row>{STAGES.map(s => <Chip key={s} label={stageLabel(t, s)} active={form.stage === s} onPress={() => setForm({ ...form, stage: s })} testID={`inc-stage-${s}`} />)}</Row>
          {(ov.data?.cohorts ?? []).filter(c => ['open', 'planned'].includes(c.status)).length ? <>
            <P style={{ fontSize: 13, fontWeight: '700' }}>{t.ipCohort}</P>
            <Row>
              <Chip label={t.ipNext} active={!form.cohortId} onPress={() => setForm({ ...form, cohortId: '' })} testID="inc-cohort-next" />
              {(ov.data?.cohorts ?? []).filter(c => ['open', 'planned'].includes(c.status)).map(c => <Chip key={c.id} label={t.ipStarts.replace('{name}', c.name).replace('{date}', day(c.startsOn, locale))} active={form.cohortId === c.id} onPress={() => setForm({ ...form, cohortId: c.id })} testID="inc-cohort" />)}
            </Row></> : null}
          {bizs.length ? <>
            <P style={{ fontSize: 13, fontWeight: '700' }}>{t.ipBiz}</P>
            <Row>
              <Chip label={t.ipNoBiz} active={!form.businessId} onPress={() => setForm({ ...form, businessId: '' })} testID="inc-biz-none" />
              {bizs.map(b => <Chip key={b.id} label={b.name} active={form.businessId === b.id} onPress={() => setForm({ ...form, businessId: b.id })} testID="inc-biz" />)}
            </Row></> : null}
          <Field label={t.ipIdea} value={form.businessIdea} onChangeText={x => setForm({ ...form, businessIdea: x })} multiline testID="inc-idea" />
          <Field label={t.ipGoals} value={form.goals} onChangeText={x => setForm({ ...form, goals: x })} multiline testID="inc-goals" />
          <Chip label={t.ipNeedsFree} active={form.needsFree} onPress={() => setForm({ ...form, needsFree: !form.needsFree })} testID="inc-needs-free" />
          <Button title={t.ipSend} busy={busy === 'apply'} onPress={() => {
            if (!form.stage) return setMsg({ tone: 'error', text: t.ipPickStage });
            if (form.businessIdea.trim().length < 20 || form.goals.trim().length < 20) return setMsg({ tone: 'error', text: t.ipTooShort });
            run('apply', () => api('/v1/incubator/apply', { body: { stage: form.stage, businessIdea: form.businessIdea.trim(), goals: form.goals.trim(), needsFreeMembership: form.needsFree,
              ...(form.cohortId ? { cohortId: form.cohortId } : {}), ...(form.businessId ? { businessId: form.businessId } : {}) } }), t.ipApplied, () => setTab('program'));
          }} testID="inc-send" />
        </Card>) : null}
      {m && tab === 'mentor' ? (m.mentor?.status !== 'approved' ? <>
        {m.mentor ? <Card testID="inc-mentor-status"><P style={{ fontWeight: '700' }}>{`${t.ipOffer} · ${mentorStatus(t, m.mentor.status)}`}</P>{m.mentor.reviewNote ? <P style={{ fontSize: 14 }}>{m.mentor.reviewNote}</P> : null}</Card> : null}
        {m.mentor?.status === 'declined' ? null : <Card testID="inc-mentor-apply">
          <P style={{ fontSize: 14 }}>{t.ipVolNote}</P>
          {bizs.length ? <><P style={{ fontSize: 13, fontWeight: '700' }}>{t.ipYourBiz}</P>
            <Row>{bizs.map(b => <Chip key={b.id} label={b.name} active={v.businessId === b.id} onPress={() => setVol({ ...v, businessId: b.id })} testID="inc-vol-biz" />)}</Row></> : null}
          <Field label={t.ipExpertise} value={v.expertise} placeholder={t.ipExpertisePh} onChangeText={x => setVol({ ...v, expertise: x })} testID="inc-vol-expertise" />
          <Field label={t.ipBio} value={v.bio} onChangeText={x => setVol({ ...v, bio: x })} multiline testID="inc-vol-bio" />
          <Field label={t.ipAvail} value={v.availability} onChangeText={x => setVol({ ...v, availability: x })} testID="inc-vol-avail" />
          <Button title={m.mentor ? t.ipUpdateBtn : t.ipOfferBtn} busy={busy === 'vol'} onPress={() => {
            const exp = v.expertise.split(',').map(x => x.trim()).filter(x => x.length >= 2);
            if (!exp.length || v.bio.trim().length < 20) return setMsg({ tone: 'error', text: t.ipBioShort });
            run('vol', () => api('/v1/incubator/mentor/apply', { body: { expertise: exp, bio: v.bio.trim(), ...(v.availability.trim() ? { availability: v.availability.trim() } : {}), ...(v.businessId ? { businessId: v.businessId } : {}) } }), t.ipOffered, () => setVol(null));
          }} testID="inc-vol-send" />
        </Card>}
      </> : <>
        <Card testID="inc-mentees"><H2>{t.ipMentees}</H2>
          {m.mentees.length ? m.mentees.map(x => <View key={x.enrollmentId} testID="inc-mentee" style={{ marginBottom: 14 }}>
            <P style={{ fontWeight: '700' }}>{x.name + (x.business ? ` · ${x.business}` : '')}</P>
            <P muted style={{ fontSize: 13 }} testID="inc-mentee-line">{t.ipMenteeLine.replace('{cohort}', x.cohort).replace('{d}', String(x.itemsDone)).replace('{n}', String(x.itemsTotal)).replace('{pct}', String(x.attendancePct)).replace('{p}', String(x.attendanceRequired))}</P>
            {x.track.map(i => <Row key={i.id} style={{ alignItems: 'center' }}>
              <P style={{ fontSize: 14, flex: 1 }} testID="inc-mentee-item">{i.title + (i.done && i.doneAt ? ` · ${t.ipSignedOn.replace('{date}', day(i.doneAt, locale))}` : '')}</P>
              {x.status !== 'enrolled' ? null : <Button small kind={i.done ? 'line' : 'gold'} title={i.done ? t.ipReopen : t.ipSignOff} busy={busy === x.enrollmentId + i.id}
                onPress={() => run(x.enrollmentId + i.id, () => api(`/v1/incubator/enrollments/${x.enrollmentId}/progress/${i.id}`, { body: { done: !i.done } }), t.ipSaved)} testID={i.done ? 'inc-reopen' : 'inc-sign-off'} />}
            </Row>)}
          </View>) : <P muted>{t.ipNoMentees}</P>}
        </Card>
        <Card testID="inc-teaching"><H2>{t.ipTeaching}</H2>
          {m.teaching.length ? m.teaching.map(s => <View key={s.id} testID="inc-teach-session" style={{ marginBottom: 14 }}>
            <P style={{ fontWeight: '700' }}>{s.title}</P>
            <P muted style={{ fontSize: 13 }}>{[s.cohort, dateTime(s.startsAt, locale), s.location].filter(Boolean).join(' · ')}</P>
            {new Date(s.startsAt) > new Date() ? <P muted style={{ fontSize: 13 }}>{t.ipMarkLater}</P> : s.roster.map(r => <Row key={r.enrollmentId} style={{ alignItems: 'center' }}>
              <P style={{ fontSize: 14, flex: 1 }} testID="inc-roster">{`${r.name} · ${r.present === true ? t.ipPresent : r.present === false ? t.ipAbsent : t.ipUnmarked}`}</P>
              <Button small kind="line" title={t.ipPresent} busy={busy === s.id + r.enrollmentId + 'p'} onPress={() => run(s.id + r.enrollmentId + 'p', () => api(`/v1/incubator/sessions/${s.id}/attendance`, { body: { enrollmentId: r.enrollmentId, present: true } }), t.ipSaved)} testID="inc-present" />
              <Button small kind="line" title={t.ipAbsent} busy={busy === s.id + r.enrollmentId + 'a'} onPress={() => run(s.id + r.enrollmentId + 'a', () => api(`/v1/incubator/sessions/${s.id}/attendance`, { body: { enrollmentId: r.enrollmentId, present: false } }), t.ipSaved)} testID="inc-absent" />
            </Row>)}
          </View>) : <P muted>{t.ipNoTeaching}</P>}
        </Card>
      </>) : null}
      <Eyebrow>{t.inEyebrow}</Eyebrow>
      <Button small kind="line" title={t.discoverIncubator} onPress={() => router.push('/incubator')} testID="ip-public" />
    </Screen>
  );
}

export default withMember(IncubatorPortal, false, true);
