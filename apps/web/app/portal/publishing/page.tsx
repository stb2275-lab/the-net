import Link from 'next/link';
import { api } from '@/lib/api';
import { portalContext, type SP } from '@/lib/portal';
import { dateParts } from '@/lib/format';
import { Title } from '@/components/portal/Title';
import { ApiNotice, Empty } from '@/components/Bits';
import { Act, Btn, Field, Pick, Flash, Tag, human } from '@/components/portal/Kit';

type Item = { type: 'post' | 'event'; id: string; at: string; status: string; kind: string; title: string; mine: boolean };
const KINDS = ['announcement', 'promotion', 'education', 'success_story', 'product_demo', 'opportunity', 'text'];
const TZ = 'America/Chicago';
const dayKey = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));

export default async function Publishing({ searchParams }: { searchParams: Promise<Awaited<SP> & { month?: string }> }) {
  const sp = await searchParams;
  const { biz } = await portalContext('/portal/publishing');
  if (!biz) return <><Title>Publishing calendar</Title><Empty title="Add your business first" action={{ href: '/join', label: 'Apply for membership' }} /></>;
  const month = /^\d{4}-\d{2}$/.test(sp.month ?? '') ? sp.month! : dayKey(new Date().toISOString()).slice(0, 7);
  const back = `/portal/publishing?month=${month}`;
  const r = await api<{ items: Item[]; drafts: { id: string; kind: string; body: string; createdAt: string }[] }>(`/v1/ecosystem/publishing?businessId=${biz.id}&month=${month}`);
  const [y, m] = month.split('-').map(Number) as [number, number];
  const first = new Date(Date.UTC(y, m - 1, 1)), days = new Date(Date.UTC(y, m, 0)).getUTCDate(), lead = first.getUTCDay();
  const shift = (d: number) => { const x = new Date(Date.UTC(y, m - 1 + d, 1)); return `${x.getUTCFullYear()}-${String(x.getUTCMonth() + 1).padStart(2, '0')}`; };
  const label = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(first);
  const byDay = new Map<string, Item[]>();
  if (r.ok) for (const i of r.data.items) { const k = dayKey(i.at); byDay.set(k, [...(byDay.get(k) ?? []), i]); }
  return (
    <>
      <Title sub={`What ${biz.name} is posting and hosting, by day. Scheduled posts publish to THE NET Feed at the time shown.`}>Publishing calendar</Title>
      <Flash sp={sp} />
      <div className="btns" style={{ justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <Link className="btn btn-quiet" href={`/portal/publishing?month=${shift(-1)}`}>Previous month</Link>
        <h2 style={{ margin: 0, fontFamily: 'var(--serif)' }}>{label}</h2>
        <Link className="btn btn-quiet" href={`/portal/publishing?month=${shift(1)}`}>Next month</Link>
      </div>
      {!r.ok ? <ApiNotice error={r} /> : (
        <div className="cal" role="grid" aria-label={label}>
          {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(d => <div key={d} className="cal-h" role="columnheader">{d}</div>)}
          {Array.from({ length: lead }, (_, i) => <div key={'x' + i} className="cal-d off" />)}
          {Array.from({ length: days }, (_, i) => {
            const k = `${month}-${String(i + 1).padStart(2, '0')}`;
            return (
              <div key={k} className="cal-d" role="gridcell"><span className="cal-n">{i + 1}</span>
                {(byDay.get(k) ?? []).map(it => (
                  <div key={it.type + it.id} className={`cal-i ${it.type} ${it.status}`} title={it.title}>
                    {it.type === 'event' ? 'Event' : human(it.status)} · {dateParts(it.at).time}<br />{it.title.slice(0, 48)}</div>))}
              </div>);
          })}
        </div>)}
      <div className="grid g2" style={{ marginTop: 20 }}>
        <Act path="/v1/social/posts" back={back} className="panel"><h2>Schedule a post</h2>
          <input type="hidden" name="businessId" value={biz.id} /><input type="hidden" name="action" value="schedule" />
          <div className="grid g2"><Pick label="Type" name="kind" required options={KINDS.map(k => [k, human(k)] as [string, string])} /><Field label="Publish at (Central)" name="scheduledAt:dt" type="datetime-local" required /></div>
          <Field label="Post" name="body" type="textarea" required rows={4} /><Btn>Schedule</Btn></Act>
        <div className="panel"><h2>My drafts</h2>
          {r.ok && r.data.drafts.length ? r.data.drafts.map(d => (
            <div key={d.id} className="row"><div><Tag>{human(d.kind)}</Tag><p className="small" style={{ margin: '4px 0 0' }}>{d.body}</p></div>
              <Act path={`/v1/social/posts/${d.id}`} method="PUT" back={back}><input type="hidden" name="body" value={d.body} /><input type="hidden" name="action" value="publish" /><Btn kind="line">Publish now</Btn></Act></div>
          )) : <p className="muted">No drafts.</p>}
          <p className="small muted">Events you host appear here automatically. Host one from <Link href="/portal/events?tab=host">Events</Link>.</p>
        </div>
      </div>
    </>
  );
}
