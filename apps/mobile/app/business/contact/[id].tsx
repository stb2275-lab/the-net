import React, { useState } from 'react';
import { Linking } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Screen, H1, H2, P, Card, Field, Button, ListItem, LoadState, Notice, Chip, Row, Divider } from '../../../src/components/ui';
import { api } from '../../../src/lib/api';
import { useLoad } from '../../../src/lib/useLoad';
import { useI18n } from '../../../src/lib/i18n';
import { useSession } from '../../../src/lib/session';
import { errorText } from '../../../src/lib/errors';
import { money, day, dateTime } from '../../../src/lib/format';
import { contactName, type Contact, type Task } from '../../../src/lib/crm';
import { ContactDocuments } from '../../../src/components/crmdocs';
import { TestimonialAsk } from '../../../src/components/testimonialask';
import { MemberLink } from '../../../src/components/memberlink';
import { ContactTickets } from '../../../src/components/tickets';
import { ContactAppointments } from '../../../src/components/appointments';
import { withMember } from '../../../src/components/membergate';

type Detail = { contact: Contact; timeline: { id: string; kind: string; body: string | null; at: string }[]; tasks: Task[];
  opportunities: { id: string; name: string; stage: string; status: string; valueCents: number | null; currency: string }[] };
// The same activity kinds the website offers (apps/web/app/portal/crm/contact.tsx). Event activities also arrive from check-ins (website RR-159).
const KINDS = ['note', 'call', 'meeting', 'email', 'sms', 'social', 'event', 'quote', 'reply'] as const;

// One contact: how to reach them, everything logged with them, their tasks and opportunities, and quick logging from the phone.
function ContactDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, locale } = useI18n();
  const { business } = useSession();
  const biz = business!.id;
  const { data, error, loading, reload } = useLoad(() => api<Detail>(`/v1/crm/${biz}/contacts/${id}`), [biz, id]);
  const [kind, setKind] = useState<(typeof KINDS)[number]>('note');
  const [body, setBody] = useState('');
  const [task, setTask] = useState('');
  const [due, setDue] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const kindLabel: Record<string, string> = { note: t.kindNote, call: t.kindCall, meeting: t.kindMeeting, email: t.kindEmail, sms: t.actKind_sms, social: t.actKind_social, event: t.actKind_event, quote: t.actKind_quote, reply: t.actKind_reply, file: t.actKind_file };
  const run = async (what: string, f: () => Promise<unknown>, ok: string) => {
    setBusy(what); setMsg(null);
    try { await f(); if (ok) setMsg({ tone: 'ok', text: ok }); reload(); } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); } finally { setBusy(null); }
  };
  const log = () => run('log', () => api(`/v1/crm/${biz}/activities`, { body: { contactId: id, kind, body: body.trim() } }).then(() => setBody('')), t.activitySaved);
  const dueOk = !due.trim() || /^\d{4}-\d{2}-\d{2}$/.test(due.trim());
  const addTask = () => run('task', () => api(`/v1/crm/${biz}/tasks`, { body: { title: task.trim(), contactId: id, dueAt: due.trim() ? new Date(due.trim() + 'T17:00:00').toISOString() : undefined } })
    .then(() => { setTask(''); setDue(''); }), t.taskSaved);
  const toggle = (k: Task) => run('toggle', () => api(`/v1/crm/${biz}/tasks/${k.id}`, { method: 'PATCH', body: { status: k.status === 'open' ? 'done' : 'open' } }), '');
  const c = data?.contact;
  return (
    <Screen testID="contact" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <LoadState loading={loading} error={error} onRetry={reload} hasData={!!data} />
      {c ? <>
        <H1>{contactName(c)}</H1>
        {c.title || c.companyName ? <P muted>{[c.title, c.companyName].filter(Boolean).join(' · ')}</P> : null}
        {c.doNotContact ? <Notice testID="contact-dnc">{t.doNotContact}</Notice> : <Row style={{ marginVertical: 8 }}>
          {c.phone ? <Button small kind="dark" testID="contact-call" title={t.callContact} onPress={() => Linking.openURL('tel:' + c.phone!.replace(/[^0-9+]/g, ''))} /> : null}
          {c.email ? <Button small kind="dark" testID="contact-mail" title={t.emailContact} onPress={() => Linking.openURL('mailto:' + c.email)} /> : null}
        </Row>}
        {c.email ? <P selectable>{c.email}</P> : null}
        {c.phone ? <P selectable>{c.phone}</P> : null}
        {msg ? <Notice tone={msg.tone} testID="contact-result">{msg.text}</Notice> : null}
        <P accessibilityRole="link" style={{ fontSize: 14, textDecorationLine: 'underline' }} onPress={() => router.push(`/business/crm?tab=inbox&inboxContact=${id}`)} testID="contact-inbox">{t.ibContactLink}</P>
        <Card>
          <H2>{t.logActivity}</H2>
          <Row style={{ marginBottom: 8 }}>{KINDS.map(k => <Chip key={k} testID={'kind-' + k} label={kindLabel[k]!} active={kind === k} onPress={() => setKind(k)} />)}</Row>
          <Field label={t.activityBody} value={body} onChangeText={setBody} multiline maxLength={4000} testID="activity-body" />
          <Button testID="activity-save" title={t.save} busy={busy === 'log'} disabled={!body.trim()} onPress={log} />
        </Card>
        <H2>{t.tasks}</H2>
        {data!.tasks.length ? data!.tasks.map(k => <ListItem key={k.id} testID="contact-task" title={k.title} subtitle={[k.status === 'done' ? t.doneTasks : null, k.dueAt ? day(k.dueAt, locale) : null].filter(Boolean).join(' · ')}
          right={k.status === 'canceled' ? undefined : <P onPress={() => toggle(k)}>{k.status === 'open' ? t.markDone : t.reopen}</P>} />) : <P muted>{t.noTasks}</P>}
        <Field label={t.taskTitle} value={task} onChangeText={setTask} maxLength={300} testID="task-title" />
        <Field label={t.dueDate} value={due} onChangeText={setDue} autoCorrect={false} testID="task-due" />
        <Button testID="task-save" kind="dark" title={t.addTask} busy={busy === 'task'} disabled={!task.trim() || !dueOk} onPress={addTask} />
        <Divider />
        <H2>{t.opportunities}</H2>
        {data!.opportunities.length ? data!.opportunities.map(o => <ListItem key={o.id} testID="contact-opp" title={o.name} subtitle={[o.stage, o.status, money(o.valueCents, locale, o.currency)].filter(Boolean).join(' · ')} />) : <P muted>{t.noOpportunities}</P>}
        <Divider />
        <ContactDocuments biz={biz} contactId={id} onChange={reload} />
        <MemberLink key={'ml' + id} biz={biz} contact={c} canEdit={['owner', 'manager'].includes(business!.role)} onChanged={reload} />
        <TestimonialAsk key={'tq' + id} biz={biz} contactId={id} name={contactName(c)} archived={!!(c as { archivedAt?: string | null }).archivedAt} />
        <Divider />
        <ContactAppointments biz={biz} contactId={id} canEdit={['owner', 'manager', 'sales_rep'].includes(business!.role)} />
        <ContactTickets biz={biz} contactId={id} canWork={['owner', 'manager', 'sales_rep'].includes(business!.role)} />
        <Divider />
        <H2>{t.timeline}</H2>
        {data!.timeline.length ? data!.timeline.map(a => <ListItem key={a.id} testID="contact-activity" title={a.body || kindLabel[a.kind] || a.kind} subtitle={`${kindLabel[a.kind] ?? a.kind} · ${dateTime(a.at, locale)}`} />) : <P muted>{t.noTimeline}</P>}
      </> : null}
    </Screen>
  );
}

export default withMember(ContactDetail, true);
