import React, { useState } from 'react';
import { View } from 'react-native';
import { Card, H2, P, Field, Button, Chip, Row, Eyebrow, Notice } from './ui';
import { api } from '../lib/api';
import { useLoad } from '../lib/useLoad';
import { useI18n } from '../lib/i18n';
import { errorText } from '../lib/errors';

// Website RR-182 (V30 port 0051) on the CRM Marketing tab: an owner or manager previews an email or text campaign against the contacts who
// said yes, then records it as a rehearsal. Recorded messages are held for good; THE NET sends no live email or text from here.
type Rehearsal = { id: string; name: string; channel: string; subject: string | null; body: string; matched: number; eligible: number; excluded: Record<string, number>; status: string; held: number; sent: number };
type Contact = { id: string; firstName: string | null; lastName: string | null; companyName: string | null; emailOk: boolean; smsOk: boolean; doNotContact: boolean };
const REASONS = ['inactive_contact', 'permission_missing', 'invalid_destination', 'suppressed', 'timezone_required', 'no_text_window', 'duplicate_destination'];

export function CampaignRehearsals({ biz, campaigns }: { biz: string; campaigns: { id: string; name: string }[] }) {
  const { t } = useI18n();
  const tr = t as unknown as Record<string, string>;
  const base = `/v1/crm/${biz}/marketing/rehearsals`;
  const hist = useLoad(() => api<{ rehearsals: Rehearsal[] }>(base).then(r => r.rehearsals).catch(e => { if ((e as { status?: number }).status === 403) return null; throw e; }), [biz]);
  const [pick, setPick] = useState(false);
  const contacts = useLoad(() => pick ? api<{ contacts: Contact[] }>(`/v1/crm/${biz}/contacts?limit=100`).then(r => r.contacts) : Promise.resolve(null), [biz, pick]);
  const empty = { name: '', channel: 'email' as 'email' | 'sms', locale: 'en' as 'en' | 'es', campaignId: '', kind: 'all' as 'all' | 'tag' | 'selected', tag: '', subject: '', body: '' };
  const [f, setF] = useState(empty);
  const [ids, setIds] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  if (hist.data === null && !hist.loading && !hist.error) return null;
  const run = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key); setMsg(null);
    try { await fn(); hist.reload(); return true; } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); return false; } finally { setBusy(null); }
  };
  const segment = f.kind === 'tag' ? { kind: 'tag', tag: f.tag.trim() } : f.kind === 'selected' ? { kind: 'selected', contactIds: ids } : { kind: 'all' };
  const ready = f.name.trim() && f.body.trim() && (f.channel === 'sms' ? f.body.trim().length <= 480 : !!f.subject.trim()) && (f.kind !== 'tag' || f.tag.trim()) && (f.kind !== 'selected' || ids.length);
  const preview = async () => {
    if (await run('new', () => api(base, { body: { name: f.name.trim(), channel: f.channel, locale: f.locale, ...(f.channel === 'email' ? { subject: f.subject.trim() } : {}), body: f.body.trim(), segment, ...(f.campaignId ? { campaignId: f.campaignId } : {}) } })))
      { setF(empty); setIds([]); setPick(false); }
  };
  const who = (c: Contact) => [c.firstName, c.lastName].filter(Boolean).join(' ') || c.companyName || t.rhUnnamed;
  const perm = (c: Contact) => c.doNotContact ? t.rhDnc : [c.emailOk ? t.rhEmailOk : null, c.smsOk ? t.rhSmsOk : null].filter(Boolean).join(', ') || t.rhNoPerm;
  return (
    <Card testID="campaign-rehearsals">
      <H2>{t.rhTitle}</H2>
      <Eyebrow>{t.rhOnly}</Eyebrow>
      <P muted style={{ fontSize: 13 }}>{t.rhNote}</P>
      {msg ? <Notice tone={msg.tone} testID="rh-msg">{msg.text}</Notice> : null}
      <Field label={t.rhName} value={f.name} onChangeText={v => setF({ ...f, name: v })} maxLength={120} testID="rh-name" />
      <Eyebrow>{t.rhChannel}</Eyebrow>
      <Row style={{ marginBottom: 8 }}>{(['email', 'sms'] as const).map(c => <Chip key={c} label={tr[`rhCh_${c}`]!} active={f.channel === c} onPress={() => setF({ ...f, channel: c })} testID={`rh-ch-${c}`} />)}</Row>
      <Eyebrow>{t.rhLang}</Eyebrow>
      <Row style={{ marginBottom: 8 }}>{(['en', 'es'] as const).map(l => <Chip key={l} label={tr[`rhLang_${l}`]!} active={f.locale === l} onPress={() => setF({ ...f, locale: l })} testID={`rh-lang-${l}`} />)}</Row>
      {campaigns.length ? <>
        <Eyebrow>{t.rhCampaign}</Eyebrow>
        <Row style={{ marginBottom: 8 }}>{campaigns.map(c => <Chip key={c.id} label={c.name} active={f.campaignId === c.id} onPress={() => setF({ ...f, campaignId: f.campaignId === c.id ? '' : c.id })} testID="rh-campaign" />)}</Row>
      </> : null}
      <Eyebrow>{t.rhWho}</Eyebrow>
      <Row style={{ marginBottom: 8 }}>{(['all', 'tag', 'selected'] as const).map(k => <Chip key={k} label={tr[`rhSeg_${k}`]!} active={f.kind === k} onPress={() => { setF({ ...f, kind: k }); if (k === 'selected') setPick(true); }} testID={`rh-seg-${k}`} />)}</Row>
      {f.kind === 'tag' ? <Field label={t.rhTag} value={f.tag} onChangeText={v => setF({ ...f, tag: v })} maxLength={80} autoCapitalize="none" testID="rh-tag" /> : null}
      {f.kind === 'selected' ? <View style={{ marginBottom: 8 }}>
        <P muted style={{ fontSize: 13 }}>{t.rhPick}</P>
        {contacts.data?.map(c => { const on = ids.includes(c.id); return <P key={c.id} testID="rh-contact" accessibilityRole="checkbox" accessibilityState={{ checked: on }} aria-checked={on}
          onPress={() => setIds(x => on ? x.filter(i => i !== c.id) : [...x, c.id])} style={{ fontSize: 14 }}>{`${on ? '☑' : '☐'} ${who(c)} · ${perm(c)}`}</P>; })}
      </View> : null}
      {f.channel === 'email' ? <Field label={t.rhSubject} value={f.subject} onChangeText={v => setF({ ...f, subject: v })} maxLength={160} testID="rh-subject" /> : null}
      <Field label={t.rhBody} value={f.body} onChangeText={v => setF({ ...f, body: v })} multiline maxLength={10000} testID="rh-body" />
      <Button title={t.rhPreview} busy={busy === 'new'} disabled={!ready} onPress={preview} testID="rh-preview" />
      <H2>{t.rhPast}</H2>
      {hist.data && !hist.data.length ? <P muted testID="rh-none">{t.rhNone}</P> : null}
      {hist.data?.map(r => <View key={r.id} testID="rehearsal" style={{ marginBottom: 12 }}>
        <P style={{ fontWeight: '700' }}>{r.name}</P>
        <P testID="rh-status" style={{ fontSize: 13 }}>{tr[`rhSt_${r.status}`] ?? r.status}</P>
        <P muted style={{ fontSize: 13 }} testID="rh-counts">{t.rhCounts.replace('{ch}', tr[`rhChS_${r.channel}`] ?? r.channel).replace('{m}', String(r.matched)).replace('{e}', String(r.eligible)).replace('{h}', String(r.held))}</P>
        {r.subject ? <P style={{ fontWeight: '700', fontSize: 14 }}>{r.subject}</P> : null}
        <P style={{ fontSize: 14 }}>{r.body}</P>
        {Object.entries(r.excluded).map(([k, n]) => <P key={k} style={{ fontSize: 13 }} testID="rh-excluded">{`${REASONS.includes(k) ? tr[`rhX_${k}`] : k.replace(/_/g, ' ')}: ${n}`}</P>)}
        {r.status === 'preview' ? <Row>
          {r.eligible > 0 ? <Button small title={t.rhRecord} busy={busy === 'rec' + r.id} onPress={() => run('rec' + r.id, () => api(`${base}/${r.id}/record`, { method: 'POST' }))} testID="rh-record" /> : null}
          <Button small kind="line" title={t.rhCancel} busy={busy === 'can' + r.id} onPress={() => run('can' + r.id, () => api(`${base}/${r.id}/cancel`, { method: 'POST' }))} testID="rh-cancel" />
        </Row> : null}
      </View>)}
    </Card>
  );
}
