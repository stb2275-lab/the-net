import React, { useEffect, useState } from 'react';
import { View, Image } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { P, H2, Card, Button, Notice, Row, LoadState, ListItem } from './ui';
import { api, authHeaders, url, ApiError } from '../lib/api';
import { errorText } from '../lib/errors';
import { saveBytes } from '../lib/files';
import { useLoad } from '../lib/useLoad';
import { useI18n } from '../lib/i18n';
import { day, monthLabel } from '../lib/format';
import { WEB_URL } from '../lib/config';
import { InviteMessages } from './invitemessages';

// Referral tracking in the CRM, the member side of the website's /portal/crm?tab=referral (website RR-13, /v1/referral-leaders):
// the business's referral link, new members it brought in, the rule for the monthly referral leader and who was recorded.
// Choosing the leader, picking events and revoking credits are membership office work and stay on the website.
type Credit = { id: string; source: string; creditedAt: string; revoked: { at: string; reason: string } | null; newMember: { name: string; slug: string }; referrer: { businessId: string; name: string } };
type Leaders = { month: string; rule: string; canChoose: boolean;
  highlight: { id: string; businessId: string; name: string; newMembers: number; chosenBy: string | null; chosenAt: string; note: string | null; events: { id: string; title: string; startsAt: string }[] } | null };

const shift = (month: string, by: number) => { const [y, m] = month.split('-').map(Number); return new Date(Date.UTC(y!, m! - 1 + by, 1)).toISOString().slice(0, 7); };

export function ReferralTab({ biz, slug, month: initial }: { biz: string; slug: string | null; month?: string }) {
  const { t, locale } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const [month, setMonth] = useState<string | undefined>(initial && /^\d{4}-\d{2}$/.test(initial) ? initial : undefined);
  const [msg, setMsg] = useState<string | null>(null);
  const leaders = useLoad(() => api<Leaders>(`/v1/referral-leaders/leaders${month ? `?month=${month}` : ''}`), [month]);
  const credits = useLoad(() => api<{ credits: Credit[] }>(`/v1/referral-leaders/credits?businessId=${biz}`).then(r => r.credits.filter(c => !c.revoked)), [biz]);
  // Website RR-117: the invitation link and how many applications came in through it, with its QR code as an SVG file.
  const invite = useLoad(() => api<{ url: string; applications: number; approved: number }>(`/v1/onboarding/invite-link?businessId=${biz}`), [biz]);
  const link = invite.data?.url ?? (slug ? `${WEB_URL}/join?ref=${slug}` : null);
  const [err, setErr] = useState<string | null>(null);
  const [headers, setHeaders] = useState<Record<string, string> | null>(null);
  useEffect(() => { authHeaders().then(setHeaders); }, []);
  const saveQr = async () => {
    setErr(null); setMsg(null);
    try {
      const r = await fetch(url(`/v1/onboarding/invite-link.svg?businessId=${biz}`), { headers: await authHeaders() });
      if (!r.ok) throw new ApiError(r.status, 'download_failed', '');
      await saveBytes('invitation-qr.svg', new Uint8Array(await r.arrayBuffer()), 'image/svg+xml');
    } catch (e) { setErr(errorText(e, t)); }
  };
  const d = leaders.data;
  const mine = credits.data ?? [];
  const copy = async () => { if (!link) return; await Clipboard.setStringAsync(link); setMsg(t.rtCopied); };
  return (
    <View testID="crm-referral">
      {link ? <Card testID="rf-link-card">
        <H2>{t.rtLinkTitle}</H2>
        <P muted style={{ fontSize: 13 }}>{t.rtLinkNote}</P>
        {headers && invite.data ? <Image testID="rf-qr-image" accessibilityRole="image" accessibilityLabel={t.rtQrAlt} source={{ uri: url(`/v1/onboarding/invite-link.png?businessId=${biz}`), headers }} style={{ width: 180, height: 180, alignSelf: 'center', marginBottom: 8 }} /> : null}
        <P selectable testID="rf-link">{link}</P>
        {msg ? <Notice tone="ok" testID="rf-msg">{msg}</Notice> : null}
        {invite.data ? <P style={{ fontSize: 13 }} testID="rf-link-counts">{(invite.data.applications === 1 ? t.rtAppsOne : t.rtAppsMany).replace('{n}', String(invite.data.applications)).replace('{a}', String(invite.data.approved))}</P> : null}
        {err ? <Notice tone="error" testID="rf-qr-error">{err}</Notice> : null}
        <Row style={{ gap: 8 }}>
          <Button small kind="line" title={t.rtCopy} onPress={copy} testID="rf-copy" />
          <Button small kind="line" title={t.rtQr} onPress={saveQr} testID="rf-qr" />
        </Row>
      </Card> : null}
      <InviteMessages key={biz} biz={biz} />
      <LoadState loading={leaders.loading || credits.loading} error={leaders.error ?? credits.error} onRetry={() => { leaders.reload(); credits.reload(); }} hasData={!!d && !!credits.data} />
      {d && credits.data ? <>
        <Card>
          <P testID="rf-stat-total">{`${t.rtStatTotal} ${mine.length}`}</P>
          <P testID="rf-stat-month">{`${t.rtStatMonth.replace('{m}', monthLabel(d.month, locale))} ${mine.filter(c => c.creditedAt.slice(0, 7) === d.month).length}`}</P>
          <P testID="rf-stat-leader">{`${t.rtStatLeader.replace('{m}', monthLabel(d.month, locale))} ${d.highlight ? d.highlight.name : t.rtNotChosen}`}</P>
        </Card>
        <Card>
          <H2>{t.rtRuleTitle}</H2>
          <P testID="rf-rule">{d.rule}</P>
        </Card>
        <H2>{t.rtMineTitle}</H2>
        {mine.length ? mine.map(c => <ListItem key={c.id} testID="rf-credit" title={c.newMember.name}
          subtitle={`${tx[`rtSrc_${c.source}`] ?? c.source}, ${t.rtApproved} ${day(c.creditedAt, locale)}`} onPress={() => router.push(`/m/${c.newMember.slug}`)} />)
          : <P muted testID="rf-none">{t.rtNone}</P>}
        <Card testID="rf-month">
          <H2>{monthLabel(d.month, locale)}</H2>
          <Row style={{ gap: 8, marginBottom: 8 }}>
            <Button small kind="line" title={t.rtPrev} onPress={() => setMonth(shift(d.month, -1))} testID="rf-prev" />
            <Button small kind="line" title={t.rtNext} onPress={() => setMonth(shift(d.month, 1))} testID="rf-next" />
          </Row>
          {d.highlight ? <>
            <P testID="rf-leader">{(d.highlight.newMembers === 1 ? t.rtLeaderOne : t.rtLeaderMany).replace('{name}', d.highlight.name).replace('{n}', String(d.highlight.newMembers))}</P>
            <P muted style={{ fontSize: 13 }} testID="rf-recorded">{`${t.rtRecordedBy.replace('{who}', d.highlight.chosenBy ?? t.rtOffice).replace('{date}', day(d.highlight.chosenAt, locale))}${d.highlight.note ? ` ${d.highlight.note}` : ''}`}</P>
            <P style={{ fontWeight: '700', marginTop: 6 }}>{t.rtHighlightedAt}</P>
            {d.highlight.events.length ? d.highlight.events.map(e => <ListItem key={e.id} testID="rf-event" title={e.title} subtitle={day(e.startsAt, locale)} onPress={() => router.push(`/events/${e.id}`)} />)
              : <P muted testID="rf-no-events">{t.rtNoEvents}</P>}
          </> : <P muted testID="rf-office-note">{t.rtOfficeRecords}</P>}
        </Card>
      </> : null}
    </View>
  );
}
