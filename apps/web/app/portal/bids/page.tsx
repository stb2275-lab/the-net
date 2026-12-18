import { api } from '@/lib/api';
import { portalContext, type SP } from '@/lib/portal';
import { dateParts, money } from '@/lib/format';
import { Title, Stat } from '@/components/portal/Title';
import { ApiNotice, Empty } from '@/components/Bits';
import { Act, Btn, Field, Pick, Flash, Tag, Tabs, human } from '@/components/portal/Kit';

type Bid = { id: string; title: string; agency: string; level: string; solicitationNo: string | null; sourceUrl: string | null; naics: string | null; setAside: string | null; dueAt: string | null;
  questionsDueAt: string | null; estValueCents: number | null; status: string; awardValueCents: number | null; notes: string | null; checklist: { label: string; done: boolean }[]; sourceCheckedAt: string | null };
const LEVELS: [string, string][] = [['federal', 'Federal'], ['state', 'State'], ['county', 'County'], ['city', 'City'], ['school_district', 'School district'], ['transit', 'Transit authority'], ['other', 'Other']];
const SET: [string, string][] = [['none', 'None'], ['small_business', 'Small business'], ['8a', '8(a)'], ['hubzone', 'HUBZone'], ['wosb', 'WOSB'], ['edwosb', 'EDWOSB'], ['sdvosb', 'SDVOSB'], ['vosb', 'VOSB'],
  ['hub_texas', 'Texas HUB'], ['mbe', 'MBE'], ['wbe', 'WBE'], ['dbe', 'DBE'], ['other', 'Other']];
const STATUS: [string, string][] = [['watching', 'Watching'], ['preparing', 'Preparing'], ['submitted', 'Submitted'], ['awarded', 'Awarded'], ['not_awarded', 'Not awarded'], ['no_bid', 'Decided not to bid'], ['canceled', 'Canceled by agency']];
const SOURCES: [string, string][] = [['https://sam.gov/search/?index=opp', 'SAM.gov contract opportunities (federal)'], ['https://www.comptroller.texas.gov/purchasing/vendor/information.php', 'Texas Comptroller, selling to the state and the ESBD'],
  ['https://dallascityhall.com/departments/procurement', 'City of Dallas, Office of Procurement Services'], ['https://fortworthtexas.gov/departments/finance/purchasing/bids-current', 'City of Fort Worth, current bids'],
  ['https://www.dallascounty.org/departments/purchasing/currentbids.php', 'Dallas County, bidding opportunities'], ['https://www.tarrantcounty.com/en/purchasing/how-to-do-business.html', 'Tarrant County, how to do business']];

export default async function Bids({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const { biz } = await portalContext('/portal/bids');
  if (!biz) return <><Title>Government bids</Title><Empty title="Add your business first" action={{ href: '/join', label: 'Apply for membership' }}>Bids are tracked for a member business.</Empty></>;
  const tab = sp.tab ?? 'open';
  const back = `/portal/bids?tab=${tab}`;
  const r = await api<{ bids: Bid[]; checklistItems: string[] }>(`/v1/ecosystem/bids?businessId=${biz.id}`);
  if (!r.ok) return <><Title>Government bids</Title><ApiNotice error={r} /></>;
  const open = r.data.bids.filter(b => ['watching', 'preparing'].includes(b.status));
  const shown = tab === 'open' ? open : tab === 'closed' ? r.data.bids.filter(b => !['watching', 'preparing'].includes(b.status)) : [];
  const won = r.data.bids.filter(b => b.status === 'awarded');
  return (
    <>
      <Title sub={`Private to your business. Track public contract opportunities from first look to award. Opportunities are entered by you from the official sources below.`}>Government bids</Title>
      <Flash sp={sp} />
      <div className="grid g4" style={{ marginBottom: 18 }}>
        <Stat n={open.length} label="Open pursuits" gold />
        <Stat n={open.filter(b => b.dueAt && new Date(b.dueAt).getTime() - Date.now() < 14 * 864e5).length} label="Due in the next 14 days" />
        <Stat n={won.length} label="Awarded" gold />
        <Stat n={won.length ? money(won.reduce((s, b) => s + (b.awardValueCents ?? 0), 0)) : '—'} label="Awarded value (entered)" />
      </div>
      <Tabs base="/portal/bids" current={tab} tabs={[['open', 'Open pursuits'], ['closed', 'Closed'], ['add', 'Add an opportunity'], ['sources', 'Where to find bids']]} />
      {tab === 'add' && (
        <Act path="/v1/ecosystem/bids" back={back} next="/portal/bids?tab=open" className="panel"><h2>Add an opportunity</h2><input type="hidden" name="businessId" value={biz.id} />
          <div className="grid g2"><Field label="Title" name="title" required /><Field label="Agency" name="agency" required /></div>
          <div className="grid g3"><Pick label="Level" name="level" options={LEVELS} required /><Field label="Solicitation number" name="solicitationNo" /><Field label="NAICS code" name="naics" /></div>
          <div className="grid g3"><Pick label="Set-aside" name="setAside" options={SET} /><Field label="Response due (Central)" name="dueAt:dt" type="datetime-local" /><Field label="Questions due (Central)" name="questionsDueAt:dt" type="datetime-local" /></div>
          <div className="grid g2"><Field label="Link to the solicitation (https)" name="sourceUrl" type="url" /><Field label="Estimated value in dollars" name="estValueCents:c" /></div>
          <Field label="Notes" name="notes" type="textarea" rows={3} /><Btn>Save opportunity</Btn></Act>)}
      {tab === 'sources' && <div className="panel"><h2>Official sources</h2>{SOURCES.map(([u, l]) => <div key={u} className="row"><b>{l}</b><a className="btn btn-line" href={u} target="_blank" rel="noopener noreferrer">Open</a></div>)}
        <p className="small muted">Automatic search of SAM.gov needs a SAM.gov API key and the hosted platform. Until then, copy the details of an opportunity into Add an opportunity.</p></div>}
      {(tab === 'open' || tab === 'closed') && (!shown.length ? <Empty title={tab === 'open' ? 'No open pursuits' : 'Nothing closed yet'} action={tab === 'open' ? { href: '/portal/bids?tab=add', label: 'Add an opportunity' } : undefined} /> : shown.map(b => (
        <div key={b.id} className="panel"><h3>{b.title} <Tag gold>{human(STATUS.find(s => s[0] === b.status)?.[1] ?? b.status)}</Tag></h3>
          <div className="small muted">{b.agency} · {LEVELS.find(l => l[0] === b.level)?.[1]}{b.solicitationNo ? ` · ${b.solicitationNo}` : ''}{b.naics ? ` · NAICS ${b.naics}` : ''}{b.setAside && b.setAside !== 'none' ? ` · ${SET.find(s => s[0] === b.setAside)?.[1]}` : ''}</div>
          <div className="small">{b.dueAt ? `Response due ${dateParts(b.dueAt).long} ${dateParts(b.dueAt).time}` : 'No due date entered'}{b.questionsDueAt ? ` · questions due ${dateParts(b.questionsDueAt).long}` : ''}{b.estValueCents != null ? ` · estimated ${money(b.estValueCents)}` : ''}{b.awardValueCents != null ? ` · awarded ${money(b.awardValueCents)}` : ''}</div>
          {b.sourceUrl ? <div className="small" data-testid="bid-source"><a href={b.sourceUrl} target="_blank" rel="noopener noreferrer">Open the solicitation</a>
            {' · '}{b.sourceCheckedAt ? `Official source checked ${dateParts(b.sourceCheckedAt).full} ${dateParts(b.sourceCheckedAt).time}` : 'Official source not yet checked'}
            {' '}<Act inline path={`/v1/ecosystem/bids/${b.id}`} back={back}><input type="hidden" name="sourceChecked:b" value="true" /><Btn kind="line">I checked the source today</Btn></Act></div> : null}
          {b.notes ? <p className="small">{b.notes}</p> : null}
          <Act path={`/v1/ecosystem/bids/${b.id}`} back={back}>
            <input type="hidden" name="done:a" value="none" /><div className="checks">{b.checklist.map(c => <label key={c.label} className="small chk"><input type="checkbox" name="done:a" value={c.label} defaultChecked={c.done} /> {c.label}</label>)}</div>
            <div className="grid g3"><Pick label="Status" name="status" options={STATUS} required defaultValue={b.status} /><Field label="Award amount in dollars (if awarded)" name="awardValueCents:c" /><div style={{ alignSelf: 'end' }}><Btn kind="line">Update</Btn></div></div>
          </Act>
        </div>)))}
    </>
  );
}
