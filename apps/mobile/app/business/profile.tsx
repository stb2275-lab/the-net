import React, { useEffect, useState } from 'react';
import { router } from 'expo-router';
import { PageIntro } from '../../src/components/pageintro';
import { Screen, P, H2, Chip, Row, LoadState, Card, Button, Field, Notice, Eyebrow } from '../../src/components/ui';
import { api } from '../../src/lib/api';
import { useLoad } from '../../src/lib/useLoad';
import { useI18n } from '../../src/lib/i18n';
import { useSession } from '../../src/lib/session';
import { errorText } from '../../src/lib/errors';
import type { Business } from '../../src/lib/types';
import { HANDLE_PLATFORMS } from '../../src/lib/handles';
import { Testimonials, Projects, TeamPanel, MatchProfile, type Testimonial } from '../../src/components/profileextra';
import { PageCardsForm } from '../../src/components/pagecards';

type Vis = 'public' | 'members' | 'private';
type Section = { section_key: string; locale: 'en' | 'es'; body: string | null; visibility: Vis };
type Edit = { page: { status: string; tagline: string | null; booking_url: string | null; buttons: string[] | null; default_locale: 'en' | 'es' | null } | null; sections: Section[]; sectionKeys: string[]; testimonials: Testimonial[] };
const BUTTONS = ['contact', 'quote', 'meeting', 'products', 'refer', 'share', 'follow', 'story'] as const;
const VIS: Vis[] = ['public', 'members', 'private'];
const LISTED = ['active', 'past_due', 'grace'];

/** One story section in one language: text and who can read it. */
function SectionEditor({ biz, k, lang, s, other, onSaved }: { biz: string; k: string; lang: 'en' | 'es'; s?: Section; other?: Section; onSaved: () => void }) {
  const { t } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const [body, setBody] = useState(s?.body ?? '');
  const [vis, setVis] = useState<Vis>(s?.visibility ?? 'public');
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setBody(s?.body ?? ''); setVis(s?.visibility ?? 'public'); }, [lang, s?.body, s?.visibility]);
  const save = async () => {
    setBusy(true); setMsg(null);
    try { await api(`/v1/pages/${biz}/sections/${k}`, { method: 'PUT', body: { locale: lang, body, visibility: vis } }); setMsg({ tone: 'ok', text: t.pfSaved }); onSaved(); }
    catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
    finally { setBusy(false); }
  };
  return (
    <Card testID={`pf-section-${k}`}>
      <Eyebrow>{s?.body ? tx[`pfVis_${s.visibility}`] : t.pfEmpty}</Eyebrow>
      <P style={{ fontWeight: '700' }}>{tx[`pfSec_${k}`] ?? k}</P>
      {other?.body ? <P muted style={{ fontSize: 13 }} testID="pf-section-other">{`${lang === 'es' ? t.pfOtherEn : t.pfOtherEs}: ${other.body}`}</P> : null}
      <Field label={lang === 'es' ? t.pfTextEs : t.pfTextEn} value={body} onChangeText={setBody} multiline maxLength={6000} testID="pf-section-body" />
      <P muted style={{ fontSize: 13 }}>{t.pfWho}</P>
      <Row style={{ marginBottom: 8 }}>{VIS.map(v => <Chip key={v} label={tx[`pfVis_${v}`]!} active={vis === v} onPress={() => setVis(v)} testID={`pf-section-vis-${v}`} />)}</Row>
      {msg ? <Notice tone={msg.tone} testID="pf-section-msg">{msg.text}</Notice> : null}
      <Button small kind="line" title={t.pfSaveSection} busy={busy} onPress={save} testID="pf-section-save" />
    </Card>
  );
}

// My Profile, the same as the website's /portal/profile: business basics, story page settings, publishing, the story sections in English and Spanish, testimonials, portfolio projects and the team.
export default function Profile() {
  const { t, locale } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const { me, business, refresh } = useSession();
  const biz = business!.id;
  const listed = LISTED.includes(business?.membershipStatus ?? '');
  const { data, error, loading, offline, reload } = useLoad(async () => {
    const [b, e] = await Promise.all([api<{ business: Business }>(`/v1/businesses/by-slug/${business!.slug}`), api<Edit>(`/v1/pages/${biz}/edit`)]);
    return { business: b.business, edit: e };
  }, [biz], `profile-${biz}`);
  const [basics, setBasics] = useState({ name: '', city: '', summary: '', services: '' });
  const [social, setSocial] = useState('');
  const [handles, setHandles] = useState<Record<string, string>>({});
  const [pageF, setPageF] = useState({ tagline: '', booking: '', buttons: [] as string[], lang: 'en' as 'en' | 'es' });
  const [lang, setLang] = useState<'en' | 'es'>(locale);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    if (!data) return;
    const b = data.business as Business & { city?: string | null };
    setBasics({ name: b.name ?? '', city: b.city ?? '', summary: b.summary ?? '', services: b.services ?? '' });
    setSocial((b.socialLinks ?? []).join(', '));
    setHandles(Object.fromEntries(HANDLE_PLATFORMS.map(([k]) => [k, b.socialHandles?.[k] ?? ''])));
    const p = data.edit.page;
    setPageF({ tagline: p?.tagline ?? '', booking: p?.booking_url ?? '', buttons: p?.buttons ?? [], lang: p?.default_locale ?? 'en' });
  }, [data]);
  const run = async (key: string, f: () => Promise<unknown>) => {
    setBusy(key); setMsg(null);
    try { await f(); setMsg({ tone: 'ok', text: t.pfSaved }); reload(); }
    catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
    finally { setBusy(null); }
  };
  const saveBasics = () => run('basics', async () => {
    await api(`/v1/businesses/${biz}`, { method: 'PATCH', body: { displayName: basics.name.trim().slice(0, 160), city: basics.city.trim().slice(0, 80), summary: basics.summary.slice(0, 2000), servicesText: basics.services.slice(0, 4000) } });
    await refresh();
  });
  // Social links, the same as the website's My Profile (website RR-117): https links separated by commas, up to 8.
  const saveSocial = async () => {
    const links = social.split(',').map(x => x.trim()).filter(Boolean);
    if (links.some(x => !/^https:\/\/\S+$/.test(x) || x.length > 300)) { setMsg({ tone: 'error', text: t.pfSocialHttps }); return; }
    if (links.length > 8) { setMsg({ tone: 'error', text: t.pfSocialMax }); return; }
    await run('social', () => api(`/v1/businesses/${biz}`, { method: 'PATCH', body: { socialLinks: links } }));
  };
  // Social handles, the same as the website's My Profile (website RR-163): one save, a box left empty is cleared.
  const saveHandles = () => run('handles', () => api(`/v1/businesses/${biz}/social-handles`, { method: 'PUT', body: Object.fromEntries(HANDLE_PLATFORMS.map(([k]) => [k, (handles[k] ?? '').trim()]).filter(([, v]) => v)) }));
  const savePage = async () => {
    if (pageF.booking.trim() && !/^https:\/\//.test(pageF.booking.trim())) { setMsg({ tone: 'error', text: t.pfHttps }); return; }
    await run('page', () => api(`/v1/pages/${biz}`, { method: 'PUT', body: { tagline: pageF.tagline.trim() || null, bookingUrl: pageF.booking.trim() || null, buttons: pageF.buttons, defaultLocale: pageF.lang } }));
  };
  const live = data?.edit.page?.status === 'published';
  const publish = () => run('publish', () => api(`/v1/pages/${biz}/publish`, { body: { publish: !live } }));
  const toggleBtn = (b: string) => setPageF(f => ({ ...f, buttons: f.buttons.includes(b) ? f.buttons.filter(x => x !== b) : BUTTONS.filter(x => x === b || f.buttons.includes(x)) }));
  const sec = (k: string, l: 'en' | 'es') => data?.edit.sections.find(x => x.section_key === k && x.locale === l);
  return (
    <Screen testID="profile" refreshing={loading} onRefresh={reload} edges={['bottom']}>
      <P muted style={{ fontSize: 13 }}>{t.pfNote}</P>
      <PageIntro k="profile" />
      {business?.slug ? <Button small kind="line" title={t.pfPreviewTop} onPress={() => router.push(`/m/${business.slug}?preview=1`)} testID="pf-preview-top" /> : null}
      {msg ? <Notice tone={msg.tone} testID="pf-msg">{msg.text}</Notice> : null}
      <LoadState loading={loading} error={error} offline={offline} onRetry={reload} hasData={!!data} />
      {data ? <>
        <Card testID="pf-basics">
          <P muted style={{ fontSize: 13 }}>{`${t.pfYourName}: ${me?.user.displayName ?? ''}`}</P>
          <P muted style={{ fontSize: 13 }}>{`${t.pfEmail}: ${me?.user.email ?? ''}`}</P>
          <Field label={t.pfBusiness} value={basics.name} onChangeText={v => setBasics({ ...basics, name: v })} maxLength={160} testID="pf-name" />
          <Field label={t.pfCity} value={basics.city} onChangeText={v => setBasics({ ...basics, city: v })} maxLength={80} testID="pf-city" />
          <Field label={t.pfStory} value={basics.summary} onChangeText={v => setBasics({ ...basics, summary: v })} multiline maxLength={2000} testID="pf-summary" />
          <Field label={t.pfServices} value={basics.services} onChangeText={v => setBasics({ ...basics, services: v })} multiline maxLength={4000} testID="pf-services" />
          <Row>
            <Button title={t.pfSave} busy={busy === 'basics'} disabled={!basics.name.trim()} onPress={saveBasics} testID="pf-save" />
            {listed ? <Button kind="line" title={t.pfViewPage} onPress={() => router.push(`/m/${business!.slug}`)} testID="pf-view" /> : null}
          </Row>
        </Card>
        <MatchProfile biz={biz} b={data.business as Business & { businessSize?: string | null; availabilityStatus?: string | null; referralPreferences?: string | null; serviceArea?: string | null; serviceScope?: string | null; qualifications?: string | null }} onSaved={reload} />
        <Card testID="pf-social">
          <H2>{t.pfSocialTitle}</H2>
          <P muted style={{ fontSize: 13 }}>{t.pfSocialNote}</P>
          <Field label={t.pfSocialTitle} value={social} onChangeText={setSocial} autoCapitalize="none" autoCorrect={false} keyboardType="url" maxLength={2500} testID="pf-social-links" />
          <Button kind="line" title={t.pfSocialSave} busy={busy === 'social'} onPress={saveSocial} testID="pf-social-save" />
        </Card>
        <Card testID="pf-handles">
          <H2>{t.socHandlesTitle}</H2>
          <P muted style={{ fontSize: 13 }}>{t.socHandlesNote}</P>
          {HANDLE_PLATFORMS.map(([k, label]) => <Field key={k} label={t.socHandle.replace('{p}', label)} value={handles[k] ?? ''} onChangeText={v => setHandles(h => ({ ...h, [k]: v }))} autoCapitalize="none" autoCorrect={false} placeholder={k === 'linkedin' ? 'company/your-business' : 'yourbusiness'} maxLength={100} testID={`pf-handle-${k}`} />)}
          <Button kind="line" title={t.socHandlesSave} busy={busy === 'handles'} onPress={saveHandles} testID="pf-handles-save" />
        </Card>
        <PageCardsForm businessId={biz} />
        <Card testID="pf-page">
          <H2>{t.pfPageSettings}</H2>
          <Field label={t.pfTagline} value={pageF.tagline} onChangeText={v => setPageF({ ...pageF, tagline: v })} maxLength={200} testID="pf-tagline" />
          <Field label={t.pfBooking} value={pageF.booking} onChangeText={v => setPageF({ ...pageF, booking: v })} autoCapitalize="none" autoCorrect={false} keyboardType="url" maxLength={400} testID="pf-booking" />
          <P muted style={{ fontSize: 13 }}>{t.pfButtons}</P>
          <Row style={{ marginBottom: 8 }}>{BUTTONS.map(b => <Chip key={b} label={tx[`pfBtn_${b}`]!} active={pageF.buttons.includes(b)} onPress={() => toggleBtn(b)} testID={`pf-btn-${b}`} />)}</Row>
          <P muted style={{ fontSize: 13 }}>{t.pfDefaultLang}</P>
          <Row style={{ marginBottom: 8 }}>
            <Chip label={t.english} active={pageF.lang === 'en'} onPress={() => setPageF({ ...pageF, lang: 'en' })} testID="pf-lang-en" />
            <Chip label={t.spanish} active={pageF.lang === 'es'} onPress={() => setPageF({ ...pageF, lang: 'es' })} testID="pf-lang-es" />
          </Row>
          <Button kind="line" title={t.pfSavePage} busy={busy === 'page'} onPress={savePage} testID="pf-page-save" />
        </Card>
        <Card testID="pf-preview">
          <H2>{t.pfPreviewTitle}</H2>
          <P muted style={{ fontSize: 13 }}>{t.pfPreviewNote}</P>
          <Row>
            <Button small kind="line" title={t.pfPreviewEn} onPress={() => router.push(`/m/${business!.slug}?preview=1`)} testID="pf-preview-en" />
            <Button small kind="line" title={t.pfPreviewEs} onPress={() => router.push(`/m/${business!.slug}?preview=1&lang=es`)} testID="pf-preview-es" />
          </Row>
        </Card>
        <Card testID="pf-publish">
          <H2>{t.pfPublishH}</H2>
          <P testID="pf-status">{`${t.pfStatus}: ${live ? t.pfPublished : t.pfNotPublished}`}</P>
          <Button title={live ? t.pfUnpublish : t.pfPublish} busy={busy === 'publish'} onPress={publish} testID="pf-publish-toggle" />
          {listed ? null : <P muted style={{ fontSize: 13, marginTop: 8 }} testID="pf-not-listed">{t.pfNotListed}</P>}
        </Card>
        <H2>{t.pfSections}</H2>
        <P muted style={{ fontSize: 13 }}>{t.pfSectionsNote}</P>
        <Row style={{ marginBottom: 8 }}>
          <Chip label={t.english} active={lang === 'en'} onPress={() => setLang('en')} testID="pf-edit-en" />
          <Chip label={t.spanish} active={lang === 'es'} onPress={() => setLang('es')} testID="pf-edit-es" />
        </Row>
        <P style={{ fontWeight: '700' }} testID="pf-editing">{lang === 'es' ? t.pfEditingEs : t.pfEditingEn}</P>
        {data.edit.sectionKeys.map(k => <SectionEditor key={k} biz={biz} k={k} lang={lang} s={sec(k, lang)} other={sec(k, lang === 'es' ? 'en' : 'es')} onSaved={reload} />)}
        <Testimonials biz={biz} list={data.edit.testimonials ?? []} onSaved={reload} />
        <Projects biz={biz} />
        <TeamPanel biz={biz} />
      </> : null}
    </Screen>
  );
}
