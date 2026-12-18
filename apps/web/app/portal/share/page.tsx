import Link from 'next/link';
import { api } from '@/lib/api';
import { tagList } from '@/lib/handles';
import { portalContext, type SP } from '@/lib/portal';
import { Title } from '@/components/portal/Title';
import { ApiNotice } from '@/components/Bits';
import { Act, Btn, Field, Flash, Hidden, Pick, Tag, human } from '@/components/portal/Kit';
import { ShareKit } from './ShareKit';

// S-14 Share Kit: approved items about member businesses, ready to share on the member's own accounts. Three separate counts: kit buttons used
// (intent), posts the member confirms with the public link, and clicks on the member's tracked link.
const PLATFORMS: [string, string][] = [['linkedin', 'LinkedIn'], ['facebook', 'Facebook'], ['instagram', 'Instagram'], ['x', 'X'], ['tiktok', 'TikTok'], ['youtube', 'YouTube'], ['email', 'Email'], ['other', 'Other']];

export default async function Share({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const { biz } = await portalContext('/portal/share');
  if (!biz) return <><Title>Share Kit</Title><div className="panel"><p className="muted">The share kit belongs to a member business.</p></div></>;
  const r = await api<{ items: any[] }>(`/v1/share-kit/items?businessId=${biz.id}`);
  const back = '/portal/share';
  return (
    <>
      <Title sub="Approved spotlight material about member businesses. Copy the caption or link, download the asset, or share it on your own account. THE NET never posts for you and never asks for social passwords. Sharing is always your choice.">Share Kit</Title>
      <p className="small" data-testid="share-scoreboard-link">Shares you make here count on the <Link href="/portal/scoreboard">Share Scoreboard</Link>.</p>
      <Flash sp={sp} />
      {!r.ok ? <ApiNotice error={r} /> : r.data.items.length ? r.data.items.map(i => (
        <div key={i.id} className="panel"><h2>{i.title}</h2>
          <p className="small muted">{i.own ? 'About your business' : `About ${i.business.name}`} · <Tag>{human(i.kind)}</Tag></p>
          {i.caption ? <p>{i.caption}</p> : null}
          {!i.own && tagList(i.business.socialHandles).length ? <p className="small" data-testid="tag-handles">Tag {i.business.name}: {tagList(i.business.socialHandles).map(x => `${x.label} ${x.tag}`).join(' · ')}. Copy caption includes these tags.</p> : null}
          <ShareKit itemId={i.id} businessId={biz.id} title={i.title} caption={withTags(i.caption ?? i.title, i.own ? null : i.business.socialHandles)} assetUrl={i.assetUrl} link={i.trackedLink} />
          <p className="small"><b>{i.counts.intents}</b> kit uses · <b>{i.counts.confirmedPosts}</b> confirmed posts · <b>{i.counts.trackedClicks}</b> tracked clicks
            <span className="muted">{i.own ? ' (all members)' : ' (your business)'}</span></p>
          {!i.own ? <details><summary className="small">I posted it</summary>
            <Act path="/v1/spotlight/shares" back={back}><Hidden name="businessId" value={biz.id} /><Hidden name="featuredBusinessId" value={i.business.id} /><Hidden name="itemId" value={i.id} />
              <div className="grid g2"><Pick label="Where you posted" name="platform" options={PLATFORMS} required /><Field label="Public link to your post" name="url" type="url" required /></div>
              <Btn kind="line">Record my post</Btn></Act></details>
            : <details><summary className="small">Withdraw permission</summary>
              <Act path={`/v1/share-kit/items/${i.id}/withdraw`} back={back}><p className="small">Members can no longer share this item, its links stop working, and it leaves the library and the Event Gallery.</p>
                <Field label="Reason (optional)" name="reason" /><Btn kind="quiet">Withdraw</Btn></Act></details>}
        </div>)) : <div className="panel"><p className="muted">No approved items to share yet. Items appear here once the featured business approves them in the Content Library.</p></div>}
    </>
  );
}

// RR-163: the copied caption ends with the featured business's tags, so the post reaches the right accounts.
function withTags(caption: string, handles: Record<string, string> | null) {
  const t = tagList(handles); return t.length ? `${caption}\n\n${t.map(x => `${x.label} ${x.tag}`).join(' · ')}` : caption;
}
