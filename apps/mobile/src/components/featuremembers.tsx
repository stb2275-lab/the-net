import React, { useState } from 'react';
import { View } from 'react-native';
import { Card, H2, P, Field, Button, Row, Notice } from './ui';
import { api } from '../lib/api';
import { useLoad } from '../lib/useLoad';
import { useI18n } from '../lib/i18n';
import { errorText } from '../lib/errors';
import { money } from '../lib/format';
import type { PublicListing } from './listings';

// Website RR-181 (Steven, 19 Dec 2026): a member features up to six fellow members' published products or services on its own THE NET page,
// under "From fellow members we recommend". GET and PUT /v1/listings/featured-on/:businessId; owners and managers change it.
const MAX = 6;
export function FeatureMembers({ biz, canEdit }: { biz: string; canEdit: boolean }) {
  const { t, locale } = useI18n();
  const picked = useLoad(() => api<{ listings: PublicListing[] }>(`/v1/listings/featured-on/${biz}`).then(r => r.listings), [biz]);
  const [q, setQ] = useState('');
  const [found, setFound] = useState<PublicListing[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const ids = (picked.data ?? []).map(x => x.id);
  const price = (l: PublicListing) => l.pricingMode === 'fixed' && l.priceCents != null ? money(l.priceCents, locale)
    : l.pricingMode === 'range' && l.priceMinCents != null ? `${money(l.priceMinCents, locale)} – ${money(l.priceMaxCents, locale)}` : t.priceRequest;
  const search = async () => {
    setErr(null);
    try { setFound((await api<{ listings: PublicListing[] }>(`/v1/listings?q=${encodeURIComponent(q.trim().slice(0, 120))}&limit=20`)).listings); }
    catch (e) { setErr(errorText(e, t)); }
  };
  const save = async (next: string[], key: string) => {
    setBusy(key); setErr(null);
    try { await api(`/v1/listings/featured-on/${biz}`, { method: 'PUT', body: { listingIds: next } }); picked.reload(); }
    catch (e) { setErr(errorText(e, t)); } finally { setBusy(null); }
  };
  const hits = (found ?? []).filter(x => x.businessId !== biz && !ids.includes(x.id));
  return (
    <Card testID="feature-members">
      <H2>{t.ftTitle}</H2>
      <P muted style={{ fontSize: 13 }}>{t.ftNote}</P>
      {err ? <Notice tone="error" testID="feature-error">{err}</Notice> : null}
      {picked.data && !picked.data.length ? <P muted testID="feature-none">{t.ftNone}</P> : null}
      {picked.data?.map(x => <View key={x.id} testID="feature-picked" style={{ marginBottom: 8 }}>
        <P style={{ fontWeight: '700' }}>{x.name}</P>
        <P muted style={{ fontSize: 13 }}>{[x.businessName, price(x)].filter(Boolean).join(' · ')}</P>
        {canEdit ? <Button small kind="line" title={t.ftRemove} busy={busy === x.id} onPress={() => save(ids.filter(i => i !== x.id), x.id)} testID="feature-remove" /> : null}
      </View>)}
      {canEdit && picked.data && picked.data.length < MAX ? <>
        <Field label={t.ftSearch} value={q} onChangeText={setQ} maxLength={120} returnKeyType="search" onSubmitEditing={search} testID="feature-q" />
        <Row><Button small kind="dark" title={t.ftSearchBtn} disabled={!q.trim()} onPress={search} testID="feature-search" /></Row>
        {hits.map(x => <View key={x.id} testID="feature-candidate" style={{ marginTop: 8 }}>
          <P style={{ fontWeight: '700' }}>{x.name}</P>
          <P muted style={{ fontSize: 13 }}>{[x.businessName, price(x)].filter(Boolean).join(' · ')}</P>
          <Button small kind="line" title={t.ftAdd} busy={busy === 'add' + x.id} onPress={() => save([...ids, x.id], 'add' + x.id)} testID="feature-add" />
        </View>)}
      </> : null}
    </Card>
  );
}
