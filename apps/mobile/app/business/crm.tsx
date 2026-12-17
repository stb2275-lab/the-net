import React, { useEffect, useState } from 'react';
import { router } from 'expo-router';
import { Screen, H2, P, Card, Field, Button, ListItem, LoadState, Notice, Chip, Row, Eyebrow } from '../../src/components/ui';
import { api, ApiError } from '../../src/lib/api';
import { usePaged, offsetPage } from '../../src/lib/usePaged';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { useSession } from '../../src/lib/session';
import { errorText } from '../../src/lib/errors';
import { money, day } from '../../src/lib/format';
import { contactName, type Contact, type Task } from '../../src/lib/crm';

type Reports = { forecast: { currency: string; openDeals: number; openValueCents: number; weightedCents: number }[]; won: number; lost: number; winRate: number | null };
const PAGE = 25;

// The business's own CRM on the phone: contacts with search, the open task list, adding a contact and the pipeline totals.
export default function Crm() {
  const { t, locale } = useI18n();
  const { business } = useSession();
  const biz = business!.id;
  const [tab, setTab] = useState<'contacts' | 'tasks'>('contacts');
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  useEffect(() => { const h = setTimeout(() => setQuery(q.trim()), 350); return () => clearTimeout(h); }, [q]);
  const list = usePaged<Contact>(c => offsetPage((limit, offset) => api<{ contacts: Contact[] }>(`/v1/crm/${biz}/contacts?limit=${limit}&offset=${offset}${query ? '&q=' + encodeURIComponent(query) : ''}`).then(r => r.contacts), c, PAGE), [biz, query]);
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
    <Screen testID="crm" refreshing={list.loading} onRefresh={() => { list.reload(); tasks.reload(); reports.reload(); }} edges={['bottom']}>
      {reports.data ? <Card testID="crm-pipeline">
        <Eyebrow>{t.pipeline}</Eyebrow>
        <P>{`${pipe?.openDeals ?? 0} ${t.openDeals} · ${money(pipe?.openValueCents ?? 0, locale)} · ${t.weighted} ${money(pipe?.weightedCents ?? 0, locale)}`}</P>
        <P muted>{`${t.wonLost}: ${reports.data.won} / ${reports.data.lost}`}</P>
      </Card> : null}
      <Row style={{ marginBottom: 12 }}>
        <Chip testID="crm-tab-contacts" label={t.contacts} active={tab === 'contacts'} onPress={() => setTab('contacts')} />
        <Chip testID="crm-tab-tasks" label={t.tasks} active={tab === 'tasks'} onPress={() => setTab('tasks')} />
      </Row>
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
        <Field label={t.searchContacts} value={q} onChangeText={setQ} testID="crm-search" autoCorrect={false} returnKeyType="search" />
        <LoadState loading={list.loading} error={list.error} onRetry={list.reload} hasData={!!list.rows} />
        {list.rows && !list.rows.length ? <P muted>{t.noContacts}</P> : null}
        {list.rows?.map(c => <ListItem key={c.id} testID="crm-contact" title={contactName(c)} subtitle={[c.title, c.companyName, c.email, c.phone].filter(Boolean).join(' · ')}
          onPress={() => router.push(`/business/contact/${c.id}`)} right={c.doNotContact ? <P muted>{t.doNotContact}</P> : undefined} />)}
        {list.hasMore ? <Button testID="crm-more" kind="line" title={t.loadMore} busy={list.loadingMore} onPress={list.loadMore} /> : null}
      </> : <>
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
