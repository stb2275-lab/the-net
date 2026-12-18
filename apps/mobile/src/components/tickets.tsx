import React, { useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { P, H2, Card, Field, Button, Notice, Chip, Row, LoadState } from './ui';
import { api } from '../lib/api';
import { useLoad } from '../lib/useLoad';
import { useI18n } from '../lib/i18n';
import { errorText } from '../lib/errors';
import { dateTime } from '../lib/format';

// Customer support tickets on CRM contacts, the same as the website (website RR-116, /v1/crm/:biz/tickets): subject, details, priority,
// the channel it came in on, dated notes, and status moves only along the allowed steps. Owners, managers and sales representatives work
// tickets; other team members read them. Each change is logged on the contact's timeline by the API.
export type Ticket = { id: string; contactId: string; contactName: string | null; subject: string; description: string | null; priority: string; channel: string; status: string; resolvedAt: string | null; createdAt: string };
const PRIORITIES = ['urgent', 'high', 'normal', 'low'];
const CHANNELS = ['email', 'phone', 'in_person', 'website', 'message', 'other'];
const MOVES: Record<string, string[]> = { open: ['waiting', 'resolved'], waiting: ['open', 'resolved'], resolved: ['closed', 'open'], closed: ['open'] };
const VIEWS = ['active', 'resolved', 'closed', 'all'] as const;
class LocalProblem extends Error {}

function Pickers({ priority, channel, onPriority, onChannel, prefix }: { priority: string; channel: string; onPriority: (v: string) => void; onChannel: (v: string) => void; prefix: string }) {
  const { t } = useI18n();
  const tx = t as unknown as Record<string, string>;
  return <>
    <P style={{ fontSize: 13 }}>{t.tkPriority}</P>
    <Row style={{ gap: 6, marginBottom: 8 }}>{PRIORITIES.map(p => <Chip key={p} label={tx[`tkP_${p}`] ?? p} active={priority === p} onPress={() => onPriority(p)} testID={`${prefix}-p-${p}`} />)}</Row>
    <P style={{ fontSize: 13 }}>{t.tkChannel}</P>
    <Row style={{ gap: 6, marginBottom: 8 }}>{CHANNELS.map(c => <Chip key={c} label={tx[`tkC_${c}`] ?? c} active={channel === c} onPress={() => onChannel(c)} testID={`${prefix}-c-${c}`} />)}</Row>
  </>;
}

export function TicketRow({ x, biz, onChange, showContact, canWork }: { x: Ticket; biz: string; onChange: () => void; showContact?: boolean; canWork: boolean }) {
  const { t, locale } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const base = `/v1/crm/${biz}/tickets/${x.id}`;
  const one = useLoad(() => api<{ notes: { id: string; body: string; createdAt: string }[] }>(base), [base, x.status, x.subject, x.priority, x.channel, x.description]);
  const [mode, setMode] = useState<'note' | 'edit' | null>(null);
  const [note, setNote] = useState('');
  const [ed, setEd] = useState({ subject: x.subject, description: x.description ?? '', priority: x.priority, channel: x.channel });
  const [msg, setMsg] = useState<string | null>(null); const [busy, setBusy] = useState<string | null>(null);
  const run = async (key: string, fn: () => Promise<unknown>) => {
    setMsg(null); setBusy(key);
    try { await fn(); setMode(null); setNote(''); onChange(); one.reload(); } catch (e) { setMsg(e instanceof LocalProblem ? e.message : errorText(e, t)); } finally { setBusy(null); }
  };
  return (
    <Card testID="ticket">
      <P style={{ fontWeight: '700' }}>{x.subject}</P>
      <P style={{ fontSize: 13 }} testID="tk-tags">{`${tx[`tkS_${x.status}`] ?? x.status}, ${t.tkPriorityOf.replace('{p}', tx[`tkP_${x.priority}`] ?? x.priority)}`}</P>
      <P muted style={{ fontSize: 13 }} testID="tk-when">{`${t.tkOpened} ${dateTime(x.createdAt, locale)}, ${t.tkBy} ${tx[`tkC_${x.channel}`] ?? x.channel}${x.resolvedAt ? `, ${t.tkResolvedOn} ${dateTime(x.resolvedAt, locale)}` : ''}`}</P>
      {showContact ? <P style={{ fontSize: 13, textDecorationLine: 'underline' }} accessibilityRole="link" onPress={() => router.push(`/business/contact/${x.contactId}`)} testID="tk-contact">{x.contactName ?? t.tkContact}</P> : null}
      {x.description ? <P style={{ fontSize: 14 }}>{x.description}</P> : null}
      {one.data?.notes.length ? <View testID="tk-notes">{one.data.notes.map(n => <P key={n.id} style={{ fontSize: 13 }} testID="tk-note">{`${dateTime(n.createdAt, locale)}: ${n.body}`}</P>)}</View> : null}
      {msg ? <Notice tone="error" testID="tk-error">{msg}</Notice> : null}
      {canWork ? <>
        <Row style={{ gap: 6, marginTop: 6 }}>
          {(MOVES[x.status] ?? []).map(s => <Button key={s} small kind="line" title={tx[`tkMove_${x.status}_${s}`] ?? s} busy={busy === s}
            onPress={() => run(s, () => api(base, { method: 'PATCH', body: { status: s } }))} testID={`tk-move-${s}`} />)}
          <Button small kind="line" title={t.tkAddNote} onPress={() => setMode(m => m === 'note' ? null : 'note')} testID="tk-note-open" />
          <Button small kind="line" title={t.tkEdit} onPress={() => setMode(m => m === 'edit' ? null : 'edit')} testID="tk-edit-open" />
        </Row>
        {mode === 'note' ? <View style={{ marginTop: 8 }}>
          <Field label={t.tkNote} value={note} onChangeText={setNote} multiline maxLength={4000} testID="tk-note-body" />
          <Button small title={t.tkSaveNote} busy={busy === 'note'} onPress={() => run('note', async () => { if (!note.trim()) throw new LocalProblem(t.tkNeedNote); await api(`${base}/notes`, { body: { body: note.trim() } }); })} testID="tk-note-save" />
        </View> : null}
        {mode === 'edit' ? <View style={{ marginTop: 8 }}>
          <Field label={t.tkSubject} value={ed.subject} onChangeText={v => setEd({ ...ed, subject: v })} maxLength={160} testID="tke-subject" />
          <Pickers priority={ed.priority} channel={ed.channel} onPriority={v => setEd({ ...ed, priority: v })} onChannel={v => setEd({ ...ed, channel: v })} prefix="tke" />
          <Field label={t.tkDetails} value={ed.description} onChangeText={v => setEd({ ...ed, description: v })} multiline maxLength={4000} testID="tke-details" />
          <Button small title={t.tkSave} busy={busy === 'edit'} onPress={() => run('edit', async () => {
            if (!ed.subject.trim()) throw new LocalProblem(t.tkNeedSubject);
            await api(base, { method: 'PATCH', body: { subject: ed.subject.trim(), description: ed.description.trim(), priority: ed.priority, channel: ed.channel } });
          })} testID="tke-save" />
        </View> : null}
      </> : null}
    </Card>
  );
}

export function NewTicket({ biz, contactId, onDone }: { biz: string; contactId: string; onDone: () => void }) {
  const { t } = useI18n();
  const init = { subject: '', description: '', priority: 'normal', channel: 'email' };
  const [f, setF] = useState(init);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null); const [busy, setBusy] = useState(false);
  const add = async () => {
    setMsg(null);
    if (!f.subject.trim()) { setMsg({ tone: 'error', text: t.tkNeedSubject }); return; }
    setBusy(true);
    try { await api(`/v1/crm/${biz}/tickets`, { body: { contactId, subject: f.subject.trim(), description: f.description.trim(), priority: f.priority, channel: f.channel } }); setF(init); setMsg({ tone: 'ok', text: t.tkOpenedMsg }); onDone(); }
    catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); } finally { setBusy(false); }
  };
  return (
    <Card testID="tk-new">
      <H2>{t.tkNew}</H2>
      {msg ? <Notice tone={msg.tone} testID="tk-new-msg">{msg.text}</Notice> : null}
      <Field label={t.tkSubject} value={f.subject} onChangeText={v => setF({ ...f, subject: v })} maxLength={160} testID="tkn-subject" />
      <Pickers priority={f.priority} channel={f.channel} onPriority={v => setF({ ...f, priority: v })} onChannel={v => setF({ ...f, channel: v })} prefix="tkn" />
      <Field label={t.tkDetails} value={f.description} onChangeText={v => setF({ ...f, description: v })} multiline maxLength={4000} testID="tkn-details" />
      <Button title={t.tkOpen} busy={busy} onPress={add} testID="tkn-add" />
    </Card>
  );
}

/** A contact's support tickets, urgent first, with the new ticket form for those who work tickets. */
export function ContactTickets({ biz, contactId, canWork }: { biz: string; contactId: string; canWork: boolean }) {
  const { t } = useI18n();
  const list = useLoad(() => api<{ tickets: Ticket[] }>(`/v1/crm/${biz}/tickets?view=all&contactId=${contactId}`).then(r => r.tickets), [biz, contactId]);
  return (
    <View testID="contact-tickets">
      <H2>{t.tkTitle}</H2>
      <LoadState loading={list.loading} error={list.error} onRetry={list.reload} hasData={!!list.data} />
      {list.data && !list.data.length ? <P muted testID="tk-none-contact">{t.tkNoneContact}</P> : null}
      {list.data?.map(x => <TicketRow key={x.id} x={x} biz={biz} onChange={list.reload} canWork={canWork} />)}
      {canWork ? <NewTicket biz={biz} contactId={contactId} onDone={list.reload} /> : null}
    </View>
  );
}

export function TicketsTab({ biz, view: initial, canWork }: { biz: string; view?: string; canWork: boolean }) {
  const { t } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const [v, setV] = useState<typeof VIEWS[number]>(VIEWS.includes(initial as never) ? initial as typeof VIEWS[number] : 'active');
  const list = useLoad(() => api<{ counts: Record<string, number>; tickets: Ticket[] }>(`/v1/crm/${biz}/tickets?view=${v}`), [biz, v]);
  return (
    <View testID="crm-tickets">
      <Row style={{ gap: 6, marginBottom: 8 }}>
        {VIEWS.map(k => <Chip key={k} label={`${tx[`tkV_${k}`] ?? k} (${list.data?.counts[k] ?? 0})`} active={v === k} onPress={() => setV(k)} testID={`tk-view-${k}`} />)}
      </Row>
      <P muted style={{ fontSize: 13 }}>{t.tkTabNote}</P>
      <LoadState loading={list.loading} error={list.error} onRetry={list.reload} hasData={!!list.data} />
      {list.data && !list.data.tickets.length ? <P muted testID="tk-none">{t.tkNone}</P> : null}
      {list.data?.tickets.map(x => <TicketRow key={x.id} x={x} biz={biz} onChange={list.reload} showContact canWork={canWork} />)}
    </View>
  );
}
