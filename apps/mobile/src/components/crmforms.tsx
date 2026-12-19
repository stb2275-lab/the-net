import React, { useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { P, H2, Card, Field, Button, Notice, Chip, Row, LoadState } from './ui';
import { api } from '../lib/api';
import { useLoad } from '../lib/useLoad';
import { useI18n } from '../lib/i18n';
import { errorText } from '../lib/errors';
import { WEB_URL } from '../lib/config';

// Lead forms, the same as the website's CRM Lead forms tab (/v1/crm/:biz/forms): each form has a public link (/f/<token>) anyone can fill in,
// and each submission becomes a contact in this CRM. One field must save to Email or Phone.
type FormRow = { id: string; name: string; kind: string; status: string; fields: { label: string }[]; publicToken: string; submissions: number };
type Draft = { label: string; type: string; mapTo: string; required: boolean; options: string };
const TYPES = ['text', 'email', 'phone', 'textarea', 'select', 'checkbox', 'date'];
const MAPS = ['first_name', 'last_name', 'email', 'phone', 'title', 'birth_date'];
const MAX_ROWS = 8;
const STARTER: Draft[] = [
  { label: 'First name', type: 'text', mapTo: 'first_name', required: true, options: '' },
  { label: 'Last name', type: 'text', mapTo: 'last_name', required: false, options: '' },
  { label: 'Email', type: 'email', mapTo: 'email', required: true, options: '' },
  { label: 'Phone', type: 'phone', mapTo: 'phone', required: false, options: '' },
  { label: 'How can we help', type: 'textarea', mapTo: '', required: false, options: '' },
];
class LocalProblem extends Error {}

/** The same field keys the website builds from each label. */
export function fieldKeys(labels: string[]): string[] {
  const used = new Set<string>();
  return labels.map((label, i) => {
    let key = label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').replace(/^(\d)/, 'f_$1').slice(0, 40) || `field_${i}`;
    if (!/^[a-z]/.test(key)) key = `f_${key}`.slice(0, 40);
    while (used.has(key)) key = `${key.slice(0, 36)}_${i}`;
    used.add(key);
    return key;
  });
}

export function FormsTab({ biz, manager }: { biz: string; manager: boolean }) {
  const { t } = useI18n();
  const tx = t as unknown as Record<string, string>;
  const forms = useLoad(() => api<{ forms: FormRow[] }>(`/v1/crm/${biz}/forms`).then(r => r.forms), [biz]);
  const starter = () => STARTER.map(d => ({ ...d, label: tx[`lfStart_${d.mapTo || 'help'}`] ?? d.label }));
  const [name, setName] = useState(''); const [kind, setKind] = useState<'form' | 'survey'>('form');
  const [rows, setRows] = useState<Draft[]>(starter);
  const [consent, setConsent] = useState(t.lfConsentDefault);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null); const [busy, setBusy] = useState(false);
  const set = (i: number, patch: Partial<Draft>) => setRows(rs => rs.map((r, j) => j === i ? { ...r, ...patch } : r));
  const link = (f: FormRow) => `${WEB_URL}/f/${f.publicToken}`;
  const copy = async (f: FormRow) => { await Clipboard.setStringAsync(link(f)); setMsg({ tone: 'ok', text: t.lfCopied }); };
  const create = async () => {
    setMsg(null); setBusy(true);
    try {
      const used = rows.filter(r => r.label.trim());
      if (!name.trim()) throw new LocalProblem(t.lfNeedName);
      if (!used.length) throw new LocalProblem(t.lfNeedField);
      if (!used.some(r => r.mapTo === 'email' || r.mapTo === 'phone')) throw new LocalProblem(t.lfNeedContact);
      const keys = fieldKeys(rows.map(r => r.label.trim()));
      const fields = rows.map((r, i) => ({ r, key: keys[i]! })).filter(x => x.r.label.trim()).map(({ r, key }) => ({
        key, label: r.label.trim(), type: r.type, required: r.required, ...(r.mapTo ? { mapTo: r.mapTo } : {}),
        ...(r.type === 'select' ? { options: r.options.split(',').map(x => x.trim()).filter(Boolean).slice(0, 30) } : {}),
      }));
      await api(`/v1/crm/${biz}/forms`, { body: { name: name.trim(), kind, fields, ...(consent.trim() ? { consentText: consent.trim() } : {}) } });
      setName(''); setKind('form'); setRows(starter()); setConsent(t.lfConsentDefault);
      setMsg({ tone: 'ok', text: t.lfCreated }); forms.reload();
    } catch (e) { setMsg({ tone: 'error', text: e instanceof LocalProblem ? e.message : errorText(e, t) }); } finally { setBusy(false); }
  };
  return (
    <View testID="crm-forms">
      {msg ? <Notice tone={msg.tone} testID="lf-msg">{msg.text}</Notice> : null}
      <H2>{t.lfYours}</H2>
      <LoadState loading={forms.loading} error={forms.error} onRetry={forms.reload} hasData={!!forms.data} />
      {forms.data && !forms.data.length ? <P muted>{t.lfNone}</P> : null}
      {forms.data?.map(f => <Card key={f.id} testID="lf-form">
        <P style={{ fontWeight: '700' }}>{f.name}</P>
        <P muted style={{ fontSize: 13 }}>{`${f.kind === 'survey' ? t.lfSurvey : t.lfLead}, ${t.lfSubmissions.replace('{n}', String(f.submissions))}`}</P>
        <P style={{ fontSize: 13 }}>{f.fields.map(x => x.label).join(', ')}</P>
        <P style={{ fontSize: 13 }} testID="lf-link">{link(f)}</P>
        <Row style={{ gap: 8 }}>
          <Button small kind="line" title={t.lfCopy} onPress={() => copy(f)} testID="lf-copy" />
          <Button small kind="line" title={t.lfPreview} onPress={() => router.push(`/f/${f.publicToken}`)} testID="lf-preview" />
        </Row>
      </Card>)}
      {manager ? <Card testID="lf-build">
        <H2>{t.lfBuild}</H2>
        <Field label={t.lfName} value={name} onChangeText={setName} maxLength={120} testID="lf-name" />
        <Row style={{ gap: 8, flexWrap: 'wrap' }}>
          <Chip label={t.lfLead} active={kind === 'form'} onPress={() => setKind('form')} testID="lf-kind-form" />
          <Chip label={t.lfSurvey} active={kind === 'survey'} onPress={() => setKind('survey')} testID="lf-kind-survey" />
        </Row>
        <P muted style={{ fontSize: 13 }}>{t.lfHelp}</P>
        {rows.map((r, i) => <View key={i} testID="lf-row" style={{ marginBottom: 12 }}>
          <Field label={t.lfLabel.replace('{n}', String(i + 1))} value={r.label} onChangeText={v => set(i, { label: v })} maxLength={120} testID="lf-label" />
          <P muted style={{ fontSize: 13 }}>{t.lfType}</P>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {TYPES.map(k => <Chip key={k} label={tx[`lfT_${k}`] ?? k} active={r.type === k} onPress={() => set(i, { type: k })} testID={`lf-type-${k}`} />)}
          </View>
          <P muted style={{ fontSize: 13 }}>{t.lfSaves}</P>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            <Chip label={t.lfAnswerOnly} active={!r.mapTo} onPress={() => set(i, { mapTo: '' })} testID="lf-map-none" />
            {MAPS.map(k => <Chip key={k} label={tx[`lfM_${k}`] ?? k} active={r.mapTo === k} onPress={() => set(i, { mapTo: k })} testID={`lf-map-${k}`} />)}
          </View>
          <P testID="lf-required" accessibilityRole="checkbox" accessibilityState={{ checked: r.required }} aria-checked={r.required} onPress={() => set(i, { required: !r.required })}>{r.required ? '☑' : '☐'} {t.lfRequired}</P>
          {r.type === 'select' ? <Field label={t.lfChoices} value={r.options} onChangeText={v => set(i, { options: v })} testID="lf-choices" /> : null}
        </View>)}
        {rows.length < MAX_ROWS ? <Button kind="line" small title={t.lfAddField} onPress={() => setRows(rs => [...rs, { label: '', type: 'text', mapTo: '', required: false, options: '' }])} testID="lf-add-field" /> : null}
        <Field label={t.lfConsent} value={consent} onChangeText={setConsent} multiline maxLength={1000} testID="lf-consent" />
        <Button title={t.lfCreate} busy={busy} onPress={create} testID="lf-create" />
      </Card> : null}
    </View>
  );
}
