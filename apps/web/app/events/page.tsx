import { api } from '@/lib/api';
import { ApiNotice, Empty, PageHead } from '@/components/Bits';
import { EventRow } from '@/components/EventRow';
import { SponsoredSlot } from '@/components/SponsoredSlot';
import { pageMeta } from '@/lib/seo';
import { MembersOnlyLine, membersOnlyCount } from '@/components/MembersOnlyEvents';

export const metadata = pageMeta('Events', 'Mixers, showcases, ribbon cuttings, grand openings and workshops hosted by THE NET and its member businesses.', '/events');
export const dynamic = 'force-dynamic';

export default async function Events() {
  const [r, h] = await Promise.all([api<{ events: any[] }>('/v1/events?limit=50', { auth: false }), api<{ events: Record<string, any> }>('/v1/referral-leaders/highlights/by-event', { auth: false })]);
  const hl = h.ok ? h.data.events : {};
  const membersOnly = await membersOnlyCount();
  // The public list shows what a visitor can still attend. A canceled event stays on its own page and in each registrant's list, labeled.
  const live = r.ok ? r.data.events.filter(e => e.status !== 'canceled') : [];
  return (
    <>
      <PageHead eyebrow="Events" title="Rooms worth being in" lede="Mixers, showcases, ribbon cuttings, grand openings and workshops hosted by THE NET and its member businesses." />
      <section className="section tight">
        <div className="wrap" style={{ display: 'grid', gap: 14 }}>
          {!r.ok ? <ApiNotice error={r} /> : live.length ? live.map(e => <EventRow key={e.id} e={e} highlight={hl[e.id]} />)
            : !membersOnly ? <Empty title="No events are scheduled yet">Events from THE NET and from member hosts appear here once they are posted.</Empty> : null}
          <MembersOnlyLine count={membersOnly} />
          <div className="notice" style={{ marginTop: 12 }}>At every event, 45 seconds on camera for every member, a filming spot at every table, and everyone posts before they leave. Every member gets a short video spot at THE NET events to share on their own pages, so the network's audience meets each business.</div>
        </div>
      </section>
      <SponsoredSlot slot="events" />
    </>
  );
}
