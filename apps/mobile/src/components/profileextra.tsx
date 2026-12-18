import React, { useState } from 'react';
import { P, H2, Chip, Row, Card, Button, Field, Notice, Eyebrow, LoadState } from './ui';
import { api } from '../lib/api';
import { useLoad } from '../lib/useLoad';
import { useI18n } from '../lib/i18n';
import { errorText } from '../lib/errors';
import { todayIso } from '../lib/format';

type Msg = { tone: 'ok' | 'error'; text: string } | null;
type Vis = 'public' | 'members' | 'private';
const VIS: Vis[] = ['public', 'members', 'private'];
const RELS = ['customer', 'client', 'partner', 'member', 'employee', 'other'] as const;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
export type Testimonial = { id: string; giver_name: string; status: string; body: string };

/** Testimonials on My Profile: the list with review status and the add form, the same as the website. */
export function Testimonials({ biz, list, onSaved }: { biz: string; list: Testimonial[]; onSaved: () => void }) {
  const { t } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const blank = { name: '', rel: 'customer' as string, body: '', material: '', date: todayIso(), consent: '' };
  const [f, setF] = useState(blank);
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!DATE.test(f.date)) { setMsg({ tone: 'error', text: t.pfDateFormat }); return; }
    if (['employee', 'partner'].includes(f.rel) && !f.material.trim()) { setMsg({ tone: 'error', text: t.tsMaterialNeeded }); return; }
    setBusy(true); setMsg(null);
    try {
      await api(`/v1/pages/${biz}/testimonials`, { body: { giverName: f.name.trim(), relationship: f.rel, ...(f.material.trim() ? { materialConnection: f.material.trim() } : {}), body: f.body.trim(), consentEvidence: f.consent.trim(), receivedAt: f.date } });
      setF(blank); setMsg({ tone: 'ok', text: t.tsSent }); onSaved();
    } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
    finally { setBusy(false); }
  };
  const ready = f.name.trim() && f.body.trim().length >= 10 && f.consent.trim().length >= 10;
  return (
    <>
      <H2>{t.tsTitle}</H2>
      {list.length ? list.map(x => (
        <Card key={x.id} testID="ts-item">
          <Eyebrow>{tx[`tsStatus_${x.status}`] ?? x.status}</Eyebrow>
          <P style={{ fontWeight: '700' }}>{x.giver_name}</P>
          <P muted style={{ fontSize: 13 }}>{x.body}</P>
        </Card>
      )) : <P muted testID="ts-none">{t.tsNone}</P>}
      <Card testID="ts-form">
        <P style={{ fontWeight: '700' }}>{t.tsAdd}</P>
        <Field label={t.tsName} value={f.name} onChangeText={v => setF({ ...f, name: v })} maxLength={120} testID="ts-name" />
        <P muted style={{ fontSize: 13 }}>{t.tsRel}</P>
        <Row style={{ marginBottom: 8 }}>{RELS.map(r => <Chip key={r} label={tx[`tsRel_${r}`]!} active={f.rel === r} onPress={() => setF({ ...f, rel: r })} testID={`ts-rel-${r}`} />)}</Row>
        <Field label={t.tsBody} value={f.body} onChangeText={v => setF({ ...f, body: v })} multiline maxLength={2000} testID="ts-body" />
        <Field label={t.tsMaterial} value={f.material} onChangeText={v => setF({ ...f, material: v })} maxLength={300} testID="ts-material" />
        <Field label={t.tsDate} value={f.date} onChangeText={v => setF({ ...f, date: v })} maxLength={10} autoCapitalize="none" testID="ts-date" />
        <Field label={t.tsConsent} value={f.consent} onChangeText={v => setF({ ...f, consent: v })} maxLength={1000} testID="ts-consent" />
        <P muted style={{ fontSize: 13 }}>{t.tsNote}</P>
        {msg ? <Notice tone={msg.tone} testID="ts-msg">{msg.text}</Notice> : null}
        <Button kind="line" title={t.tsSubmit} busy={busy} disabled={!ready} onPress={submit} testID="ts-submit" />
      </Card>
    </>
  );
}

type Project = { id: string; title: string; summary: string; completedOn: string | null; city: string | null; clientName: string | null; clientConsent: boolean; link: string | null; visibility: Vis; sort: number };
type PForm = { title: string; summary: string; completedOn: string; city: string; clientName: string; clientConsent: boolean; link: string; visibility: Vis; sort: string };
const toForm = (x?: Project): PForm => ({ title: x?.title ?? '', summary: x?.summary ?? '', completedOn: x?.completedOn ? String(x.completedOn).slice(0, 10) : '', city: x?.city ?? '', clientName: x?.clientName ?? '', clientConsent: !!x?.clientConsent, link: x?.link ?? '', visibility: x?.visibility ?? 'public', sort: String(x?.sort ?? 0) });

function ProjectForm({ biz, p, onDone }: { biz: string; p?: Project; onDone: () => void }) {
  const { t } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const [f, setF] = useState<PForm>(toForm(p));
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const save = async () => {
    if (f.completedOn && !DATE.test(f.completedOn)) { setMsg({ tone: 'error', text: t.pfDateFormat }); return; }
    if (f.link.trim() && !/^https:\/\//.test(f.link.trim())) { setMsg({ tone: 'error', text: t.pfHttps }); return; }
    if (f.clientName.trim() && !f.clientConsent) { setMsg({ tone: 'error', text: t.pjConsentNeeded }); return; }
    const sort = Math.min(999, Math.max(0, parseInt(f.sort, 10) || 0));
    const body = { title: f.title.trim(), summary: f.summary.trim(), ...(f.completedOn ? { completedOn: f.completedOn } : {}), ...(f.city.trim() ? { city: f.city.trim() } : {}),
      ...(f.clientName.trim() ? { clientName: f.clientName.trim() } : {}), clientConsent: f.clientConsent, ...(f.link.trim() ? { link: f.link.trim() } : {}), visibility: f.visibility, sort };
    setBusy('save'); setMsg(null);
    try {
      await api(p ? `/v1/pages/${biz}/projects/${p.id}` : `/v1/pages/${biz}/projects`, { method: p ? 'PUT' : 'POST', body });
      if (!p) setF(toForm());
      setMsg({ tone: 'ok', text: t.pfSaved }); onDone();
    } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
    finally { setBusy(null); }
  };
  const remove = async () => {
    setBusy('remove'); setMsg(null);
    try { await api(`/v1/pages/${biz}/projects/${p!.id}`, { method: 'DELETE' }); onDone(); }
    catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); setBusy(null); }
  };
  const ready = f.title.trim().length >= 2 && f.summary.trim().length >= 10;
  return (
    <>
      <Field label={t.pjName} value={f.title} onChangeText={v => setF({ ...f, title: v })} maxLength={120} testID="pj-title" />
      <Field label={t.pjSummary} value={f.summary} onChangeText={v => setF({ ...f, summary: v })} multiline maxLength={2000} testID="pj-summary" />
      <Field label={t.pjCompleted} value={f.completedOn} onChangeText={v => setF({ ...f, completedOn: v })} maxLength={10} autoCapitalize="none" testID="pj-completed" />
      <Field label={t.pfCity} value={f.city} onChangeText={v => setF({ ...f, city: v })} maxLength={80} testID="pj-city" />
      <Field label={t.pjClient} value={f.clientName} onChangeText={v => setF({ ...f, clientName: v })} maxLength={120} testID="pj-client" />
      <Row style={{ marginBottom: 8 }}><Chip label={t.pjConsent} active={f.clientConsent} onPress={() => setF({ ...f, clientConsent: !f.clientConsent })} testID="pj-consent" /></Row>
      <Field label={t.pjLink} value={f.link} onChangeText={v => setF({ ...f, link: v })} autoCapitalize="none" autoCorrect={false} keyboardType="url" maxLength={500} testID="pj-link" />
      <P muted style={{ fontSize: 13 }}>{t.pjWho}</P>
      <Row style={{ marginBottom: 8 }}>{VIS.map(v => <Chip key={v} label={tx[`pjVis_${v}`]!} active={f.visibility === v} onPress={() => setF({ ...f, visibility: v })} testID={`pj-vis-${v}`} />)}</Row>
      <Field label={t.pjOrder} value={f.sort} onChangeText={v => setF({ ...f, sort: v.replace(/\D/g, '') })} keyboardType="number-pad" maxLength={3} testID="pj-sort" />
      {msg ? <Notice tone={msg.tone} testID="pj-msg">{msg.text}</Notice> : null}
      <Row>
        <Button small kind="line" title={p ? t.pjSave : t.pjAdd} busy={busy === 'save'} disabled={!ready} onPress={save} testID={p ? 'pj-save' : 'pj-add'} />
        {p ? <Button small kind="line" title={t.pjRemove} busy={busy === 'remove'} onPress={remove} testID="pj-remove" /> : null}
      </Row>
    </>
  );
}

/** Portfolio and completed projects on My Profile: list, add, edit and remove, with client consent and who can see each one. */
export function Projects({ biz }: { biz: string }) {
  const { t } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const { data, error, loading, offline, reload } = useLoad(() => api<{ projects: Project[] }>(`/v1/pages/${biz}/projects`), [biz], `projects-${biz}`);
  const [open, setOpen] = useState<string | null>(null);
  return (
    <>
      <H2>{t.pjTitle}</H2>
      <LoadState loading={loading} error={error} offline={offline} onRetry={reload} hasData={!!data} />
      {data ? (data.projects.length ? data.projects.map(x => (
        <Card key={x.id} testID="pj-item">
          <Eyebrow>{tx[`pjVis_${x.visibility}`]}</Eyebrow>
          <P style={{ fontWeight: '700' }}>{x.title}</P>
          {open === x.id ? <ProjectForm biz={biz} p={x} onDone={() => { setOpen(null); reload(); }} /> : <>
            <P muted style={{ fontSize: 13 }}>{x.summary}</P>
            <Button small kind="line" title={t.pjEdit} onPress={() => setOpen(x.id)} testID="pj-edit" />
          </>}
        </Card>
      )) : <P muted testID="pj-none">{t.pjNone}</P>) : null}
      <Card testID="pj-form">
        <P style={{ fontWeight: '700' }}>{t.pjAddH}</P>
        <ProjectForm biz={biz} onDone={reload} />
        <P muted style={{ fontSize: 13, marginTop: 8 }}>{t.pjNote}</P>
      </Card>
    </>
  );
}

type Team = { myRole: string; team: { userId: string; name: string; role: string; me: boolean }[] };
const ROLES = ['owner', 'manager', 'sales_rep', 'assistant', 'finance'] as const;
const ASSIGN = ['manager', 'sales_rep', 'assistant'] as const;

/** The business team and CRM roles, the same as the website's team panel. Only the owner adds, changes or removes people. */
export function TeamPanel({ biz }: { biz: string }) {
  const { t } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const { data, error, loading, offline, reload } = useLoad(() => api<Team>(`/v1/businesses/${biz}/team`), [biz], `team-${biz}`);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<string>('sales_rep');
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const act = async (key: string, f: () => Promise<unknown>, ok: string) => {
    setBusy(key); setMsg(null);
    try { await f(); setMsg({ tone: 'ok', text: ok }); reload(); }
    catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
    finally { setBusy(null); }
  };
  const owner = data?.myRole === 'owner';
  return (
    <>
      <H2>{t.tmTitle}</H2>
      <LoadState loading={loading} error={error} offline={offline} onRetry={reload} hasData={!!data} />
      {data ? <Card testID="team-panel">
        {data.team.map(m => (
          <Row key={m.userId} style={{ justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <P testID="team-member" style={{ flex: 1 }}>{`${m.name}${m.me ? ` (${t.tmYou})` : ''} · ${tx[`tmRole_${m.role}`] ?? m.role}`}</P>
            {owner && !m.me && m.role !== 'owner' ? <Button small kind="line" title={t.tmRemove} busy={busy === m.userId} onPress={() => act(m.userId, () => api(`/v1/businesses/${biz}/team/${m.userId}`, { method: 'DELETE' }), t.tmRemoved)} testID="team-remove" /> : null}
          </Row>
        ))}
        {owner ? <>
          <Field label={t.tmEmail} value={email} onChangeText={setEmail} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" maxLength={200} testID="team-email" />
          <P muted style={{ fontSize: 13 }}>{t.tmRole}</P>
          <Row style={{ marginBottom: 8 }}>{ASSIGN.map(r => <Chip key={r} label={tx[`tmRole_${r}`]!} active={role === r} onPress={() => setRole(r)} testID={`team-role-${r}`} />)}</Row>
          <Button small kind="line" title={t.tmAdd} busy={busy === 'add'} disabled={!/^\S+@\S+\.\S+$/.test(email.trim())} onPress={() => act('add', async () => { await api(`/v1/businesses/${biz}/team`, { body: { email: email.trim().toLowerCase(), role } }); setEmail(''); }, t.pfSaved)} testID="team-add" />
        </> : <P muted style={{ fontSize: 13 }} testID="team-owner-only">{t.tmOwnerOnly}</P>}
        {msg ? <Notice tone={msg.tone} testID="team-msg">{msg.text}</Notice> : null}
        {ROLES.map(r => <P key={r} muted style={{ fontSize: 13 }}>{`${tx[`tmRole_${r}`]}: ${tx[`tmDesc_${r}`]}`}</P>)}
        <P muted style={{ fontSize: 13 }}>{t.tmNeedsAccount}</P>
      </Card> : null}
    </>
  );
}

const SIZE_KEYS = ['solo', '2_10', '11_50', '51_200', '201_plus'] as const;
const AVAIL_KEYS = ['open', 'limited', 'closed'] as const;

/** How other members find me (website RR-87): business size, availability and referrals wanted, which Find me someone like this filters by. */
const SCOPE_KEYS = ['local', 'regional', 'national', 'international'] as const;

export function MatchProfile({ biz, b, onSaved }: { biz: string; b: { businessSize?: string | null; availabilityStatus?: string | null; referralPreferences?: string | null; serviceArea?: string | null; serviceScope?: string | null; qualifications?: string | null }; onSaved: () => void }) {
  const { t } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const [size, setSize] = useState(b.businessSize ?? '');
  const [avail, setAvail] = useState(b.availabilityStatus ?? '');
  const [wants, setWants] = useState(b.referralPreferences ?? '');
  // Website RR-94: service territory, who the business serves and professional qualifications, which matchmaking filters by.
  const [area, setArea] = useState(b.serviceArea ?? '');
  const [scope, setScope] = useState(b.serviceScope ?? 'local');
  const [quals, setQuals] = useState(b.qualifications ?? '');
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true); setMsg(null);
    try {
      await api(`/v1/businesses/${biz}`, { method: 'PATCH', body: { ...(size ? { businessSize: size } : {}), ...(avail ? { availabilityStatus: avail } : {}), referralPreferences: wants.trim().slice(0, 1000), serviceArea: area.trim().slice(0, 300), serviceScope: scope, qualifications: quals.trim().slice(0, 2000) } });
      setMsg({ tone: 'ok', text: t.pfSaved }); onSaved();
    } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
    finally { setBusy(false); }
  };
  return (
    <Card testID="pf-match">
      <H2>{t.mprTitle}</H2>
      <P muted style={{ fontSize: 13 }}>{t.mprNote}</P>
      <P muted style={{ fontSize: 13 }}>{t.mfSize}</P>
      <Row style={{ marginBottom: 8 }}>{SIZE_KEYS.map(k => <Chip key={k} label={tx[`size_${k}`]!} active={size === k} onPress={() => setSize(k)} testID={`mp-size-${k}`} />)}</Row>
      <P muted style={{ fontSize: 13 }}>{t.mfAvail}</P>
      <Row style={{ marginBottom: 8 }}>{AVAIL_KEYS.map(k => <Chip key={k} label={tx[`avail_${k}`]!} active={avail === k} onPress={() => setAvail(k)} testID={`mp-avail-${k}`} />)}</Row>
      <Field label={t.mprWants} value={wants} onChangeText={setWants} multiline maxLength={1000} testID="mp-wants" />
      <Field label={t.mfTerritory} value={area} onChangeText={setArea} maxLength={300} placeholder={t.mfTerritoryHint} testID="mp-area" />
      <P muted style={{ fontSize: 13 }}>{t.mprScope}</P>
      <Row style={{ marginBottom: 8 }}>{SCOPE_KEYS.map(k => <Chip key={k} label={tx[`scope_${k}`]!} active={scope === k} onPress={() => setScope(k)} testID={`mp-scope-${k}`} />)}</Row>
      <Field label={t.mprQuals} value={quals} onChangeText={setQuals} multiline maxLength={2000} testID="mp-quals" />
      {msg ? <Notice tone={msg.tone} testID="mp-msg">{msg.text}</Notice> : null}
      <Button kind="line" title={t.pfSave} busy={busy} onPress={save} testID="mp-save" />
    </Card>
  );
}
