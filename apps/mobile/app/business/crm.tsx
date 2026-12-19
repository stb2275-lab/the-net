import { View } from 'react-native';
import React, { useEffect, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { InboxTab } from '../../src/components/crminbox';
import { Screen, H2, P, Card, Field, Button, ListItem, LoadState, Notice, Chip, Row, Eyebrow } from '../../src/components/ui';
import { api, ApiError } from '../../src/lib/api';
import { usePaged, offsetPage } from '../../src/lib/usePaged';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { useSession } from '../../src/lib/session';
import { errorText } from '../../src/lib/errors';
import { money, day } from '../../src/lib/format';
import { contactName, type Contact, type Task } from '../../src/lib/crm';
import { ReportsTab, type CrmReports } from '../../src/components/crmreports';
import { DealsTab } from '../../src/components/deals';

type Reports = CrmReports;
const PAGE = 25;
type Segment = { id: string; name: string; contactCount: number; filter: { q?: string; tag?: string; source?: string; ownerUserId?: string } };
const SOURCES = ['manual', 'import', 'referral', 'event', 'directory', 'storefront', 'spotlight', 'social', 'qr', 'matchmaker', 'email_campaign', 'website', 'bring_three', 'bid', 'grant', 'sponsor', 'other'] as const;

import { FormsTab } from '../../src/components/crmforms';
import { SocialTab, MarketingTab } from '../../src/components/crmmarketing';
import { AppointmentsTab } from '../../src/components/appointments';
import { ReferralTab } from '../../src/components/crmreferral';
import { TexasTab } from '../../src/components/crmtexas';
import { TicketsTab } from '../../src/components/tickets';
import { withMember } from '../../src/components/membergate';

// The business's own CRM on the phone: contacts with search, the open task list, adding a contact and the pipeline totals.
const FIRST = ['contacts', 'deals', 'appointments'];

function Crm() {
  const { t, locale } = useI18n();
  const { business } = useSession();
  const biz = business!.id;
  const manager = business!.role === 'owner' || business!.role === 'manager';
  const editor = manager || business!.role === 'sales_rep';
  const tx = t as unknown as Record<string, string>;
  const params = useLocalSearchParams<{ tab?: string; pipelineId?: string; segment?: string; q?: string; type?: string; when?: string; month?: string; view?: string; conversation?: string; inboxContact?: string }>();
  const [tab, setTab] = useState<'contacts' | 'deals' | 'tasks' | 'reports' | 'forms' | 'social' | 'marketing' | 'appointments' | 'referral' | 'texas' | 'tickets' | 'inbox'>(params.tab === 'inbox' || params.tab === 'deals' || params.tab === 'tasks' || params.tab === 'reports' || params.tab === 'forms' || params.tab === 'social' || params.tab === 'marketing' || params.tab === 'appointments' || params.tab === 'referral' || params.tab === 'texas' || params.tab === 'tickets' ? params.tab : 'contacts');
  const [pipelineId, setPipelineId] = useState<string | undefined>(params.pipelineId);
  const [q, setQ] = useState(params.q ?? '');
  const [query, setQuery] = useState(params.q?.trim() ?? '');
  const [tag, setTag] = useState('');
  const [tagQuery, setTagQuery] = useState('');
  const [source, setSource] = useState('');
  const [segment, setSegment] = useState(params.segment ?? '');
  const [more, setMore] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [segName, setSegName] = useState('');
  useEffect(() => { const h = setTimeout(() => setQuery(q.trim()), 350); return () => clearTimeout(h); }, [q]);
  useEffect(() => { const h = setTimeout(() => setTagQuery(tag.trim()), 350); return () => clearTimeout(h); }, [tag]);
  const filterQs = () => {
    const u = new URLSearchParams();
    if (query) u.set('q', query); if (tagQuery) u.set('tag', tagQuery); if (source) u.set('source', source); if (segment) u.set('segmentId', segment);
    return u.toString();
  };
  const list = usePaged<Contact>(c => offsetPage((limit, offset) => api<{ contacts: Contact[] }>(`/v1/crm/${biz}/contacts?limit=${limit}&offset=${offset}${filterQs() ? '&' + filterQs() : ''}`).then(r => r.contacts), c, PAGE), [biz, query, tagQuery, source, segment]);
  const segs = useLoad(() => api<{ segments: Segment[] }>(`/v1/crm/${biz}/segments`).then(r => r.segments).catch(e => { if (e instanceof ApiError && e.status === 403) return [] as Segment[]; throw e; }), [biz]);
  const activeSeg = segs.data?.find(x => x.id === segment);
  const saveSegment = async () => {
    setMsg(null);
    const filter: Record<string, string> = {};
    // The typed words, not the debounced copies, so a quick save keeps every filter the member sees.
    if (q.trim()) filter.q = q.trim(); if (tag.trim()) filter.tag = tag.trim(); if (source) filter.source = source;
    try {
      const r = await api<{ segment: { id: string } }>(`/v1/crm/${biz}/segments`, { body: { name: segName.trim(), filter } });
      setSegName(''); setQ(''); setQuery(''); setTag(''); setTagQuery(''); setSource(''); setSegment(r.segment.id); segs.reload(); setMsg({ tone: 'ok', text: t.sgSaved });
    } catch (e) { setMsg({ tone: 'error', text: e instanceof ApiError && e.code === 'segment_name_taken' ? t.sgTaken : errorText(e, t) }); }
  };
  const deleteSegment = async (id: string) => {
    setMsg(null);
    try { await api(`/v1/crm/${biz}/segments/${id}`, { method: 'DELETE' }); setSegment(''); segs.reload(); setMsg({ tone: 'ok', text: t.sgDeleted }); }
    catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
  };
  const segWords = (f: Segment['filter']) => [f.q && `${t.sgText} "${f.q}"`, f.tag && `${t.sgTag.toLowerCase()} ${f.tag}`, f.source && `${t.sgSource.toLowerCase()} ${tx[`src_${f.source}`] ?? f.source}`].filter(Boolean).join(', ');
  const [taskStatus, setTaskStatus] = useState<'open' | 'done'>('open');
  const tasks = useLoad(() => api<{ tasks: Task[] }>(`/v1/crm/${biz}/tasks?status=${taskStatus}`).then(r => r.tasks), [biz, taskStatus]);
  const reports = useLoad(() => api<Reports>(`/v1/crm/${biz}/reports`).catch(e => { if (e instanceof ApiError && e.status === 403) return null; throw e; }), [biz]);
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState({ firstName: '', lastName: '', email: '', phone: '', title: '' });
  const [busy, setBusy] = useState(false);
  const [dups, setDups] = useState<{ id: string; name: string; email: string | null; phone: string | null }[] | null>(null);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const save = async (allowDuplicate = false) => {
    setBusy(true); setMsg(null);
    const body: Record<string, string | boolean> = { allowDuplicate };
    for (const [k, v] of Object.entries(f)) if (v.trim()) body[k] = v.trim();
    try {
      const r = await api<{ duplicate: boolean; contact?: Contact; matches?: { id: string; name: string; email: string | null; phone: string | null }[] }>(`/v1/crm/${biz}/contacts`, { body });
      if (r.duplicate || !r.contact) { setDups(r.matches ?? []); return; }
      setDups(null); setMsg({ tone: 'ok', text: t.contactSaved }); setF({ firstName: '', lastName: '', email: '', phone: '', title: '' }); setAdding(false); list.reload();
      router.push(`/business/contact/${r.contact.id}`);
    } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); } finally { setBusy(false); }
  };
  const toggle = async (k: Task) => {
    setMsg(null);
    try { await api(`/v1/crm/${biz}/tasks/${k.id}`, { method: 'PATCH', body: { status: k.status === 'open' ? 'done' : 'open' } }); tasks.reload(); }
    catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
  };
  const pipe = reports.data?.forecast?.[0];
  return (
    <Screen testID="crm" refreshing={list.loading} onRefresh={() => { list.reload(); tasks.reload(); reports.reload(); segs.reload(); }} edges={['bottom']}>
      <P muted style={{ fontSize: 13 }} testID="crm-line">{tab === 'referral' ? t.crmReferralLine : `${t.crmLine.replace('{name}', business!.name)} ${tx[`crmSub_${tab}`] ?? ''}`.trim()}</P>
      {reports.data ? <Card testID="crm-pipeline">
        <Eyebrow>{t.pipeline}</Eyebrow>
        <P>{`${pipe?.openDeals ?? 0} ${t.openDeals} · ${money(pipe?.openValueCents ?? 0, locale)} · ${t.weighted} ${money(pipe?.weightedCents ?? 0, locale)}`}</P>
        <P muted>{`${t.wonLost}: ${reports.data.won} / ${reports.data.lost}`}</P>
      </Card> : null}
      {(() => {
        // Website RR-171 (audit N-09): three CRM tabs in view, the rest under More in the website's groups. More is open on a tab inside it.
        const label: Record<string, string> = { contacts: t.crmT_contacts, deals: t.crmT_deals, appointments: t.crmTabAppointments, tickets: t.crmTabTickets, inbox: t.ibTitle, tasks: t.tasks, forms: t.crmTabForms,
          social: t.crmTabSocial, marketing: t.crmTabMarketing, texas: t.crmTabTexas, reports: t.crmTabReports, referral: t.crmT_referral };
        const groups: [string, string[]][] = [['contacts', ['inbox', 'tickets', 'tasks']], ['leads', ['forms', 'social', ...(manager ? ['marketing'] : []), 'texas']], ['reports', [...(reports.data ? ['reports'] : []), 'referral']]];
        const chip = (k: string) => <Chip key={k} testID={`crm-tab-${k}`} label={label[k]} active={tab === k} onPress={() => { setTab(k as typeof tab); if (FIRST.includes(k)) setMore(false); }} />;
        const open = more || !FIRST.includes(tab);
        return <View testID="crm-tabs" style={{ marginBottom: 12 }}>
          <Row>{FIRST.map(chip)}<Chip testID="crm-more-tabs" label={t.crmMore} active={open} onPress={() => setMore(!open)} /></Row>
          {open ? groups.map(([g, ks]) => <View key={g} testID="crm-group" style={{ marginTop: 6 }}>
            <P muted style={{ fontSize: 12 }}>{tx[`crmG_${g}`]}</P>
            <Row>{ks.map(chip)}</Row>
          </View>) : null}
        </View>;
      })()}
      {msg ? <Notice tone={msg.tone} testID="crm-result">{msg.text}</Notice> : null}
      {tab === 'contacts' ? <>
        {adding ? <Card testID="crm-add">
          <H2>{t.addContact}</H2>
          <Field label={t.firstName} value={f.firstName} onChangeText={v => setF({ ...f, firstName: v })} testID="contact-first" />
          <Field label={t.lastName} value={f.lastName} onChangeText={v => setF({ ...f, lastName: v })} testID="contact-last" />
          <Field label={t.email} value={f.email} onChangeText={v => setF({ ...f, email: v })} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} testID="contact-email" />
          <Field label={t.phone} value={f.phone} onChangeText={v => setF({ ...f, phone: v })} keyboardType="phone-pad" testID="contact-phone" />
          <Field label={t.jobTitle} value={f.title} onChangeText={v => setF({ ...f, title: v })} testID="contact-title" />
          {dups ? <>
            <Notice testID="contact-dups">{t.duplicateFound}</Notice>
            {dups.map(d => <ListItem key={d.id} testID="contact-dup" title={d.name || d.email || ''} subtitle={[d.email, d.phone].filter(Boolean).join(' · ')} onPress={() => router.push(`/business/contact/${d.id}`)} />)}
            <Button testID="contact-save-anyway" kind="line" title={t.saveAnyway} busy={busy} onPress={() => save(true)} />
          </> : null}
          <Row>
            <Button testID="contact-save" title={t.save} busy={busy} disabled={!(f.firstName.trim() || f.lastName.trim() || f.email.trim())} onPress={() => save()} />
            <Button kind="line" title={t.cancel} onPress={() => { setAdding(false); setDups(null); }} />
          </Row>
        </Card> : <Button testID="crm-add-open" kind="dark" title={t.addContact} onPress={() => setAdding(true)} />}
        {segs.data?.length ? <>
          <P muted style={{ fontSize: 13 }}>{t.sgTitle}</P>
          <Row style={{ marginBottom: 8 }}>
            {segs.data.map(x => <Chip key={x.id} label={`${x.name} (${x.contactCount})`} active={x.id === segment} onPress={() => setSegment(x.id === segment ? '' : x.id)} testID="segment-chip" />)}
            {segment ? <Chip label={t.sgShowAll} active={false} onPress={() => setSegment('')} testID="segment-all" /> : null}
          </Row>
        </> : null}
        {activeSeg ? <Card testID="segment-active">
          <P style={{ fontSize: 14 }}>{`${t.sgShowing} ${activeSeg.name}: ${segWords(activeSeg.filter)}`}</P>
          <Button small kind="line" title={t.sgDelete} onPress={() => deleteSegment(activeSeg.id)} testID="segment-delete" />
        </Card> : null}
        <Field label={t.searchContacts} value={q} onChangeText={setQ} testID="crm-search" autoCorrect={false} returnKeyType="search" />
        <Row style={{ marginBottom: 8 }}><Chip label={t.sgFilters} active={showFilters || !!tag || !!source} onPress={() => setShowFilters(!showFilters)} testID="crm-filters" /></Row>
        {showFilters ? <>
          <Field label={t.sgTag} value={tag} onChangeText={setTag} maxLength={40} autoCorrect={false} autoCapitalize="none" testID="crm-tag" />
          <P muted style={{ fontSize: 13 }}>{t.sgSource}</P>
          <Row style={{ marginBottom: 8 }}>
            <Chip label={t.sgAny} active={!source} onPress={() => setSource('')} testID="crm-source-any" />
            {SOURCES.map(k => <Chip key={k} label={tx[`src_${k}`]!} active={source === k} onPress={() => setSource(k)} testID={`crm-source-${k}`} />)}
          </Row>
        </> : null}
        {(q.trim() || tag.trim() || source) && !segment ? <Card testID="segment-form">
          <Field label={t.sgName} value={segName} onChangeText={setSegName} maxLength={80} testID="segment-name" />
          <Button small kind="line" title={t.sgSave} disabled={!segName.trim()} onPress={saveSegment} testID="segment-save" />
        </Card> : null}
        <LoadState loading={list.loading} error={list.error} onRetry={list.reload} hasData={!!list.rows} />
        {list.rows && !list.rows.length ? <P muted>{t.noContacts}</P> : null}
        {list.rows?.map(c => <ListItem key={c.id} testID="crm-contact" title={contactName(c)} subtitle={[c.title, c.companyName, c.email, c.phone].filter(Boolean).join(' · ')}
          onPress={() => router.push(`/business/contact/${c.id}`)} right={c.doNotContact ? <P muted>{t.doNotContact}</P> : undefined} />)}
        {list.hasMore ? <Button testID="crm-more" kind="line" title={t.loadMore} busy={list.loadingMore} onPress={list.loadMore} /> : null}
      </> : tab === 'deals' ? <DealsTab biz={biz} pipelineId={pipelineId} onPipeline={setPipelineId} /> : tab === 'appointments' ? <AppointmentsTab biz={biz} when={params.when} canEdit={editor} /> : tab === 'inbox' ? <InboxTab biz={biz} canWrite={editor} conversation={params.conversation} contact={params.inboxContact} /> : tab === 'tickets' ? <TicketsTab biz={biz} view={params.view} canWork={editor} /> : tab === 'texas' ? <TexasTab biz={biz} manager={manager} /> : tab === 'referral' ? <ReferralTab biz={biz} slug={business!.slug ?? null} month={params.month} /> : tab === 'forms' ? <FormsTab biz={biz} manager={manager} /> : tab === 'social' ? <SocialTab biz={biz} manager={manager} type={params.type} /> : tab === 'marketing' ? <MarketingTab biz={biz} /> : tab === 'reports' ? (reports.data ? <ReportsTab d={reports.data} /> : <P muted testID="crm-reports-denied">{t.rpDenied}</P>) : <>
        <Row style={{ marginBottom: 8 }}>
          <Chip testID="tasks-open" label={t.openTasks} active={taskStatus === 'open'} onPress={() => setTaskStatus('open')} />
          <Chip testID="tasks-done" label={t.doneTasks} active={taskStatus === 'done'} onPress={() => setTaskStatus('done')} />
        </Row>
        <LoadState loading={tasks.loading} error={tasks.error} onRetry={tasks.reload} hasData={!!tasks.data} />
        {tasks.data && !tasks.data.length ? <P muted>{t.noTasks}</P> : null}
        {tasks.data?.map(k => <ListItem key={k.id} testID="crm-task" title={k.title} subtitle={k.dueAt ? day(k.dueAt, locale) : null}
          onPress={k.contactId ? () => router.push(`/business/contact/${k.contactId}`) : undefined}
          right={<P testID="task-toggle" onPress={() => toggle(k)}>{k.status === 'open' ? t.markDone : t.reopen}</P>} />)}
      </>}
    </Screen>
  );
}

export default withMember(Crm, true);
