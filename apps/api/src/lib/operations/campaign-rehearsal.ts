import {createHash} from 'node:crypto';
import {z} from 'zod';
import type {Tx} from '../../db.js';
import {bad} from '../errors.js';
import {nextWindow} from '../workflows/engine.js';

export const segmentSchema=z.discriminatedUnion('kind',[
 z.object({kind:z.literal('all')}),z.object({kind:z.literal('tag'),tag:z.string().trim().min(1).max(80)}),
 z.object({kind:z.literal('selected'),contactIds:z.array(z.string().uuid()).min(1).max(250)})
]);
export type Segment=z.infer<typeof segmentSchema>;
type Channel='email'|'sms';
export type Candidate={id:string;email:string|null;phone:string|null;email_ok:boolean;sms_ok:boolean;do_not_contact:boolean;archived_at:string|null;merged_into:string|null;time_zone:string|null;suppressed:boolean};
export type Sender={sender:string;address:string;start:number;end:number};
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
export type Planned={id:string;address:string;digest:string;at:Date};
export function planRecipients(rows:Candidate[],channel:Channel,sender:Sender,now:Date){
 const planned:Planned[]=[],excluded:Record<string,number>={}, seen=new Set<string>();
 const reject=(reason:string)=>{excluded[reason]=(excluded[reason]??0)+1};
 for(const c of [...rows].sort((a,b)=>a.id.localeCompare(b.id))){
  const address=channel==='email'?c.email?.trim().toLowerCase():c.phone?.trim();
  if(c.archived_at||c.merged_into){reject('inactive_contact');continue}
  if(c.do_not_contact||!(channel==='email'?c.email_ok:c.sms_ok)){reject('permission_missing');continue}
  if(!address||!(channel==='email'?/^[^\s@]+@[^\s@]+\.[^\s@]+$/:/^\+[1-9][0-9]{7,14}$/).test(address)){reject('invalid_destination');continue}
  if(c.suppressed){reject('suppressed');continue}
  let at=now;
  if(channel==='sms'){
   if(!c.time_zone){reject('timezone_required');continue}
   try{const fmt=new Intl.DateTimeFormat('en-US',{timeZone:c.time_zone,hourCycle:'h23',hour:'numeric'});
    // Use exact local hour; nextWindow's existing localParts maps 24 to 0.
    const open=Number(fmt.format(now))>=sender.start&&Number(fmt.format(now))<sender.end;
    if(!open){const n=nextWindow(now,c.time_zone,p=>p.h>=sender.start&&p.h<sender.end);if(!n){reject('no_text_window');continue}at=n}
   }catch{reject('timezone_required');continue}
  }
  const digest=hash(address);
  if(seen.has(digest)){reject('duplicate_destination');continue}
  seen.add(digest);planned.push({id:c.id,address,digest,at});
 }
 // A cryptographic digest binds the consented destination set and sender configuration.
 // Planned times may move forward as the preview is confirmed; quiet hours are recalculated then.
 const digest=hash(JSON.stringify({channel,sender,rows:planned.map(x=>[x.id,x.digest]),excluded:Object.entries(excluded).sort(),matched:rows.length}));
 return {planned,excluded,matched:rows.length,digest};
}
export async function previewRecipients(t:Tx,businessId:string,channel:Channel,segment:Segment,now=new Date()){
 const s=(await t.query(`select b.display_name,c.sender_name,c.mailing_address,coalesce(c.sms_start_hour,8) start,coalesce(c.sms_end_hour,21) "end"
 from businesses b left join crm_settings c on c.business_id=b.id where b.id=$1`,[businessId])).rows[0];
 if(!s)throw bad('business_missing');
 const sender:Sender={sender:s.sender_name?.trim()||s.display_name,address:s.mailing_address?.trim()||'',start:Number(s.start),end:Number(s.end)};
 if(channel==='email'&&!sender.address)throw bad('sender_postal_address_missing','Set a sender mailing address in CRM settings before rehearsing email.');
 if(!sender.sender||sender.start<8||sender.end>21||sender.end<=sender.start)throw bad('invalid_sender_settings');
 const where=segment.kind==='tag'?'and $3=any(c.tags)':segment.kind==='selected'?'and c.id=any($3::uuid[])':'';
 const args:unknown[]=[businessId,channel];if(segment.kind==='tag')args.push(segment.tag);if(segment.kind==='selected')args.push([...new Set(segment.contactIds)]);
 const rows=(await t.query(`select c.id,c.email,c.phone,c.email_ok,c.sms_ok,c.do_not_contact,c.archived_at,c.merged_into,c.time_zone,
 app.is_suppressed(case when $2='email' then lower(c.email::text) else c.phone end,$2) suppressed
 from crm_contacts c where c.business_id=$1 and c.archived_at is null and c.merged_into is null ${where}
 order by c.id limit 251 for share of c`,args)).rows as Candidate[];
 if(rows.length>250)throw bad('segment_too_large','Select a tag or up to 250 contacts per rehearsal. No contacts were queued.');
 if(segment.kind==='selected'&&rows.length!==new Set(segment.contactIds).size)throw bad('contact_not_available','A selected contact is not available in this business.');
 return {...planRecipients(rows,channel,sender,now),sender};
}
