import {randomUUID} from 'node:crypto';
import {api} from '@/lib/api';
import {centralLocal} from '@/lib/central-time';
import {dateParts} from '@/lib/format';
import {Act,Btn,Field,Pick,Tag,human} from './Kit';
import {ApiNotice} from '@/components/Bits';
type Launch={id:string;businessId:string;businessName:string;kind:string;packageKey:string;title:string;address:string;details:string;preferredStart:string;preferredEnd:string;status:string;scheduledStart:string|null;scheduledEnd:string|null;coordinatorName:string|null;ambassadorId:string|null;ambassadorName:string|null;ambassadorResponse:string|null;decisionNote:string;eventId:string|null;revision:number;canManage:boolean;isAmbassador:boolean};
type Desk={canStaff:boolean;packages:{key:string;name:string;description:string}[];requests:Launch[];hasMore:boolean};
const route='/v1/events/launches';
const when=(d:string)=>{const p=dateParts(d,'America/Chicago');return p.long+' · '+p.time+' Central'};
function Revision({r,action}:{r:Launch;action:string}){return <><input type="hidden" name="revision:n" value={r.revision}/><input type="hidden" name="action" value={action}/></>}
export async function LaunchRequests({businessId,back,staff=false,offset=0,q=''}:{businessId?:string;back:string;staff?:boolean;offset?:number;q?:string}){
 const r=await api<Desk>(route+'?staff='+staff+'&offset='+offset);
 if(!r.ok)return <ApiNotice error={r}/>;
 const d=r.data;
 const a=staff?await api<{people:{id:string;name:string}[]}>(route+'/ambassadors?q='+encodeURIComponent(q.slice(0,100))):null;
 return <><section className="panel" data-testid="launch-desk"><h2>{staff?'Launch desk and staff calendar':'Celebrate your business'}</h2>
 <p>{staff?'Review requests, reserve a coordinator and invite an ambassador. Scheduled times use Central time.':'Request a grand opening, ribbon cutting or anniversary. THE NET team will review the requested package and confirm availability. A request is not a booking or purchase.'}</p>
 {d.canStaff&&!staff&&<a className="btn btn-line" href="/portal/admin?tab=launches">Staff launch calendar</a>}
 {businessId&&!staff&&<Act path={route} back={back}><input type="hidden" name="businessId" value={businessId}/><input type="hidden" name="clientKey" value={randomUUID()}/><Pick name="kind" label="Celebration type" required options={['grand_opening','ribbon_cutting','anniversary'].map(k=>[k,human(k)])}/><Field name="title" label="Business celebration title" required/><Field name="address" label="Location address" required/><div className="grid g2"><Field name="preferredStart:dt" label="Preferred start (Central)" type="datetime-local" required/><Field name="preferredEnd:dt" label="Preferred end (Central)" type="datetime-local" required/></div>
 <Pick name="packageKey" label="Requested launch package" options={d.packages.map(p=>[p.key,p.name])} required/>{d.packages.map(p=><p className="small muted" key={p.key}><b>{p.name}</b>: {p.description}</p>)}<Field name="details" label="Requested support and notes (shared with assigned team)" type="textarea"/><Btn>Submit launch request</Btn></Act>}
 {staff&&<form action="/portal/admin"><input type="hidden" name="tab" value="launches"/><Field name="q" label="Search eligible ambassadors" defaultValue={q}/><Btn kind="line">Search</Btn></form>}
 </section>
 {d.requests.length===0&&<p className="panel muted">No launch requests in this view.</p>}
 {d.requests.map(x=>{const actionPath=route+'/'+x.id+'/action',open=['submitted','scheduled'].includes(x.status);
 return <section className="panel" key={x.id} data-testid="launch-request"><div className="row"><h3>{x.title}</h3><Tag gold={x.status==='scheduled'}>{human(x.status)}</Tag></div>
 <p>{x.businessName} · {human(x.kind)} · {d.packages.find(p=>p.key===x.packageKey)?.name}</p><p>{x.address}</p><p className="small">Requested: {when(x.preferredStart)} to {when(x.preferredEnd)}</p>{x.scheduledStart&&x.scheduledEnd&&<p><b>Staff calendar:</b> {when(x.scheduledStart)} to {when(x.scheduledEnd)}</p>}
 <p>{x.details}</p>{x.coordinatorName&&<p>Coordinator: {x.coordinatorName}</p>}{x.ambassadorName&&<p>Ambassador: {x.ambassadorName} ({human(x.ambassadorResponse??'pending')})</p>}{x.decisionNote&&<p>{x.decisionNote}</p>}
 {x.eventId&&<p><a className="btn btn-line" href={'/portal/events?id='+x.eventId}>Open linked event</a> <span className="small muted">The draft is a member event: post it, invite members and add co-hosts in Events. Guests contact you to attend.</span></p>}
 {staff&&open&&<Act path={actionPath} back={back}><Revision r={x} action="schedule"/>{x.eventId&&<p className="small">The linked event locks the scheduled date; ambassador reassignment is still available.</p>}<div className="grid g2"><Field label="Confirmed start (Central)" name="scheduledStart:dt" type="datetime-local" required defaultValue={centralLocal(x.scheduledStart??x.preferredStart)}/><Field label="Confirmed end (Central)" name="scheduledEnd:dt" type="datetime-local" required defaultValue={centralLocal(x.scheduledEnd??x.preferredEnd)}/></div>
 <Pick name="ambassadorId" label="Member ambassador (optional)" options={(a?.ok?a.data.people:[]).map(p=>[p.id,p.name])} defaultValue={x.ambassadorId??undefined}/><Field label="Scheduling notes" name="note" defaultValue={x.decisionNote}/><Btn>{x.status==='scheduled'?'Reschedule / reassign':'Confirm schedule'}</Btn></Act>}
 {staff&&open&&<Act path={actionPath} back={back}><Revision r={x} action="decline"/><Field name="note" label="Reason for declining" required/><Btn kind="line">Decline request</Btn></Act>}
 {staff&&x.status==='scheduled'&&x.scheduledEnd&&Date.parse(x.scheduledEnd)<=Date.now()&&<Act path={actionPath} back={back}><Revision r={x} action="complete"/><Btn>Mark complete</Btn></Act>}
 {x.isAmbassador&&x.status==='scheduled'&&x.ambassadorResponse==='pending'&&<div className="row">{['accept_assignment','decline_assignment'].map(k=><Act path={actionPath} back={back} key={k}><Revision r={x} action={k}/><Btn kind={k==='accept_assignment'?'gold':'line'}>{human(k)}</Btn></Act>)}</div>}
 {!staff&&x.canManage&&open&&<>{x.status==='scheduled'&&!x.eventId&&<Act path={actionPath} back={back}><Revision r={x} action="create_event"/><Btn>Create linked event draft</Btn></Act>}<Act path={actionPath} back={back}><Revision r={x} action="cancel"/><Field name="note" label="Cancellation reason" required/><Btn kind="line">Cancel request</Btn></Act></>}
 </section>})}
 <div className="row">{offset>0&&<a className="btn btn-line" href={back+'&offset='+Math.max(0,offset-50)}>Previous</a>}{d.hasMore&&<a className="btn btn-line" href={back+'&offset='+(offset+50)}>Next</a>}</div>
 </>;
}
