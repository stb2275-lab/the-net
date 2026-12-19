import React, { useState } from 'react';
import { Linking, View } from 'react-native';
import { PageIntro } from '../../src/components/pageintro';
import { router, useLocalSearchParams } from 'expo-router';
import { Screen, P, H2, Chip, Row, LoadState, Card, Button, Field, Notice } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { errorText } from '../../src/lib/errors';
import { day, dateTime, zonedIso } from '../../src/lib/format';
import { DateTimeField } from '../../src/components/datetimefield';
import { useSession } from '../../src/lib/session';
import { color } from '../../src/theme';
import { withMember } from '../../src/components/membergate';

// Whiteboard, the same as the website's /portal/whiteboard (/v1/ecosystem/whiteboards): business boards private to the team, and boards shared
// with the members of a collaboration room. Notes move across the columns as work moves.
type BoardRow = { id: string; title: string; businessId: string | null; roomId: string | null; roomName: string | null; notes: number; updatedAt: string };
type Note = { id: string; lane: string; body: string; color: string; linkUrl: string | null; author: string | null; mine: boolean; converted?: boolean; followup?: { id: string; status: string; dueAt: string | null; lead: string | null } | null };
type Board = { board: { id: string; title: string; archived: boolean; createdBy: string; businessId?: string | null; eventId?: string | null; canConvert?: boolean; canArchive?: boolean }; lanes: string[]; notes: Note[] };
const COLORS = ['ivory', 'gold', 'emerald', 'rose', 'slate'] as const;
const BG: Record<string, string> = { ivory: '#fbf7ee', gold: '#f3e3bf', emerald: '#dcebe2', rose: '#f6dede', slate: '#e3e7eb' };
type Msg = { tone: 'ok' | 'error'; text: string } | null;

// Website RR-206: an owner or manager turns a note into a CRM follow-up task with a lead and a Central due time; the lead is notified.
function FollowupForm({ boardId, note, onDone, onMsg }: { boardId: string; note: Note; onDone: () => void; onMsg: (m: Msg) => void }) {
  const { t } = useI18n();
  const [f, setF] = useState({ title: note.body.slice(0, 300), lead: '', date: '', time: '', contact: '' });
  const [q, setQ] = useState(''); const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const opts = useLoad(() => api<{ team: { id: string; name: string }[]; contacts: { id: string; name: string }[] }>(`/v1/ecosystem/whiteboards/${boardId}/followup-options?q=${encodeURIComponent(query)}`), [boardId, query]);
  const due = f.date && f.time ? zonedIso(f.date, f.time, 'America/Chicago') : null;
  const save = async () => {
    setBusy(true); onMsg(null);
    try { await api(`/v1/ecosystem/whiteboards/notes/${note.id}/followup`, { body: { title: f.title.trim(), assignedTo: f.lead, dueAt: due, ...(f.contact ? { contactId: f.contact } : {}) } }); onMsg({ tone: 'ok', text: t.wbFuSaved }); onDone(); }
    catch (e) { onMsg({ tone: 'error', text: errorText(e, t) }); } finally { setBusy(false); }
  };
  return (
    <View testID="note-followup" style={{ marginTop: 8 }}>
      <Field label={t.wbFuTitle} value={f.title} onChangeText={v => setF({ ...f, title: v })} maxLength={300} testID="wb-fu-title" />
      <P style={{ fontSize: 13, fontWeight: '700', color: color.ink }}>{t.wbFuLead}</P>
      <Row>{(opts.data?.team ?? []).map(p => <Chip key={p.id} label={p.name} active={f.lead === p.id} onPress={() => setF({ ...f, lead: p.id })} testID="wb-fu-lead" />)}</Row>
      <P style={{ fontSize: 13, fontWeight: '700', color: color.ink }}>{t.wbFuDue}</P>
      <DateTimeField mode="date" label={t.wbFuDate} value={f.date} onChange={v => setF({ ...f, date: v })} testID="wb-fu-date" />
      <DateTimeField mode="time" label={t.wbFuTime} value={f.time} onChange={v => setF({ ...f, time: v })} testID="wb-fu-time" />
      <Field label={t.wbFuFind} value={q} onChangeText={setQ} onSubmitEditing={() => setQuery(q.trim())} testID="wb-fu-q" />
      <Button small kind="line" title={t.wbFuSearch} onPress={() => setQuery(q.trim())} testID="wb-fu-search" />
      <P style={{ fontSize: 13, fontWeight: '700', color: color.ink }}>{t.wbFuContact}</P>
      <Row>{(opts.data?.contacts ?? []).map(c => <Chip key={c.id} label={c.name} active={f.contact === c.id} onPress={() => setF({ ...f, contact: f.contact === c.id ? '' : c.id })} testID="wb-fu-contact" />)}</Row>
      <Button small busy={busy} title={t.wbFuAssign} disabled={!f.title.trim() || !f.lead || !due} onPress={save} testID="wb-fu-assign" />
    </View>
  );
}

function BoardView({ id }: { id: string }) {
  const { t, locale } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const { me } = useSession();
  const { data, error, loading, reload } = useLoad(() => api<Board>(`/v1/ecosystem/whiteboards/${id}`), [id], 'wb-' + id);
  const [msg, setMsg] = useState<Msg>(null); const [busy, setBusy] = useState(false);
  const [f, setF] = useState({ body: '', lane: 'ideas', color: 'ivory', linkUrl: '' });
  const [moving, setMoving] = useState<string | null>(null);
  const [assign, setAssign] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>, after?: () => void) => {
    setMsg(null); setBusy(true);
    try { await fn(); after?.(); setMsg({ tone: 'ok', text: t.gvDone }); reload(); } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); } finally { setBusy(false); }
  };
  if (loading || error || !data) return <LoadState loading={loading} error={error} onRetry={reload} hasData={false} />;
  const { board, lanes, notes } = data;
  const okLink = !f.linkUrl.trim() || /^https:\/\/\S+$/.test(f.linkUrl.trim());
  return (
    <>
      <Button small kind="line" title={t.wbAll} onPress={() => router.setParams({ id: undefined })} testID="wb-all" />
      <H2>{board.title}</H2>
      <P muted style={{ fontSize: 13 }}>{t.wbBoardNote}</P>
      {msg ? <Notice tone={msg.tone} testID="wb-msg">{msg.text}</Notice> : null}
      {board.archived ? <Notice testID="wb-archived">{t.wbArchived}</Notice> : <Card testID="wb-add">
        <Field label={t.wbNote} value={f.body} onChangeText={v => setF({ ...f, body: v })} maxLength={1000} multiline testID="wb-body" />
        <P style={{ fontSize: 13, marginBottom: 4 }}>{t.wbColumn}</P>
        <Row style={{ marginBottom: 8 }}>{lanes.map(l => <Chip key={l} label={tx[`wbLane_${l}`] ?? l} active={f.lane === l} onPress={() => setF({ ...f, lane: l })} testID={`wb-lane-${l}`} />)}</Row>
        <P style={{ fontSize: 13, marginBottom: 4 }}>{t.wbColor}</P>
        <Row style={{ marginBottom: 8 }}>{COLORS.map(c => <Chip key={c} label={tx[`wbColor_${c}`]!} active={f.color === c} onPress={() => setF({ ...f, color: c })} testID={`wb-color-${c}`} />)}</Row>
        <Field label={t.wbLink} value={f.linkUrl} onChangeText={v => setF({ ...f, linkUrl: v })} maxLength={500} autoCapitalize="none" keyboardType="url" placeholder="https://" testID="wb-link" />
        <Button title={t.wbAddNote} busy={busy} disabled={!f.body.trim() || !okLink} onPress={() => run(() => api(`/v1/ecosystem/whiteboards/${id}/notes`, { body: { body: f.body.trim(), lane: f.lane, color: f.color, linkUrl: f.linkUrl.trim() || undefined } }), () => setF({ ...f, body: '', linkUrl: '' }))} testID="wb-add-send" />
      </Card>}
      {lanes.map(l => {
        const here = notes.filter(n => n.lane === l);
        return <View key={l} testID={`wb-col-${l}`} style={{ marginBottom: 12 }}>
          <H2>{`${tx[`wbLane_${l}`] ?? l} (${here.length})`}</H2>
          {here.map(n => <View key={n.id} testID="wb-sticky" style={{ backgroundColor: BG[n.color] ?? BG.ivory, borderRadius: 10, padding: 12, marginBottom: 8, borderWidth: 1, borderColor: color.ivory200 }}>
            <P style={{ color: color.ink }}>{n.body}</P>
            {n.linkUrl ? <P style={{ fontSize: 13, color: color.ink, textDecorationLine: 'underline' }} accessibilityRole="link" onPress={() => Linking.openURL(n.linkUrl!)} testID="wb-sticky-link">{t.wbOpenLink}</P> : null}
            <P style={{ fontSize: 12, color: color.ink }}>{n.author ?? ''}</P>
            {n.followup ? <View testID="note-followup-status">
              <P style={{ fontSize: 13, fontWeight: '700', color: color.ink }}>{t.wbFuStatus.replace('{s}', n.followup.status === 'done' ? t.wbFuDone : t.wbFuOpen)}</P>
              <P style={{ fontSize: 13, color: color.ink }}>{`${t.wbFuLeadIs.replace('{name}', n.followup.lead ?? t.wbFuAssigned)} · ${n.followup.dueAt ? t.wbFuDueOn.replace('{d}', dateTime(n.followup.dueAt, locale)) : t.wbFuNoDue}`}</P>
              {n.followup.status === 'open' && board.businessId ? <Button small kind="line" busy={busy} title={t.wbFuComplete} onPress={() => run(() => api(`/v1/crm/${board.businessId}/tasks/${n.followup!.id}`, { method: 'PATCH', body: { status: 'done' } }))} testID="wb-fu-complete" /> : null}
            </View> : n.converted ? <P style={{ fontSize: 13, color: color.ink }} testID="note-followup-linked">{t.wbFuLinked}</P> : null}
            {board.archived || n.converted ? null : <Row>
              <Button small kind="line" title={t.wbMove} onPress={() => setMoving(moving === n.id ? null : n.id)} testID="wb-move" />
              {n.mine || board.createdBy === me?.user.id ? <Button small kind="line" busy={busy} title={t.wbRemove} onPress={() => run(() => api(`/v1/ecosystem/whiteboards/notes/${n.id}`, { body: { remove: true } }))} testID="wb-remove" /> : null}
              {board.canConvert ? <Button small kind="line" title={t.wbFuOpenForm} onPress={() => setAssign(assign === n.id ? null : n.id)} testID="wb-fu-open" /> : null}
            </Row>}
            {assign === n.id && board.canConvert && !board.archived && !n.converted ? <FollowupForm boardId={id} note={n} onMsg={setMsg} onDone={() => { setAssign(null); reload(); }} /> : null}
            {moving === n.id ? <Row style={{ marginTop: 6 }}>{lanes.filter(x => x !== n.lane).map(x => <Chip key={x} label={tx[`wbLane_${x}`] ?? x} onPress={() => run(() => api(`/v1/ecosystem/whiteboards/notes/${n.id}`, { body: { lane: x } }), () => setMoving(null))} testID={`wb-move-${x}`} />)}</Row> : null}
          </View>)}
        </View>;
      })}
      {board.eventId ? <P accessibilityRole="link" style={{ fontSize: 14, textDecorationLine: 'underline' }} onPress={() => router.push(`/events/${board.eventId}`)} testID="wb-event">{t.wbEvent}</P> : null}
      {!board.archived && (board.canArchive ?? board.createdBy === me?.user.id) ? <Button kind="danger" small busy={busy} title={t.wbArchive} onPress={() => run(() => api(`/v1/ecosystem/whiteboards/${id}/archive`, { body: {} }))} testID="wb-archive" /> : null}
    </>
  );
}

function BoardList() {
  const { t, locale } = useI18n();
  const { business } = useSession();
  const mine = useLoad(() => business ? api<{ boards: BoardRow[] }>(`/v1/ecosystem/whiteboards?businessId=${business.id}`).then(r => r.boards) : Promise.resolve(null), [business?.id], 'wb-mine-' + (business?.id ?? ''));
  const all = useLoad(() => api<{ boards: BoardRow[] }>('/v1/ecosystem/whiteboards').then(r => r.boards.filter(b => b.roomId)), [], 'wb-rooms');
  const rooms = useLoad(() => api<{ rooms: { id: string; name: string; joined?: boolean }[] }>('/v1/spotlight/rooms').then(r => r.rooms.filter(x => x.joined)), []);
  const [title, setTitle] = useState(''); const [rTitle, setRTitle] = useState(''); const [room, setRoom] = useState<string | null>(null);
  const [msg, setMsg] = useState<Msg>(null); const [busy, setBusy] = useState(false);
  const create = async (body: object) => {
    setMsg(null); setBusy(true);
    try { const r = await api<{ id: string }>('/v1/ecosystem/whiteboards', { body }); router.setParams({ id: r.id }); }
    catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); } finally { setBusy(false); }
  };
  const row = (b: BoardRow, sub: string) => <Card key={b.id} testID="wb-board">
    <P style={{ fontWeight: '700' }}>{b.title}</P>
    <P muted style={{ fontSize: 13 }}>{sub}</P>
    <Button small kind="line" title={t.wbOpen} onPress={() => router.setParams({ id: b.id })} testID="wb-open" />
  </Card>;
  return (
    <>
      <PageIntro k="whiteboard" />
      {msg ? <Notice tone={msg.tone} testID="wb-msg">{msg.text}</Notice> : null}
      <H2>{business ? `${business.name} · ${t.wbBoards}` : t.wbBizBoards}</H2>
      {!business ? <P muted>{t.wbAddBusiness}</P> : mine.loading || mine.error ? <LoadState loading={mine.loading} error={mine.error} onRetry={mine.reload} hasData={false} />
        : mine.data?.length ? mine.data.map(b => row(b, `${b.notes} ${t.wbNotes} · ${t.wbUpdated} ${day(b.updatedAt, locale)}`)) : <P muted testID="wb-none">{t.wbNone}</P>}
      {business ? <Card testID="wb-new">
        <Field label={t.wbNewTitle} value={title} onChangeText={setTitle} maxLength={120} testID="wb-title" />
        <Button small busy={busy} title={t.wbCreate} disabled={!title.trim()} onPress={() => create({ businessId: business.id, title: title.trim() })} testID="wb-create" />
      </Card> : null}
      <H2>{t.wbRoomBoards}</H2>
      {all.loading || all.error ? <LoadState loading={all.loading} error={all.error} onRetry={all.reload} hasData={false} />
        : all.data?.length ? all.data.map(b => row(b, `${b.roomName ?? ''} · ${b.notes} ${t.wbNotes}`)) : <P muted testID="wb-room-none">{t.wbRoomNone}</P>}
      {rooms.data?.length ? <Card testID="wb-room-new">
        <P style={{ fontSize: 13, marginBottom: 4 }}>{t.wbRoom}</P>
        <Row style={{ marginBottom: 8 }}>{rooms.data.map(r => <Chip key={r.id} label={r.name} active={room === r.id} onPress={() => setRoom(r.id)} testID="wb-room" />)}</Row>
        <Field label={t.wbBoardTitle} value={rTitle} onChangeText={setRTitle} maxLength={120} testID="wb-room-title" />
        <Button small kind="line" busy={busy} title={t.wbCreateRoom} disabled={!room || !rTitle.trim()} onPress={() => create({ roomId: room, title: rTitle.trim() })} testID="wb-room-create" />
      </Card> : <P muted style={{ fontSize: 13 }} testID="wb-join-room">{t.wbJoinRoom}</P>}
    </>
  );
}

function Whiteboard() {
  const p = useLocalSearchParams<{ id?: string }>();
  return (
    <Screen testID="whiteboard" edges={['bottom']}>
      {p.id ? <BoardView id={p.id} /> : <BoardList />}
    </Screen>
  );
}

export default withMember(Whiteboard, false);
