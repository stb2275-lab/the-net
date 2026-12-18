import Link from 'next/link';
import { api } from '@/lib/api';
import { portalContext, directory, type SP } from '@/lib/portal';
import { dateParts } from '@/lib/format';
import { Title, MembersLine } from '@/components/portal/Title';
import { ApiNotice, Empty } from '@/components/Bits';
import { Act, Btn, Field, Pick, Flash, Tag, Tabs, human } from '@/components/portal/Kit';

type Party = { businessId: string; name: string; slug?: string };
type Intro = { id: string; status: string; reason: string; connectorNote: string | null; targetNote: string | null; createdAt: string; requester: Party; target: Party; connector: Party | null };

export default async function Introductions({ searchParams }: { searchParams: Promise<Awaited<SP> & { to?: string }> }) {
  const sp = await searchParams;
  const { biz } = await portalContext('/portal/introductions');
  if (!biz) return <><Title>Introductions</Title><Empty title="Add your business first" action={{ href: '/join', label: 'Apply for membership' }}>Introductions are made between member businesses.</Empty></>;
  const tab = sp.tab ?? (sp.to ? 'ask' : 'matches');
  const back = `/portal/introductions?tab=${tab}`;
  return (
    <>
      <Title sub="Find the right member and ask for a warm introduction, through a member who knows them or through the membership office." steps={['Pick a suggested member or search for one.', 'Say why you want to meet.', 'The person introducing you passes it on; you get a notification when the other side accepts.']}>Introductions</Title>
      <MembersLine />
      <Flash sp={sp} />
      <Tabs base="/portal/introductions" current={tab} tabs={[['matches', 'Suggested members'], ['ask', 'Ask for an introduction'], ['mine', 'My requests'], ['make', 'Introductions to make']]} />
      {tab === 'matches' && <Matches bizId={biz.id} />}
      {tab === 'ask' && <Ask bizId={biz.id} back={back} to={sp.to} />}
      {(tab === 'mine' || tab === 'make') && <Lists bizId={biz.id} back={back} tab={tab} />}
    </>
  );
}

async function Matches({ bizId }: { bizId: string }) {
  const r = await api<{ matches: { businessId: string; name: string; slug: string; city: string | null; industry: string | null; why: string }[] }>(`/v1/ecosystem/matches?businessId=${bizId}`);
  if (!r.ok) return <ApiNotice error={r} />;
  if (!r.data.matches.length) return <Empty title="No suggestions yet">Suggestions come from member businesses in your industry or your city. They appear as more members join.</Empty>;
  return <div className="grid g3">{r.data.matches.map(m => (
    <div key={m.businessId} className="panel match"><div className="eyebrow">{m.why}</div><h3>{m.name}</h3><p className="small muted">{[m.industry, m.city].filter(Boolean).join(' · ')}</p>
      <div className="btns"><Link className="btn btn-gold" href={`/portal/introductions?tab=ask&to=${m.businessId}`}>Ask for an introduction</Link><Link className="btn btn-quiet" href={`/m/${m.slug}`}>View</Link></div></div>
  ))}</div>;
}

async function Ask({ bizId, back, to }: { bizId: string; back: string; to?: string }) {
  const dir = await directory(bizId);
  return (
    <Act path="/v1/ecosystem/intros" back={back} next="/portal/introductions?tab=mine" className="panel">
      <h2>Ask for an introduction</h2>
      <input type="hidden" name="businessId" value={bizId} />
      <div className="grid g2">
        <Pick label="Who would you like to meet" name="targetBusinessId" options={dir} required defaultValue={to} />
        <Pick label="A member who knows them (optional)" name="connectorBusinessId" options={dir} />
      </div>
      <Field label="Why the introduction would help both businesses" name="reason" type="textarea" required rows={4} />
      <p className="small muted">If you leave the second choice empty, the membership office makes the introduction.</p>
      <Btn>Send request</Btn>
    </Act>
  );
}

async function Lists({ bizId, back, tab }: { bizId: string; back: string; tab: string }) {
  const r = await api<{ sent: Intro[]; toIntroduce: Intro[]; received: Intro[]; staffQueue: Intro[] | null }>(`/v1/ecosystem/intros?businessId=${bizId}`);
  if (!r.ok) return <ApiNotice error={r} />;
  const act = (i: Intro, action: string, label: string, kind: 'gold' | 'quiet' | 'line' = 'gold', note = false) => (
    <Act key={action} path={`/v1/ecosystem/intros/${i.id}`} back={back}><input type="hidden" name="action" value={action} />{note ? <input name="note" placeholder="A short note (optional)" aria-label="Note" /> : null}<Btn kind={kind}>{label}</Btn></Act>);
  const card = (i: Intro, buttons: React.ReactNode) => (
    <div key={i.id} className="panel"><h3>{i.requester.name} to {i.target.name} <Tag gold>{human(i.status)}</Tag></h3>
      <p className="small">{i.reason}</p>
      <div className="small muted">{i.connector ? `Through ${i.connector.name}` : 'Through the membership office'} · asked {dateParts(i.createdAt).long}</div>
      {i.connectorNote ? <p className="small">Note from the introducer: {i.connectorNote}</p> : null}{i.targetNote ? <p className="small">Reply: {i.targetNote}</p> : null}
      <div className="btns">{buttons}</div></div>);
  if (tab === 'mine') {
    const all = [...r.data.sent, ...r.data.received];
    if (!all.length) return <Empty title="No introduction requests yet" />;
    return <>{r.data.sent.map(i => card(i, ['requested', 'introduced'].includes(i.status) ? act(i, 'withdraw', 'Withdraw', 'quiet') : i.status === 'accepted' ? <Link className="btn btn-gold" href={`/portal/messages?biz=${i.target.businessId}`}>Message {i.target.name}</Link> : null))}
      {r.data.received.length ? <h2 style={{ marginTop: 24 }}>Introductions made to you</h2> : null}
      {r.data.received.map(i => card(i, i.status === 'introduced' ? <>{act(i, 'accept', 'Glad to connect', 'gold', true)}{act(i, 'pass', 'Not right now', 'quiet', true)}</> : i.status === 'accepted' ? <Link className="btn btn-line" href={`/portal/messages?biz=${i.requester.businessId}`}>Message {i.requester.name}</Link> : null))}</>;
  }
  const open = [...r.data.toIntroduce, ...(r.data.staffQueue ?? [])];
  if (!open.length) return <Empty title="No introductions waiting for you" />;
  return <>{open.map(i => card(i, i.status === 'requested' ? <>{act(i, 'introduce', 'Make the introduction', 'gold', true)}{act(i, 'decline', 'Decline', 'quiet', true)}</> : null))}</>;
}
