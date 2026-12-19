import {describe,it,expect,beforeAll,afterAll} from 'vitest';
import {randomUUID} from 'node:crypto';
import {makeApp,makeAdmin,makeActiveMember,register,makeBusiness,uniq,type TestApp,type User} from './helpers.js';
let t:TestApp;let admin:User;let member:Awaited<ReturnType<typeof makeActiveMember>>;let staff:User;
const request=(u:User,method:string,path:string,payload?:unknown,slug?:string)=>t.app.inject({method:method as any,url:'/v1/admin/office-crm'+path,headers:{...u.auth,...(slug?{'x-thenet-association':slug}:{})},payload:payload as any});
beforeAll(async()=>{t=await makeApp();admin=await makeAdmin(t);staff=await makeAdmin(t,'membership_admin');member=await makeActiveMember(t,admin,'Synthetic office CRM member')});
afterAll(async()=>{await t.app.close();await t.db.close()});
describe('association CRM canonical records and private office follow-ups',()=>{
 it('reflects membership applications, dues and directory standing without a second membership record',async()=>{
  const u=await register(t,'Synthetic applicant'),b=await makeBusiness(t,u,'Synthetic office applicant');
  const app=await t.app.inject({method:'POST',url:'/v1/membership/applications',headers:u.auth,payload:{businessId:b.id,attest:true}});
  expect(app.statusCode,app.body).toBe(201);
  const list=await request(staff,'GET','?stage=submitted&q=Synthetic%20office%20applicant');expect(list.statusCode,list.body).toBe(200);
  expect(list.json().records.find((r:any)=>r.businessId===b.id)).toMatchObject({stage:'submitted',applicationStatus:'submitted',directoryListed:false});
  const p='/'+member.business.id;let r=await request(staff,'GET',p);expect(r.statusCode,r.body).toBe(200);
  expect(r.json().record).toMatchObject({membershipStatus:'active',directoryListed:true});
  // System-only synthetic state transition exercises same canonical record as product/community gates.
  await t.db.system(db=>db.query("update memberships set status='suspended' where business_id=$1",[member.business.id]));
  r=await request(staff,'GET',p);expect(r.json().record).toMatchObject({membershipStatus:'suspended',directoryListed:false});
  const assoc=(await t.db.system(db=>db.query("select association_id from businesses where id=$1",[member.business.id]))).rows[0].association_id;
  expect((await t.db.tx({userId:member.user.id,mfa:false,associationId:assoc},db=>db.query('select app.active_member() active'))).rows[0].active).toBe(false);
  await t.db.system(db=>db.query("update memberships set status='active' where business_id=$1",[member.business.id]));
  expect((await request(staff,'GET',p)).json().record.directoryListed).toBe(true);
  expect((await t.db.tx({userId:member.user.id,mfa:false,associationId:assoc},db=>db.query('select app.active_member() active'))).rows[0].active).toBe(true);
 });
 it('persists encrypted notes and tasks, idempotent replay, stale mutation rejection and due filtering',async()=>{
  const p='/'+member.business.id,body={requestKey:randomUUID(),body:'Synthetic private note'};
  const n=await request(staff,'POST',p+'/notes',body);expect(n.statusCode,n.body).toBe(201);
  const replay=await request(staff,'POST',p+'/notes',body);expect(replay.json()).toMatchObject({id:n.json().id,replayed:true});
  expect((await request(staff,'POST',p+'/notes',{...body,body:'Different'})).statusCode).toBe(409);
  const task=await request(staff,'POST',p+'/tasks',{requestKey:randomUUID(),title:'Synthetic renewal follow-up',dueOn:'2020-01-01'});expect(task.statusCode,task.body).toBe(201);
  const path=p+'/tasks/'+task.json().id;
  const due=await request(staff,'GET','?followup=due&q=Synthetic%20office%20CRM%20member');expect(due.statusCode,due.body).toBe(200);expect(due.json().records.find((x:any)=>x.businessId===member.business.id)).toMatchObject({openTasks:1,nextFollowup:'2020-01-01'});
  expect((await request(staff,'POST',p+'/tasks',{requestKey:randomUUID(),title:'Invalid',dueOn:'2027-02-29'})).statusCode).toBe(400);
  expect((await request(staff,'PATCH',path,{status:'done',revision:0})).json()).toMatchObject({status:'done',revision:1});
  expect((await request(staff,'PATCH',path,{status:'done',revision:0})).json()).toMatchObject({status:'done',revision:1});
  expect((await request(staff,'PATCH',path,{status:'open',revision:0})).statusCode).toBe(409);
  const state=(await request(staff,'GET',p)).json();
  expect(state.notes.find((x:any)=>x.id===n.json().id).body).toBe(body.body);
  expect(state.tasks.find((x:any)=>x.id===task.json().id)).toMatchObject({title:'Synthetic renewal follow-up',status:'done',revision:1});
  const raw=await t.db.system(db=>db.query('select body_enc from office_crm_notes where id=$1',[n.json().id]));
  expect(raw.rows[0].body_enc).not.toContain(body.body);
 });
 it('reveals sponsorship summary only to authorized sponsor-management staff without private terms',async()=>{
  const tier=await t.app.inject({method:'POST',url:'/v1/spotlight/sponsors/tiers',headers:admin.auth,payload:{key:uniq('office').slice(0,20),name:'Synthetic sponsor tier',priceCents:10000,interval:'event',benefits:['Recognition']}});
  expect(tier.statusCode,tier.body).toBe(201);
  const application=await t.app.inject({method:'POST',url:'/v1/spotlight/sponsors/applications',headers:member.user.auth,payload:{businessId:member.business.id,tierId:tier.json().id,message:'Private sponsor application message'}});
  expect(application.statusCode,application.body).toBe(201);
  const p='/'+member.business.id;
  const allowed=await request(admin,'GET',p);expect(allowed.statusCode,allowed.body).toBe(200);expect(allowed.json().record.sponsorStatus).toBe('pending');expect(allowed.body).not.toContain('Private sponsor application message');
  const limited=await request(staff,'GET',p);expect(limited.statusCode,limited.body).toBe(200);expect(limited.json().record.sponsorStatus).toBeNull();
 });
 it('rejects business owner, unrelated role, and another association on both read and write',async()=>{
  const p='/'+member.business.id,other=await makeAdmin(t,'content_moderator'),slug=uniq('office');
  await t.db.system(db=>db.query("insert into associations(slug,name,status) values($1,'Synthetic other association','active')",[slug]));
  expect((await request(member.user,'GET',p)).statusCode).toBe(403);
  expect((await request(other,'GET',p)).statusCode).toBe(403);
  expect((await request(admin,'GET',p,undefined,slug)).statusCode).toBe(404);
  expect((await request(admin,'POST',p+'/notes',{requestKey:randomUUID(),body:'No access'},slug)).statusCode).toBe(404);
  expect((await request(member.user,'POST',p+'/notes',{requestKey:randomUUID(),body:'No access'})).statusCode).toBe(403);
 });
});
