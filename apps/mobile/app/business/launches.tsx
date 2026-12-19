import React, { useState } from 'react';
import { router } from 'expo-router';
import { Screen, P, H2, Chip, Row, LoadState, Card, Button, Field, Notice, Eyebrow } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { useSession } from '../../src/lib/session';
import { errorText } from '../../src/lib/errors';
import { dateTime, zonedIso } from '../../src/lib/format';
import { kindLabel } from '../../src/lib/events';
import { DateTimeField } from '../../src/components/datetimefield';
import { withMember } from '../../src/components/membergate';

type Launch = { id: string; businessId: string; businessName: string; kind: string; packageKey: string; title: string; address: string; details: string; preferredStart: string; preferredEnd: string;
  status: string; scheduledStart: string | null; scheduledEnd: string | null; coordinatorName: string | null; ambassadorId: string | null; ambassadorName: string | null; ambassadorResponse: string | null;
  decisionNote: string; eventId: string | null; revision: number; canManage: boolean; isAmbassador: boolean };
type Desk = { canStaff: boolean; packages: { key: string; name: string; description: string }[]; requests: Launch[]; hasMore: boolean };
const KINDS = ['grand_opening', 'ribbon_cutting', 'anniversary'] as const;
const PACKAGES = ['ceremony', 'showcase', 'network_launch'] as const;
const newKey = () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, ch => { const r = Math.random() * 16 | 0; return (ch === 'x' ? r : (r & 3) | 8).toString(16); });

// Website RR-207 (V30 0060): a member business asks THE NET team for a grand opening, ribbon cutting or anniversary. The request is
// not a booking or purchase; the team confirms a time on its staff calendar (website office), and the business can then make a
// linked member event draft. An invited member ambassador accepts or declines the assignment here. The launch calendar is website office work.
function Launches() {
  const { t, locale } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const { business } = useSession();
  const manager = !!business && ['owner', 'manager'].includes(business.role);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [kind, setKind] = useState<string>('grand_opening'); const [pkg, setPkg] = useState<string>('ceremony');
  const [f, setF] = useState({ title: '', address: '', date: '', start: '', endDate: '', end: '', details: '' });
  const set = (k: keyof typeof f) => (v: string) => setF(x => ({ ...x, [k]: v }));
  const [clientKey, setClientKey] = useState(newKey);
  const [busy, setBusy] = useState(false);
  const [cancelFor, setCancelFor] = useState<string | null>(null); const [why, setWhy] = useState('');
  const { data, error, loading, offline, reload } = useLoad(() => api<Desk>('/v1/events/launches'), [], 'launches');
  const when = (iso: string) => `${dateTime(iso, locale)} ${t.lchCentral}`;
  const submit = async () => {
    setMsg(null);
    const preferredStart = zonedIso(f.date, f.start); const preferredEnd = zonedIso(f.endDate || f.date, f.end);
    if (f.title.trim().length < 3 || f.address.trim().length < 3 || !preferredStart || !preferredEnd) { setMsg({ tone: 'error', text: t.lchInvalid }); return; }
    setBusy(true);
    try {
      await api('/v1/events/launches', { body: { clientKey, businessId: business!.id, kind, packageKey: pkg, title: f.title.trim(), address: f.address.trim(), details: f.details.trim(), preferredStart, preferredEnd } });
      setMsg({ tone: 'ok', text: t.lchSent }); setClientKey(newKey()); setF({ title: '', address: '', date: '', start: '', endDate: '', end: '', details: '' }); reload();
    } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); } finally { setBusy(false); }
  };
  const act = (x: Launch, action: 'create_event' | 'cancel' | 'accept_assignment' | 'decline_assignment') => async () => {
    setMsg(null);
    if (action === 'cancel' && why.trim().length < 3) { setMsg({ tone: 'error', text: t.lchCancelWhy }); return; }
    try {
      await api(`/v1/events/launches/${x.id}/action`, { body: { action, revision: x.revision, ...(action === 'cancel' ? { note: why.trim() } : {}) } });
      setMsg({ tone: 'ok', text: tx[`lchDone_${action}`] }); setCancelFor(null); setWhy(''); reload();
    } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
  };
  const pkgName = (k: string) => tx[`lchPkg_${k}`] ?? data?.packages.find(p => p.key === k)?.name ?? k;
  return (
    <Screen testID="launches" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <H2>{t.lchHeading}</H2>
      <P testID="lch-line">{t.lchLine}</P>
      {msg ? <Notice tone={msg.tone} testID="lch-msg">{msg.text}</Notice> : null}
      {manager ? <Card testID="launch-form">
        <P style={{ fontWeight: '700' }}>{t.lchType}</P>
        <Row>{KINDS.map(k => <Chip key={k} label={kindLabel(tx, k)} active={kind === k} onPress={() => setKind(k)} testID={`lch-kind-${k}`} />)}</Row>
        <Field label={t.lchTitle} value={f.title} onChangeText={set('title')} testID="lch-title" />
        <Field label={t.lchAddress} value={f.address} onChangeText={set('address')} testID="lch-address" />
        <DateTimeField mode="date" label={t.lchStartDate} value={f.date} onChange={set('date')} testID="lch-date" />
        <DateTimeField mode="time" label={t.lchStartTime} value={f.start} onChange={set('start')} testID="lch-start" />
        <DateTimeField mode="date" label={t.lchEndDate} value={f.endDate || f.date} onChange={set('endDate')} testID="lch-end-date" />
        <DateTimeField mode="time" label={t.lchEndTime} value={f.end} onChange={set('end')} testID="lch-end" />
        <P style={{ fontWeight: '700' }}>{t.lchPackage}</P>
        <Row>{PACKAGES.map(k => <Chip key={k} label={pkgName(k)} active={pkg === k} onPress={() => setPkg(k)} testID={`lch-pkg-${k}`} />)}</Row>
        {PACKAGES.map(k => <P key={k} muted style={{ fontSize: 13 }} testID="lch-pkg-line">{`${pkgName(k)}: ${tx[`lchPkgD_${k}`]}`}</P>)}
        <Field label={t.lchDetails} value={f.details} onChangeText={set('details')} multiline testID="lch-details" />
        <Button title={t.lchSubmit} busy={busy} disabled={busy} onPress={submit} testID="lch-submit" />
      </Card> : null}
      <LoadState loading={loading} error={error} offline={offline} onRetry={reload} hasData={!!data} />
      {data && !data.requests.length ? <P muted testID="lch-empty">{t.lchEmpty}</P> : null}
      {data?.requests.map(x => {
        const open = ['submitted', 'scheduled'].includes(x.status);
        return <Card key={x.id} testID="launch-request">
          <Eyebrow>{tx[`lchSt_${x.status}`] ?? x.status}</Eyebrow>
          <P style={{ fontWeight: '700' }} testID="launch-title">{x.title}</P>
          <P style={{ fontSize: 13 }}>{[x.businessName, kindLabel(tx, x.kind), pkgName(x.packageKey)].join(' · ')}</P>
          <P muted style={{ fontSize: 13 }}>{x.address}</P>
          <P style={{ fontSize: 13 }} testID="launch-requested">{`${t.lchRequested}: ${when(x.preferredStart)} ${t.lchTo} ${when(x.preferredEnd)}`}</P>
          {x.scheduledStart && x.scheduledEnd ? <P style={{ fontSize: 13 }} testID="launch-staff">{`${t.lchStaff}: ${when(x.scheduledStart)} ${t.lchTo} ${when(x.scheduledEnd)}`}</P> : null}
          {x.details ? <P style={{ fontSize: 13 }}>{x.details}</P> : null}
          {x.coordinatorName ? <P style={{ fontSize: 13 }} testID="launch-coordinator">{`${t.lchCoordinator}: ${x.coordinatorName}`}</P> : null}
          {x.ambassadorName ? <P style={{ fontSize: 13 }} testID="launch-ambassador">{`${t.lchAmbassador}: ${x.ambassadorName} (${tx[`lchAmb_${x.ambassadorResponse ?? 'pending'}`]})`}</P> : null}
          {x.decisionNote ? <P muted style={{ fontSize: 13 }} testID="launch-note">{x.decisionNote}</P> : null}
          {x.eventId ? <>
            <Button small kind="line" title={t.lchOpenEvent} onPress={() => router.push(`/business/host/${x.eventId}`)} testID="launch-event" />
            <P muted style={{ fontSize: 13 }}>{t.lchEventLine}</P>
          </> : null}
          {x.isAmbassador && x.status === 'scheduled' && x.ambassadorResponse === 'pending' ? <Row>
            <Button small title={t.lchAcceptAmb} onPress={act(x, 'accept_assignment')} testID="launch-amb-accept" />
            <Button small kind="line" title={t.lchDeclineAmb} onPress={act(x, 'decline_assignment')} testID="launch-amb-decline" />
          </Row> : null}
          {x.canManage && open ? <>
            {x.status === 'scheduled' && !x.eventId ? <Button small title={t.lchCreateEvent} onPress={act(x, 'create_event')} testID="launch-create-event" /> : null}
            {cancelFor === x.id ? <>
              <Field label={t.lchCancelReason} value={why} onChangeText={setWhy} testID="launch-cancel-reason" />
              <Button small kind="line" title={t.lchCancel} onPress={act(x, 'cancel')} testID="launch-cancel-send" />
            </> : <Button small kind="line" title={t.lchCancel} onPress={() => { setCancelFor(x.id); setWhy(''); }} testID="launch-cancel" />}
          </> : null}
        </Card>;
      })}
    </Screen>
  );
}

export default withMember(Launches, false);
