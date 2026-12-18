import { api } from '@/lib/api';
import { portalContext, directory, type SP } from '@/lib/portal';
import { Stat, Title } from '@/components/portal/Title';
import { ApiNotice } from '@/components/Bits';
import { Act, Btn, Field, Pick, Flash } from '@/components/portal/Kit';
import { dateParts } from '@/lib/format';
import { ShareExplained } from '@/components/ShareExplained';

const PLATFORMS: [string, string][] = [['linkedin', 'LinkedIn'], ['facebook', 'Facebook'], ['instagram', 'Instagram'], ['x', 'X'], ['tiktok', 'TikTok'], ['youtube', 'YouTube'], ['email', 'Email'], ['other', 'Other']];

export default async function Scoreboard({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const { biz } = await portalContext('/portal/scoreboard');
  const [sb, dir, log] = await Promise.all([api<{ month: string; leaders: any[]; mine: any }>(`/v1/spotlight/scoreboard${biz ? `?businessId=${biz.id}` : ''}`), directory(biz?.id),
    biz ? api<{ shares: any[] }>(`/v1/spotlight/shares?businessId=${biz.id}`) : Promise.resolve(null)]);
  return (
    <>
      <Title sub="Businesses ranked by how many times they shared other members this month. Counts only shares that were recorded with a link, plus reposts in THE NET feed. Sharing your own business does not count.">Share Scoreboard</Title>
      <Flash sp={sp} />
      <ShareExplained />
      <p className="small" style={{ marginBottom: 16 }}>The ranking is also shown to everyone on the website at <a href="/scoreboard">Share Scoreboard</a>. Your own figures, links and reach stay here in the portal.</p>
      {!sb.ok ? <ApiNotice error={sb} /> : (<>
        {sb.data.mine ? <div className="grid g3" style={{ marginBottom: 20 }}><Stat n={sb.data.mine.given} label={`Shares you gave in ${sb.data.month}`} gold /><Stat n={sb.data.mine.membersFeatured} label="Members you featured" /><Stat n={sb.data.mine.received} label="Shares you received" gold /></div> : null}
        {sb.data.mine ? <div className="grid g2" style={{ marginBottom: 20 }}><Stat n={sb.data.mine.reachGiven.toLocaleString('en-US')} label="People reached by your shares" /><Stat n={sb.data.mine.reachReceived.toLocaleString('en-US')} label="People reached by shares of your business" gold /></div> : null}
        <div className="grid g2">
          <div className="panel"><h2>Leaders for {sb.data.month}</h2>{sb.data.leaders.length ? sb.data.leaders.map((l, i) => (
            <div key={l.businessId} className="row"><div><b>{i + 1}. {l.name}</b><div className="small muted">{l.membersFeatured} members featured · {l.received} received</div></div><b>{l.given}</b></div>
          )) : <p className="muted">No shares recorded this month.</p>}</div>
          {biz ? <Act path="/v1/spotlight/shares" back="/portal/scoreboard" className="panel"><h2>Record a share</h2><input type="hidden" name="businessId" value={biz.id} />
            <Pick label="Member you shared" name="featuredBusinessId" options={dir} required />
            <Pick label="Where" name="platform" options={PLATFORMS} required />
            <Field label="Link to your post" name="url" type="url" required placeholder="https://" />
            <Field label="Reach shown on the post" name="reach:n" type="number" min={0} /><Btn>Record share</Btn>
            <p className="small muted" style={{ marginTop: 10 }}>Reach is the number the platform shows on your post, such as views or impressions. Enter it from the post itself and update it later as it grows. THE NET never estimates reach.</p></Act> : null}
        </div>
        {log && log.ok ? <div className="panel" style={{ marginTop: 20 }}><h2>Your shares</h2>{log.data.shares.length ? log.data.shares.map(x => (
          <div key={x.id} className="row"><div><b>You shared {x.featured.name}</b>
            <div className="small muted">{PLATFORMS.find(p => p[0] === x.platform)?.[1] ?? x.platform} · {dateParts(x.createdAt).long} · {x.reach == null ? 'Reach not entered' : `Reach ${Number(x.reach).toLocaleString('en-US')}`} · <a href={x.url} target="_blank" rel="noopener noreferrer">Post</a></div></div>
            <Act path={`/v1/spotlight/shares/${x.id}`} method="PATCH" back="/portal/scoreboard" inline><Field label="Reach" name="reach:n" type="number" min={0} required /><Btn kind="line">Update</Btn></Act></div>
        )) : <p className="muted">You have not recorded a share yet.</p>}</div> : null}</>)}
    </>
  );
}
