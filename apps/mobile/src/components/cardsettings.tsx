import React, { useState } from 'react';
import { Card, H2, P, Field, Button, Chip, Row, Eyebrow, Notice } from './ui';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { errorText } from '../lib/errors';

// What the business card shows and to whom, the same form as the website's Business Card page (PUT /v1/cards/mine). Website RR-181 adds
// business hours and the choice to show these contact details and hours on the member's THE NET page to the same people.
export type CardData = { personName: string | null; personTitle: string | null; phone: string | null; email: string | null; address: string | null; hours?: string | null;
  nameLevel: string; phoneLevel: string; emailLevel: string; addressLevel: string; hoursLevel?: string; websiteLevel: string; showServices: boolean; onPage?: boolean };
const LEVELS = ['public', 'members', 'exchange', 'hidden'] as const;
const FIELDS = ['name', 'phone', 'email', 'address', 'hours', 'website'] as const;

export function CardSettings({ biz, c, onSaved }: { biz: string; c: CardData | null; onSaved: () => void }) {
  const { t } = useI18n();
  const tr = t as unknown as Record<string, string>;
  const [f, setF] = useState({ personName: c?.personName ?? '', personTitle: c?.personTitle ?? '', phone: c?.phone ?? '', email: c?.email ?? '', address: c?.address ?? '', hours: c?.hours ?? '' });
  const [lv, setLv] = useState<Record<string, string>>({ name: c?.nameLevel ?? 'public', phone: c?.phoneLevel ?? 'hidden', email: c?.emailLevel ?? 'hidden', address: c?.addressLevel ?? 'hidden',
    hours: c?.hoursLevel ?? 'public', website: c?.websiteLevel ?? 'public' });
  const [services, setServices] = useState(c ? c.showServices : true);
  const [onPage, setOnPage] = useState(c?.onPage ?? true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const save = async () => {
    setBusy(true); setMsg(null);
    try {
      await api('/v1/cards/mine', { method: 'PUT', body: { businessId: biz, personName: f.personName.trim(), personTitle: f.personTitle.trim(), phone: f.phone.trim(), email: f.email.trim(),
        address: f.address.trim(), hours: f.hours.trim(), nameLevel: lv.name, phoneLevel: lv.phone, emailLevel: lv.email, addressLevel: lv.address, hoursLevel: lv.hours, websiteLevel: lv.website,
        showServices: services, onPage } });
      setMsg({ tone: 'ok', text: t.pfSaved }); onSaved();
    } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); } finally { setBusy(false); }
  };
  const check = (on: boolean, label: string, flip: () => void, testID: string) =>
    <P testID={testID} accessibilityRole="checkbox" accessibilityState={{ checked: on }} aria-checked={on} onPress={flip}>{on ? '☑' : '☐'} {label}</P>;
  return (
    <Card testID="card-settings">
      <H2>{c ? t.cdsEdit : t.cdsNew}</H2>
      {msg ? <Notice tone={msg.tone} testID="card-settings-msg">{msg.text}</Notice> : null}
      <Field label={t.cdsName} value={f.personName} onChangeText={v => setF({ ...f, personName: v })} maxLength={120} testID="cds-name" />
      <Field label={t.cdsTitle} value={f.personTitle} onChangeText={v => setF({ ...f, personTitle: v })} maxLength={120} testID="cds-title" />
      <Field label={t.cdsPhone} value={f.phone} onChangeText={v => setF({ ...f, phone: v })} keyboardType="phone-pad" maxLength={40} testID="cds-phone" />
      <Field label={t.cdsEmail} value={f.email} onChangeText={v => setF({ ...f, email: v })} keyboardType="email-address" autoCapitalize="none" maxLength={200} testID="cds-email" />
      <Field label={t.cdsAddress} value={f.address} onChangeText={v => setF({ ...f, address: v })} maxLength={300} testID="cds-address" />
      <Field label={t.cdsHours} value={f.hours} onChangeText={v => setF({ ...f, hours: v })} maxLength={300} testID="cds-hours" />
      <P muted style={{ fontSize: 13 }}>{t.cdsNote}</P>
      {FIELDS.map(k => <React.Fragment key={k}>
        <Eyebrow>{tr[`cdsWho_${k}`]}</Eyebrow>
        <Row style={{ marginBottom: 8 }}>{LEVELS.map(l => <Chip key={l} label={tr[`cdsLv_${l}`]!} active={lv[k] === l} onPress={() => setLv({ ...lv, [k]: l })} testID={`cds-${k}-${l}`} />)}</Row>
      </React.Fragment>)}
      {check(services, t.cdsServices, () => setServices(x => !x), 'cds-services')}
      {check(onPage, t.cdsOnPage, () => setOnPage(x => !x), 'card-on-page')}
      <Button title={c ? t.cdsSave : t.cdsMake} busy={busy} onPress={save} testID="cds-save" />
    </Card>
  );
}
