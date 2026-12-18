import React, { useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { Screen, P, LoadState, Chip, Row, Card, Button, Notice, Eyebrow } from '../../src/components/ui';
import { EventCard } from '../../src/components/blocks';
import { api } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { useSession } from '../../src/lib/session';
import { errorText } from '../../src/lib/errors';
import { dateTime } from '../../src/lib/format';
import type { EventRow } from '../../src/lib/types';
import { SponsoredSlot } from '../../src/components/sponsored';
import { EventCalendar } from '../../src/components/eventcalendar';
import { validDay, centralDay, type CalView } from '../../src/lib/calendar';

type Invite = { id: string; response: 'going' | 'maybe' | 'declined' | null; eventId: string; title: string; startsAt: string; timeZone: string; venueName: string | null; status: string; organizer: string; invitedBy: string | null };

export default function Events() {
  const { t, locale } = useI18n();
  const { me } = useSession();
  const params = useLocalSearchParams<{ tab?: string; view?: string; date?: string; mine?: string }>();
  const [tab, setTab] = useState<'all' | 'invites'>(params.tab === 'invites' ? 'invites' : 'all');
  const [view, setView] = useState<'list' | CalView>(params.view === 'day' || params.view === 'week' || params.view === 'month' ? params.view : 'list');
  const [calDay, setCalDay] = useState(validDay(params.date) ? params.date : centralDay());
  const [mine, setMine] = useState(params.mine === 'yes');
  const VIEWS = [['list', t.calList], ['day', t.calDay], ['week', t.calWeek], ['month', t.calMonth]] as const;
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const { data, error, loading, offline, reload } = useLoad(() => api<{ events: EventRow[] }>('/v1/events?limit=60').then(r => r.events), [], 'events');
  const inv = useLoad(() => me ? api<{ invites: Invite[] }>('/v1/events/invites/mine').then(r => r.invites) : Promise.resolve([] as Invite[]), [me?.user.id, tab], `invites-${me?.user.id}`);
  const answer = (i: Invite, response: 'going' | 'declined') => async () => {
    setMsg(null);
    try { await api(`/v1/events/invites/${i.id}/respond`, { body: { response } }); setMsg({ tone: 'ok', text: t.answerSaved }); inv.reload(); }
    catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
  };
  const label = (r: Invite['response']) => r === 'going' ? t.going : r === 'maybe' ? t.maybe : r === 'declined' ? t.cantMakeIt : t.waitingAnswer;
  return (
    <Screen testID="events" refreshing={tab === 'all' ? loading : inv.loading} onRefresh={tab === 'all' ? reload : inv.reload} edges={['bottom']}>
      {me ? <Row style={{ marginBottom: 12 }}>
        <Chip label={t.events} active={tab === 'all'} onPress={() => setTab('all')} testID="events-tab-all" />
        <Chip label={`${t.myInvites}${inv.data?.length ? ' ' + inv.data.filter(i => !i.response).length : ''}`} active={tab === 'invites'} onPress={() => setTab('invites')} testID="events-tab-invites" />
      </Row> : null}
      {tab === 'all' ? <>
        <Row style={{ marginBottom: 8 }}>{VIEWS.map(([v, l]) => <Chip key={v} label={l} active={view === v} onPress={() => setView(v)} testID={`cal-view-${v}`} />)}</Row>
        {view === 'list' ? <>
          <LoadState loading={loading} error={error} offline={offline} onRetry={reload} hasData={!!data} />
          {data && !data.length ? <P muted>{t.noEvents}</P> : null}
          {data?.map(e => <EventCard key={e.id} e={e} />)}
        </> : <EventCalendar view={view} day={calDay} mine={mine} onChange={c => { if (c.view) setView(c.view); if (c.day) setCalDay(c.day); if (c.mine != null) setMine(c.mine); }} />}
      </> : <>
        {msg ? <Notice tone={msg.tone} testID="invite-msg">{msg.text}</Notice> : null}
        <LoadState loading={inv.loading} error={inv.error} offline={inv.offline} onRetry={inv.reload} hasData={!!inv.data} />
        {inv.data && !inv.data.length ? <P muted testID="invites-empty">{t.noInvites}</P> : null}
        {inv.data?.map(i => <Card key={i.id} testID="invite-row" onPress={() => router.push(`/events/${i.eventId}`)} label={i.title}>
          <Eyebrow>{dateTime(i.startsAt, locale, i.timeZone)}</Eyebrow>
          <P style={{ fontWeight: '700' }}>{i.title}</P>
          <P muted style={{ fontSize: 13 }}>{`${i.venueName ?? t.virtual} · ${t.inviteFrom} ${i.invitedBy ?? i.organizer}`}</P>
          {i.status === 'canceled' ? <P muted testID="invite-canceled">{t.canceled}</P> : <>
            <P muted testID="invite-answer" style={{ fontSize: 13 }}>{label(i.response)}</P>
            <Row>
              <Button small title={t.imIn} disabled={i.response === 'going'} onPress={answer(i, 'going')} testID="invite-going" />
              <Button small kind="line" title={t.cantMakeIt} disabled={i.response === 'declined'} onPress={answer(i, 'declined')} testID="invite-decline" />
            </Row>
          </>}
        </Card>)}
      </>}
    <SponsoredSlot slot="events" />
      </Screen>
  );
}
