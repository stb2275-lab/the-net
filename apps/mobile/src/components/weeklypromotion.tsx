import React, { useState } from 'react';
import { router } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { Card, H2, P, Row, Button, Notice } from './ui';
import { api } from '../lib/api';
import { useLoad } from '../lib/useLoad';
import { useI18n } from '../lib/i18n';
import { day } from '../lib/format';
import type { Locale } from '../lib/format';

type Week = { id: string; weekStart: string; weekEnd: string; theme: string; note: string | null; businesses: { businessId: string; name: string; slug: string; post: string }[] };
export const weekLabel = (start: string, end: string, locale: Locale, to: string) => `${day(start, locale)} ${to} ${day(end, locale)}`;

// Website RR-138 (C21-0163): the published promotion week running today, the same as the website's Home. Each featured business has its
// page and a ready post to copy. Nothing is posted for the member.
export function WeeklyPromotion() {
  const { t, locale } = useI18n();
  const { data } = useLoad(() => api<{ week: Week | null }>('/v1/promotions/current').then(r => r.week).catch(() => null), []);
  const [copied, setCopied] = useState<string | null>(null);
  if (!data || !data.businesses.length) return null;
  const copy = async (b: Week['businesses'][number]) => { await Clipboard.setStringAsync(b.post); setCopied(b.businessId); };
  return (
    <Card testID="weekly-promotion">
      <H2>{t.wpThisWeek}</H2>
      <P style={{ fontWeight: '700', marginBottom: 0 }} testID="weekly-promotion-theme">{data.theme}</P>
      <P muted style={{ fontSize: 13 }}>{weekLabel(data.weekStart, data.weekEnd, locale, t.wpTo)}</P>
      {data.note ? <P style={{ fontSize: 14 }}>{data.note}</P> : null}
      {data.businesses.map(b => <Card key={b.businessId} testID="promoted-business" label={b.name}>
        <P style={{ fontWeight: '700' }}>{b.name}</P>
        <Row>
          <Button small kind="line" title={t.wpView} onPress={() => router.push(`/m/${b.slug}`)} testID="promoted-view" />
          <Button small kind="line" title={t.wpCopy} onPress={() => copy(b)} testID="promoted-copy" />
        </Row>
        {copied === b.businessId ? <Notice tone="ok" testID="promoted-copied">{t.wpCopied}</Notice> : null}
      </Card>)}
      <P muted style={{ fontSize: 13 }}>{t.wpShareNote}</P>
    </Card>
  );
}
