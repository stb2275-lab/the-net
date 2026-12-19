// Member texts in test mode (MT-0035 to MT-0040), ported from the V8 engineering source test. Nothing is ever delivered: no outbound sms rows.
import { beforeAll,afterAll,describe,it,expect } from 'vitest';
import { memberTextWindowOpen } from '../src/lib/member-text-schedule.js';
import { makeApp,makeAdmin,makeActiveMember,register,type TestApp,type User } from './helpers.js';
let t:TestApp;let admin:User;let a:Awaited<ReturnType<typeof makeActiveMember>>;let b:typeof a;let outsider:User;
const inj=(u:User,method:string,url:string,payload?:unknown)=>t.app.inject({method:method as any, url,headers:u.auth,payload:payload as any});
beforeAll(async()=>{t=await makeApp();admin=await makeAdmin(t,'membership_admin');a=await makeActiveMember(t,admin,'Texts Alpha');b=await makeActiveMember(t,admin,'Texts Beta');outsider=await register(t,'Texts Outsider');});
afterAll(async()=>{await t.db.system(s=>s.query("delete from suppressions where address in ('+12125550101','+12125550102')"));await t.app.close();await t.db.close();});
describe('member text safety',()=>{
  const pref='/v1/admin-messages/text/preferences',base='/v1/admin-messages/text';
  const payload=()=>({topic:'events',body:'Reminder: networking event',audience:{kind:'chosen',businessIds:[a.business.id,b.business.id]}});
  it('requires a verified number and uses explicit topic consent',async()=>{
    expect((await inj(a.user,'PUT',pref,{updates:true,events:true})).statusCode).toBe(400);
    await t.db.system(s=>s.query('update users set phone_e164=$2,phone_verified_at=now() where id=$1',[a.user.id,'+12125550101']));
    await t.db.system(s=>s.query('update users set phone_e164=$2,phone_verified_at=now() where id=$1',[b.user.id,'+12125550102']));
    expect((await inj(a.user,'PUT',pref,{updates:false,events:true})).statusCode).toBe(200);
    expect((await inj(b.user,'PUT',pref,{updates:true,events:false})).statusCode).toBe(200);
    expect((await inj(a.user,'GET',pref)).json()).toMatchObject({verified:true,events:true,updates:false,maskedPhone:'•••0101'});
    expect((await inj(outsider,'POST',base+'/preview',payload())).statusCode).toBe(403);
    const p=await inj(admin,'POST',base+'/preview',payload());
    expect(p.statusCode,p.body).toBe(201);
    expect(p.json()).toMatchObject({matching:2,eligible:1,excluded:1,sent:0,mode:'test_only'});
    expect(p.body).not.toContain('+12125550101');
    const r=await inj(admin,'POST',base+'/tests/'+p.json().id+'/record');
    expect(r.statusCode,r.body).toBe(200);
    expect(r.json()).toMatchObject({eligible:1,sent:0});
    expect((await inj(admin,'POST',base+'/tests/'+p.json().id+'/record')).json()).toMatchObject({sent:0});
    const sent=await t.db.system(s=>s.query("select count(*)::int n from outbound_messages where channel='sms' and user_id=any($1::uuid[])",[[a.user.id,b.user.id]]));
    expect(sent.rows[0].n).toBe(0);
  });
  it('schedules and cancels member text rehearsals with Central quiet-hour limits and due-time checks',async()=>{
    expect(memberTextWindowOpen(new Date('2027-01-01T13:59:00Z'))).toBe(false);
    expect(memberTextWindowOpen(new Date('2027-01-01T14:00:00Z'))).toBe(true);
    expect(memberTextWindowOpen(new Date('2027-07-01T01:00:00Z'))).toBe(false);
    const day=new Date(Date.now()+2*864e5).toISOString().slice(0,10);
    const scheduledAt=day+'T16:00:00.000Z';
    const quiet=await inj(admin,'POST',base+'/preview',{...payload(),scheduledAt:day+'T05:00:00.000Z'});
    expect(quiet.statusCode,quiet.body).toBe(400);
    expect(quiet.json().error).toBe('quiet_hours');
    const p=await inj(admin,'POST',base+'/preview',{...payload(),scheduledAt});
    expect(p.statusCode,p.body).toBe(201);const id=p.json().id;
    expect(p.json()).toMatchObject({scheduledAt,timeZone:'America/Chicago',eligible:1,sent:0});
    expect((await inj(admin,'POST',base+'/tests/'+id+'/record')).json().error).toBe('not_due');
    expect((await inj(outsider,'POST',base+'/tests/'+id+'/cancel')).statusCode).toBe(403);
    const c=await inj(admin,'POST',base+'/tests/'+id+'/cancel');
    expect(c.json()).toMatchObject({cancelled:true,sent:0});
    expect((await inj(admin,'POST',base+'/tests/'+id+'/cancel')).statusCode).toBe(200);
    expect((await inj(admin,'POST',base+'/tests/'+id+'/record')).json().error).toBe('cancelled');
    const history=(await inj(admin,'GET',base+'/tests')).json().tests.find((x:any)=>x.id===id);
    expect(history.scheduledAt).toBe(scheduledAt);expect(history.cancelledAt).toBeTruthy();
    const due=(await inj(admin,'POST',base+'/preview',{...payload(),scheduledAt})).json();
    // Disposable fixture moves the rehearsal due date into the past; a rehearsal never sends.
    await t.db.system(s=>s.query("update member_text_tests set scheduled_at=now()-interval '1 minute' where id=$1",[due.id]));
    const r=await inj(admin,'POST',base+'/tests/'+due.id+'/record');expect(r.statusCode,r.body).toBe(200);
    expect(r.json()).toMatchObject({eligible:1,sent:0,mode:'test_only'});
    expect((await inj(admin,'POST',base+'/tests/'+due.id+'/cancel')).json().error).toBe('already_recorded');
    const out=await t.db.system(s=>s.query("select count(*)::int n from outbound_messages where channel='sms' and user_id=any($1::uuid[])",[[a.user.id,b.user.id]]));expect(out.rows[0].n).toBe(0);
  });
  it('rejects stale previews after withdrawal and respects STOP',async()=>{
    const p=(await inj(admin,'POST',base+'/preview',payload())).json();
    expect(p.eligible).toBe(1);
    expect((await inj(a.user,'PUT',pref,{updates:false,events:false})).statusCode).toBe(200);
    expect((await inj(admin,'POST',base+'/tests/'+p.id+'/record')).statusCode).toBe(409);
    await inj(a.user,'PUT',pref,{updates:false,events:true});
    await t.db.system(s=>s.query("insert into suppressions(address,channel,reason) values($1,'sms','stop_keyword')",['+12125550101']));
    expect((await inj(admin,'POST',base+'/preview',payload())).json()).toMatchObject({eligible:0,sent:0});
  });
});
describe('member texts for an upcoming event',()=>{
  it('targets people registered for the event and can keep only those Going',async()=>{
    const ev=(await t.db.system(s=>s.query(`insert into events(organizer_business_id, created_by, kind, title, starts_at, ends_at, time_zone, visibility, status, association_id, network_event)
      select $1, $2, 'networking', 'Texts mixer', now() + interval '5 days', now() + interval '5 days 2 hours', 'America/Chicago', 'members', 'published', association_id, true from businesses where id = $1 returning id`,[a.business.id,a.user.id]))).rows[0].id;
    await t.db.system(s=>s.query("delete from suppressions where address='+12125550101'"));
    await inj(a.user,'PUT','/v1/admin-messages/text/preferences',{updates:false,events:true});
    await inj(b.user,'PUT','/v1/admin-messages/text/preferences',{updates:false,events:true});
    await t.db.system(s=>s.query(`insert into event_registrations(event_id,user_id,status) values($1,$2,'confirmed'),($1,$3,'waitlisted')`,[ev,a.user.id,b.user.id]));
    const opts=(await inj(admin,'GET','/v1/admin-messages/audience-options')).json();
    expect(opts.events.some((e:any)=>e.id===ev&&e.title==='Texts mixer'),JSON.stringify(opts.events)).toBe(true);
    const all=(await inj(admin,'POST','/v1/admin-messages/text/preview',{topic:'events',body:'Doors open at 6',audience:{kind:'event',eventId:ev}})).json();
    expect(all).toMatchObject({matching:2,eligible:2,sent:0});
    const going=(await inj(admin,'POST','/v1/admin-messages/text/preview',{topic:'events',body:'Doors open at 6',audience:{kind:'event',eventId:ev,goingOnly:true}})).json();
    expect(going).toMatchObject({matching:1,eligible:1,sent:0});
    expect((await inj(admin,'POST','/v1/admin-messages/text/preview',{topic:'events',body:'x',audience:{kind:'event'}})).json().error).toBe('choose_event');
    const out=await t.db.system(s=>s.query("select count(*)::int n from outbound_messages where channel='sms' and user_id=any($1::uuid[])",[[a.user.id,b.user.id]]));expect(out.rows[0].n).toBe(0);
  });
});
