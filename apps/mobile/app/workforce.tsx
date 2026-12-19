import React from 'react';
import { View } from 'react-native';
import { Screen, H1, H2, P, Card, Eyebrow, LoadState } from '../src/components/ui';
import { api } from '../src/lib/api';
import { useLoad } from '../src/lib/useLoad';
import { useI18n } from '../src/lib/i18n';
import { day } from '../src/lib/format';
import { ProgramUnderwriter } from '../src/components/underwriting';

// Website RR-189 (Steven, 19 December 2026, 03:13 UTC): the Tax Credit Workforce page, in the website's words (checked by the website thread
// against the IRS, the Texas Workforce Commission, Congress.gov and the Texas statutes on 19 December 2026), and the office's list of
// organizations that place second chance workers (GET /v1/workforce/partners). Websites show as plain text, as on the website.
type Partner = { id: string; name: string; kind: string; area: string | null; what: string; website: string | null; phone: string | null; email: string | null; address: string | null; sourceUrl: string; checkedOn: string };
const host = (u: string) => u.replace(/^https:\/\//, '').replace(/\/$/, '');

export default function Workforce() {
  const { t, locale } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const { data, error, loading, offline, reload } = useLoad(() => api<{ partners: Partner[] }>('/v1/workforce/partners', { auth: false }).then(r => r.partners), [], 'workforce-partners');
  const list = (s: string, id: string) => s.split('\n').map((x, i) => <P key={i} style={{ fontSize: 14 }} testID={id}>{`${i + 1}. ${x}`}</P>);
  const B = ({ l, children }: { l: string; children: string }) => <P style={{ fontSize: 14 }}><P style={{ fontWeight: '700', fontSize: 14 }}>{l}</P>{` ${children}`}</P>;
  return (
    <Screen testID="workforce" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <Eyebrow>{t.wkEyebrow}</Eyebrow>
      <H1>{t.wkTitle}</H1>
      <P muted>{t.wkLede}</P>
      <ProgramUnderwriter program="workforce" />
      <Card testID="wf-wotc">
        <H2>{t.wkWotcH}</H2>
        <B l={t.wkWotcNowL}>{t.wkWotcNow}</B>
        <B l={t.wkWotcHowL}>{t.wkWotcHow}</B>
        <P style={{ fontSize: 14 }} testID="wf-rate">{`• ${t.wkWotc40}`}</P>
        <P style={{ fontSize: 14 }} testID="wf-rate">{`• ${t.wkWotc25}`}</P>
        <P style={{ fontSize: 14, fontWeight: '700' }}>{t.wkPaperL}</P>
        {list(t.wkPaper, 'wf-paper')}
        <P muted style={{ fontSize: 13 }}>{t.wkWotcNote}</P>
      </Card>
      <Card testID="wf-bonding"><H2>{t.wkBondH}</H2><P style={{ fontSize: 14 }}>{t.wkBond1}</P><P style={{ fontSize: 14 }}>{t.wkBond2}</P></Card>
      <Card testID="wf-law"><H2>{t.wkLawH}</H2><P style={{ fontSize: 14 }}>{t.wkLaw}</P><P muted style={{ fontSize: 13 }}>{t.wkLawNote}</P></Card>
      <View testID="wf-partners">
        <H2>{t.wkPartnersH}</H2>
        <P>{t.wkPartnersLede}</P>
        <LoadState loading={loading} error={error} offline={offline} onRetry={reload} hasData={!!data} />
        {data && !data.length ? <P muted>{t.wkNoPartners}</P> : null}
        {data?.map(p => <Card key={p.id} testID="wf-partner">
          <P style={{ fontWeight: '700' }}>{`${p.name} · ${tx[`wkK_${p.kind}`] ?? p.kind}`}</P>
          {p.area ? <P muted style={{ fontSize: 13 }}>{p.area}</P> : null}
          <P style={{ fontSize: 14 }}>{p.what}</P>
          {p.website ? <P style={{ fontSize: 13 }} testID="wf-partner-website">{t.wkWebsite.replace('{v}', host(p.website))}</P> : null}
          {p.phone ? <P style={{ fontSize: 13 }} testID="wf-partner-phone">{t.wkPhone.replace('{v}', p.phone)}</P> : null}
          {p.email ? <P style={{ fontSize: 13 }}>{t.wkEmail.replace('{v}', p.email)}</P> : null}
          {p.address ? <P style={{ fontSize: 13 }}>{p.address}</P> : null}
          <P muted style={{ fontSize: 12 }} testID="wf-partner-checked">{t.wkChecked.replace('{date}', day(p.checkedOn, locale)).replace('{src}', host(p.sourceUrl))}</P>
        </Card>)}
      </View>
      <Card testID="wf-steps"><H2>{t.wkStepsH}</H2>{list(t.wkSteps, 'wf-step')}</Card>
      <P muted style={{ fontSize: 12 }} testID="wf-sources"><P style={{ fontWeight: '700', fontSize: 12 }}>{t.wkSourcesL}</P>{` ${t.wkSources}`}</P>
    </Screen>
  );
}
