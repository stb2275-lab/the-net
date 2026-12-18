import React, { useState } from 'react';
import { View } from 'react-native';
import { P, H2, Card, Field, Button, Notice, Chip, Row, LoadState } from './ui';
import { api, authHeaders, url, ApiError } from '../lib/api';
import { useLoad } from '../lib/useLoad';
import { useI18n } from '../lib/i18n';
import { errorText } from '../lib/errors';
import { pickDocument, saveBytes, type PickedFile } from '../lib/files';

// Texas business marketing in the CRM, the phone side of the website's /portal/crm?tab=texas (apps/web/app/portal/crm/texas.tsx,
// API /v1/crm/:biz/texas and /regions). Owners and managers load a business list from a CSV file, save regions, add businesses to
// Prospecting, mark do not contact and download the list. Every team member can look at the list. Nothing is sent to anyone from here.
const FILTERS = ['state', 'county', 'city', 'zip', 'naics', 'q', 'regionId', 'listSource'] as const;
type Filter = Partial<Record<typeof FILTERS[number], string>>;
type Company = { id: string; name: string; street: string | null; city: string | null; county: string | null; state: string | null; zip: string | null; naics: string | null;
  listSource: string | null; doNotContact: boolean; doNotContactReason: string | null; inProspecting: boolean };
type List = { total: number; items: Company[]; byCounty: { county: string; count: number }[] };
type Places = { counties: { value: string; count: number }[]; cities: { value: string; count: number }[]; listSources: { value: string; count: number }[] };
type Region = { id: string; name: string; counties: string[]; cities: string[]; zipPrefixes: string[] };
const PAGE = 50;
class LocalProblem extends Error {}
const qs = (f: Filter) => { const u = new URLSearchParams(); for (const k of FILTERS) if (f[k]) u.set(k, f[k]!); return u.toString(); };
const commaList = (s: string) => s.split(',').map(x => x.trim()).filter(Boolean);
function decodeText(b64: string) {
  const bin = atob(b64); const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

export function TexasTab({ biz, manager }: { biz: string; manager: boolean }) {
  const { t } = useI18n();
  const [filter, setFilter] = useState<Filter>({});
  const [draft, setDraft] = useState<Filter>({});
  const [page, setPage] = useState(0);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [file, setFile] = useState<PickedFile | null>(null);
  const [source, setSource] = useState('');
  const [right, setRight] = useState(false);
  const [reg, setReg] = useState({ name: '', counties: '', cities: '', zips: '' });
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const list = useLoad(() => api<List>(`/v1/crm/${biz}/texas?${qs(filter)}${qs(filter) ? '&' : ''}limit=${PAGE}&offset=${page * PAGE}`), [biz, qs(filter), page]);
  const places = useLoad(() => api<Places>(`/v1/crm/${biz}/texas/places?state=${encodeURIComponent(filter.state ?? '')}`), [biz, filter.state]);
  const regions = useLoad(() => api<{ regions: Region[] }>(`/v1/crm/${biz}/regions`).then(r => r.regions), [biz]);
  const dnc = useLoad(() => api<{ total: number; items: Company[] }>(`/v1/crm/${biz}/texas?onlyDoNotContact=true&onlyListed=false&limit=200`), [biz]);
  const loaded = places.data ? places.data.listSources.reduce((s, x) => s + x.count, 0) : 0;
  const reloadAll = () => { list.reload(); places.reload(); regions.reload(); dnc.reload(); };
  const apply = (f: Filter) => { const clean: Filter = {}; for (const k of FILTERS) if (f[k]?.trim()) clean[k] = f[k]!.trim(); setDraft(clean); setFilter(clean); setPage(0); };

  const run = async (key: string, fn: () => Promise<string | void>) => {
    setMsg(null); setBusy(key);
    try { const text = await fn(); if (text) setMsg({ tone: 'ok', text }); reloadAll(); }
    catch (e) { setMsg({ tone: 'error', text: e instanceof LocalProblem ? e.message : errorText(e, t) }); } finally { setBusy(null); }
  };
  const choose = async () => {
    setMsg(null);
    try { const f = await pickDocument(); if (f) setFile(f); } catch (e) { setMsg({ tone: 'error', text: errorText(e, t) }); }
  };
  const load = () => run('load', async () => {
    if (!file) throw new LocalProblem(t.blNeedFile);
    if (!right) throw new LocalProblem(t.blNeedRight);
    if (!source.trim()) throw new LocalProblem(t.blNeedName);
    if (file.size > 4_000_000) throw new LocalProblem(t.blTooBig);
    const csv = decodeText(file.base64);
    const pv = await api<{ header: string[]; mapping: { name?: number } }>(`/v1/crm/${biz}/texas/import/preview`, { body: { csv }, timeoutMs: 60_000 });
    if (pv.mapping.name == null) throw new LocalProblem(t.blNoName.replace('{cols}', pv.header.slice(0, 20).join(', ')));
    const cm = await api<{ created: number; updated: number; skipped: number }>(`/v1/crm/${biz}/texas/import/commit`, { body: { csv, listSource: source.trim(), rightToUse: true }, timeoutMs: 120_000 });
    setFile(null); setSource(''); setRight(false);
    return t.blLoaded.replace('{c}', String(cm.created)).replace('{u}', String(cm.updated)).replace('{s}', String(cm.skipped));
  });
  const saveRegion = () => run('region', async () => {
    const body = { name: reg.name.trim(), counties: commaList(reg.counties), cities: commaList(reg.cities), zipPrefixes: commaList(reg.zips) };
    if (!body.name) throw new LocalProblem(t.blNeedRegionName);
    if (!body.counties.length && !body.cities.length && !body.zipPrefixes.length) throw new LocalProblem(t.blNeedPlace);
    if (body.zipPrefixes.some(z => !/^\d{3,5}$/.test(z))) throw new LocalProblem(t.blBadZip);
    await api(`/v1/crm/${biz}/regions`, { body });
    setReg({ name: '', counties: '', cities: '', zips: '' });
    return t.blRegionSaved;
  });
  const prospectAll = () => run('all', async () => {
    const r = await api<{ added: number; alreadyInProspecting: number; skippedDoNotContact: number }>(`/v1/crm/${biz}/texas/prospect`, { body: { filter }, timeoutMs: 60_000 });
    return t.blAddedAll.replace('{a}', String(r.added)).replace('{b}', String(r.alreadyInProspecting)).replace('{d}', String(r.skippedDoNotContact));
  });
  const download = () => run('csv', async () => {
    const r = await fetch(url(`/v1/crm/${biz}/texas/export.csv?${qs(filter)}`), { headers: await authHeaders() });
    if (!r.ok) throw r.status === 403 ? new LocalProblem(t.blDownloadDenied) : new ApiError(r.status, 'download_failed', '');
    await saveBytes('business-list.csv', new Uint8Array(await r.arrayBuffer()), 'text/csv');
  });
  const mark = (c: Company, on: boolean) => run(`dnc-${c.id}`, async () => {
    const reason = (reasons[c.id] ?? '').trim();
    if (on && !reason) throw new LocalProblem(t.blNeedReason);
    await api(`/v1/crm/${biz}/texas/do-not-contact`, { body: on ? { companyIds: [c.id], on, reason } : { companyIds: [c.id], on } });
    return on ? t.blMarked : t.blUnmarked;
  });

  const d = list.data;
  const field = (k: typeof FILTERS[number], label: string, extra?: object) =>
    <Field label={label} value={draft[k] ?? ''} onChangeText={v => setDraft({ ...draft, [k]: v })} autoCapitalize="none" maxLength={k === 'q' ? 100 : 400} testID={`bl-f-${k}`} {...extra} />;
  return (
    <View testID="crm-texas">
      <Card>
        <P testID="bl-stat-loaded">{`${t.blStatLoaded} ${places.data ? loaded : '-'}`}</P>
        <P testID="bl-stat-matching">{`${t.blStatMatching} ${d ? d.total : '-'}`}</P>
        <P testID="bl-stat-counties">{`${t.blStatCounties} ${places.data ? places.data.counties.length : '-'}`}</P>
        <P testID="bl-stat-regions">{`${t.blStatRegions} ${regions.data ? regions.data.length : '-'}`}</P>
      </Card>
      {msg ? <Notice tone={msg.tone} testID="bl-msg">{msg.text}</Notice> : null}

      {manager ? <Card testID="bl-load">
        <H2>{t.blLoadTitle}</H2>
        <P muted style={{ fontSize: 13 }}>{t.blLoadNote}</P>
        <Button small kind="line" title={file ? t.blChange : t.blChoose} onPress={choose} testID="bl-pick" />
        {file ? <P style={{ fontSize: 13 }} testID="bl-file">{file.name}</P> : null}
        <Field label={t.blListName} value={source} onChangeText={setSource} maxLength={120} testID="bl-source" />
        <Chip label={t.blRight} active={right} onPress={() => setRight(r => !r)} testID="bl-right" />
        <P muted style={{ fontSize: 13, marginTop: 8 }}>{t.blReloadNote}</P>
        <Button title={t.blLoad} busy={busy === 'load'} onPress={load} testID="bl-load-btn" />
      </Card> : null}

      <Card testID="bl-regions">
        <H2>{t.blRegionsTitle}</H2>
        <P muted style={{ fontSize: 13 }}>{t.blRegionsNote}</P>
        <LoadState loading={regions.loading} error={regions.error} onRetry={regions.reload} hasData={!!regions.data} />
        {regions.data && !regions.data.length ? <P muted testID="bl-no-regions">{t.blNoRegions}</P> : null}
        {regions.data?.map(r => <View key={r.id} testID="bl-region" style={{ marginBottom: 8 }}>
          <P style={{ fontWeight: '700' }}>{r.name}</P>
          <P muted style={{ fontSize: 13 }}>{[r.counties.length ? `${t.blCounties} ${r.counties.join(', ')}` : '', r.cities.length ? `${t.blCities} ${r.cities.join(', ')}` : '', r.zipPrefixes.length ? `ZIP ${r.zipPrefixes.join(', ')}` : ''].filter(Boolean).join('. ')}</P>
          <Row style={{ gap: 8 }}>
            <Button small kind="line" title={t.blShow} onPress={() => apply({ regionId: r.id })} testID="bl-region-show" />
            {manager ? <Button small kind="danger" title={t.blDelete} busy={busy === `del-${r.id}`} onPress={() => run(`del-${r.id}`, async () => { await api(`/v1/crm/${biz}/regions/${r.id}`, { method: 'DELETE' }); if (filter.regionId === r.id) apply({}); return t.blRegionDeleted; })} testID="bl-region-delete" /> : null}
          </Row>
        </View>)}
        {manager ? <View style={{ marginTop: 8 }}>
          <P style={{ fontWeight: '700' }}>{t.blNewRegion}</P>
          <Field label={t.blRegionName} value={reg.name} onChangeText={v => setReg({ ...reg, name: v })} maxLength={80} testID="bl-r-name" />
          <Field label={t.blRegionCounties} value={reg.counties} onChangeText={v => setReg({ ...reg, counties: v })} testID="bl-r-counties" />
          <Field label={t.blRegionCities} value={reg.cities} onChangeText={v => setReg({ ...reg, cities: v })} testID="bl-r-cities" />
          <Field label={t.blRegionZips} value={reg.zips} onChangeText={v => setReg({ ...reg, zips: v })} keyboardType="numbers-and-punctuation" testID="bl-r-zips" />
          <Button small kind="line" title={t.blSaveRegion} busy={busy === 'region'} onPress={saveRegion} testID="bl-r-save" />
        </View> : null}
      </Card>

      <Card testID="bl-filter">
        <H2>{t.blChooseTitle}</H2>
        {field('state', t.blState)}
        {field('county', t.blCounty)}
        {field('city', t.blCity)}
        {field('zip', t.blZip)}
        {field('naics', t.blNaics, { keyboardType: 'number-pad' })}
        {field('q', t.blName)}
        {regions.data?.length ? <><P style={{ fontSize: 13 }}>{t.blRegion}</P><Row style={{ gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
          <Chip label={t.blAny} active={!draft.regionId} onPress={() => setDraft({ ...draft, regionId: undefined })} testID="bl-f-region-any" />
          {regions.data.map(r => <Chip key={r.id} label={r.name} active={draft.regionId === r.id} onPress={() => setDraft({ ...draft, regionId: r.id })} testID="bl-f-region" />)}
        </Row></> : null}
        {places.data?.listSources.length ? <><P style={{ fontSize: 13 }}>{t.blList}</P><Row style={{ gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
          <Chip label={t.blAllLists} active={!draft.listSource} onPress={() => setDraft({ ...draft, listSource: undefined })} testID="bl-f-list-all" />
          {places.data.listSources.map(s => <Chip key={s.value} label={s.value} active={draft.listSource === s.value} onPress={() => setDraft({ ...draft, listSource: s.value })} testID="bl-f-list" />)}
        </Row></> : null}
        <Row style={{ gap: 8 }}>
          <Button title={t.blShowBusinesses} onPress={() => apply(draft)} testID="bl-apply" />
          <Button kind="line" title={t.blClear} onPress={() => apply({})} testID="bl-clear" />
        </Row>
      </Card>

      <LoadState loading={list.loading} error={list.error} onRetry={list.reload} hasData={!!d} />
      {d && !d.total ? <Card testID="bl-empty"><P style={{ fontWeight: '700' }}>{loaded ? t.blNoMatch : t.blNoList}</P><P muted>{loaded ? t.blNoMatchNote : t.blNoListNote}</P></Card> : null}
      {d && d.total ? <>
        {d.byCounty.length > 1 ? <Row style={{ gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
          {d.byCounty.slice(0, 24).map(c => <Chip key={c.county} label={`${c.county || t.blNoCounty}: ${c.count}`} active={filter.county === c.county} onPress={() => apply({ ...filter, county: c.county })} testID="bl-county" />)}
        </Row> : null}
        {manager ? <Row style={{ gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
          <Button title={t.blAddAll.replace('{n}', String(d.total))} busy={busy === 'all'} onPress={prospectAll} testID="bl-add-all" />
          <Button kind="line" title={t.blDownload} busy={busy === 'csv'} onPress={download} testID="bl-download" />
        </Row> : null}
        <P muted style={{ fontSize: 13 }}>{t.blSendNote}</P>
        {d.items.map(c => <Card key={c.id} testID="bl-company">
          <P style={{ fontWeight: '700' }}>{c.name}</P>
          {c.listSource ? <P muted style={{ fontSize: 13 }}>{c.listSource}</P> : null}
          <P style={{ fontSize: 13 }} testID="bl-address">{[c.street, c.city, [c.state, c.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ')}</P>
          <P muted style={{ fontSize: 13 }}>{[c.county ? `${t.blCountyLabel} ${c.county}` : '', c.naics ? `NAICS ${c.naics}` : ''].filter(Boolean).join('. ')}</P>
          {c.inProspecting ? <P style={{ fontSize: 13, fontWeight: '700' }} testID="bl-in-prospecting">{t.blInProspecting}</P> : null}
          {manager ? <>
            {!c.inProspecting ? <Button small kind="line" title={t.blAddOne} busy={busy === `one-${c.id}`} onPress={() => run(`one-${c.id}`, async () => {
              const r = await api<{ added: number }>(`/v1/crm/${biz}/texas/prospect`, { body: { companyIds: [c.id] } }); return r.added ? t.blAddedOne : t.blAlready;
            })} testID="bl-add-one" /> : null}
            <Field label={t.blReason.replace('{name}', c.name)} value={reasons[c.id] ?? ''} onChangeText={v => setReasons({ ...reasons, [c.id]: v })} maxLength={200} testID="bl-reason" />
            <Button small kind="danger" title={t.blDoNotContact} busy={busy === `dnc-${c.id}`} onPress={() => mark(c, true)} testID="bl-dnc" />
          </> : null}
        </Card>)}
        <Row style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          {page > 0 ? <Button small kind="line" title={t.blPrev} onPress={() => setPage(p => p - 1)} testID="bl-prev" /> : null}
          {(page + 1) * PAGE < d.total ? <Button small kind="line" title={t.blNext} onPress={() => setPage(p => p + 1)} testID="bl-next" /> : null}
          <P muted style={{ fontSize: 13 }} testID="bl-showing">{t.blShowing.replace('{a}', String(page * PAGE + 1)).replace('{b}', String(Math.min((page + 1) * PAGE, d.total))).replace('{n}', String(d.total))}</P>
        </Row>
      </> : null}

      {dnc.data && dnc.data.total ? <Card testID="bl-dnc-list">
        <H2>{t.blDncTitle.replace('{n}', String(dnc.data.total))}</H2>
        {dnc.data.items.map(c => <View key={c.id} testID="bl-dnc-row" style={{ marginBottom: 8 }}>
          <P style={{ fontWeight: '700' }}>{c.name}</P>
          <P muted style={{ fontSize: 13 }}>{c.doNotContactReason ?? ''}</P>
          {manager ? <Button small kind="line" title={t.blRemoveMark} busy={busy === `dnc-${c.id}`} onPress={() => mark(c, false)} testID="bl-unmark" /> : null}
        </View>)}
      </Card> : null}
    </View>
  );
}
