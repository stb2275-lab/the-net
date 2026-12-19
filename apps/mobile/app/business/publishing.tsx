import React, { useState } from 'react';
import { router } from 'expo-router';
import { Screen, P, H2, Row, Chip, LoadState, Card, Button, Notice, Eyebrow, Field, ListItem } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { useSession } from '../../src/lib/session';
import { errorText } from '../../src/lib/errors';
import { zonedIso } from '../../src/lib/format';
import { withMember } from '../../src/components/membergate';

// Publishing calendar, the same as the website's /portal/publishing (GET /v1/ecosystem/publishing): what the business is posting and
// hosting in a month, by Central day, plus scheduling a post (POST /v1/social/posts, action schedule) and the member's own drafts.
type Item = { type: 'post' | 'event'; id: string; at: string; status: string; kind: string; title: string; mine: boolean };
type Draft = { id: string; kind: string; body: string; createdAt: string };
const TZ = 'America/Chicago';
const KINDS = ['announcement', 'promotion', 'education', 'success_story', 'opportunity', 'text'] as const;
const dayKey = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
const shift = (month: string, d: number) => { const [y, m] = month.split('-').map(Number) as [number, number]; const x = new Date(Date.UTC(y, m - 1 + d, 1)); return `${x.getUTCFullYear()}-${String(x.getUTCMonth() + 1).padStart(2, '0')}`; };

class LocalProblem extends Error {}

function Publishing() {
  const { t, locale } = useI18n();
  const { business } = useSession();
  const [month, setMonth] = useState(() => dayKey(new Date().toISOString()).slice(0, 7));
  const { data, error, loading, reload } = useLoad(() => business ? api<{ items: Item[]; drafts: Draft[] }>(`/v1/ecosystem/publishing?businessId=${business.id}&month=${month}`) : Promise.resolve(null), [business?.id, month], `publishing-${month}`);
  const [kind, setKind] = useState<string>('announcement'); const [body, setBody] = useState(''); const [d, setD] = useState(''); const [h, setH] = useState('');
  const [vis, setVis] = useState<'members' | 'public'>('members');
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null); const [busy, setBusy] = useState(false);
  const kindLabel: Record<string, string> = { text: t.kindText, announcement: t.kindAnnouncement, opportunity: t.kindOpportunity, success_story: t.kindSuccess, education: t.kindEducation, promotion: t.kindPromotion, photo: t.kindPhoto, video: t.kindVideo, collaboration: t.kindCollaboration, event: t.pcEvent };
  const stLabel: Record<string, string> = { published: t.mpOne_published, scheduled: t.mpOne_scheduled, draft: t.mpOne_draft };
  if (!business) return <Screen testID="publishing" edges={['bottom']}><Notice tone="info">{t.pcNoBiz}</Notice></Screen>;
  const [y, m] = month.split('-').map(Number) as [number, number];
  const label = new Intl.DateTimeFormat(locale === 'es' ? 'es-US' : 'en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, 1)));
  const days = new Map<string, Item[]>();
  for (const i of data?.items ?? []) { const k = dayKey(i.at); days.set(k, [...(days.get(k) ?? []), i]); }
  const dayLabel = (k: string) => new Intl.DateTimeFormat(locale === 'es' ? 'es-US' : 'en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${k}T12:00:00Z`));
  const timeLabel = (iso: string) => new Intl.DateTimeFormat(locale === 'es' ? 'es-US' : 'en-US', { hour: 'numeric', minute: '2-digit', timeZone: TZ }).format(new Date(iso));
  const open = (i: Item) => i.type === 'event' ? router.push(`/events/${i.id}`) : router.push(`/business/my-posts?status=${i.status}`);
  const schedule = async () => {
    setMsg(null); setBusy(true);
    try {
      const at = zonedIso(d.trim(), h.trim());
      if (!at || new Date(at).getTime() <= Date.now()) throw new LocalProblem(t.pcFuture);
      if (!body.trim()) throw new LocalProblem(t.pcBodyNeeded);
      const r = await api<{ status?: string }>('/v1/social/posts', { body: { kind, body: body.trim(), locale, visibility: vis, businessId: business.id, action: 'schedule', scheduledAt: new Date(at).toISOString() } });
      setBody(''); setD(''); setH('');
      setMsg({ tone: 'ok', text: r.status === 'held_for_review' ? t.mpHeldSaved : t.pcScheduled });
      setMonth(dayKey(at).slice(0, 7)); reload();
    } catch (e) { setMsg({ tone: 'error', text: e instanceof LocalProblem ? e.message : errorText(e, t) }); } finally { setBusy(false); }
  };
  return (
    <Screen testID="publishing" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <P muted>{t.pcNote}</P>
      <Row style={{ justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
        <Button small kind="line" title={t.pcPrev} onPress={() => setMonth(shift(month, -1))} testID="pc-prev" />
        <P testID="pc-month" style={{ fontWeight: "700" }}>{label}</P>
        <Button small kind="line" title={t.pcNext} onPress={() => setMonth(shift(month, 1))} testID="pc-next" />
      </Row>
      <LoadState loading={loading} error={error} onRetry={reload} hasData={!!data} />
      {data && !days.size ? <P muted testID="pc-empty">{t.pcEmpty}</P> : null}
      {[...days.entries()].map(([k, list]) => (
        <Card key={k} testID="pc-day">
          <Eyebrow>{dayLabel(k)}</Eyebrow>
          {list.map(i => <ListItem key={i.type + i.id} testID={`pc-item-${i.type}`} title={i.title.slice(0, 80) || kindLabel[i.kind] || i.kind}
            subtitle={`${i.type === 'event' ? t.pcEvent : stLabel[i.status] ?? i.status} · ${timeLabel(i.at)}${i.type === 'post' ? ` · ${kindLabel[i.kind] ?? i.kind}` : ''}`} onPress={() => open(i)} />)}
        </Card>))}
      <Card testID="pc-form">
        <H2>{t.pcSchedule}</H2>
        <Row style={{ marginBottom: 8 }}>{KINDS.map(k => <Chip key={k} label={kindLabel[k]!} active={kind === k} onPress={() => setKind(k)} testID={`pc-kind-${k}`} />)}</Row>
        <Field label={t.mpPost} value={body} onChangeText={setBody} multiline testID="pc-body" />
        <Field label={t.mpSchedDate} value={d} onChangeText={setD} placeholder="2027-01-15" testID="pc-date" />
        <Field label={t.mpSchedTime} value={h} onChangeText={setH} placeholder="09:30" testID="pc-time" />
        <Row style={{ marginBottom: 8 }}>
          <Chip label={t.mpMembers} active={vis === 'members'} onPress={() => setVis('members')} testID="pc-vis-members" />
          <Chip label={t.mpEveryone} active={vis === 'public'} onPress={() => setVis('public')} testID="pc-vis-public" />
        </Row>
        {msg ? <Notice tone={msg.tone} testID="pc-msg">{msg.text}</Notice> : null}
        <Button title={t.pcScheduleBtn} busy={busy} onPress={schedule} testID="pc-submit" />
      </Card>
      <Card testID="pc-drafts">
        <H2>{t.pcDrafts}</H2>
        {data?.drafts.length ? data.drafts.map(x => <ListItem key={x.id} testID="pc-draft" title={x.body.slice(0, 80) || kindLabel[x.kind] || x.kind} subtitle={kindLabel[x.kind] ?? x.kind}
          onPress={() => router.push({ pathname: '/compose', params: { serverId: x.id } })} />) : <P muted testID="pc-no-drafts">{t.noDrafts}</P>}
        <P muted style={{ fontSize: 13 }}>{t.pcEventsNote}</P>
        <Button small kind="line" title={t.hosting} onPress={() => router.push('/business/hosting')} testID="pc-host" />
      </Card>
    </Screen>
  );
}

export default withMember(Publishing, false);
