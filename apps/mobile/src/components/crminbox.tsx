import React, { useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { P, H2, Card, Chip, Row, Button, Field, Notice, ListItem, LoadState } from './ui';
import { api } from '../lib/api';
import { useLoad } from '../lib/useLoad';
import { useI18n } from '../lib/i18n';
import { useSession } from '../lib/session';
import { errorText } from '../lib/errors';
import { dateTime, day } from '../lib/format';

// Website RR-203 (V30 0056 port): the CRM Conversation inbox. A business links a member conversation its person is in to one of its CRM
// contacts and keeps private team notes on it. The link never shows the conversation to the team: only the people in it read or send
// its messages, and the API returns the conversation only to them. Team notes stay in the CRM and are never sent.
type Thread = { id: string; contactId: string; contactName: string; conversationId: string | null; canEdit: boolean; status: string; noteCount: number; updatedAt: string };
type Note = { id: string; authorId: string | null; body: string | null; createdAt: string };
type Msg = { id: string; body: string | null; senderId: string; createdAt: string; deleted: boolean; attachmentAssetId?: string | null };
const STATUSES = ['open', 'pending', 'resolved', 'archived'] as const;
const key = () => Array.from({ length: 24 }, () => 'abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(Math.random() * 36)]).join('');

export function InboxTab({ biz, canWrite, conversation, contact }: { biz: string; canWrite: boolean; conversation?: string; contact?: string }) {
  const { t, locale } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const { me } = useSession();
  const myId = me?.user.id;
  const b = `/v1/crm/${biz}/inbox`;
  const [conv, setConv] = useState(conversation ?? null);
  const [forContact, setForContact] = useState(contact ?? null);
  const [filter, setFilter] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [pick, setPick] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [noteKey, setNoteKey] = useState(key);
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const qs = new URLSearchParams({ offset: String(page), ...(forContact ? { contactId: forContact } : {}), ...(conv ? { conversationId: conv } : {}), ...(filter ? { status: filter } : {}) }).toString();
  const list = useLoad(() => api<{ threads: Thread[]; hasMore: boolean }>(`${b}?${qs}`), [qs]);
  const options = useLoad(() => conv && canWrite ? api<{ contacts: { id: string; name: string }[]; hasMore: boolean }>(`${b}/options?${new URLSearchParams({ conversationId: conv, ...(query ? { q: query } : {}) })}`) : Promise.resolve(null), [conv, query, canWrite]);
  const detail = useLoad(() => open ? api<{ thread: Thread; notes: Note[]; hasMore: boolean }>(`${b}/${open}`) : Promise.resolve(null), [open]);
  const d = detail.data;
  const messages = useLoad(() => d?.thread.conversationId ? api<{ messages: Msg[] }>(`/v1/messages/conversations/${d.thread.conversationId}/messages?limit=50`).then(r => r.messages) : Promise.resolve(null), [d?.thread.conversationId ?? null]);
  const run = async (k: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(k); setMsg(null);
    try { await fn(); setMsg({ tone: 'ok', text: ok }); } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); } finally { setBusy(null); }
  };
  const label = (s: string) => tx[`ibSt_${s}`] ?? s;
  return (
    <View testID="crm-inbox">
      <Card>
        <H2>{t.ibTitle}</H2>
        <P style={{ fontSize: 14 }}>{t.ibIntro}</P>
        <Row>
          <Button small kind="line" title={t.ibChoose} onPress={() => router.push('/messages')} testID="ib-choose" />
          {conv || forContact || filter ? <Button small kind="line" title={t.ibShowAll} onPress={() => { setConv(null); setForContact(null); setFilter(null); setPage(0); setOpen(null); }} testID="ib-show-all" /> : null}
        </Row>
      </Card>
      {msg ? <Notice tone={msg.tone} testID="ib-result">{msg.text}</Notice> : null}

      {conv && canWrite ? <Card testID="inbox-link">
        <H2>{t.ibLinkTitle}</H2>
        <Field label={t.ibSearch} value={q} onChangeText={setQ} onSubmitEditing={() => setQuery(q.trim())} testID="ib-search" />
        <Button small kind="line" title={t.ibSearchGo} onPress={() => setQuery(q.trim())} testID="ib-search-go" />
        {options.error ? <Notice tone="error">{errorText(options.error, t)}</Notice> : options.data && options.data.contacts.length ? <>
          <P style={{ fontSize: 13, fontWeight: '700' }}>{t.ibPick}</P>
          <Row>{options.data.contacts.map(c => <Chip key={c.id} label={c.name} active={pick === c.id} onPress={() => setPick(c.id)} testID="ib-option" />)}</Row>
          <P testID="ib-confirm" accessibilityRole="checkbox" accessibilityState={{ checked: sure }} aria-checked={sure} onPress={() => setSure(s => !s)} style={{ fontSize: 14 }}>{sure ? '☑' : '☐'} {t.ibConfirm}</P>
          <Button title={t.ibLink} busy={busy === 'link'} disabled={!pick || !sure}
            onPress={() => run('link', async () => { const r = await api<{ id: string }>(b, { body: { conversationId: conv, contactId: pick, confirm: true } }); setPick(null); setSure(false); list.reload(); setOpen(r.id); setStatus(null); }, t.ibLinked)} testID="ib-link" />
        </> : options.data ? <P muted testID="ib-no-options">{t.ibNoOptions}</P> : null}
      </Card> : null}

      <H2>{t.ibThreads}</H2>
      <Row>{(['all', ...STATUSES] as const).map(s => <Chip key={s} label={label(s)} active={(filter ?? 'all') === s} onPress={() => { setFilter(s === 'all' ? null : s); setPage(0); setOpen(null); }} testID={`ib-filter-${s}`} />)}</Row>
      <LoadState loading={list.loading} error={list.error} onRetry={list.reload} hasData={!!list.data} />
      <View testID="inbox-threads">
        {list.data?.threads.length ? list.data.threads.map(x => <ListItem key={x.id} testID="inbox-thread" title={x.contactName}
          subtitle={`${x.noteCount === 1 ? t.ibNote1 : t.ibNotes.replace('{n}', String(x.noteCount))} · ${day(x.updatedAt, locale)} · ${label(x.status)}`}
          onPress={() => { setOpen(x.id); setStatus(null); setNote(''); setNoteKey(key()); }} />) : list.data ? <P muted testID="ib-none">{t.ibNone}</P> : null}
      </View>
      {list.data && (page > 0 || list.data.hasMore) ? <Row>
        {page > 0 ? <Button small kind="line" title={t.ibPrev} onPress={() => setPage(Math.max(0, page - 50))} testID="ib-prev" /> : null}
        {list.data.hasMore ? <Button small kind="line" title={t.ibMore} onPress={() => setPage(page + 50)} testID="ib-more" /> : null}
      </Row> : null}

      {open ? <Card testID="inbox-detail">
        {detail.error ? <Notice tone="error">{errorText(detail.error, t)}</Notice> : d ? <>
          <H2>{d.thread.contactName}</H2>
          <P accessibilityRole="link" style={{ fontSize: 14, textDecorationLine: 'underline' }} onPress={() => router.push(`/business/contact/${d.thread.contactId}`)} testID="ib-open-contact">{t.ibOpenContact}</P>
          {d.thread.canEdit ? <>
            <P style={{ fontSize: 13, fontWeight: '700' }}>{t.ibStatus}</P>
            <Row>{STATUSES.map(s => <Chip key={s} label={label(s)} active={(status ?? d.thread.status) === s} onPress={() => setStatus(s)} testID={`ib-status-${s}`} />)}</Row>
            <Button small kind="line" title={t.ibSaveStatus} busy={busy === 'status'} disabled={!status || status === d.thread.status}
              onPress={() => run('status', async () => { await api(`${b}/${d.thread.id}`, { method: 'PATCH', body: { status } }); setStatus(null); detail.reload(); list.reload(); }, t.ibSaved)} testID="ib-save-status" />
          </> : <P muted style={{ fontSize: 13 }}>{label(d.thread.status)}</P>}

          <H2>{t.ibConversation}</H2>
          {d.thread.conversationId ? <>
            {messages.error ? <Notice tone="error">{errorText(messages.error, t)}</Notice> : null}
            {(messages.data ?? []).map(m => <View key={m.id} testID="ib-message" style={{ marginBottom: 6 }}>
              <P style={{ fontSize: 14 }}>{`${m.senderId === myId ? t.ibYou : t.ibThem}: ${m.deleted ? t.ibRemoved : m.body ?? t.ibUnavailable}${m.attachmentAssetId ? ` · ${t.ibAttachment}` : ''}`}</P>
              <P muted style={{ fontSize: 12 }}>{dateTime(m.createdAt, locale)}</P>
            </View>)}
            <P accessibilityRole="link" style={{ fontSize: 14, textDecorationLine: 'underline' }} onPress={() => router.push(`/conversation/${d.thread.conversationId}`)} testID="ib-open-conversation">{t.ibOpenConversation}</P>
            <Field label={t.ibReply} value={reply} onChangeText={setReply} multiline maxLength={4000} testID="ib-reply" />
            <Button small title={t.ibSend} busy={busy === 'send'} disabled={!reply.trim()}
              onPress={() => run('send', async () => { await api(`/v1/messages/conversations/${d.thread.conversationId}/messages`, { body: { body: reply.trim() } }); setReply(''); messages.reload(); }, t.ibSent)} testID="ib-send" />
          </> : <P muted testID="inbox-private">{t.ibPrivate}</P>}

          <View testID="inbox-notes">
            <H2>{t.ibNotesTitle}</H2>
            <P muted style={{ fontSize: 13 }}>{t.ibNotesNote}</P>
            {d.notes.length ? d.notes.map(n => <View key={n.id} testID="ib-note" style={{ marginBottom: 6 }}>
              <P style={{ fontSize: 14 }}>{n.body ?? t.ibNoteUnreadable}</P>
              <P muted style={{ fontSize: 12 }}>{`${n.authorId === myId ? t.ibYou : t.ibTeam} · ${dateTime(n.createdAt, locale)}`}</P>
            </View>) : <P muted testID="ib-no-notes">{t.ibNoNotes}</P>}
            {d.thread.canEdit && d.thread.status !== 'archived' ? <>
              <Field label={t.ibNoteField} value={note} onChangeText={setNote} multiline maxLength={5000} testID="ib-note-body" />
              <Button small title={t.ibSaveNote} busy={busy === 'note'} disabled={!note.trim()}
                onPress={() => run('note', async () => { await api(`${b}/${d.thread.id}/notes`, { body: { body: note.trim(), requestKey: noteKey } }); setNote(''); setNoteKey(key()); detail.reload(); list.reload(); }, t.ibNoteSaved)} testID="ib-save-note" />
            </> : d.thread.status === 'archived' ? <P muted style={{ fontSize: 13 }} testID="ib-archived">{t.ibArchived}</P> : null}
          </View>
        </> : <LoadState loading={detail.loading} error={null} onRetry={detail.reload} hasData={false} />}
      </Card> : <P muted testID="ib-choose-one">{t.ibChooseOne}</P>}
    </View>
  );
}
