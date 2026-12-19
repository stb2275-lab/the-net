import React, { useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { PageIntro } from '../../src/components/pageintro';
import { Screen, P, H2, Chip, Row, LoadState, Card, Button, Field, Notice, Eyebrow } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { useSession } from '../../src/lib/session';
import { errorText } from '../../src/lib/errors';
import { day } from '../../src/lib/format';
import { withMember } from '../../src/components/membergate';

type Room = { id: string; name: string; kind: string; industry: string | null; city?: string | null; nearMe?: boolean; description: string | null; members: number; joined: boolean; host?: boolean; openToJoin: boolean };
type Inv = { id: string; roomId: string; roomName: string; business: { id: string; name: string }; from: { name: string; business: string | null }; note: string | null; status: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Pairing = { id: string; month: string; partner: { name: string; slug: string | null }; roomId: string | null };

// Collaboration rooms and monthly pairings, the same as the website's /portal/rooms (/v1/spotlight/rooms, /v1/spotlight/pairings).
function Rooms() {
  const { t, locale } = useI18n();
  const { business } = useSession();
  const tx = t as unknown as Record<string, string>;
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [f, setF] = useState({ name: '', kind: 'project' as 'project' | 'industry' | 'local', city: '', description: '', open: false });
  // Website RR-219: local rooms for one city (?city= filters, nearMe marks the member's own cities).
  const [cityQ, setCityQ] = useState(''); const [city, setCity] = useState('');
  const params = useLocalSearchParams<{ invite?: string }>();
  const invite = params.invite && UUID.test(params.invite) ? params.invite : null;
  const { data, error, loading, offline, reload } = useLoad(async () => {
    const [rooms, pairs, invs] = await Promise.all([api<{ rooms: Room[]; myCities?: string[] }>(`/v1/spotlight/rooms${city ? `?city=${encodeURIComponent(city)}` : ''}`), business ? api<{ pairings: Pairing[] }>(`/v1/spotlight/pairings?businessId=${business.id}`) : Promise.resolve(null),
      api<{ received: Inv[]; sent: Inv[] }>('/v1/spotlight/room-invites')]);
    return { rooms: rooms.rooms, myCities: rooms.myCities ?? [], pairings: pairs?.pairings ?? null, invites: invs };
  }, [business?.id, city], `rooms-${business?.id}-${city}`);
  // Website RR-87 Invite to collaborate: the business being invited, by id (GET /v1/businesses/:id).
  const target = useLoad(() => invite ? api<{ business: { id: string; name: string } }>(`/v1/businesses/${invite}`).then(r => r.business) : Promise.resolve(null), [invite]);
  const [inv, setInv] = useState({ room: '', note: '', name: '', purpose: '' });
  const [busy, setBusy] = useState<string | null>(null);
  const sendInvite = async () => {
    setMsg(null); setBusy('send');
    try {
      await api(`/v1/spotlight/rooms/${inv.room}/invites`, { body: { businessId: invite, ...(business ? { fromBusinessId: business.id } : {}), ...(inv.note.trim() ? { note: inv.note.trim() } : {}) } });
      setInv({ room: '', note: '', name: '', purpose: '' }); setMsg({ tone: 'ok', text: t.riSent }); router.setParams({ invite: '' }); reload();
    } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
    finally { setBusy(null); }
  };
  const openAndInvite = async () => {
    setMsg(null); setBusy('open');
    try {
      const r = await api<{ id: string }>('/v1/spotlight/rooms', { body: { name: inv.name.trim(), kind: 'project', openToJoin: false, inviteBusinessId: invite, ...(inv.purpose.trim() ? { description: inv.purpose.trim() } : {}), ...(business ? { businessId: business.id } : {}) } });
      router.push(`/business/room/${r.id}`);
    } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
    finally { setBusy(null); }
  };
  const answer = (x: Inv, accept: boolean) => async () => {
    setMsg(null);
    try { const r = await api<{ roomId: string | null }>(`/v1/spotlight/room-invites/${x.id}`, { body: { accept } }); if (accept && r.roomId) router.push(`/business/room/${r.roomId}`); else { setMsg({ tone: 'ok', text: t.riDeclined }); reload(); } }
    catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
  };
  const hosted = data?.rooms.filter(r => r.host) ?? [];
  const pending = data?.invites.received.filter(x => x.status === 'pending') ?? [];
  const join = (r: Room) => async () => {
    setMsg(null);
    try { await api(`/v1/spotlight/rooms/${r.id}/join`, { body: business ? { businessId: business.id } : {} }); router.push(`/business/room/${r.id}`); }
    catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
  };
  const open = async () => {
    setMsg(null);
    try {
      if (f.kind === 'local' && f.city.trim().length < 2) { setMsg({ tone: 'error', text: t.lrCityNeeded }); return; }
      const r = await api<{ id: string }>('/v1/spotlight/rooms', { body: { name: f.name.trim(), kind: f.kind, ...(f.kind === 'local' ? { city: f.city.trim() } : {}), openToJoin: f.open, ...(f.description.trim() ? { description: f.description.trim() } : {}), ...(business ? { businessId: business.id } : {}) } });
      setF({ name: '', kind: 'project', city: '', description: '', open: false }); router.push(`/business/room/${r.id}`);
    } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
  };
  return (
    <Screen testID="rooms" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <P muted style={{ fontSize: 13 }}>{t.rmNote}</P>
      <PageIntro k="rooms" />
      {msg ? <Notice tone={msg.tone} testID="rooms-msg">{msg.text}</Notice> : null}
      <LoadState loading={loading} error={error} offline={offline} onRetry={reload} hasData={!!data} />
      {invite ? <Card testID="room-invite-panel">
        <LoadState loading={target.loading} error={target.error} onRetry={target.reload} hasData={!!target.data} />
        {target.data ? <>
          <H2>{t.riInviteTitle.replace('{name}', target.data.name)}</H2>
          <P muted style={{ fontSize: 13 }}>{t.riInviteNote}</P>
          {hosted.length ? <>
            <P muted style={{ fontSize: 13 }}>{t.riRoomYouOpened}</P>
            <Row style={{ marginBottom: 8 }}>{hosted.map(r => <Chip key={r.id} label={r.name} active={inv.room === r.id} onPress={() => setInv({ ...inv, room: r.id })} testID="ri-room" />)}</Row>
            <Field label={t.riNote} value={inv.note} onChangeText={v => setInv({ ...inv, note: v })} maxLength={500} testID="ri-note" />
            <Button title={t.riSend} busy={busy === 'send'} disabled={!inv.room} onPress={sendInvite} testID="ri-send" />
          </> : null}
          <P style={{ fontWeight: '700', marginTop: 10 }}>{hosted.length ? t.riOrOpen : t.riOpen}</P>
          <Field label={t.rmName} value={inv.name} onChangeText={v => setInv({ ...inv, name: v })} maxLength={120} testID="ri-name" />
          <Field label={t.rmPurpose} value={inv.purpose} onChangeText={v => setInv({ ...inv, purpose: v })} multiline maxLength={2000} testID="ri-purpose" />
          <Button kind="line" title={t.riOpenBtn} busy={busy === 'open'} disabled={inv.name.trim().length < 3} onPress={openAndInvite} testID="ri-open" />
        </> : null}
      </Card> : null}
      {data ? <>
        <Card testID="room-invites">
          <H2>{t.riTitle}</H2>
          {pending.length ? pending.map(x => <Card key={x.id} testID="room-invite">
            <P style={{ fontWeight: '700' }}>{x.roomName}</P>
            <P muted style={{ fontSize: 13 }}>{`${t.from} ${x.from.business ?? x.from.name} ${t.riTo} ${x.business.name}${x.note ? ` · ${x.note}` : ''}`}</P>
            <Row><Button small title={t.riAccept} onPress={answer(x, true)} testID="ri-accept" /><Button small kind="line" title={t.decline} onPress={answer(x, false)} testID="ri-decline" /></Row>
          </Card>) : <P muted style={{ fontSize: 13 }} testID="ri-none">{t.riNone}</P>}
          {data.invites.sent.length ? <>
            <P muted style={{ fontSize: 13 }}>{t.riSentList}</P>
            {data.invites.sent.map(x => <P key={x.id} testID="room-invite-sent" style={{ fontSize: 14 }}>{`${x.business.name} · ${x.roomName} · ${tx[`riStatus_${x.status}`] ?? x.status}`}</P>)}
          </> : null}
        </Card>
        <Card testID="local-rooms">
          <H2>{t.lrTitle}</H2>
          <P muted style={{ fontSize: 13 }} testID="local-rooms-line">{`${t.lrLine} ${data.myCities.length ? t.lrMine.replace('{c}', data.myCities.join(', ')) : t.lrNoCity}`}</P>
          {data.rooms.filter(r => r.kind === 'local').map(r => <Card key={r.id} testID="local-room" onPress={r.joined ? () => router.push(`/business/room/${r.id}`) : undefined} label={r.name}>
            {r.nearMe || r.joined || !r.openToJoin ? <Eyebrow>{[r.nearMe ? t.lrYourCity : '', r.joined ? t.rmJoined : '', !r.joined && !r.openToJoin ? t.lrInvitation : ''].filter(Boolean).join(' · ')}</Eyebrow> : null}
            <P style={{ fontWeight: '700' }}>{r.name}</P>
            <P muted style={{ fontSize: 13 }} testID="local-room-detail">{`${r.city ?? ''} · ${r.members === 1 ? t.lrMember1 : t.lrMembersN.replace('{n}', String(r.members))}`}</P>
            {!r.joined && r.openToJoin ? <Button small kind="line" title={t.rmJoin} onPress={join(r)} testID="local-room-join" /> : null}
          </Card>)}
          {data.rooms.some(r => r.kind === 'local') ? null : <P muted style={{ fontSize: 13 }} testID="local-rooms-none">{city ? t.lrEmptyCity.replace('{c}', city) : t.lrEmpty}</P>}
          <Field label={t.lrFind} value={cityQ} onChangeText={setCityQ} onSubmitEditing={() => setCity(cityQ.trim())} maxLength={80} testID="local-city" />
          <Row>
            <Button small kind="line" title={t.lrShow} disabled={!cityQ.trim()} onPress={() => setCity(cityQ.trim())} testID="local-city-show" />
            {city ? <Button small kind="line" title={t.lrShowAll} onPress={() => { setCity(''); setCityQ(''); }} testID="local-city-all" /> : null}
          </Row>
        </Card>
        <H2>{t.rmRooms}</H2>
        {data.rooms.length ? data.rooms.map(r => <Card key={r.id} testID="room-row" onPress={r.joined ? () => router.push(`/business/room/${r.id}`) : undefined} label={r.name}>
          <Eyebrow>{[tx[`rmKind_${r.kind}`] ?? r.kind, r.joined ? t.rmJoined : '', r.openToJoin ? '' : t.lrInvitation].filter(Boolean).join(' · ')}</Eyebrow>
          <P style={{ fontWeight: '700' }}>{r.name}</P>
          <P muted style={{ fontSize: 13 }}>{[r.city ?? r.industry, r.members === 1 ? t.lrMember1 : t.lrMembersN.replace('{n}', String(r.members))].filter(Boolean).join(' · ')}</P>
          {r.description ? <P style={{ fontSize: 14 }}>{r.description}</P> : null}
          {!r.joined && r.openToJoin ? <Button small kind="line" title={t.rmJoin} onPress={join(r)} testID="room-join" /> : null}
        </Card>) : <P muted testID="rooms-none">{t.rmNone}</P>}
        <Card testID="room-form">
          <H2>{t.rmOpenRoom}</H2>
          <Field label={t.rmName} value={f.name} onChangeText={v => setF({ ...f, name: v })} maxLength={120} testID="room-name" />
          <P muted style={{ fontSize: 13 }}>{t.rmType}</P>
          <Row style={{ marginBottom: 8 }}>{(['project', 'industry', 'local'] as const).map(k => <Chip key={k} label={tx[`rmKind_${k}`]!} active={f.kind === k} onPress={() => setF({ ...f, kind: k })} testID={`room-kind-${k}`} />)}</Row>
          {f.kind === 'local' ? <Field label={t.lrCityField} value={f.city} onChangeText={v => setF({ ...f, city: v })} maxLength={80} testID="room-city" /> : null}
          <Field label={t.rmPurpose} value={f.description} onChangeText={v => setF({ ...f, description: v })} multiline maxLength={2000} testID="room-purpose" />
          <Row style={{ marginBottom: 8 }}><Chip label={t.rmAnyJoin} active={f.open} onPress={() => setF({ ...f, open: !f.open })} testID="room-open" /></Row>
          <Button title={t.rmOpenBtn} disabled={f.name.trim().length < 3} onPress={open} testID="room-create" />
        </Card>
        {data.pairings ? <>
          <H2>{t.rmPairings}</H2>
          {data.pairings.length ? data.pairings.map(p => <Card key={p.id} testID="pairing-row">
            <P style={{ fontWeight: '700' }}>{p.partner.name}</P>
            <P muted style={{ fontSize: 13 }}>{day(String(p.month).slice(0, 10) + 'T12:00:00', locale)}</P>
            {p.roomId ? <Button small kind="line" title={t.rmOpenPairing} onPress={() => router.push(`/business/room/${p.roomId}`)} testID="pairing-open" /> : null}
          </Card>) : <P muted testID="pairings-none">{t.rmNoPairing}</P>}
        </> : null}
      </> : null}
    </Screen>
  );
}

export default withMember(Rooms, false);
