import { api } from '@/lib/api';
import { Act,Btn,Field,Pick,Tag } from '@/components/portal/Kit';
import { ApiNotice } from '@/components/Bits';
type TextTest={id:string;topic:string;body:string|null;matching:number;eligible:number;recordedAt:string|null;createdAt:string;scheduledAt:string|null;cancelledAt:string|null;canManage:boolean};
type Options={industries:{id:number;name:string}[];chapters:{id:string;name:string}[];types:{id:string;name:string}[];events?:{id:string;title:string;startsAt:string}[]};
const back='/portal/crm?tab=texts';
export async function TextTab({options}:{options:Options}) {
  const data=await api<{mode:string;tests:TextTest[]}>('/v1/admin-messages/text/tests');
  if(!data.ok) return <ApiNotice error={data}/>;
  return <><Act className="panel" path="/v1/admin-messages/text/preview" back={back}>
    <h2>Member text preview <Tag gold>Test only</Tag></h2><p className="small muted">No SMS leaves THE NET. You can create a scheduled rehearsal, then manually record it when due. No automatic dispatch or provider is used. Only members with a verified mobile number, current topic permission and no suppression count as eligible. Live texting requires separately configured verification, a provider and delivery controls.</p>
    <Pick label="Topic" name="topic" required options={ [['updates','Network updates'],['events','Event alerts']] }/>
    <Pick label="Audience" name="audience.kind" required options={ [['all','All approved members'],['event','People registered for an event'],['industry','Industry'],['chapter','Chapter'],['type','Membership type'],['complimentary','Complimentary']] }/>
    <div className="grid g3"><Pick label="Industry (if selected)" name="audience.industryId:n" options={options.industries.map(i=>[String(i.id),i.name])}/><Pick label="Chapter (if selected)" name="audience.chapterId" options={options.chapters.map(c=>[c.id,c.name])}/><Pick label="Membership (if selected)" name="audience.planId" options={options.types.map(c=>[c.id,c.name])}/></div>
    <Pick label="Upcoming event (if selected)" name="audience.eventId" options={(options.events??[]).map(e=>[e.id,`${e.title}, ${new Date(e.startsAt).toLocaleDateString('en-US',{timeZone:'America/Chicago',month:'short',day:'numeric'})}`])}/>
    <label className="small" style={{display:'block',margin:'4px 0 10px'}}><input type="checkbox" name="audience.goingOnly:b"/> Only people Going (leave out the waitlist)</label>
    <Field label="Text (up to 480 characters)" name="body" type="textarea" required/><Field label="Optional scheduled rehearsal (Central, 8 AM–8 PM)" name="scheduledAt:dt" type="datetime-local"/><Btn>Create preview</Btn></Act>
    <div className="panel"><h2>Text test history</h2>{data.data.tests.length?data.data.tests.map(t=><div key={t.id} className="row"><div><b>{t.topic==='events'?'Event alert':'Network update'}</b><div>{t.body}</div><p className="small muted">{t.matching} matched · {t.eligible} eligible · {t.matching-t.eligible} excluded · 0 sent</p></div><div>{t.scheduledAt&&<p className="small muted">Scheduled {new Date(t.scheduledAt).toLocaleString('en-US',{timeZone:'America/Chicago'})} Central</p>}{t.cancelledAt?<Tag>Cancelled</Tag>:t.recordedAt?<Tag>Test recorded</Tag>:<>{t.eligible===0?<Tag>No eligible recipients</Tag>:t.canManage&&(!t.scheduledAt||new Date(t.scheduledAt).getTime()<=Date.now())?<Act path={'/v1/admin-messages/text/tests/'+t.id+'/record'} back={back}><Btn>Record test</Btn></Act>:<Tag>Pending rehearsal</Tag>}{t.canManage&&<Act path={'/v1/admin-messages/text/tests/'+t.id+'/cancel'} back={back}><Btn kind="line">Cancel preview</Btn></Act>}</>}</div></div>):<p>No previews created.</p>}</div></>;
}
