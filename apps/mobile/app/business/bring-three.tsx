import React, { useState } from 'react';
import { Screen, P, H2, Chip, Row, LoadState, Card, Button, Field, Notice } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { useSession } from '../../src/lib/session';
import { errorText } from '../../src/lib/errors';
import { withMember } from '../../src/components/membergate';

type Invite = { id: string; businessName: string; contactName: string | null; contactEmail: string | null; contactPhone: string | null; nextStep: string | null; status: string;
  sentAt: string | null; credited: boolean; repliedAt: string | null; optedOutAt: string | null; pausedAt: string | null };
type Settings = { firstDays: number; finalDays: number; tasks: { id: string; title: string; status: string }[] };
const FOLLOW = ['invited', 'delivered', 'interested'];

// Bring Three Businesses on the phone, the same list, actions and follow-up timing as the website's Referrals page Bring Three tab
// (apps/web/app/portal/referrals/page.tsx) on /v1/referrals/bring-three. Credit comes only from membership records; nothing is sent to the business by the app.
function BringThree() {
  const { t } = useI18n();
  const { business } = useSession();
  const biz = business?.id;
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [f, setF] = useState({ businessName: '', contactName: '', contactEmail: '', contactPhone: '', preferredChannel: 'in_person', relationship: '', nextStep: '' });
  const [timing, setTiming] = useState<{ first: string; final: string } | null>(null);
  const set = (k: keyof typeof f) => (v: string) => setF(x => ({ ...x, [k]: v }));
  const { data, error, loading, offline, reload } = useLoad(async () => {
    const [l, st] = await Promise.all([api<{ invites: Invite[]; goal: number; credited: number }>(`/v1/referrals/bring-three/${biz}`), api<Settings>(`/v1/referrals/bring-three/${biz}/settings`)]);
    return { ...l, st };
  }, [biz], `b3-${biz}`);
  const run = (f2: () => Promise<unknown>, ok: string) => async () => { setMsg(null); try { await f2(); setMsg({ tone: 'ok', text: ok }); reload(); } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); } };
  const status = (i: Invite, s: string) => run(() => api(`/v1/referrals/bring-three/${biz}/${i.id}/status`, { body: { status: s } }), t.b3Saved);
  const follow = (i: Invite, action: string) => run(() => api(`/v1/referrals/bring-three/${biz}/${i.id}/followup`, { body: { action } }), t.b3Saved);
  const add = run(async () => {
    const opt = (v: string) => v.trim() || undefined;
    await api(`/v1/referrals/bring-three/${biz}`, { body: { businessName: f.businessName.trim(), contactName: opt(f.contactName), contactEmail: opt(f.contactEmail), contactPhone: opt(f.contactPhone),
      preferredChannel: f.preferredChannel, relationship: opt(f.relationship), nextStep: opt(f.nextStep) } });
    setF({ businessName: '', contactName: '', contactEmail: '', contactPhone: '', preferredChannel: 'in_person', relationship: '', nextStep: '' });
  }, t.b3Added);
  const first = timing?.first ?? String(data?.st.firstDays ?? ''); const final = timing?.final ?? String(data?.st.finalDays ?? '');
  const saveTiming = run(async () => { await api(`/v1/referrals/bring-three/${biz}/settings`, { method: 'PUT', body: { firstDays: Number(first), finalDays: Number(final) } }); setTiming(null); }, t.b3Saved);
  const note = (i: Invite) => i.optedOutAt ? t.b3OptedOutNote : i.repliedAt ? t.b3RepliedNote : i.pausedAt ? t.b3PausedNote : i.sentAt && FOLLOW.includes(i.status) ? t.b3OnNote : null;
  if (!biz) return <Screen testID="bring-three" edges={['bottom']}><Notice>{t.noBusiness}</Notice></Screen>;
  return (
    <Screen testID="bring-three" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <P style={{ fontSize: 14 }} testID="bring-three-what">{t.b3What}</P>
      <LoadState loading={loading} error={error} offline={offline} onRetry={reload} hasData={!!data} />
      {data ? <P testID="b3-credited" style={{ fontWeight: '700' }}>{`${data.credited} / ${data.goal} ${t.b3Credited}`}</P> : null}
      <P muted style={{ fontSize: 13 }}>{t.b3Note}</P>
      {msg ? <Notice tone={msg.tone} testID="b3-msg">{msg.text}</Notice> : null}
      {data && !data.invites.length ? <P muted testID="b3-empty">{t.b3Empty}</P> : null}
      {data?.invites.map(i => <Card key={i.id} testID="b3-row">
        <P style={{ fontWeight: '700' }}>{i.businessName}</P>
        <P muted testID="b3-status" style={{ fontSize: 13 }}>{i.credited ? t.b3_credited : (t as Record<string, string>)[`b3_${i.status}`] ?? i.status}</P>
        {[i.contactName, i.contactEmail, i.contactPhone].some(Boolean) || i.nextStep ? <P muted style={{ fontSize: 13 }}>{[i.contactName, i.contactEmail, i.contactPhone].filter(Boolean).join(' · ')}{i.nextStep ? ` · ${t.nextLabel}: ${i.nextStep}` : ''}</P> : null}
        {note(i) ? <P muted testID="b3-note" style={{ fontSize: 13 }}>{note(i)}</P> : null}
        <Row>
          {(i.status === 'draft' ? ['invited', 'interested', 'declined'] : FOLLOW.includes(i.status) ? ['interested', 'declined'] : []).filter(s => s !== i.status).map(s =>
            <Button key={s} small kind="line" title={s === 'invited' ? t.b3MarkInvited : s === 'interested' ? t.b3Interested : t.b3Declined} onPress={status(i, s)} testID={`b3-${s}`} />)}
          {i.sentAt && !i.optedOutAt && FOLLOW.includes(i.status) ? <>
            {!i.repliedAt ? <Button small kind="line" title={t.b3Replied} onPress={follow(i, 'replied')} testID="b3-replied" /> : null}
            <Button small kind="line" title={t.b3OptOut} onPress={follow(i, 'opted_out')} testID="b3-optout" />
            {!i.repliedAt ? <Button small kind="line" title={i.pausedAt ? t.b3Resume : t.b3Pause} onPress={follow(i, i.pausedAt ? 'resume' : 'pause')} testID="b3-pause" /> : null}
          </> : null}
        </Row>
      </Card>)}
      <Card testID="b3-form">
        <H2>{t.b3Invite}</H2>
        <Field label={t.b3Business} value={f.businessName} onChangeText={set('businessName')} maxLength={200} testID="b3-business" />
        <Field label={t.b3ContactName} value={f.contactName} onChangeText={set('contactName')} maxLength={120} testID="b3-contact" />
        <Field label={t.b3Email} value={f.contactEmail} onChangeText={set('contactEmail')} autoCapitalize="none" keyboardType="email-address" maxLength={200} testID="b3-email" />
        <Field label={t.b3Phone} value={f.contactPhone} onChangeText={set('contactPhone')} keyboardType="phone-pad" maxLength={30} testID="b3-phone" />
        <P muted style={{ fontSize: 13 }}>{t.b3Channel}</P>
        <Row style={{ marginBottom: 8 }}>{([['email', t.chEmail], ['sms', t.chSms], ['in_person', t.chInPerson], ['phone', t.chPhone]] as const).map(([v, l]) =>
          <Chip key={v} label={l} active={f.preferredChannel === v} onPress={() => set('preferredChannel')(v)} testID={`b3-ch-${v}`} />)}</Row>
        <Field label={t.b3Relationship} value={f.relationship} onChangeText={set('relationship')} maxLength={200} testID="b3-relationship" />
        <Field label={t.b3NextStep} value={f.nextStep} onChangeText={set('nextStep')} maxLength={300} testID="b3-next" />
        <Button title={t.b3Add} disabled={!f.businessName.trim()} onPress={add} testID="b3-add" />
      </Card>
      {data ? <Card testID="b3-followups">
        <H2>{t.b3Followups}</H2>
        <P muted style={{ fontSize: 13 }}>{t.b3FollowNote}</P>
        <Field label={t.b3First} value={first} onChangeText={v => setTiming({ first: v.replace(/\D/g, ''), final })} keyboardType="number-pad" maxLength={2} testID="b3-first" />
        <Field label={t.b3Final} value={final} onChangeText={v => setTiming({ first, final: v.replace(/\D/g, '') })} keyboardType="number-pad" maxLength={2} testID="b3-final" />
        <Button kind="line" title={t.b3SaveTiming} disabled={!first || !final} onPress={saveTiming} testID="b3-save-timing" />
        {data.st.tasks.length ? data.st.tasks.slice(0, 12).map(k => <P key={k.id} muted testID="b3-task" style={{ fontSize: 13 }}>{`${k.title} · ${k.status === 'open' ? t.taskOpen : k.status === 'done' ? t.taskDone : t.taskCancelled}`}</P>)
          : <P muted style={{ fontSize: 13 }}>{t.b3NoTasks}</P>}
      </Card> : null}
    </Screen>
  );
}

export default withMember(BringThree, true);
