import React, { useEffect, useState } from 'react';
import { P, H2, Chip, Row, Card, Button, Field, Notice, Eyebrow, LoadState } from './ui';
import { api } from '../lib/api';
import { useLoad } from '../lib/useLoad';
import { useI18n } from '../lib/i18n';
import { errorText } from '../lib/errors';
import { ACADEMY_CATS, catLabel } from '../lib/academy';

// Website RR-179 "Teach in the Academy" (/portal/classroom?tab=teach): a member applies once to teach, as themselves or for a member business
// they own or manage, with categories, experience, a disclosure and up to three credentials (GET /v1/classroom/instructor/me,
// POST /v1/classroom/instructor/apply). The education office reviews applications on the website; the phone shows the result and the office note.
type Cred = { id?: string; label: string; issuer: string | null; number: string | null; documentUrl: string | null; status?: 'listed' | 'checked' | 'not_confirmed' };
export type InstructorProfile = { id: string; teachingAs: 'self' | 'business'; businessId: string | null; displayName: string; bio: string; experience: string; website: string | null;
  categories: string[]; approvedCategories: string[]; disclosure: string | null; status: 'submitted' | 'approved' | 'returned' | 'suspended'; officeNote: string | null; credentials: Cred[] };
export type InstructorMe = { profile: InstructorProfile | null; businesses: { id: string; name: string }[]; courses: { id: string; title: string; category: string; status: string }[] };

const blankCred = { label: '', issuer: '', number: '', documentUrl: '' };
const https = (s: string) => !s.trim() || /^https:\/\/\S+$/.test(s.trim());

export function TeachTab({ onCreate }: { onCreate: () => void }) {
  const { t } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const { data, error, loading, offline, reload } = useLoad(() => api<InstructorMe>('/v1/classroom/instructor/me'), [], 'instructor-me');
  const [f, setF] = useState({ teachingAs: 'self' as 'self' | 'business', businessId: '', displayName: '', bio: '', experience: '', website: '', categories: [] as string[], disclosure: '' });
  const [creds, setCreds] = useState([blankCred, blankCred, blankCred]);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const p = data?.profile ?? null;
  useEffect(() => {
    if (!data) return;
    const q = data.profile;
    setF({ teachingAs: q?.teachingAs ?? 'self', businessId: q?.businessId ?? data.businesses[0]?.id ?? '', displayName: q?.displayName ?? '', bio: q?.bio ?? '', experience: q?.experience ?? '',
      website: q?.website ?? '', categories: q?.categories ?? [], disclosure: q?.disclosure ?? '' });
    setCreds([0, 1, 2].map(i => { const c = q?.credentials[i]; return c ? { label: c.label, issuer: c.issuer ?? '', number: c.number ?? '', documentUrl: c.documentUrl ?? '' } : blankCred; }));
  }, [data]);
  const cats = (ks: string[]) => ks.map(k => catLabel(t, k)).join(', ');
  const toggle = (k: string) => setF({ ...f, categories: f.categories.includes(k) ? f.categories.filter(x => x !== k) : [...f.categories, k] });
  const filled = creds.filter(c => c.label.trim() || c.issuer.trim() || c.number.trim() || c.documentUrl.trim());
  const ready = f.displayName.trim().length >= 2 && f.bio.trim().length >= 20 && f.experience.trim().length >= 20 && f.categories.length > 0 && https(f.website)
    && (f.teachingAs === 'self' || !!f.businessId) && filled.every(c => c.label.trim().length >= 3 && https(c.documentUrl));
  const send = async () => {
    setMsg(null);
    try {
      await api('/v1/classroom/instructor/apply', { body: {
        teachingAs: f.teachingAs, ...(f.teachingAs === 'business' ? { businessId: f.businessId } : {}), displayName: f.displayName.trim(), bio: f.bio.trim(), experience: f.experience.trim(),
        ...(f.website.trim() ? { website: f.website.trim() } : {}), categories: f.categories, ...(f.disclosure.trim() ? { disclosure: f.disclosure.trim() } : {}),
        credentials: filled.map(c => ({ label: c.label.trim(), ...(c.issuer.trim() ? { issuer: c.issuer.trim() } : {}), ...(c.number.trim() ? { number: c.number.trim() } : {}),
          ...(c.documentUrl.trim() ? { documentUrl: c.documentUrl.trim() } : {}) })) } });
      setMsg({ tone: 'ok', text: t.tchSent });
      reload();
    } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
  };
  return (
    <>
      <Card testID="teach-how">
        <H2>{t.tchHowTitle}</H2>
        {[t.tchStep1, t.tchStep2, t.tchStep3, t.tchStep4].map((s, i) => <P key={i} style={{ fontSize: 14 }} testID="teach-step">{s}</P>)}
        <P muted style={{ fontSize: 13 }}>{`${t.crEduOnly} ${t.tchDiscl}`}</P>
      </Card>
      {msg ? <Notice tone={msg.tone} testID="teach-msg">{msg.text}</Notice> : null}
      <LoadState loading={loading} error={error} offline={offline} onRetry={reload} hasData={!!data} />
      {p ? <Card testID="teach-status">
        <Eyebrow>{tx[`tchSt_${p.status}`] ?? p.status}</Eyebrow>
        <H2>{t.tchProfile}</H2>
        {p.officeNote ? <Notice tone="error" testID="teach-office-note">{`${t.crOfficeNote} ${p.officeNote}`}</Notice> : null}
        <P style={{ fontSize: 14 }} testID="teach-approved">{t.tchApprovedFor.replace('{x}', p.approvedCategories.length ? cats(p.approvedCategories) : t.tchNoneYet)}</P>
        {p.credentials.map(c => <P key={c.id ?? c.label} style={{ fontSize: 13 }} testID="teach-cred">{`${c.label} · ${tx[`tchCred_${c.status ?? 'listed'}`]}`}</P>)}
        {data!.courses.length ? <P style={{ fontSize: 13 }} testID="teach-courses">{t.tchYourCourses.replace('{x}', data!.courses.map(c => `${c.title} (${tx[`crSt_${c.status}`] ?? c.status})`).join(', '))}</P> : null}
        {p.status === 'approved' ? <Button small kind="line" title={t.tchCreate} onPress={onCreate} testID="teach-create" /> : null}
      </Card> : null}
      {data && p?.status === 'suspended' ? <Card testID="teach-suspended"><P>{t.tchSuspended}</P></Card> : null}
      {data && p?.status !== 'suspended' ? <Card testID="teach-apply">
        <H2>{p ? t.tchUpdate : t.tchApply}</H2>
        <P muted style={{ fontSize: 13 }}>{t.tchAs}</P>
        <Row style={{ marginBottom: 8 }}>
          <Chip label={t.tchAs_self} active={f.teachingAs === 'self'} onPress={() => setF({ ...f, teachingAs: 'self' })} testID="teach-as-self" />
          {data.businesses.length ? <Chip label={t.tchAs_business} active={f.teachingAs === 'business'} onPress={() => setF({ ...f, teachingAs: 'business' })} testID="teach-as-business" /> : null}
        </Row>
        {f.teachingAs === 'business' ? <>
          <P muted style={{ fontSize: 13 }}>{t.tchBusiness}</P>
          <Row style={{ marginBottom: 8 }}>{data.businesses.map(b => <Chip key={b.id} label={b.name} active={f.businessId === b.id} onPress={() => setF({ ...f, businessId: b.id })} testID="teach-business" />)}</Row>
        </> : null}
        <Field label={t.tchName} value={f.displayName} onChangeText={v => setF({ ...f, displayName: v })} maxLength={120} testID="teach-name" />
        <Field label={t.tchBio} value={f.bio} onChangeText={v => setF({ ...f, bio: v })} multiline maxLength={1500} testID="teach-bio" />
        <Field label={t.tchExp} value={f.experience} onChangeText={v => setF({ ...f, experience: v })} multiline maxLength={2000} testID="teach-exp" />
        <Field label={t.tchWebsite} value={f.website} onChangeText={v => setF({ ...f, website: v })} autoCapitalize="none" keyboardType="url" maxLength={500} testID="teach-website" />
        <P muted style={{ fontSize: 13 }}>{t.tchCats}</P>
        <Row style={{ marginBottom: 8 }}>{ACADEMY_CATS.map(k => <Chip key={k} label={catLabel(t, k)} active={f.categories.includes(k)} onPress={() => toggle(k)} testID={`teach-cat-${k}`} />)}</Row>
        <Field label={t.tchDisclosure} value={f.disclosure} onChangeText={v => setF({ ...f, disclosure: v })} multiline maxLength={500} testID="teach-disclosure" />
        <H2>{t.tchCreds}</H2>
        <P muted style={{ fontSize: 13 }}>{t.tchCredsNote}</P>
        {creds.map((c, i) => <Card key={i} testID="teach-cred-row">
          <Field label={t.tchCred.replace('{n}', String(i + 1))} value={c.label} onChangeText={v => setCreds(creds.map((x, j) => j === i ? { ...x, label: v } : x))} maxLength={160} testID="teach-cred-label" />
          <Field label={t.tchIssuer} value={c.issuer} onChangeText={v => setCreds(creds.map((x, j) => j === i ? { ...x, issuer: v } : x))} maxLength={160} testID="teach-cred-issuer" />
          <Field label={t.tchNumber} value={c.number} onChangeText={v => setCreds(creds.map((x, j) => j === i ? { ...x, number: v } : x))} maxLength={80} testID="teach-cred-number" />
          <Field label={t.tchDoc} value={c.documentUrl} onChangeText={v => setCreds(creds.map((x, j) => j === i ? { ...x, documentUrl: v } : x))} autoCapitalize="none" keyboardType="url" maxLength={500} testID="teach-cred-doc" />
        </Card>)}
        <Button title={p ? t.tchSendChanges : t.tchSend} disabled={!ready} onPress={send} testID="teach-send" />
      </Card> : null}
    </>
  );
}

/** Shown on Courses I teach when the member is not an approved instructor yet. */
export function TeachFirst({ onApply }: { onApply: () => void }) {
  const { t } = useI18n();
  return <Card testID="teach-first"><H2>{t.crTabTeach}</H2><P>{t.tchFirst}</P><Button small kind="line" title={t.tchApply} onPress={onApply} testID="teach-first-apply" /></Card>;
}
