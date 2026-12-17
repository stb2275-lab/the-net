import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Screen, H1, P, Card, Button, Chip, LoadState, Notice, Eyebrow, Row } from '../src/components/ui';
import { api } from '../src/lib/api';
import { useLoad } from '../src/lib/useLoad';
import { useI18n } from '../src/lib/i18n';
import { useSession } from '../src/lib/session';
import { errorText } from '../src/lib/errors';
import { color } from '../src/theme';
import type { Strings } from '../src/lib/strings';

type Match = { businessId: string; name: string; slug: string; city: string | null; region: string | null; industry: string | null; industryEs: string | null;
  verified: boolean; sponsored: { label: string } | null; reasons: string[]; actions?: { addToCrm?: unknown } };
type Res = { source: { label: string }; matches: Match[]; message: string | null; external: { note: string } };

// Same refinements as the website's /like-this page and GET /v1/matchmaker/like-this.
const REFINE: [string, keyof Strings][] = [['local', 'rfLocal'], ['national', 'rfNational'], ['industry', 'rfIndustry'], ['product', 'rfProduct'], ['service', 'rfService'],
  ['partnership', 'rfPartnership'], ['supplier', 'rfSupplier'], ['vendor', 'rfVendor'], ['subcontractor', 'rfSubcontractor'], ['professional_services', 'rfProfessional'], ['customer', 'rfCustomer']];
const KINDS = ['post', 'business', 'listing', 'spotlight', 'event'];

export default function LikeThis() {
  const q = useLocalSearchParams<{ kind: string; id: string }>();
  const { t, locale } = useI18n();
  const { me, business } = useSession();
  const [added, setAdded] = useState<string | null>(null);
  const [refine, setRefine] = useState<string[]>([]);
  const [note, setNote] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const ok = KINDS.includes(q.kind) && !!q.id;
  const { data, error, loading, reload } = useLoad(() => ok ? api<Res>(`/v1/matchmaker/like-this?kind=${q.kind}&id=${q.id}${refine.length ? '&refine=' + refine.join(',') : ''}`) : Promise.resolve(null),
    [q.kind, q.id, refine.join(','), me?.user.id]);
  const toggle = (k: string) => setRefine(r => r.includes(k) ? r.filter(x => x !== k) : [...r, k]);
  const message = async (m: Match) => {
    setNote(null);
    try { const c = await api<{ id: string }>('/v1/network/message-business', { body: { businessId: m.businessId } }); router.push({ pathname: '/conversation/[id]', params: { id: c.id, title: m.name } }); }
    catch (e) { setNote({ tone: 'error', text: errorText(e, t) }); }
  };
  const save = async (m: Match) => {
    setNote(null);
    try { await api('/v1/ecosystem/saved', { body: { kind: 'business', refId: m.businessId } }); setNote({ tone: 'ok', text: `${t.savedBusiness}: ${m.name}` }); }
    catch (e) { setNote({ tone: 'error', text: errorText(e, t) }); }
  };
  // Website RR-81: the match goes into this member's own CRM as a lead (source matchmaker); an existing contact for that business is reused.
  const toCrm = async (m: Match) => {
    setNote(null); setAdded(null);
    try {
      const r = await api<{ contactId: string; existing: boolean }>('/v1/matchmaker/to-crm', { body: { matchBusinessId: m.businessId, ...(business ? { businessId: business.id } : {}) } });
      setAdded(r.contactId); setNote({ tone: 'ok', text: `${r.existing ? t.lcExisting : t.lcAdded} ${m.name}` });
    } catch (e) { setNote({ tone: 'error', text: errorText(e, t) }); }
  };
  return (
    <Screen testID="like-this" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <H1>{data ? `${t.likeThisTitle} ${data.source.label}` : t.likeThis}</H1>
      <P muted>{t.likeThisIntro}</P>
      {!ok ? <Notice tone="error">{t.notFound}</Notice> : <>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          {REFINE.map(([k, l]) => <Chip key={k} testID={'refine-' + k} label={t[l] as string} active={refine.includes(k)} onPress={() => toggle(k)} />)}
        </View>
        {note ? <Notice tone={note.tone} testID="like-note">{note.text}</Notice> : null}
        {added ? <Button small kind="line" title={t.lcOpenContact} onPress={() => router.push(`/business/contact/${added}`)} testID="like-open-contact" /> : null}
        <LoadState loading={loading} error={error} onRetry={reload} hasData={!!data} />
        {data && !data.matches.length ? <Card testID="like-empty"><P>{data.message ?? t.likeNone}</P></Card> : null}
        {data?.matches.map(m => <Card key={m.businessId} testID="like-match">
          <Text style={{ fontSize: 17, fontWeight: '700', color: color.emerald950 }}>{m.name}</Text>
          <P muted style={{ fontSize: 13 }}>{[locale === 'es' ? m.industryEs ?? m.industry : m.industry, [m.city, m.region].filter(Boolean).join(', ')].filter(Boolean).join(' · ')}</P>
          {m.verified ? <Eyebrow>{t.verified}</Eyebrow> : null}
          {m.sponsored ? <P muted style={{ fontSize: 12 }}>{m.sponsored.label}</P> : null}
          <P style={{ fontWeight: '700', marginTop: 6 }}>{t.whyMatch}</P>
          {m.reasons.map(r => <P key={r} testID="like-reason" style={{ fontSize: 14 }}>{r}</P>)}
          <Row>
            <Button small title={t.viewBusiness} onPress={() => router.push(`/m/${m.slug}`)} testID="like-view" />
            {me ? <>
              <Button small kind="line" title={t.messageMember} onPress={() => message(m)} testID="like-message" />
              <Button small kind="line" title={t.saveBusiness} onPress={() => save(m)} testID="like-save" />
              {m.actions?.addToCrm && business ? <Button small kind="line" title={t.lcAddCrm} onPress={() => toCrm(m)} testID="like-add-crm" /> : null}
            </> : <Button small kind="line" title={t.signIn} onPress={() => router.push('/sign-in')} />}
          </Row>
        </Card>)}
        {data ? <P muted style={{ fontSize: 12 }}>{data.external.note}</P> : null}
      </>}
    </Screen>
  );
}
