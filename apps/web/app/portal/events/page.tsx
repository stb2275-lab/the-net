import { revalidatePath } from 'next/cache';
import { api } from '@/lib/api';
import { dateParts } from '@/lib/format';
import { Title } from '@/components/portal/Title';
import { ApiNotice, Empty } from '@/components/Bits';

async function rsvp(form: FormData) {
  'use server';
  await api(`/v1/events/${String(form.get('id'))}/register`, { method: 'POST', body: { policyAccepted: true, idempotencyKey: `web-${String(form.get('id'))}` } });
  revalidatePath('/portal/events');
}

export default async function PortalEvents() {
  const [all, mine] = await Promise.all([api<{ events: any[] }>('/v1/events?limit=50'), api<{ events: any[] }>('/v1/events?mine=true&limit=50')]);
  const mineIds = new Set(mine.ok ? mine.data.events.map(e => e.id) : []);
  return (
    <>
      <Title>Events</Title>
      <div className="panel">
        {!all.ok ? <ApiNotice error={all} /> : all.data.events.length ? all.data.events.map(e => {
          const d = dateParts(e.startsAt, e.timeZone);
          return (
            <div key={e.id} className="row">
              <div><b>{d.long} · {e.title}</b><div className="small muted">{e.venueName ?? 'Online'} · {d.time}{e.spotsLeft != null ? ` · ${e.spotsLeft} spots left` : ''}</div></div>
              {mineIds.has(e.id) ? <span className="tag gold">Signed up</span> : e.status === 'canceled' ? <span className="tag">Canceled</span>
                : <form action={rsvp}><input type="hidden" name="id" value={e.id} /><button className="btn btn-gold">I&apos;m in</button></form>}
            </div>
          );
        }) : <Empty title="No events are scheduled yet" />}
      </div>
      <div className="panel"><h2>Request support for my event</h2><p className="muted">Hosting a ribbon cutting, grand opening or workshop? Members can host events and send instant invites from the app.</p></div>
    </>
  );
}
