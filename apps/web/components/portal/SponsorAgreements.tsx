import { api } from '@/lib/api';
import { money } from '@/lib/format';
import { ApiNotice } from '@/components/Bits';
import { Act, Btn, Check, Field, Pick, Tag, human } from './Kit';

type Agreement = {id:string;applicationId:string;businessId:string;business:string;tier:string;startsOn:string;endsOn:string;amountCents:number;currency:string;slot:string;exclusive:boolean;terms:string;status:string;acceptedAt:string|null;paidAt:string|null;paidReference:string|null;activatedAt:string|null;endedAt:string|null;endReason:string|null;renewalDue:boolean;applicationStatus:string;deliverables:{id:string;label:string;completedAt:string|null;evidence:string|null}[]};
type AgreementList = {agreements:Agreement[];nextOffset:number|null;renewalDays?:number};
const base='/v1/spotlight/sponsors/agreements';
const slots:[string,string][]=[['network','Network-wide recognition'],['home','Home page'],['feed','Community feed'],['events','Events'],['directory_footer','Directory footer'],['newsletter','Newsletter'],['spotlight','Spotlight pages'],['communities','Industry community pages'],['products','Products and services page']];

export async function SponsorAgreements({businessId,canAccept=false,offset=0,back,live=false}:{businessId?:string;canAccept?:boolean;offset?:number;back:string;live?:boolean}) {
 const admin=!businessId;
 const qs=new URLSearchParams({offset:String(offset)}); if(businessId)qs.set('businessId',businessId);
 const [result,apps]=await Promise.all([api<AgreementList>(base+'?'+qs),admin?api<{applications:{id:string;business:string;tier:string;status:string}[]}>('/v1/spotlight/sponsors/applications'):null]);
 if(!result.ok)return <ApiNotice error={result}/>;
 const agreements=result.data.agreements,approved=apps?.ok?apps.data.applications.filter(a=>a.status==='approved'):[];
 return <section style={{marginTop:20}}>
  <h2>{admin?'Sponsorship agreement desk':'Your sponsorship terms'}</h2>
  {!admin&&<p data-testid="sponsor-live-status"><b>{live&&!agreements.some(a=>a.status==='active')&&agreements.length?'Your sponsorship is not showing publicly right now: your latest terms are not active.':live?'Your sponsorship is live on the Sponsors page.':'Your sponsorship is not showing publicly right now.'}</b></p>}
  <p className="muted">{admin?'Fixed terms, dates, placement and deliverables for approved sponsors. Once a sponsor has terms here, it shows publicly only while those terms are active. This desk records payments received outside THE NET and takes no card payment.'
    :'Fixed terms for each period, with dates, placement and deliverables, are sent by the network office here. Once you have terms here, your sponsorship shows publicly only while they are active.'}</p>
  {admin&&approved.length>0&&<Act path={base} back={back} className="panel"><h3>Offer a new agreement or renewal</h3>
    <Pick label="Approved application" name="applicationId" required options={approved.map(a=>[a.id,a.business+' · '+a.tier])}/>
    <div className="grid g3"><Field label="Start date" name="startsOn" type="date" required/><Field label="End date" name="endsOn" type="date" required/><Field label="Total for this term (USD)" name="amountCents:c" type="number" min={0} max={1000000000} step="0.01" required/></div>
    <Pick label="Recognition placement" name="slot" options={slots} required/><Check label="Exclusive placement during these dates" name="exclusive:b"/>
    <Field label="Agreement terms, payment arrangement and end conditions" name="terms" type="textarea" rows={5} required/>
    <Field label="Deliverables, separated by commas" name="deliverables:a" required/>
    <p className="small muted">The amount is the exact full-term total, not a recurring charge. The business owner must accept the immutable offer. Only externally received payments may be recorded.</p><Btn>Send agreement for acceptance</Btn>
  </Act>}
  {admin&&apps&&!apps.ok&&<ApiNotice error={apps}/>}
  {!agreements.length&&<div className="panel"><p className="muted">{admin?(approved.length?'No agreements offered yet.':'No agreements offered yet. Approve a sponsor application before offering terms.'):(live?'No terms yet. Your approved application covers your sponsorship until the office sends terms for a period.':'After your application is approved, the network office can send you terms here.')}</p></div>}
  <div className="grid g2" style={{marginTop:12,alignItems:'start'}}>
  {agreements.map(g=><article key={g.id} className="panel">
   <div className="row"><h3>{admin?g.business+' · ':''}{g.tier}</h3><Tag gold={g.status==='active'}>{human(g.status)}</Tag></div>
   {g.renewalDue&&<p className="flash ok" role="status">Renewal due within {result.data.renewalDays??60} days. {admin?'Offer new dates above.':'Contact the office for renewal terms.'}</p>}
   <div className="grid g2"><div><div className="small muted">Total term amount</div><b>{money(g.amountCents)}</b></div><div><div className="small muted">Term</div><b>{g.startsOn} to {g.endsOn}</b></div><div><div className="small muted">Placement</div>{slots.find(s=>s[0]===g.slot)?.[1]??human(g.slot)}{g.exclusive?' · Exclusive':''}</div><div><div className="small muted">Payment record</div>{g.amountCents===0?'No payment due':g.paidAt?'External receipt recorded':'Not recorded'}</div></div>
   <h4>Agreed offer</h4><p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{g.terms}</p>
   {g.acceptedAt&&<p className="small muted">Accepted {new Date(g.acceptedAt).toLocaleDateString('en-US')}</p>}
   {g.paidReference&&<p className="small">External receipt reference: {g.paidReference}</p>}
   {g.endReason&&<p className="small">Closed: {g.endReason}</p>}
   <h4>Deliverables</h4>
   {g.deliverables.map(d=><div className="row" key={d.id} style={{display:'block'}}><b>{d.label}</b> <Tag gold={!!d.completedAt}>{d.completedAt?'Complete':'Pending'}</Tag>{d.evidence&&<p className="small" style={{overflowWrap:'anywhere'}}>{d.evidence}</p>}
    {admin&&!d.completedAt&&['active','ended'].includes(g.status)&&<Act path={base+'/'+g.id+'/deliverables/'+d.id} back={back}><Field label="Completion record or evidence reference" name="evidence" required/><Btn kind="line">Record fulfillment</Btn></Act>}
   </div>)}
   {!admin&&canAccept&&g.status==='offered'&&g.applicationStatus==='approved'&&<>
    <Act path={base+'/'+g.id+'/respond'} back={back}><input type="hidden" name="decision" value="accept"/><label className="small chk"><input required type="checkbox" name="attest:b"/> I am authorized to accept these exact terms and consent to sponsor recognition after activation.</label><Btn>Accept agreement</Btn></Act>
    <Act path={base+'/'+g.id+'/respond'} back={back}><input type="hidden" name="decision" value="decline"/><Btn kind="line">Decline offer</Btn></Act>
   </>}
   {admin&&g.status==='accepted'&&g.applicationStatus==='approved'&&<>
    {g.amountCents>0&&!g.paidAt?<Act path={base+'/'+g.id+'/receipt'} back={back}><h4>Record external receipt</h4><Field label="Receipt reference (not card information)" name="reference" required/><input type="hidden" name="amountCents:n" value={g.amountCents}/><label className="small chk"><input type="checkbox" name="confirmed:b" required/> I verified receipt of exactly {money(g.amountCents)} outside THE NET.</label><Btn kind="line">Record verified receipt</Btn></Act>:
    <Act path={base+'/'+g.id+'/activate'} back={back} ok="sponsorActivated"><label className="small chk"><input type="checkbox" name="confirmed:b" required/> Authorize publication during the agreed dates.</label><p className="small muted" data-testid="sp-activate-membership">The package includes membership. If this business has no paid membership, activating starts one that runs through the last day of the agreement.</p><Btn>Activate sponsorship</Btn></Act>}
   </>}
   {admin&&['offered','accepted','active'].includes(g.status)&&<Act path={base+'/'+g.id+'/end'} back={back}><Field label="Reason for closing this agreement" name="reason" required/><p className="muted small">Closing removes this agreement from public recognition. It does not make a refund or move funds.</p><Btn kind="line">{g.status==='active'?'End agreement':'Cancel agreement'}</Btn></Act>}
  </article>)}
  </div>
  <nav className="chips" aria-label="Agreement pages">{offset>0&&<a className="chip" href={back+(back.includes('?')?'&':'?')+'offset='+Math.max(0,offset-50)}>Previous</a>}{result.data.nextOffset!==null&&<a className="chip" href={back+(back.includes('?')?'&':'?')+'offset='+result.data.nextOffset}>Next</a>}</nav>
 </section>;
}

const STAGE_NAMES:Record<string,string>={inquiry:'Inquiry',conversation:'Conversation',proposal_sent:'Proposal sent',prospecting:'Applied',agreement:'Agreement sent',signed:'Signed',offer:'Terms offered',accepted:'Accepted, awaiting activation',active:'Active',renewal:'Renewal due',renewed:'Renewed',ended:'Lapsed or ended',declined:'Declined'};
type Pipeline={renewalDays?:number;stages:{key:string;items:{inquiryId?:string;applicationId:string|null;businessId:string|null;business:string;tier:string|null;manager?:string|null;agreementStatus:string|null;amountCents:number|null;paid:boolean;endsOn:string|null}[]}[]};
/** Staff pipeline: every sponsor application in exactly one stage. */
export async function SponsorPipeline({office}:{office:string}) {
 const r=await api<Pipeline>('/v1/spotlight/sponsors/pipeline');
 if(!r.ok)return <ApiNotice error={r}/>;
 return <section className="panel" style={{marginTop:20}} aria-label="Sponsor pipeline"><h2>Sponsor pipeline</h2>
  <div className="grid g4">{r.data.stages.map(s=><div key={s.key} data-stage={s.key}><h3 className="small">{s.key==='renewal'?`Renewal due in ${r.data.renewalDays??60} days`:STAGE_NAMES[s.key]??human(s.key)} <Tag>{String(s.items.length)}</Tag></h3>
   {s.items.length?s.items.map(i=>i.inquiryId?<div key={i.inquiryId} className="small"><a href={office+'#inquiries'}>{i.business}</a>{i.tier?' · '+i.tier:''}{i.manager?' · '+i.manager:''}</div>:<div key={i.applicationId} className="small"><a href={office+'&app='+i.applicationId}>{i.business}</a> · {i.tier}{i.amountCents!=null?' · '+money(i.amountCents):''}{i.endsOn?' · ends '+i.endsOn:''}{i.manager?' · '+i.manager:''}{s.key!=='prospecting'&&s.key!=='declined'?<> · <a href={'/portal/governance?tab=ads&report='+i.businessId} data-testid="sponsor-results-link">Results</a> · <a href={office+'&rel='+i.businessId+'#relationship'} data-testid="sponsor-rel-link">Relationship</a></>:null}</div>):<p className="small muted">None</p>}</div>)}</div>
 </section>;
}

// RR-132 (S25-0631; matching member app R-134): the office's renewal notice settings. Notices are in-app only.
type RS={enabled:boolean;firstDays:number;secondDays:number;notifySponsor:boolean};
export async function SponsorRenewalSettings({back}:{back:string}) {
 const r=await api<RS>('/v1/spotlight/sponsors/renewal-settings');
 if(!r.ok)return <ApiNotice error={r}/>;
 const s=r.data;
 return <div data-testid="sponsor-renewal-settings"><Act path="/v1/spotlight/sponsors/renewal-settings" method="PUT" back={back} className="panel" bools={['enabled','notifySponsor']}>
  <h2>Renewal notices</h2>
  <p className="small muted" data-testid="sponsor-renewal-summary">{s.enabled?`On. First notice ${s.firstDays} days before the end date${s.secondDays?`, second notice ${s.secondDays} days before`:', no second notice'}. ${s.notifySponsor?'The sponsor business is told too.':'Only the office is told.'}`:'Off. No renewal notices are sent.'} Notices appear in THE NET only; no email or text is sent. The pipeline's renewal list uses the first notice window.</p>
  <Check label="Send renewal notices" name="enabled:b" checked={s.enabled}/>
  <div className="grid g2"><Field label="First notice, days before the end date (1 to 180)" name="firstDays:n" type="number" min={1} max={180} defaultValue={s.firstDays} required/>
   <Field label="Second notice, days before the end date (0 for none)" name="secondDays:n" type="number" min={0} max={179} defaultValue={s.secondDays} required/></div>
  <Check label="Also tell the sponsor's business" name="notifySponsor:b" checked={s.notifySponsor}/>
  <Btn>Save renewal notices</Btn>
 </Act></div>;
}
// The sponsor business's own renewal notices, for Home.
export async function SponsorRenewalNotice({businessId}:{businessId:string}) {
 const r=await api<{notices:{agreementId:string;text:string;daysLeft:number}[]}>(`/v1/spotlight/sponsors/renewal-notices?businessId=${businessId}`);
 if(!r.ok||!r.data.notices.length)return null;
 return <>{r.data.notices.map(n=><div key={n.agreementId} className="notice" data-testid="sponsor-renewal-notice" style={{marginBottom:20}}>{n.text} {n.daysLeft===0?'Today is the last day.':`${n.daysLeft} day${n.daysLeft===1?'':'s'} left.`} <a href="/portal/sponsors">Sponsorship</a></div>)}</>;
}
