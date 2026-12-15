import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { api } from '@/lib/api';
import { portalContext, type SP } from '@/lib/portal';
import { dateParts, money } from '@/lib/format';
import { Title } from '@/components/portal/Title';
import { ApiNotice, Empty } from '@/components/Bits';
import { Act, Btn, Field, Check, Flash, Tag, Tabs, human } from '@/components/portal/Kit';

type Prefs = { events: { event: string; channels: Record<'in_app' | 'push' | 'email' | 'sms', string> }[]; settings: { quiet_start: string | null; quiet_end: string | null; digest_hour: number } | null };
const CH = [['in_app', 'In the app'], ['push', 'Phone'], ['email', 'Email'], ['sms', 'Text']] as const;

async function savePrefs(form: FormData) {
  'use server';
  const changes: { event: string; channel: string; mode: string }[] = [];
  for (const [k, v] of form.entries()) {
    if (!k.startsWith('p|') || typeof v !== 'string') continue;
    const [, event, channel] = k.split('|');
    if (String(form.get(`o|${event}|${channel}`)) !== v) changes.push({ event: event!, channel: channel!, mode: v });
  }
  const qs = String(form.get('quietStart') ?? ''), qe = String(form.get('quietEnd') ?? '');
  const r = await api('/v1/notifications/preferences', { method: 'PUT', body: { changes: changes.slice(0, 200), ...(qs && qe ? { quietStart: qs, quietEnd: qe } : {}), digestHour: Number(form.get('digestHour') ?? 8) } });
  revalidatePath('/portal/settings');
  redirect(r.ok ? '/portal/settings?tab=notifications&ok=1' : `/portal/settings?tab=notifications&err=${encodeURIComponent(r.message ?? r.error)}`);
}

export default async function Settings({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const { me, biz } = await portalContext('/portal/settings');
  const tab = sp.tab ?? 'membership';
  const back = `/portal/settings?tab=${tab}`;
  return (
    <>
      <Title sub="Your membership, how the club reaches you, and your account.">Membership and settings</Title>
      <Flash sp={sp} />
      <Tabs base="/portal/settings" current={tab} tabs={[['membership', 'Membership'], ['notifications', 'Notifications'], ['account', 'Account']]} />
      {tab === 'membership' && (biz ? <Membership bizId={biz.id} bizName={biz.name} back={back} isOwner={biz.role === 'owner'} /> : <Empty title="Add your business first" action={{ href: '/join', label: 'Apply for membership' }}>Membership belongs to a business.</Empty>)}
      {tab === 'notifications' && <Notifications />}
      {tab === 'account' && (
        <div className="panel"><h2>Account</h2>
          <div className="row"><div><b>{me.user.displayName}</b><div className="small muted">{me.user.email}</div></div><Tag gold>Signed in</Tag></div>
          <div className="row"><div><b>Businesses</b><div className="small muted">{me.businesses.map(b => `${b.name} (${human(b.role)})`).join(', ') || 'None yet'}</div></div></div>
          <div className="row"><div><b>Two-step sign-in</b><div className="small muted">Required for administrative tools.</div></div><Tag gold={me.user.mfaEnabled}>{me.user.mfaEnabled ? 'On' : 'Off'}</Tag></div>
          <div className="row"><div><b>Email address</b></div><Tag>{me.user.emailVerified ? 'Confirmed' : 'Not confirmed yet'}</Tag></div>
          <p className="small muted">To change your name, headline or photo, open My Profile.</p>
        </div>)}
    </>
  );
}

async function Membership({ bizId, bizName, back, isOwner }: { bizId: string; bizName: string; back: string; isOwner: boolean }) {
  const r = await api<{ membership: any; applications: any[] }>(`/v1/membership/status?businessId=${bizId}`);
  if (!r.ok) return <ApiNotice error={r} />;
  const m = r.data.membership;
  return (
    <div className="grid g2">
      <div className="panel"><h2>{bizName}</h2>
        {m ? <>
          <div className="row"><span>Status</span><Tag gold>{human(m.status)}</Tag></div>
          <div className="row"><span>Plan</span><span>{m.plan ? `${m.plan.name} · ${money(m.plan.priceCents)} per ${m.plan.interval}` : 'No plan assigned yet'}</span></div>
          {m.paidThrough ? <div className="row"><span>Paid through</span><span>{dateParts(m.paidThrough).long}</span></div> : null}
          {m.currentPeriodEnd ? <div className="row"><span>Current period ends</span><span>{dateParts(m.currentPeriodEnd).long}</span></div> : null}
          {m.cancelAtPeriodEnd ? <p className="small">This membership is set to end at the close of the current period.</p> : null}
        </> : <p className="muted">No membership record yet.</p>}
        <h3 style={{ marginTop: 18 }}>Applications</h3>
        {r.data.applications.length ? r.data.applications.map(a => <div key={a.id} className="row"><span>Applied {dateParts(a.submittedAt).long}</span><Tag>{human(a.status)}</Tag></div>) : <p className="small muted">None.</p>}
      </div>
      <div className="panel"><h2>Change your membership</h2>
        {!isOwner ? <p className="muted">Only the business owner can cancel or resume the membership.</p> : !m ? null : m.cancelAtPeriodEnd || ['canceled'].includes(m.status) ? (
          <Act path="/v1/membership/resume" back={back}><input type="hidden" name="businessId" value={bizId} /><p className="small">Resume to keep your listing, story page and records active.</p><Btn>Resume membership</Btn></Act>
        ) : (
          <Act path="/v1/membership/cancel" back={back}><input type="hidden" name="businessId" value={bizId} />
            <p className="small">Cancellation takes effect at the end of the paid period. Your records stay available to export.</p>
            <Field label="Reason (optional)" name="reason" type="textarea" rows={3} />
            <label className="small chk"><input type="checkbox" required /> I understand my listing and member access end with the current period.</label>
            <div style={{ marginTop: 10 }}><Btn kind="line">Cancel at period end</Btn></div></Act>
        )}
      </div>
    </div>
  );
}

async function Notifications() {
  const r = await api<Prefs>('/v1/notifications/preferences');
  if (!r.ok) return <ApiNotice error={r} />;
  const s = r.data.settings;
  return (
    <form action={savePrefs} className="panel">
      <h2>How the club reaches you</h2>
      <p className="small muted">Email, text and phone alerts are delivered only once the club turns those services on. Your choices are saved now and apply from then.</p>
      <div className="grid g3" style={{ marginBottom: 12 }}>
        <Field label="Quiet hours start" name="quietStart" type="time" defaultValue={s?.quiet_start?.slice(0, 5) ?? ''} />
        <Field label="Quiet hours end" name="quietEnd" type="time" defaultValue={s?.quiet_end?.slice(0, 5) ?? ''} />
        <Field label="Daily summary hour (0 to 23)" name="digestHour" type="number" min={0} max={23} defaultValue={s?.digest_hour ?? 8} />
      </div>
      <div style={{ overflowX: 'auto' }}><table className="table"><thead><tr><th>Notification</th>{CH.map(([, l]) => <th key={l}>{l}</th>)}</tr></thead>
        <tbody>{r.data.events.map(e => <tr key={e.event}><td>{human(e.event.replace(/\./g, ' '))}</td>{CH.map(([c]) => (
          <td key={c}><input type="hidden" name={`o|${e.event}|${c}`} value={e.channels[c]} />
            <select name={`p|${e.event}|${c}`} defaultValue={e.channels[c]} aria-label={`${e.event} ${c}`}>
              {(c === 'in_app' ? ['immediate', 'off'] : ['immediate', 'daily', 'weekly', 'off']).map(o => <option key={o} value={o}>{human(o)}</option>)}</select></td>))}</tr>)}</tbody></table></div>
      <button className="btn btn-gold" style={{ marginTop: 12 }}>Save preferences</button>
    </form>
  );
}
