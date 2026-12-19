import React, { useState } from 'react';
import { Linking } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Screen, P, H2, Chip, Row, LoadState, Card, Button, Field, Notice, Eyebrow } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { errorText } from '../../src/lib/errors';
import { dateTime } from '../../src/lib/format';
import { useSession } from '../../src/lib/session';
import { withMember } from '../../src/components/membergate';

// Leadership portal, the same as the website's /portal/leadership (/v1/leadership): private mail between board members, administrators and
// leaders the office adds, with email buttons that open the leader's own email program. Mail stays inside THE NET; nothing is emailed by the server.
type Leader = { userId: string; name: string; email: string; roles: string[]; added: boolean };
type Who = { userId: string; name: string };
type Thread = { id: string; subject: string; lastMessageAt: string; messages: number; unread: number; lastFrom: string | null };
type Detail = { thread: { id: string; subject: string; archived: boolean }; messages: { id: string; from: Who; to: Who[]; cc: Who[]; body: string | null; at: string }[] };
type View = 'inbox' | 'sent' | 'archived' | 'write' | 'leaders';
const VIEWS: View[] = ['inbox', 'sent', 'archived', 'write', 'leaders'];
type Msg = { tone: 'ok' | 'error'; text: string } | null;

const mailto = (to: string[], cc: string[] = [], subject = '') => {
  const q: string[] = [];
  if (cc.length) q.push('cc=' + cc.map(encodeURIComponent).join(','));
  if (subject) q.push('subject=' + encodeURIComponent(subject));
  return `mailto:${to.map(encodeURIComponent).join(',')}${q.length ? '?' + q.join('&') : ''}`;
};

function ThreadView({ id, leaders, setMsg, onBack }: { id: string; leaders: Leader[]; setMsg: (m: Msg) => void; onBack: () => void }) {
  const { t, locale } = useI18n();
  const { data, error, loading, reload } = useLoad(() => api<Detail>(`/v1/leadership/mail/threads/${id}`), [id], 'lead-thread-' + id);
  const [body, setBody] = useState(''); const [all, setAll] = useState(true); const [busy, setBusy] = useState(false);
  if (loading || error || !data) return <LoadState loading={loading} error={error} onRetry={reload} hasData={false} />;
  const last = data.messages[data.messages.length - 1]!;
  const ids = [...new Set(data.messages.flatMap(m => [m.from.userId, ...m.to.map(x => x.userId), ...m.cc.map(x => x.userId)]))];
  const emails = ids.map(u => leaders.find(l => l.userId === u)?.email).filter((e): e is string => !!e);
  const run = async (fn: () => Promise<unknown>, after?: () => void) => {
    setMsg(null); setBusy(true);
    try { await fn(); after?.(); setMsg({ tone: 'ok', text: t.ldSent }); reload(); } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); } finally { setBusy(false); }
  };
  return (
    <>
      <Button small kind="line" title={t.ldBack} onPress={onBack} testID="lead-back" />
      <H2>{data.thread.subject}</H2>
      {data.messages.map(m => <Card key={m.id} testID="lead-message">
        <Eyebrow>{`${m.from.name} · ${dateTime(m.at, locale)}`}</Eyebrow>
        <P muted style={{ fontSize: 13 }} testID="lead-message-to">{`${t.ldTo} ${m.to.map(x => x.name).join(', ')}${m.cc.length ? ` · ${t.ldCc} ${m.cc.map(x => x.name).join(', ')}` : ''}`}</P>
        <P testID="lead-message-body">{m.body ?? t.ldCannotOpen}</P>
      </Card>)}
      <Row style={{ marginBottom: 12 }}>
        <Button small kind="line" busy={busy} title={data.thread.archived ? t.ldUnarchive : t.ldArchive} onPress={() => run(() => api(`/v1/leadership/mail/threads/${id}/archive`, { body: { archived: !data.thread.archived } }))} testID="lead-archive" />
        {emails.length ? <Button small kind="line" title={t.ldEmailThread} onPress={() => Linking.openURL(mailto(emails, [], `Re: ${data.thread.subject}`))} testID="lead-email-thread" /> : null}
      </Row>
      <Card testID="lead-reply">
        <H2>{t.ldReply}</H2>
        <P muted style={{ fontSize: 13 }}>{`${t.ldReplyGoesTo} ${last.from.name}. ${t.ldReplyAllNote}`}</P>
        <Field label={t.ldMessage} value={body} onChangeText={setBody} multiline maxLength={20000} testID="lead-reply-body" />
        <P testID="lead-reply-all" accessibilityRole="checkbox" accessibilityState={{ checked: all }} aria-checked={all} onPress={() => setAll(x => !x)}>{all ? '☑' : '☐'} {t.ldReplyAll}</P>
        <Button title={t.ldSendReply} busy={busy} disabled={!body.trim()} onPress={() => run(() => api(`/v1/leadership/mail/threads/${id}/reply`, { body: { body: body.trim(), replyAll: all } }), () => setBody(''))} testID="lead-reply-send" />
      </Card>
    </>
  );
}

function WriteView({ leaders, myId, setMsg, onSent }: { leaders: Leader[]; myId: string | null; setMsg: (m: Msg) => void; onSent: () => void }) {
  const { t } = useI18n();
  const [subject, setSubject] = useState(''); const [body, setBody] = useState(''); const [pick, setPick] = useState<Record<string, 'to' | 'cc' | undefined>>({});
  const [busy, setBusy] = useState(false);
  const to = Object.keys(pick).filter(k => pick[k] === 'to'); const cc = Object.keys(pick).filter(k => pick[k] === 'cc');
  const send = async () => {
    setMsg(null); setBusy(true);
    try { await api('/v1/leadership/mail', { body: { subject: subject.trim(), to, cc, body: body.trim() } }); setMsg({ tone: 'ok', text: t.ldSent }); onSent(); }
    catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); } finally { setBusy(false); }
  };
  return (
    <Card testID="lead-write">
      <H2>{t.ldNewMail}</H2>
      <Field label={t.ldSubject} value={subject} onChangeText={setSubject} maxLength={160} testID="lead-subject" />
      {leaders.filter(l => l.userId !== myId).map(l => <Row key={l.userId} style={{ marginBottom: 6 }}>
        <P style={{ flex: 1, minWidth: 140 }} testID="lead-pick-name">{`${l.name}${l.roles.length ? ` · ${l.roles.join(', ')}` : ''}`}</P>
        <Chip label={t.ldTo} active={pick[l.userId] === 'to'} onPress={() => setPick(p => ({ ...p, [l.userId]: p[l.userId] === 'to' ? undefined : 'to' }))} testID={`lead-to-${l.userId}`} />
        <Chip label={t.ldCc} active={pick[l.userId] === 'cc'} onPress={() => setPick(p => ({ ...p, [l.userId]: p[l.userId] === 'cc' ? undefined : 'cc' }))} testID={`lead-cc-${l.userId}`} />
      </Row>)}
      <Field label={t.ldMessage} value={body} onChangeText={setBody} multiline maxLength={20000} testID="lead-body" />
      <P muted style={{ fontSize: 13 }}>{t.ldStaysInside}</P>
      <Button title={t.ldSend} busy={busy} disabled={!subject.trim() || !body.trim() || !to.length} onPress={send} testID="lead-send" />
    </Card>
  );
}

function LeadersView({ leaders, canManage, setMsg, reload }: { leaders: Leader[]; canManage: boolean; setMsg: (m: Msg) => void; reload: () => void }) {
  const { t } = useI18n();
  const [email, setEmail] = useState(''); const [title, setTitle] = useState(''); const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>, after?: () => void) => {
    setMsg(null); setBusy(true);
    try { await fn(); after?.(); setMsg({ tone: 'ok', text: t.gvDone }); reload(); } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); } finally { setBusy(false); }
  };
  return (
    <>
      <Card testID="lead-leaders">
        <H2>{t.ldLeaders}</H2>
        <P muted style={{ fontSize: 13 }}>{t.ldEmailNote}</P>
        <Button small title={t.ldEmailAll} onPress={() => Linking.openURL(mailto(leaders.map(l => l.email)))} testID="lead-email-all" />
        {leaders.map(l => <Row key={l.userId} style={{ marginTop: 8 }}>
          <P style={{ flex: 1, minWidth: 160 }} testID="lead-leader">{`${l.name}${l.roles.length ? ` · ${l.roles.join(' · ')}` : ''} · ${l.email}`}</P>
          <Button small kind="line" title={t.ldEmail} onPress={() => Linking.openURL(mailto([l.email]))} testID="lead-email-one" />
          {canManage && l.added ? <Button small kind="line" busy={busy} title={t.ldRemove} onPress={() => run(() => api(`/v1/leadership/leaders/${l.userId}`, { method: 'DELETE' }))} testID="lead-remove" /> : null}
        </Row>)}
      </Card>
      {canManage ? <Card testID="lead-add">
        <H2>{t.ldAddLeader}</H2>
        <P muted style={{ fontSize: 13 }}>{t.ldAddNote}</P>
        <Field label={t.ldAccountEmail} value={email} onChangeText={setEmail} maxLength={254} autoCapitalize="none" keyboardType="email-address" testID="lead-add-email" />
        <Field label={t.ldLeaderTitle} value={title} onChangeText={setTitle} maxLength={80} testID="lead-add-title" />
        <Button title={t.ldAddLeader} busy={busy} disabled={!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) || title.trim().length < 2} onPress={() => run(() => api('/v1/leadership/leaders', { body: { email: email.trim(), title: title.trim() } }), () => { setEmail(''); setTitle(''); })} testID="lead-add-send" />
      </Card> : null}
    </>
  );
}

function Leadership() {
  const { t, locale } = useI18n();
  const { me } = useSession();
  const p = useLocalSearchParams<{ view?: string; thread?: string }>();
  const [view, setView] = useState<View>(VIEWS.includes(p.view as View) ? p.view as View : 'inbox');
  const [thread, setThread] = useState<string | null>(p.thread ?? null);
  const [msg, setMsg] = useState<Msg>(null);
  const who = useLoad(() => api<{ leader: boolean; canManage: boolean; unread: number }>('/v1/leadership/me'), [view, thread], 'lead-me');
  const leaders = useLoad(() => who.data?.leader ? api<{ leaders: Leader[] }>('/v1/leadership/leaders').then(r => r.leaders) : Promise.resolve([] as Leader[]), [who.data?.leader]);
  const box = view === 'inbox' || view === 'sent' || view === 'archived' ? view : null;
  const list = useLoad(() => who.data?.leader && box && !thread ? api<{ threads: Thread[] }>(`/v1/leadership/mail?box=${box}`).then(r => r.threads) : Promise.resolve(null), [who.data?.leader, box, thread]);
  const go = (v: View, keepMsg = false) => { setView(v); setThread(null); if (!keepMsg) setMsg(null); router.setParams({ view: v, thread: undefined }); };
  const label: Record<View, string> = { inbox: who.data?.unread ? `${t.ldInbox} (${who.data.unread})` : t.ldInbox, sent: t.ldSentBox, archived: t.ldArchived, write: t.ldWrite, leaders: t.ldLeadersTab };
  return (
    <Screen testID="leadership" edges={['bottom']}>
      <P muted style={{ fontSize: 13 }}>{t.ldNote}</P>
      {who.loading || who.error ? <LoadState loading={who.loading} error={who.error} onRetry={who.reload} hasData={!!who.data} /> : null}
      {who.data && !who.data.leader ? <Card testID="lead-not-leader"><P style={{ fontWeight: '700' }}>{t.ldNotLeader}</P><P muted>{t.ldNotLeaderNote}</P></Card> : null}
      {who.data?.leader ? <>
        <Row style={{ marginBottom: 12 }}>{VIEWS.map(v => <Chip key={v} label={label[v]} active={view === v && !thread} onPress={() => go(v)} testID={`lead-view-${v}`} />)}</Row>
        {msg ? <Notice tone={msg.tone} testID="lead-msg">{msg.text}</Notice> : null}
        {leaders.loading || leaders.error ? <LoadState loading={leaders.loading} error={leaders.error} onRetry={leaders.reload} hasData={false} /> : null}
        {leaders.data ? thread ? <ThreadView id={thread} leaders={leaders.data} setMsg={setMsg} onBack={() => { setThread(null); router.setParams({ thread: undefined }); }} />
          : view === 'write' ? <WriteView leaders={leaders.data} myId={me?.user.id ?? null} setMsg={setMsg} onSent={() => go('sent', true)} />
          : view === 'leaders' ? <LeadersView leaders={leaders.data} canManage={who.data.canManage} setMsg={setMsg} reload={leaders.reload} />
          : list.loading || list.error ? <LoadState loading={list.loading} error={list.error} onRetry={list.reload} hasData={false} />
          : list.data?.length ? list.data.map(th => <Card key={th.id} testID="lead-thread">
              <Eyebrow>{`${th.unread ? `${t.ldNew} · ` : ''}${dateTime(th.lastMessageAt, locale)}`}</Eyebrow>
              <P style={{ fontWeight: '700' }}>{th.subject}</P>
              <P muted style={{ fontSize: 13 }}>{`${th.lastFrom ?? ''} · ${th.messages} ${th.messages === 1 ? t.ldMessageOne : t.ldMessages}`}</P>
              <Button small kind="line" title={t.ldOpen} onPress={() => { setMsg(null); setThread(th.id); }} testID="lead-thread-open" />
            </Card>)
          : <P muted testID="lead-empty">{box === 'inbox' ? t.ldEmptyInbox : box === 'sent' ? t.ldEmptySent : t.ldEmptyArchived}</P> : null}
      </> : null}
    </Screen>
  );
}

export default withMember(Leadership, false);
