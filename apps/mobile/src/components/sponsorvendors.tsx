import React, { useEffect, useState } from 'react';
import { Linking, Text, View } from 'react-native';
import { router } from 'expo-router';
import { Card, H2, P, Button, Field, Notice, Eyebrow, Row } from './ui';
import { api, ApiError } from '../lib/api';
import { useLoad } from '../lib/useLoad';
import { useI18n } from '../lib/i18n';
import { errorText } from '../lib/errors';
import { color } from '../theme';

// Website RR-172 (LP-0052): what each current sponsor buys, how to get on its vendor list, who to call and its programs link,
// and the sponsor's own form for those details (owners and managers of a current sponsor). Same API as the website.
type Vendor = { buys: string | null; vendorSteps: string | null; contactName: string | null; contactTitle: string | null; contactPhone: string | null; programsUrl: string | null };
type Row_ = { businessId: string; name: string; slug: string; tier: string; vendor: Vendor | null };

export function SponsorVendors() {
  const { t } = useI18n();
  const { data, error } = useLoad(() => api<{ sponsors: Row_[] }>('/v1/spotlight/sponsors/vendor-list'), [], 'sponsor-vendors');
  if (error instanceof ApiError && error.status === 403) return null;
  return <View testID="sponsor-vendors" style={{ marginTop: 8 }}>
    <H2>{t.spvTitle2}</H2>
    <P muted style={{ fontSize: 13 }}>{t.spvNote}</P>
    {error ? <Notice tone="error">{errorText(error, t)}</Notice> : null}
    {data ? (data.sponsors.length ? data.sponsors.map(s => { const v = s.vendor; return <Card key={s.businessId} testID="sponsor-vendor">
      <Eyebrow>{s.tier}</Eyebrow>
      <H2>{s.name}</H2>
      {v ? <>
        {v.buys ? <P><Text style={{ fontWeight: '700' }}>{t.spvBuys}</Text>{` ${v.buys}`}</P> : null}
        {v.vendorSteps ? <P><Text style={{ fontWeight: '700' }}>{t.spvSteps}</Text>{` ${v.vendorSteps}`}</P> : null}
        {v.contactName || v.contactPhone ? <P testID="sponsor-vendor-contact"><Text style={{ fontWeight: '700' }}>{t.spvContact}</Text>{` ${[v.contactName, v.contactTitle].filter(Boolean).join(', ')}`}
          {v.contactPhone ? <>{' · '}<Text accessibilityRole="link" style={{ color: color.emerald700, textDecorationLine: 'underline' }} onPress={() => Linking.openURL(`tel:${v.contactPhone!.replace(/[^0-9+]/g, '')}`)} testID="sponsor-vendor-phone">{v.contactPhone}</Text></> : null}</P> : null}
      </> : <P muted style={{ fontSize: 13 }} testID="sponsor-vendor-none">{t.spvNone}</P>}
      <Row style={{ marginTop: 6 }}>
        {v?.programsUrl ? <Button small title={t.spvPrograms} onPress={() => Linking.openURL(v.programsUrl!)} testID="sponsor-programs" /> : null}
        <Button small kind="line" title={t.spvProfile} onPress={() => router.push(`/sponsors/${s.slug}`)} testID="sponsor-vendor-profile" />
      </Row>
    </Card>; }) : <P muted>{t.sxNoCurrent}</P>) : null}
  </View>;
}

const KEYS = ['buys', 'vendorSteps', 'contactName', 'contactTitle', 'contactPhone', 'programsUrl'] as const;
export function SponsorVendorForm({ businessId, onSaved }: { businessId: string; onSaved: () => void }) {
  const { t } = useI18n();
  const { data } = useLoad(() => api<{ currentSponsor: boolean; vendor: Vendor | null }>(`/v1/spotlight/sponsors/vendor-info/${businessId}`), [businessId], `vendor-info-${businessId}`);
  const [f, setF] = useState<Record<(typeof KEYS)[number], string>>({ buys: '', vendorSteps: '', contactName: '', contactTitle: '', contactPhone: '', programsUrl: '' });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  useEffect(() => { const v = data?.vendor; if (v) setF({ buys: v.buys ?? '', vendorSteps: v.vendorSteps ?? '', contactName: v.contactName ?? '', contactTitle: v.contactTitle ?? '', contactPhone: v.contactPhone ?? '', programsUrl: v.programsUrl ?? '' }); }, [data]);
  if (!data?.currentSponsor) return null;
  const set = (k: (typeof KEYS)[number]) => (x: string) => setF({ ...f, [k]: x });
  const save = async () => {
    setBusy(true); setMsg(null);
    // A blank box is left out, which clears it, the same as the website form.
    const body = Object.fromEntries(KEYS.map(k => [k, f[k].trim()]).filter(([, v]) => v));
    try { await api(`/v1/spotlight/sponsors/vendor-info/${businessId}`, { method: 'PUT', body }); setMsg({ tone: 'ok', text: t.spvSaved }); onSaved(); }
    catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); } finally { setBusy(false); }
  };
  return <Card testID="sponsor-vendor-form">
    <H2>{t.spvFormTitle}</H2>
    <P muted style={{ fontSize: 13 }}>{t.spvFormNote}</P>
    {msg ? <Notice tone={msg.tone} testID="sponsor-vendor-msg">{msg.text}</Notice> : null}
    <Field label={t.spvFBuys} value={f.buys} onChangeText={set('buys')} multiline maxLength={1000} testID="svf-buys" />
    <Field label={t.spvFSteps} value={f.vendorSteps} onChangeText={set('vendorSteps')} multiline maxLength={1000} testID="svf-steps" />
    <Field label={t.spvFName} value={f.contactName} onChangeText={set('contactName')} maxLength={120} testID="svf-name" />
    <Field label={t.spvFTitle} value={f.contactTitle} onChangeText={set('contactTitle')} maxLength={120} testID="svf-title" />
    <Field label={t.spvFPhone} value={f.contactPhone} onChangeText={set('contactPhone')} keyboardType="phone-pad" maxLength={30} testID="svf-phone" />
    <Field label={t.spvFUrl} value={f.programsUrl} onChangeText={set('programsUrl')} autoCapitalize="none" keyboardType="url" maxLength={500} testID="svf-url" />
    <Button title={t.spvSave} busy={busy} onPress={save} testID="svf-save" />
  </Card>;
}
