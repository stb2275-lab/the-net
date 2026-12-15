import Link from 'next/link';
import { api } from '@/lib/api';
import { portalContext, type SP } from '@/lib/portal';
import { dateParts } from '@/lib/format';
import { Title } from '@/components/portal/Title';
import { ApiNotice, Empty } from '@/components/Bits';
import { Act, Btn, Flash, Tabs } from '@/components/portal/Kit';

type N = { id: string; event: string; title: string; body: string | null; link: string | null; createdAt: string; readAt: string | null };

export default async function Notifications({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  await portalContext('/portal/notifications');
  const tab = sp.tab === 'unread' ? 'unread' : 'all';
  const back = `/portal/notifications?tab=${tab}`;
  const r = await api<{ notifications: N[] }>(`/v1/notifications?limit=100${tab === 'unread' ? '&unread=true' : ''}`);
  return (
    <>
      <Title sub="Invites, introductions, referrals, inquiries and network news. Choose how each one reaches you under Membership and settings.">Notifications</Title>
      <Flash sp={sp} />
      <div className="btns" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
        <Tabs base="/portal/notifications" current={tab} tabs={[['all', 'All'], ['unread', 'Unread']]} />
        <Act path="/v1/notifications/read" back={back}><input type="hidden" name="all:b" value="true" /><Btn kind="line">Mark all as read</Btn></Act>
      </div>
      {!r.ok ? <ApiNotice error={r} /> : !r.data.notifications.length ? <Empty title={tab === 'unread' ? 'You are all caught up' : 'No notifications yet'} /> : (
        <div className="panel">{r.data.notifications.map(n => {
          const d = dateParts(n.createdAt);
          return (
            <div key={n.id} className={`row note-row${n.readAt ? '' : ' unread'}`}>
              <div>{n.link ? <Link href={n.link}><b>{n.title}</b></Link> : <b>{n.title}</b>}{n.body ? <div className="small">{n.body}</div> : null}<div className="small muted">{d.long} {d.time}</div></div>
              {n.readAt ? <span className="small muted">Read</span> : <Act path="/v1/notifications/read" back={back}><input type="hidden" name="ids:a" value={n.id} /><Btn kind="quiet">Mark read</Btn></Act>}
            </div>);
        })}</div>
      )}
    </>
  );
}
