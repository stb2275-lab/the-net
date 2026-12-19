import React, { useState } from 'react';
import { Linking, ScrollView } from 'react-native';
import { PageIntro } from '../../src/components/pageintro';
import { router } from 'expo-router';
import { Screen, H2, P, Card, Field, Button, ListItem, LoadState, Notice, Chip, Eyebrow, Divider } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { useSession } from '../../src/lib/session';
import { errorText } from '../../src/lib/errors';
import { day } from '../../src/lib/format';
import { withMember } from '../../src/components/membergate';

type Advisory = { version: string; title: string; text: string; acknowledged: boolean };
type Project = { id: string; name: string; business: string; businessId: string; funder: string | null; closeAt: string | null; pipeline: string; stagesDone: number; eligibility: string | null };
type Hit = { id: string; number: string; title: string; agency: string; closeDate: string | null; url: string | null };
type Found = { available: boolean; message?: string; note?: string; results: Hit[] };
type Calendar = { due: { projectId: string; name: string; kind: string; title: string; dueOn: string }[] };

// Grant agent on the phone: the assistance-only notice, Grants.gov search, starting a project, the projects list and what is coming due.
// The 23 stages, budget and package are written on the website.
function Grants() {
  const { t, locale } = useI18n();
  const { business } = useSession();
  const adv = useLoad(() => api<Advisory>('/v1/grants/advisory'), []);
  const list = useLoad(() => api<{ projects: Project[] }>('/v1/grants/projects').then(r => r.projects), []);
  const cal = useLoad(() => api<Calendar>('/v1/grants/calendar'), []);
  const ref = useLoad(() => api<{ applicantTypes: string[] }>('/v1/grants/reference', { auth: false }), [], 'grant-reference');
  const [q, setQ] = useState('');
  const [found, setFound] = useState<Found | null>(null);
  const [name, setName] = useState('');
  const [funder, setFunder] = useState('');
  const [close, setClose] = useState('');
  const [type, setType] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const run = async (what: string, f: () => Promise<void>) => {
    setBusy(what); setMsg(null);
    try { await f(); } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); } finally { setBusy(null); }
  };
  const ack = () => run('ack', async () => { await api('/v1/grants/advisory/ack', { body: { version: adv.data!.version } }); adv.reload(); });
  const search = () => run('search', async () => setFound(await api<Found>(`/v1/grants/discover?keyword=${encodeURIComponent(q.trim())}`, { timeoutMs: 30000 })));
  const open = (id: string) => router.push(`/business/grant/${id}`);
  const acquire = (h: Hit) => run('acq-' + h.id, async () => {
    const r = await api<{ id: string }>('/v1/grants/acquire', { body: { businessId: business!.id, title: h.title.slice(0, 140), number: h.number || undefined, agency: h.agency || undefined,
      closeDate: h.closeDate || undefined, url: h.url || undefined, applicantType: type || undefined } });
    list.reload(); open(r.id);
  });
  const closeOk = !close.trim() || /^\d{4}-\d{2}-\d{2}$/.test(close.trim());
  const start = () => run('start', async () => {
    const r = await api<{ id: string }>('/v1/grants/projects', { body: { businessId: business!.id, name: name.trim(), funder: funder.trim() || undefined,
      closeAt: close.trim() ? new Date(close.trim() + 'T23:59:00-06:00').toISOString() : undefined, applicantType: type || undefined } });
    setName(''); setFunder(''); setClose(''); setMsg({ tone: 'ok', text: t.grantSaved }); list.reload(); open(r.id);
  });
  const elig: Record<string, string> = { pass: t.eligPass, fail: t.eligFail, unresolved: t.eligUnresolved };
  const acked = !!adv.data?.acknowledged;
  return (
    <Screen testID="grants" refreshing={list.loading} onRefresh={() => { adv.reload(); list.reload(); cal.reload(); }} edges={['bottom']}>
      <PageIntro k="grants" />
      <LoadState loading={adv.loading} error={adv.error} onRetry={adv.reload} hasData={!!adv.data} />
      {adv.data ? <Card testID="grant-advisory">
        <Eyebrow>{adv.data.title}</Eyebrow>
        <P style={{ fontSize: 14 }}>{adv.data.text}</P>
        {acked ? <P muted testID="grant-acked">{t.grantNoticeAck}</P> : <Button testID="grant-ack" title={t.grantNoticeAck} busy={busy === 'ack'} onPress={ack} />}
      </Card> : null}
      {msg ? <Notice tone={msg.tone} testID="grants-result">{msg.text}</Notice> : null}
      {cal.data?.due.length ? <>
        <H2>{t.upcomingDue}</H2>
        {cal.data.due.slice(0, 8).map((d, i) => <ListItem key={i} testID="grant-due" title={d.title} subtitle={`${day(d.dueOn, locale)} · ${d.name}`} onPress={() => open(d.projectId)} />)}
      </> : null}
      <ListItem testID="grants-leads-link" title={t.fundingSources} onPress={() => router.push('/business/grant-leads')} />
      <H2>{t.grantProjects}</H2>
      <LoadState loading={list.loading} error={list.error} onRetry={list.reload} hasData={!!list.data} />
      {list.data && !list.data.length ? <P muted>{t.noGrantProjects}</P> : null}
      {list.data?.map(g => <ListItem key={g.id} testID="grant-project" title={g.name}
        subtitle={[g.funder, g.closeAt ? `${t.closes} ${day(g.closeAt, locale)}` : null, g.eligibility ? elig[g.eligibility] ?? g.eligibility : null].filter(Boolean).join(' · ')} onPress={() => open(g.id)} />)}
      {business && acked ? <>
        <Divider />
        <Eyebrow>{t.applicantType}</Eyebrow>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }} contentContainerStyle={{ gap: 8 }}>
          {ref.data?.applicantTypes.map(a => <Chip key={a} testID={'gtype-' + a.replace(/[^A-Za-z]/g, '')} label={a} active={type === a} onPress={() => setType(type === a ? null : a)} />)}
        </ScrollView>
        <H2>{t.grantSearch}</H2>
        <Field label={t.grantSearchHint} value={q} onChangeText={setQ} testID="grant-search" returnKeyType="search" onSubmitEditing={() => q.trim().length >= 2 && search()} />
        <Button kind="dark" testID="grant-search-go" title={t.search} busy={busy === 'search'} disabled={q.trim().length < 2} onPress={search} />
        {found && !found.available ? <Notice testID="grant-search-off">{found.message}</Notice> : null}
        {found?.available ? <>
          {found.note ? <P muted style={{ fontSize: 13 }}>{found.note}</P> : null}
          {found.results.map(h => <Card key={h.id} testID="grant-hit">
            <P style={{ fontWeight: '700' }}>{h.title}</P>
            <P muted>{[h.agency, h.number, h.closeDate ? `${t.closes} ${h.closeDate}` : null].filter(Boolean).join(' · ')}</P>
            {h.url ? <P onPress={() => Linking.openURL(h.url!)}>{t.open}</P> : null}
            <Button small testID="grant-acquire" title={t.startProject} busy={busy === 'acq-' + h.id} onPress={() => acquire(h)} />
          </Card>)}
        </> : null}
        <H2>{t.startProject}</H2>
        <Field label={t.projectName} value={name} onChangeText={setName} maxLength={140} testID="grant-name" />
        <Field label={t.funder} value={funder} onChangeText={setFunder} maxLength={160} testID="grant-funder" />
        <Field label={t.closeDate} value={close} onChangeText={setClose} autoCorrect={false} testID="grant-close" />
        <Button testID="grant-start" title={t.startProject} busy={busy === 'start'} disabled={name.trim().length < 3 || !closeOk} onPress={start} />
      </> : null}
    </Screen>
  );
}

export default withMember(Grants, true);
