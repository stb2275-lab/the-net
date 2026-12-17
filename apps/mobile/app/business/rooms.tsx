import React, { useState } from 'react';
import { router } from 'expo-router';
import { Screen, P, H2, Chip, Row, LoadState, Card, Button, Field, Notice, Eyebrow } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { useSession } from '../../src/lib/session';
import { errorText } from '../../src/lib/errors';
import { day } from '../../src/lib/format';

type Room = { id: string; name: string; kind: string; industry: string | null; description: string | null; members: number; joined: boolean; openToJoin: boolean };
type Pairing = { id: string; month: string; partner: { name: string; slug: string | null }; roomId: string | null };

// Collaboration rooms and monthly pairings, the same as the website's /portal/rooms (/v1/spotlight/rooms, /v1/spotlight/pairings).
export default function Rooms() {
  const { t, locale } = useI18n();
  const { business } = useSession();
  const tx = t as unknown as Record<string, string>;
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [f, setF] = useState({ name: '', kind: 'project' as 'project' | 'industry', description: '', open: true });
  const { data, error, loading, offline, reload } = useLoad(async () => {
    const [rooms, pairs] = await Promise.all([api<{ rooms: Room[] }>('/v1/spotlight/rooms'), business ? api<{ pairings: Pairing[] }>(`/v1/spotlight/pairings?businessId=${business.id}`) : Promise.resolve(null)]);
    return { rooms: rooms.rooms, pairings: pairs?.pairings ?? null };
  }, [business?.id], `rooms-${business?.id}`);
  const join = (r: Room) => async () => {
    setMsg(null);
    try { await api(`/v1/spotlight/rooms/${r.id}/join`, { body: business ? { businessId: business.id } : {} }); router.push(`/business/room/${r.id}`); }
    catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
  };
  const open = async () => {
    setMsg(null);
    try {
      const r = await api<{ id: string }>('/v1/spotlight/rooms', { body: { name: f.name.trim(), kind: f.kind, openToJoin: f.open, ...(f.description.trim() ? { description: f.description.trim() } : {}), ...(business ? { businessId: business.id } : {}) } });
      setF({ name: '', kind: 'project', description: '', open: true }); router.push(`/business/room/${r.id}`);
    } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
  };
  return (
    <Screen testID="rooms" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <P muted style={{ fontSize: 13 }}>{t.rmNote}</P>
      {msg ? <Notice tone={msg.tone} testID="rooms-msg">{msg.text}</Notice> : null}
      <LoadState loading={loading} error={error} offline={offline} onRetry={reload} hasData={!!data} />
      {data ? <>
        <H2>{t.rmRooms}</H2>
        {data.rooms.length ? data.rooms.map(r => <Card key={r.id} testID="room-row" onPress={r.joined ? () => router.push(`/business/room/${r.id}`) : undefined} label={r.name}>
          <Eyebrow>{[tx[`rmKind_${r.kind}`] ?? r.kind, r.joined ? t.rmJoined : ''].filter(Boolean).join(' · ')}</Eyebrow>
          <P style={{ fontWeight: '700' }}>{r.name}</P>
          <P muted style={{ fontSize: 13 }}>{[r.industry, `${r.members} ${t.rmMembers}`].filter(Boolean).join(' · ')}</P>
          {r.description ? <P style={{ fontSize: 14 }}>{r.description}</P> : null}
          {!r.joined && r.openToJoin ? <Button small kind="line" title={t.rmJoin} onPress={join(r)} testID="room-join" /> : null}
        </Card>) : <P muted testID="rooms-none">{t.rmNone}</P>}
        <Card testID="room-form">
          <H2>{t.rmOpenRoom}</H2>
          <Field label={t.rmName} value={f.name} onChangeText={v => setF({ ...f, name: v })} maxLength={120} testID="room-name" />
          <P muted style={{ fontSize: 13 }}>{t.rmType}</P>
          <Row style={{ marginBottom: 8 }}>{(['project', 'industry'] as const).map(k => <Chip key={k} label={tx[`rmKind_${k}`]!} active={f.kind === k} onPress={() => setF({ ...f, kind: k })} testID={`room-kind-${k}`} />)}</Row>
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
