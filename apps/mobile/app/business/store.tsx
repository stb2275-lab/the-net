import React, { useState } from 'react';
import { Screen, H2, P, Card, Field, Button, ListItem, LoadState, Notice, Chip, Row, Eyebrow } from '../../src/components/ui';
import { PageIntro } from '../../src/components/pageintro';
import { api } from '../../src/lib/api';
import { usePaged, offsetPage } from '../../src/lib/usePaged';
import { useI18n } from '../../src/lib/i18n';
import { useSession } from '../../src/lib/session';
import { errorText } from '../../src/lib/errors';
import { money, parseDollars } from '../../src/lib/format';
import { LISTING_ACTIONS, actionLabel } from '../../src/components/listings';
import { FeatureMembers } from '../../src/components/featuremembers';
import { withMember } from '../../src/components/membergate';

type Listing = { id: string; kind: string; name: string; description: string | null; pricingMode: 'fixed' | 'range' | 'request'; priceCents: number | null; priceMinCents: number | null; priceMaxCents: number | null;
  status: 'draft' | 'published' | 'pending_review' | 'rejected' | 'archived' | 'suspended'; primaryAction: string };
const KINDS = ['physical', 'digital', 'service', 'consultation'] as const;
// Website RR-181: no Buy now and no link out; every button opens a question on THE NET.
const ACTIONS = LISTING_ACTIONS;
const PAGE = 20;

// The business's storefront on the phone: every listing of theirs with its status, a new listing as a draft, and publish or take down.
// Publishing runs the same checks as the website (active membership, prohibited terms, review).
function Store() {
  const { t, locale } = useI18n();
  const { business, me } = useSession();
  const biz = business!.id;
  const role = me?.businesses.find(x => x.id === biz)?.role;
  const list = usePaged<Listing>(c => offsetPage((limit, offset) => api<{ listings: Listing[] }>(`/v1/listings?manage=true&businessId=${biz}&limit=${limit}&offset=${offset}`).then(r => r.listings), c, PAGE), [biz]);
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<(typeof KINDS)[number]>('service');
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [mode, setMode] = useState<'fixed' | 'request'>('fixed');
  const [price, setPrice] = useState('');
  const [action, setAction] = useState<(typeof ACTIONS)[number]>('request_information');
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const kindLabel: Record<string, string> = { physical: t.kindPhysical, digital: t.kindDigital, service: t.kindService, consultation: t.kindConsultation, subscription: t.kindService, custom_quote: t.actQuote };
  const actLabel = (a: string) => actionLabel(t as unknown as Record<string, unknown>, a);
  const statusLabel: Record<string, string> = { draft: t.statusDraft, published: t.statusPublished, pending_review: t.statusPending, rejected: t.statusRejected, archived: t.statusArchived, suspended: t.statusSuspended };
  const cents = parseDollars(price);
  const create = async () => {
    setBusy('new'); setMsg(null);
    try {
      await api('/v1/listings', { body: { businessId: biz, kind, name: name.trim(), description: desc.trim() || undefined, pricingMode: mode, priceCents: mode === 'fixed' ? cents : undefined, primaryAction: action } });
      setMsg({ tone: 'ok', text: t.listingSaved }); setName(''); setDesc(''); setPrice(''); setOpen(false); list.reload();
    } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); } finally { setBusy(null); }
  };
  const publish = async (l: Listing, on: boolean) => {
    setBusy(l.id); setMsg(null);
    try {
      const r = await api<{ status: string }>(`/v1/listings/${l.id}/publish`, { body: { publish: on } });
      setMsg({ tone: r.status === 'rejected' ? 'error' : 'ok', text: `${l.name}: ${statusLabel[r.status] ?? r.status}` });
      list.setRows(x => x ? x.map(y => y.id === l.id ? { ...y, status: r.status as Listing['status'] } : y) : x);
    } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); } finally { setBusy(null); }
  };
  const priceText = (l: Listing) => l.pricingMode === 'fixed' ? money(l.priceCents, locale) : l.pricingMode === 'range' ? `${money(l.priceMinCents, locale)} – ${money(l.priceMaxCents, locale)}` : t.priceRequest;
  return (
    <Screen testID="store" refreshing={list.loading} onRefresh={list.reload} edges={['bottom']}>
      <PageIntro k="store" />
      {msg ? <Notice tone={msg.tone} testID="store-result">{msg.text}</Notice> : null}
      {open ? <Card testID="store-new">
        <H2>{t.newListing}</H2>
        <Eyebrow>{t.listingKind}</Eyebrow>
        <Row style={{ marginBottom: 8 }}>{KINDS.map(k => <Chip key={k} testID={'lkind-' + k} label={kindLabel[k]!} active={kind === k} onPress={() => setKind(k)} />)}</Row>
        <Field label={t.listingName} value={name} onChangeText={setName} maxLength={160} testID="listing-name" />
        <Field label={t.description} value={desc} onChangeText={setDesc} multiline maxLength={6000} testID="listing-desc" />
        <Eyebrow>{t.pricing}</Eyebrow>
        <Row style={{ marginBottom: 8 }}>
          <Chip testID="lprice-fixed" label={t.priceFixed} active={mode === 'fixed'} onPress={() => setMode('fixed')} />
          <Chip testID="lprice-request" label={t.priceRequest} active={mode === 'request'} onPress={() => setMode('request')} />
        </Row>
        {mode === 'fixed' ? <Field label={t.price} value={price} onChangeText={setPrice} keyboardType="decimal-pad" testID="listing-price" /> : null}
        <Eyebrow>{t.primaryAction}</Eyebrow>
        <Row style={{ marginBottom: 12 }}>{ACTIONS.map(a => <Chip key={a} testID={'lact-' + a} label={actLabel(a)} active={action === a} onPress={() => setAction(a)} />)}</Row>
        <Row>
          <Button testID="listing-save" title={t.saveDraft} busy={busy === 'new'} disabled={!name.trim() || (mode === 'fixed' && cents == null)} onPress={create} />
          <Button kind="line" title={t.cancel} onPress={() => setOpen(false)} />
        </Row>
      </Card> : <Button testID="store-new-open" kind="dark" title={t.newListing} onPress={() => setOpen(true)} />}
      <LoadState loading={list.loading} error={list.error} onRetry={list.reload} hasData={!!list.rows} />
      {list.rows && !list.rows.length ? <P muted>{t.noListings}</P> : null}
      {list.rows?.map(l => <Card key={l.id} testID="store-listing">
        <P style={{ fontWeight: '700' }}>{l.name}</P>
        <P muted>{[kindLabel[l.kind] ?? l.kind, priceText(l), actLabel(l.primaryAction)].filter(Boolean).join(' · ')}</P>
        <P testID="listing-status">{`${t.listingStatus}: ${statusLabel[l.status] ?? l.status}`}</P>
        {l.status === 'suspended' ? null : l.status === 'published' || l.status === 'pending_review'
          ? <Button small kind="line" testID="listing-unpublish" title={t.unpublish} busy={busy === l.id} onPress={() => publish(l, false)} />
          : <Button small testID="listing-publish" title={t.publish} busy={busy === l.id} onPress={() => publish(l, true)} />}
      </Card>)}
      {list.hasMore ? <Button testID="store-more" kind="line" title={t.loadMore} busy={list.loadingMore} onPress={list.loadMore} /> : null}
      <FeatureMembers biz={biz} canEdit={role === 'owner' || role === 'manager'} />
    </Screen>
  );
}

export default withMember(Store, true);
