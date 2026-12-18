import React from 'react';
import { View, Text, Pressable } from 'react-native';
import { router } from 'expo-router';
import { Card, H2, P, Row, Button, Notice, LoadState } from './ui';
import { api } from '../lib/api';
import { useLoad } from '../lib/useLoad';
import { useI18n } from '../lib/i18n';
import { color } from '../theme';
import { period, onDay, addDays, weekDay, centralDay, type CalView } from '../lib/calendar';
import { kindLabel } from '../lib/events';
import type { EventRow } from '../lib/types';

// Day, week and month views of published events in Central time, the website's portal Events calendar (RR-68) on the phone.
// The list stays the default view; "Only events I signed up for" uses the API's mine filter.
export function EventCalendar({ view, day, mine, onChange }: { view: CalView; day: string; mine: boolean; onChange: (v: { view?: CalView; day?: string; mine?: boolean }) => void }) {
  const { t, locale } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const p = period(view, day);
  const loc = locale === 'es' ? 'es-US' : 'en-US';
  const label = (d: string) => new Intl.DateTimeFormat(loc, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(new Date(d + 'T00:00:00Z'));
  const time = (iso: string) => new Date(iso).toLocaleTimeString(loc, { hour: 'numeric', minute: '2-digit', timeZone: 'America/Chicago' });
  const title = view === 'month' ? new Intl.DateTimeFormat(loc, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(p.start + 'T00:00:00Z'))
    : view === 'day' ? label(p.start) : t.calRange.replace('{a}', label(p.start)).replace('{b}', label(addDays(p.end, -1)));
  const q = `from=${encodeURIComponent(p.from)}&to=${encodeURIComponent(p.to)}&limit=500${mine ? '&mine=true' : ''}`;
  const { data, error, loading, reload } = useLoad(() => api<{ events: EventRow[] }>(`/v1/events?${q}`).then(r => r.events), [q]);
  const days = Array.from({ length: p.days }, (_, i) => addDays(p.start, i));
  const unit = tx[`calUnit_${view}`];
  return <View testID="event-calendar">
    <Row style={{ justifyContent: 'space-between', alignItems: 'center' }}>
      <Button small kind="line" title={t.calPrev.replace('{u}', unit)} onPress={() => onChange({ day: p.prev })} testID="cal-prev" />
      <Button small kind="line" title={t.calNext.replace('{u}', unit)} onPress={() => onChange({ day: p.end })} testID="cal-next" />
    </Row>
    <View testID="calendar-title"><H2>{title}</H2></View>
    <Row>
      <Button small kind="line" title={t.calToday} onPress={() => onChange({ day: centralDay() })} testID="cal-today" />
      <Button small kind="line" title={mine ? t.calShowAll : t.calMine} onPress={() => onChange({ mine: !mine })} testID="cal-mine" />
    </Row>
    <P muted style={{ fontSize: 13 }}>{t.calNote}</P>
    <LoadState loading={loading} error={error} onRetry={reload} hasData={!!data} />
    {data ? view === 'month' ? <MonthGrid days={days} start={p.start} events={data} onDay={d => onChange({ view: 'day', day: d })} label={label} /> : days.map(d => {
      const rows = onDay(data, d);
      return <Card key={d} testID={`cal-day-${d}`}>
        <H2>{label(d)}</H2>
        {rows.length ? rows.map(e => <Pressable key={e.id} accessibilityRole="link" accessibilityLabel={e.title} onPress={() => router.push(`/events/${e.id}`)} testID="cal-event" style={{ paddingVertical: 6 }}>
          <P style={{ fontWeight: '700' }}>{`${e.title} · ${kindLabel(tx, e.kind)}${e.status === 'canceled' ? ` · ${t.canceled}` : ''}`}</P>
          <P muted style={{ fontSize: 13 }} testID="cal-event-meta">{`${time(e.startsAt)} ${t.calTo} ${time(e.endsAt)} · ${e.venueName ?? t.virtual}${e.organizerName ? ` · ${e.organizerName}` : ''}${e.spotsLeft != null ? ` · ${e.spotsLeft} ${t.spotsLeft}` : ''}`}</P>
        </Pressable>) : <P muted testID="cal-none">{t.calNone}</P>}
      </Card>;
    }) : null}
    {data && data.length === 500 ? <Notice testID="cal-capped">{t.calCapped}</Notice> : null}
  </View>;
}

function MonthGrid({ days, start, events, onDay: open, label }: { days: string[]; start: string; events: EventRow[]; onDay: (d: string) => void; label: (d: string) => string }) {
  const { t } = useI18n();
  const heads = t.calWeekdays.split(',');
  const cells: (string | null)[] = [...Array.from({ length: weekDay(start) }, () => null), ...days];
  while (cells.length % 7) cells.push(null);
  const weeks = Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));
  return <Card testID="cal-month">
    <View style={{ flexDirection: 'row' }}>{heads.map(h => <Text key={h} style={{ flex: 1, textAlign: 'center', fontSize: 12, fontWeight: '700', color: color.ink }}>{h}</Text>)}</View>
    {weeks.map((w, i) => <View key={i} style={{ flexDirection: 'row' }}>{w.map((d, j) => {
      if (!d) return <View key={j} style={{ flex: 1, minHeight: 52 }} />;
      const n = onDay(events, d).length;
      return <Pressable key={d} testID={`cal-cell-${d}`} accessibilityRole="button" accessibilityLabel={`${Number(d.slice(8))}, ${label(d)}${n ? `, ${t.calCount.replace('{n}', String(n))}` : ''}`} onPress={() => open(d)}
        style={{ flex: 1, minHeight: 52, alignItems: 'center', paddingTop: 6, borderTopWidth: 1, borderColor: color.line }}>
        <Text style={{ fontSize: 15, color: color.ink }}>{String(Number(d.slice(8)))}</Text>
        {n ? <View testID="cal-cell-count" style={{ flexDirection: 'row', marginTop: 4 }}>{Array.from({ length: Math.min(n, 3) }, (_, k) => <View key={k} style={{ width: 6, height: 6, borderRadius: 3, marginHorizontal: 1, backgroundColor: color.gold700 }} />)}</View> : null}
      </Pressable>;
    })}</View>)}
  </Card>;
}
