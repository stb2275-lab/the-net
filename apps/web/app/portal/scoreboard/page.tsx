import { api } from '@/lib/api';
import { portalContext, directory, type SP } from '@/lib/portal';
import { Stat, Title } from '@/components/portal/Title';
import { ApiNotice } from '@/components/Bits';
import { Act, Btn, Field, Pick, Flash } from '@/components/portal/Kit';

export default async function Scoreboard({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const { biz } = await portalContext('/portal/scoreboard');
  const [sb, dir] = await Promise.all([api<{ month: string; leaders: any[]; mine: any }>(`/v1/spotlight/scoreboard${biz ? `?businessId=${biz.id}` : ''}`), directory(biz?.id)]);
  return (
    <>
      <Title sub="Counts only shares that were recorded with a link, plus reposts in THE NET feed. Sharing your own business does not count.">Share Scoreboard</Title>
      <Flash sp={sp} />
      {!sb.ok ? <ApiNotice error={sb} /> : (<>
        {sb.data.mine ? <div className="grid g3" style={{ marginBottom: 20 }}><Stat n={sb.data.mine.given} label={`Shares you gave in ${sb.data.month}`} gold /><Stat n={sb.data.mine.membersFeatured} label="Members you featured" /><Stat n={sb.data.mine.received} label="Shares you received" gold /></div> : null}
        <div className="grid g2">
          <div className="panel"><h2>Leaders for {sb.data.month}</h2>{sb.data.leaders.length ? sb.data.leaders.map((l, i) => (
            <div key={l.businessId} className="row"><div><b>{i + 1}. {l.name}</b><div className="small muted">{l.membersFeatured} members featured · {l.received} received</div></div><b>{l.given}</b></div>
          )) : <p className="muted">No shares recorded this month.</p>}</div>
          {biz ? <Act path="/v1/spotlight/shares" back="/portal/scoreboard" className="panel"><h2>Record a share</h2><input type="hidden" name="businessId" value={biz.id} />
            <Pick label="Member you shared" name="featuredBusinessId" options={dir} required />
            <Pick label="Where" name="platform" options={[['linkedin', 'LinkedIn'], ['facebook', 'Facebook'], ['instagram', 'Instagram'], ['x', 'X'], ['tiktok', 'TikTok'], ['youtube', 'YouTube'], ['email', 'Email'], ['other', 'Other']]} required />
            <Field label="Link to your post" name="url" type="url" required placeholder="https://" /><Btn>Record share</Btn></Act> : null}
        </div></>)}
    </>
  );
}
