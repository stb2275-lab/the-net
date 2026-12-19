import React, { useState } from 'react';
import { View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { Card, H2, P, Field, Button, Row, Notice, Eyebrow } from './ui';
import { BizPicker, type Pick } from './bizpicker';
import { api } from '../lib/api';
import { useLoad } from '../lib/useLoad';
import { useI18n } from '../lib/i18n';
import { errorText } from '../lib/errors';
import { dateTime } from '../lib/format';
import { WEB_URL } from '../lib/config';

// Website E-09 Add to My Site (/v1/event-partners) and RR-162: a host invites member businesses to partner on an event (public or members only);
// an approved partner gets an embed, a link card and its own referral links, and every link fills the event's one registration list.
type Link = { id: string; channel: string; token: string; url: string; clicks: number; registrations: number };
export type Partner = { id: string; eventId: string; eventTitle: string; eventStartsAt: string; eventStatus: string; eventVisibility: string; hostName: string; networkEvent?: boolean;
  business: { id: string; name: string; slug: string | null }; status: string; allowedOrigins: string[]; links: Link[]; embedReady: boolean };
const CHANNELS = ['embed', 'link_card', 'website', 'email', 'social', 'print'] as const;
// Website RR-162: partners also work on members-only events, by email, social and other links only (no website placement).
const MEMBER_CHANNELS = ['email', 'social', 'other'] as const;
type Msg = { tone: 'ok' | 'error'; text: string } | null;

function useWords() {
  const { t } = useI18n();
  const tx = t as unknown as Record<string, string>;
  return { ch: (c: string) => tx[`epCh_${c}`] ?? c, st: (s: string) => tx[`epSt_${s}`] ?? s };
}

/** Host side, on the event's manage screen: partners with their link results, remove, and invite another member business. */
export function WebsitePartners({ eventId, visibility, status, hostBiz, member }: { eventId: string; visibility: string; status: string; hostBiz: string | undefined; member?: boolean }) {
  const { t } = useI18n();
  const w = useWords();
  const [msg, setMsg] = useState<Msg>(null);
  const [pick, setPick] = useState<Pick>(null);
  const { data, error, reload } = useLoad(() => api<{ partners: Partner[]; directRegistrations: number }>(`/v1/event-partners/events/${eventId}`), [eventId]);
  const run = async (f: () => Promise<unknown>, ok: string) => { setMsg(null); try { await f(); setMsg({ tone: 'ok', text: ok }); reload(); } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); } };
  if (error) return <Notice tone="error">{errorText(error, t)}</Notice>;
  if (!data) return null;
  const taken = data.partners.filter(p => p.status === 'invited' || p.status === 'approved').map(p => p.business.id);
  return <Card testID="website-partners">
    <H2>{member ? t.cohTitle : t.epTitle}</H2>
    {member ? <P muted style={{ fontSize: 13 }} testID="cohost-explain">{t.cohExplain}</P>
      : <P muted style={{ fontSize: 13 }} testID="ep-direct">{(visibility === 'public' ? t.epHostNote : t.epHostNoteMembers).replace('{n}', String(data.directRegistrations))}</P>}
    {msg ? <Notice tone={msg.tone} testID="ep-msg">{msg.text}</Notice> : null}
    {data.partners.length ? data.partners.map(p => <View key={p.id} testID="ep-partner" style={{ marginBottom: 10 }}>
      <P style={{ fontWeight: '700' }}>{`${p.business.name} · ${w.st(p.status)}`}</P>
      <P muted style={{ fontSize: 13 }} testID="ep-partner-links">{p.links.length ? p.links.map(l => (member ? t.cohLinkStats : t.epLinkStats).replace('{ch}', w.ch(l.channel)).replace('{c}', String(l.clicks)).replace('{r}', String(l.registrations))).join(' · ') : t.epNoLinks}</P>
      {p.status === 'invited' || p.status === 'approved' ? <Button small kind="line" title={t.epRemove} onPress={() => run(() => api(`/v1/event-partners/${p.id}`, { body: { action: 'remove' } }), t.epRemoved)} testID="ep-remove" /> : null}
    </View>) : <P muted testID="ep-none">{member ? t.cohNone : t.epNone}</P>}
    {status !== 'canceled' && status !== 'completed' ? <>
      <BizPicker label={t.epInvite} value={pick} onChange={setPick} exclude={[hostBiz, ...taken]} testID="ep-biz" />
      <Button title={member ? t.cohInviteBtn : t.epInviteBtn} disabled={!pick} onPress={() => run(async () => { await api(`/v1/event-partners/events/${eventId}`, { body: { businessId: pick!.id } }); setPick(null); }, t.epInvited)} testID="ep-invite" />
    </> : null}
  </Card>;
}

/** Partner side: events this business was invited to place on its website. */
export function OnMySite({ biz }: { biz: string }) {
  const { t, locale } = useI18n();
  const w = useWords();
  const [msg, setMsg] = useState<Msg>(null);
  const [origins, setOrigins] = useState<Record<string, string>>({});
  const { data, error, reload } = useLoad(() => api<{ partners: Partner[] }>(`/v1/event-partners/mine?businessId=${biz}`).then(r => r.partners), [biz]);
  const run = async (f: () => Promise<unknown>, ok: string) => { setMsg(null); try { await f(); setMsg({ tone: 'ok', text: ok }); reload(); } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); } };
  const copy = async (text: string) => { setMsg(null); try { await Clipboard.setStringAsync(text); setMsg({ tone: 'ok', text: t.epCopied }); } catch { setMsg({ tone: 'error', text: t.skCopyBlocked }); } };
  if (error) return <Notice tone="error">{errorText(error, t)}</Notice>;
  if (!data) return null;
  return <>
    {msg ? <Notice tone={msg.tone} testID="ep-msg">{msg.text}</Notice> : null}
    {!data.length ? <Card testID="ep-mine-none"><H2>{t.epMineEmptyTitle}</H2><P muted>{t.epMineEmpty}</P></Card> : data.map(p => {
      const embed = p.links.find(l => l.channel === 'embed'); const card = p.links.find(l => l.channel === 'link_card');
      const when = dateTime(p.eventStartsAt, locale);
      const title = p.eventTitle.replace(/[<>"]/g, '');
      const embedCode = embed ? `<iframe src="${WEB_URL}/embed/${embed.token}" title="${title}" style="width:100%;min-height:360px;border:0" loading="lazy"></iframe>` : '';
      const cardCode = card ? `<a href="${card.url}" style="display:block;padding:16px;border:1px solid #c9a96e;border-radius:8px;text-decoration:none;color:#04140f"><b>${title}</b><br>${when}<br>Register on THE NET</a>` : '';
      return <Card key={p.id} testID="ep-mine">
        <Eyebrow>{w.st(p.status)}</Eyebrow>
        <H2>{p.eventTitle}</H2>
        <P muted style={{ fontSize: 13 }} testID="ep-mine-meta">{`${when} · ${t.epHostedBy.replace('{name}', p.hostName)}${p.eventStatus === 'canceled' ? ` · ${t.canceled}` : p.status === 'approved' && !p.embedReady ? ` · ${t.epWaitingApproval}` : ''}`}</P>
        {p.status === 'invited' ? <P style={{ fontSize: 13 }} testID="partner-explain">{p.networkEvent === false ? t.cohPartnerExplain.replace('{host}', p.hostName) : p.eventVisibility === 'public' ? t.epExplain : t.epExplainMembers}</P> : null}
        {p.status === 'invited' ? <Row>
          <Button small kind="gold" title={p.networkEvent === false ? t.cohApprove : t.epApprove} onPress={() => run(() => api(`/v1/event-partners/${p.id}`, { body: { action: 'approve' } }), t.epApproved)} testID="ep-approve" />
          <Button small kind="line" title={t.epDecline} onPress={() => run(() => api(`/v1/event-partners/${p.id}`, { body: { action: 'decline' } }), t.epDeclined)} testID="ep-decline" />
        </Row> : null}
        {p.status === 'approved' ? <>
          {p.eventVisibility === 'public' ? <>
            <P muted style={{ fontSize: 13 }} testID="embed-explain">{t.epEmbedExplain}</P>
            <Field label={t.epOrigins} value={origins[p.id] ?? p.allowedOrigins.join(', ')} onChangeText={v => setOrigins({ ...origins, [p.id]: v })} autoCapitalize="none" multiline testID="ep-origins" />
            <Button small kind="line" title={t.epSaveOrigins} onPress={() => run(() => api(`/v1/event-partners/${p.id}/origins`, { method: 'PUT', body: { origins: (origins[p.id] ?? p.allowedOrigins.join(', ')).split(',').map(x => x.trim()).filter(Boolean) } }), t.epOriginsSaved)} testID="ep-origins-save" />
          </> : null}
          <Row>{(p.eventVisibility === 'public' ? CHANNELS : MEMBER_CHANNELS).filter(c => !p.links.some(l => l.channel === c)).map(c => <Button key={c} small kind="line" title={t.epGetLink.replace('{ch}', w.ch(c))} onPress={() => run(() => api(`/v1/event-partners/${p.id}/links`, { body: { channel: c } }), t.epLinkMade)} testID={`ep-get-${c}`} />)}</Row>
          {p.links.map(l => <View key={l.id} testID="ep-link" style={{ marginTop: 6 }}>
            <P style={{ fontSize: 13 }} selectable>{`${w.ch(l.channel)}: ${l.url}`}</P>
            <P muted style={{ fontSize: 12 }}>{(p.networkEvent === false ? t.cohLinkStats : t.epLinkStats).replace('{ch}', w.ch(l.channel)).replace('{c}', String(l.clicks)).replace('{r}', String(l.registrations))}</P>
            <Button small kind="line" title={t.epCopyLink} onPress={() => copy(l.url)} testID={`ep-copy-${l.channel}`} />
          </View>)}
          {embed ? <Button small kind="line" title={t.epCopyEmbed} onPress={() => copy(embedCode)} testID="ep-copy-embed-code" /> : null}
          {card ? <Button small kind="line" title={t.epCopyCard} onPress={() => copy(cardCode)} testID="ep-copy-card-code" /> : null}
        </> : null}
      </Card>;
    })}
  </>;
}
