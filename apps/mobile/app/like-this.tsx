import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Screen, H1, P, Card, Button, Chip, LoadState, Notice, Eyebrow, Row, Field } from '../src/components/ui';
import { api } from '../src/lib/api';
import { useLoad } from '../src/lib/useLoad';
import { useI18n } from '../src/lib/i18n';
import { useSession } from '../src/lib/session';
import { errorText } from '../src/lib/errors';
import { color } from '../src/theme';
import type { Strings } from '../src/lib/strings';

type Match = { businessId: string; name: string; slug: string; city: string | null; region: string | null; industry: string | null; industryEs: string | null;
  verified: boolean; sponsored: { label: string } | null; reasons: string[]; businessSize?: string | null; availability?: string | null; referralsWanted?: string | null; serviceArea?: string | null; serviceScope?: string; qualifications?: string | null;
  actions?: { addToCrm?: unknown; inviteToCollaborate?: string | null } };
type Res = { source: { label: string }; matches: Match[]; message: string | null; external: { note: string } };

// Same refinements as the website's /like-this page and GET /v1/matchmaker/like-this.
const REFINE: [string, keyof Strings][] = [['local', 'rfLocal'], ['national', 'rfNational'], ['industry', 'rfIndustry'], ['product', 'rfProduct'], ['service', 'rfService'],
  ['partnership', 'rfPartnership'], ['supplier', 'rfSupplier'], ['vendor', 'rfVendor'], ['subcontractor', 'rfSubcontractor'], ['professional_services', 'rfProfessional'], ['customer', 'rfCustomer']];
const KINDS = ['post', 'business', 'listing', 'spotlight', 'event'];
// Website RR-87: business size, availability and referrals wanted.
export const SIZES = ['solo', '2_10', '11_50', '51_200', '201_plus'] as const;
const AVAIL_FILTER = ['any', 'open', 'open_or_limited'] as const;

export default function LikeThis() {
  const q = useLocalSearchParams<{ kind: string; id: string }>();
  const { t, locale } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const { me, business } = useSession();
  const [added, setAdded] = useState<string | null>(null);
  const [refine, setRefine] = useState<string[]>([]);
  const [size, setSize] = useState<string>('any');
  const [avail, setAvail] = useState<string>('any');
  const [wantsDraft, setWantsDraft] = useState('');
  const [wants, setWants] = useState('');
  // Website RR-94: service territory, capability and qualification, each its own filter; every word typed must appear.
  const [draft, setDraft] = useState({ territory: '', capability: '', qualification: '' });
  const [more, setMore] = useState({ territory: '', capability: '', qualification: '' });
  const [note, setNote] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const ok = KINDS.includes(q.kind) && !!q.id;
  const filt = `${size !== 'any' ? `&size=${size}` : ''}${avail !== 'any' ? `&availability=${avail}` : ''}${wants ? `&wants=${encodeURIComponent(wants)}` : ''}`
    + (['territory', 'capability', 'qualification'] as const).map(k => more[k] ? `&${k}=${encodeURIComponent(more[k])}` : '').join('');
  const { data, error, loading, reload } = useLoad(() => ok ? api<Res>(`/v1/matchmaker/like-this?kind=${q.kind}&id=${q.id}${refine.length ? '&refine=' + refine.join(',') : ''}${filt}`) : Promise.resolve(null),
    [q.kind, q.id, refine.join(','), filt, me?.user.id]);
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
        <Card testID="match-filters">
          <P muted style={{ fontSize: 13 }}>{t.mfSize}</P>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>{['any', ...SIZES].map(k => <Chip key={k} testID={`mf-size-${k}`} label={tx[`size_${k}`]!} active={size === k} onPress={() => setSize(k)} />)}</View>
          <P muted style={{ fontSize: 13 }}>{t.mfAvail}</P>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>{AVAIL_FILTER.map(k => <Chip key={k} testID={`mf-avail-${k}`} label={tx[`mfAvail_${k}`]!} active={avail === k} onPress={() => setAvail(k)} />)}</View>
          <Field label={t.mfWants} value={wantsDraft} onChangeText={setWantsDraft} maxLength={100} testID="mf-wants" />
          <Field label={t.mfTerritory} value={draft.territory} onChangeText={v => setDraft({ ...draft, territory: v })} maxLength={100} placeholder={t.mfTerritoryHint} testID="mf-territory" />
          <Field label={t.mfCapability} value={draft.capability} onChangeText={v => setDraft({ ...draft, capability: v })} maxLength={100} testID="mf-capability" />
          <Field label={t.mfQualification} value={draft.qualification} onChangeText={v => setDraft({ ...draft, qualification: v })} maxLength={100} testID="mf-qualification" />
          <Button small kind="line" title={t.mfFilter} onPress={() => { setWants(wantsDraft.trim()); setMore({ territory: draft.territory.trim(), capability: draft.capability.trim(), qualification: draft.qualification.trim() }); }} testID="mf-apply" />
        </Card>
        {note ? <Notice tone={note.tone} testID="like-note">{note.text}</Notice> : null}
        {added ? <Button small kind="line" title={t.lcOpenContact} onPress={() => router.push(`/business/contact/${added}`)} testID="like-open-contact" /> : null}
        <LoadState loading={loading} error={error} onRetry={reload} hasData={!!data} />
        {data && !data.matches.length ? <Card testID="like-empty"><P>{data.message ?? t.likeNone}</P></Card> : null}
        {data?.matches.map(m => <Card key={m.businessId} testID="like-match">
          <Text style={{ fontSize: 17, fontWeight: '700', color: color.emerald950 }}>{m.name}</Text>
          <P muted style={{ fontSize: 13 }}>{[locale === 'es' ? m.industryEs ?? m.industry : m.industry, [m.city, m.region].filter(Boolean).join(', ')].filter(Boolean).join(' · ')}</P>
          {m.verified ? <Eyebrow>{t.verified}</Eyebrow> : null}
          {m.sponsored ? <P muted style={{ fontSize: 12 }}>{m.sponsored.label}</P> : null}
          <P muted style={{ fontSize: 13 }} testID="match-profile">{`${t.mfSize}: ${tx[`size_${m.businessSize}`] ?? t.notGiven} · ${t.mfAvail}: ${tx[`avail_${m.availability}`] ?? t.notGiven}\n${t.mfReferralsWanted}: ${m.referralsWanted || t.notGiven}\n${t.mfTerritory}: ${m.serviceArea || (m.serviceScope === 'national' ? t.mfNationwide : m.serviceScope === 'international' ? t.mfInternational : t.notGiven)}\n${t.mfQualifications}: ${m.qualifications || t.notGiven}`}</P>
          <P style={{ fontWeight: '700', marginTop: 6 }}>{t.whyMatch}</P>
          {m.reasons.map(r => <P key={r} testID="like-reason" style={{ fontSize: 14 }}>{r}</P>)}
          <Row>
            <Button small title={t.viewBusiness} onPress={() => router.push(`/m/${m.slug}`)} testID="like-view" />
            {me ? <>
              <Button small kind="line" title={t.messageMember} onPress={() => message(m)} testID="like-message" />
              <Button small kind="line" title={t.saveBusiness} onPress={() => save(m)} testID="like-save" />
              {m.actions?.addToCrm && business ? <Button small kind="line" title={t.lcAddCrm} onPress={() => toCrm(m)} testID="like-add-crm" /> : null}
              {m.actions?.inviteToCollaborate ? <Button small kind="line" title={t.inviteCollab} onPress={() => router.push({ pathname: '/business/rooms', params: { invite: m.businessId } })} testID="invite-collab" /> : null}
            </> : <Button small kind="line" title={t.signIn} onPress={() => router.push('/sign-in')} />}
          </Row>
        </Card>)}
        {data ? <P muted style={{ fontSize: 12 }}>{data.external.note}</P> : null}
      </>}
    </Screen>
  );
}
