import React, { useState } from 'react';
import { Linking } from 'react-native';
import { router } from 'expo-router';
import { Screen, H2, P, Card, Field, Button, ListItem, LoadState, Notice, Chip, Row, Eyebrow, Divider } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { useSession } from '../../src/lib/session';
import { errorText } from '../../src/lib/errors';
import { money } from '../../src/lib/format';
import { withMember } from '../../src/components/membergate';

type Directory = { feeds: { id: string; name: string; fundingType: string; records: number; lastError: string | null }[]; researchDirectories: { name: string; category: string; url: string; notes: string }[] };
type Rec = { externalId: string; title: string; issuer: string; status: string; closeDate: string; url: string };
type FeedResult = { available: boolean; message: string | null; note?: string; results: Rec[] };
type Lead = { id: string; title: string; issuer: string; status: string; closeDate: string | null; url: string; origin: string; projectId: string | null; business: string };
type Analytics = { projects: number; awardedCents: number; won: number; declined: number; winRatePct: number | null; deadlinesNext30Days: number; openTasks: number; savedOpportunities: number; note: string };

// Funding sources on the phone: grant analytics, the funding feeds and research directories, and saved opportunities that become projects.
function GrantLeads() {
  const { t, locale } = useI18n();
  const { business } = useSession();
  const dir = useLoad(() => api<Directory>('/v1/grants/directory'), []);
  const leads = useLoad(() => api<{ leads: Lead[] }>('/v1/grants/leads').then(r => r.leads), []);
  const stats = useLoad(() => api<Analytics>('/v1/grants/analytics'), []);
  const [feed, setFeed] = useState<string | null>(null);
  const [kw, setKw] = useState('');
  const [found, setFound] = useState<FeedResult | null>(null);
  const [f, setF] = useState({ title: '', issuer: '', url: '', closeDate: '' });
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const run = async (what: string, fn: () => Promise<unknown>, ok?: string) => {
    setBusy(what); setMsg(null);
    try { await fn(); if (ok) setMsg({ tone: 'ok', text: ok }); } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); } finally { setBusy(null); }
  };
  const refresh = () => { leads.reload(); stats.reload(); };
  const search = () => run('search', async () => setFound(await api<FeedResult>(`/v1/grants/feeds/${feed}/search?keyword=${encodeURIComponent(kw.trim())}`, { timeoutMs: 60000 })));
  const save = (r: Rec) => run('save-' + r.externalId, () => api(`/v1/grants/feeds/${feed}/save`, { body: { businessId: business!.id, externalId: r.externalId } }).then(refresh), t.leadSaved);
  const add = () => run('add', () => api('/v1/grants/leads', { body: { businessId: business!.id, title: f.title.trim(), issuer: f.issuer.trim(), url: f.url.trim(), closeDate: f.closeDate.trim() || undefined } })
    .then(() => { setF({ title: '', issuer: '', url: '', closeDate: '' }); refresh(); }), t.leadSaved);
  const acquire = (l: Lead) => run('acq-' + l.id, async () => { const r = await api<{ id: string }>(`/v1/grants/leads/${l.id}/acquire`, { body: {} }); refresh(); router.push(`/business/grant/${r.id}`); });
  const remove = (l: Lead) => run('del-' + l.id, () => api(`/v1/grants/leads/${l.id}`, { method: 'DELETE' }).then(refresh));
  const s = stats.data;
  return (
    <Screen testID="grant-leads" refreshing={leads.loading} onRefresh={() => { dir.reload(); refresh(); }} edges={['bottom']}>
      {s ? <Card testID="grant-analytics">
        <Eyebrow>{t.grantAnalytics}</Eyebrow>
        <P testID="ga-projects">{`${t.grantProjects}: ${s.projects} · ${t.savedOpps}: ${s.savedOpportunities} · ${t.openTasks}: ${s.openTasks}`}</P>
        <P>{`${t.deadlines30}: ${s.deadlinesNext30Days} · ${t.awardedTotal}: ${money(s.awardedCents, locale)} · ${t.winRate}: ${s.winRatePct == null ? t.notAvailable : s.winRatePct + '%'}`}</P>
        <P muted style={{ fontSize: 13 }}>{s.note}</P>
      </Card> : null}
      {msg ? <Notice tone={msg.tone} testID="leads-result">{msg.text}</Notice> : null}
      <H2>{t.savedOpps}</H2>
      <LoadState loading={leads.loading} error={leads.error} onRetry={leads.reload} hasData={!!leads.data} />
      {leads.data && !leads.data.length ? <P muted>{t.noLeads}</P> : null}
      {leads.data?.map(l => <Card key={l.id} testID="grant-lead">
        <P style={{ fontWeight: '700' }}>{l.title}</P>
        <P muted>{[l.issuer, l.status, l.closeDate ? `${t.closes} ${l.closeDate}` : null].filter(Boolean).join(' · ')}</P>
        <Row>
          {l.projectId ? <Button small kind="dark" testID="lead-open" title={t.openProject} onPress={() => router.push(`/business/grant/${l.projectId}`)} />
            : <Button small testID="lead-acquire" title={t.startProject} busy={busy === 'acq-' + l.id} onPress={() => acquire(l)} />}
          <Button small kind="line" title={t.open} onPress={() => Linking.openURL(l.url)} />
          {l.projectId ? null : <Button small kind="line" testID="lead-remove" title={t.remove} busy={busy === 'del-' + l.id} onPress={() => remove(l)} />}
        </Row>
      </Card>)}
      {business ? <>
        <H2>{t.addLead}</H2>
        <Field label={t.leadTitle} value={f.title} onChangeText={v => setF({ ...f, title: v })} maxLength={300} testID="lead-title" />
        <Field label={t.issuer} value={f.issuer} onChangeText={v => setF({ ...f, issuer: v })} maxLength={300} testID="lead-issuer" />
        <Field label={t.officialLink} value={f.url} onChangeText={v => setF({ ...f, url: v })} autoCapitalize="none" autoCorrect={false} keyboardType="url" testID="lead-url" />
        <Field label={t.closeDate} value={f.closeDate} onChangeText={v => setF({ ...f, closeDate: v })} autoCorrect={false} testID="lead-close" />
        <Button kind="dark" testID="lead-save" title={t.addLead} busy={busy === 'add'} disabled={f.title.trim().length < 2 || !f.issuer.trim() || !/^https:\/\/\S+\.\S+/.test(f.url.trim())} onPress={add} />
      </> : null}
      <Divider />
      <H2>{t.fundingFeeds}</H2>
      <LoadState loading={dir.loading} error={dir.error} onRetry={dir.reload} hasData={!!dir.data} />
      <Row style={{ marginBottom: 8 }}>{dir.data?.feeds.map(x => <Chip key={x.id} testID={'feed-' + x.id} label={x.name} active={feed === x.id} onPress={() => { setFeed(x.id); setFound(null); }} />)}</Row>
      {feed ? <>
        <Field label={t.grantSearchHint} value={kw} onChangeText={setKw} testID="feed-keyword" returnKeyType="search" onSubmitEditing={search} />
        <Button kind="dark" testID="feed-search" title={t.search} busy={busy === 'search'} onPress={search} />
        {found?.message ? <Notice testID="feed-message">{found.message}</Notice> : null}
        {found?.available ? <>
          {found.note ? <P muted style={{ fontSize: 13 }}>{found.note}</P> : null}
          {found.results.map(r => <Card key={r.externalId} testID="feed-hit">
            <P style={{ fontWeight: '700' }}>{r.title}</P>
            <P muted>{[r.issuer, r.status, r.closeDate ? `${t.closes} ${r.closeDate}` : null].filter(Boolean).join(' · ')}</P>
            {business ? <Button small testID="feed-save" title={t.saveLead} busy={busy === 'save-' + r.externalId} onPress={() => save(r)} /> : null}
          </Card>)}
        </> : null}
      </> : null}
      <Eyebrow>{t.researchDirectories}</Eyebrow>
      {dir.data?.researchDirectories.map(d => <ListItem key={d.url} testID="research-dir" title={d.name} subtitle={`${d.category} · ${d.notes}`} onPress={() => Linking.openURL(d.url)} />)}
    </Screen>
  );
}

export default withMember(GrantLeads, true);
