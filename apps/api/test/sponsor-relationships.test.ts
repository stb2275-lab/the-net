// RR-192 (Steven, 19 December 2026, 03:30 UTC: "create that in our SR system and our site to reflect it"; sponsor program plan Section 6
// and Section 9 items 3 and 4): sponsor manager, touchpoint log, feedback twice a year, introductions only to members who said yes, the
// member can decline, the sponsor sees only accepted ones, the package's introductions a quarter, and the full pipeline stages.
import {describe,it,expect,beforeAll,afterAll} from 'vitest';
import {makeApp,makeAdmin,makeActiveMember,type TestApp,type User} from './helpers.js';
let t:TestApp,admin:User,s:Awaited<ReturnType<typeof makeActiveMember>>,m1:typeof s,m2:typeof s,m3:typeof s;
const req=(u:User|null,method:string,path:string,payload?:any)=>t.app.inject({method:method as any,url:'/v1/spotlight/sponsors'+path,headers:u?u.auth:{'x-thenet-association':'the-net'},payload});
const sp=(u:User,method:string,url:string,payload?:any)=>t.app.inject({method:method as any,url:'/v1/sponsorship'+url,headers:u.auth,payload});
const pdf=(x:string)=>Buffer.from('%PDF-1.4\n% '+x+'\n%%EOF').toString('base64');
let today:string;const future=(d:number)=>new Date(Date.parse(today+'T00:00:00Z')+d*864e5).toISOString().slice(0,10);
const key='rl'+Date.now().toString(36);
let assoc:string;
const asU=(u:User,q:string)=>t.db.tx({userId:u.id,mfa:false,associationId:assoc},x=>x.query(q));
const titles=async(u:User)=>(await t.db.system(x=>x.query('select title from notifications where user_id=$1 order by created_at',[u.id]))).rows.map(r=>r.title as string);
beforeAll(async()=>{t=await makeApp();today=(await t.db.system(x=>x.query("select (now() at time zone 'America/Chicago')::date::text d"))).rows[0].d;admin=await makeAdmin(t);assoc=(await t.db.system(x=>x.query("select id from associations where slug='the-net'"))).rows[0].id;
 s=await makeActiveMember(t,admin,'Relation Sponsor Bank');m1=await makeActiveMember(t,admin,'Relation Member Roofing');m2=await makeActiveMember(t,admin,'Relation Member Closed');m3=await makeActiveMember(t,admin,'Relation Member Third');
 const tier=await req(admin,'POST','/tiers',{key,name:'Growth Partner Relation',rank:2,introsPerQuarter:1,deliverablesTemplate:['Quarterly review']});expect(tier.statusCode,tier.body).toBe(201);
 const ap=await req(s.user,'POST','/applications',{businessId:s.business.id,tierId:tier.json().id});const id=ap.json().id;
 const up=await sp(admin,'POST','/applications/'+id+'/agreement',{title:'Agreement',fileName:'a.pdf',contentBase64:pdf('a '+id)});
 expect((await sp(s.user,'POST','/applications/'+id+'/sign',{fullName:'Owner Name',title:'Owner',agreementSha256:up.json().sha256,agree:true})).statusCode).toBe(200);
 expect((await sp(admin,'POST','/applications/'+id+'/decision',{decision:'approved',note:'Offer terms'})).statusCode).toBe(200);
 const g=await req(admin,'POST','/agreements',{applicationId:id,startsOn:today,endsOn:future(120),amountCents:0,slot:'directory_footer',terms:'Growth Partner terms for this period.'});expect(g.statusCode,g.body).toBe(201);
 expect((await req(s.user,'POST','/agreements/'+g.json().id+'/respond',{decision:'accept',attest:true})).statusCode).toBe(200);
 expect((await req(admin,'POST','/agreements/'+g.json().id+'/activate',{confirmed:true})).statusCode).toBe(200);});
afterAll(async()=>{await t.app.close();await t.db.close()});

describe('sponsor relationships',()=>{
 it('the office assigns a sponsor manager and logs touchpoints; the sponsor sees its manager; members cannot see the log',async()=>{
  const people=(await req(admin,'GET','/office-people')).json().people;expect(people.map((p:any)=>p.id)).toContain(admin.id);
  expect((await req(s.user,'GET','/office-people')).statusCode).toBe(403);
  expect((await req(admin,'PUT','/'+s.business.id+'/manager',{managerId:m1.user.id})).statusCode).toBe(400);
  expect((await req(admin,'PUT','/'+s.business.id+'/manager',{managerId:admin.id})).statusCode).toBe(200);
  expect((await req(admin,'POST','/touchpoints',{businessId:s.business.id,kind:'meeting',happenedOn:future(3),note:'Kickoff'})).statusCode).toBe(400);
  expect((await req(admin,'POST','/touchpoints',{businessId:s.business.id,kind:'meeting',happenedOn:today,note:'Kickoff meeting on goals'})).statusCode).toBe(201);
  expect((await req(s.user,'POST','/touchpoints',{businessId:s.business.id,kind:'call',happenedOn:today,note:'Self logged'})).statusCode).toBe(403);
  const rel=(await req(admin,'GET','/'+s.business.id+'/relationship')).json();
  expect(rel).toMatchObject({business:'Relation Sponsor Bank',active:true,manager:{id:admin.id},introsThisQuarter:0,introsPerQuarter:1});
  expect(rel.touchpoints).toEqual([expect.objectContaining({kind:'meeting',happenedOn:today,note:'Kickoff meeting on goals'})]);
  expect((await req(s.user,'GET','/'+s.business.id+'/relationship')).statusCode).toBe(403);
  const mine=(await req(s.user,'GET','/my-relationship?businessId='+s.business.id)).json();
  expect(mine).toMatchObject({manager:rel.manager.name,active:true,feedbackDue:true,canAnswer:true,introductions:[]});
  expect((await req(m1.user,'GET','/my-relationship?businessId='+s.business.id)).statusCode).toBe(403);
  // A member reading the tables directly sees nothing.
  expect((await asU(m1.user,'select * from sponsor_touchpoints')).rows).toEqual([]);
  expect((await asU(m1.user,'select * from sponsor_managers')).rows).toEqual([]);
 });

 it('the sponsor sends feedback once per half year and the manager is told',async()=>{
  const r=await req(s.user,'POST','/feedback',{businessId:s.business.id,goalsMet:'partly',mostValue:'The Spotlight interview',change:'More introductions'});expect(r.statusCode,r.body).toBe(201);
  expect(r.json().period).toMatch(/^\d{4}-H[12]$/);
  expect((await req(s.user,'POST','/feedback',{businessId:s.business.id,goalsMet:'yes'})).statusCode).toBe(400);
  expect((await req(m1.user,'POST','/feedback',{businessId:m1.business.id,goalsMet:'yes'})).statusCode).toBe(400);
  expect((await req(s.user,'GET','/my-relationship?businessId='+s.business.id)).json().feedbackDue).toBe(false);
  expect((await req(admin,'GET','/'+s.business.id+'/relationship')).json().feedback).toEqual([expect.objectContaining({goalsMet:'partly',mostValue:'The Spotlight interview',change:'More introductions'})]);
  expect(await titles(admin)).toContain(`Relation Sponsor Bank sent its sponsor feedback for ${r.json().period}`);
 });

 it('introductions go only to members who said yes; the member can decline; the sponsor sees only accepted ones; the quarter limit holds',async()=>{
  expect((await req(m1.user,'GET','/intro-prefs?businessId='+m1.business.id)).json()).toMatchObject({open:false,canChange:true});
  expect((await req(admin,'POST','/introductions',{sponsorBusinessId:s.business.id,memberBusinessId:m1.business.id,purpose:'Both serve roofing contractors'})).statusCode).toBe(409);
  expect((await req(m2.user,'PUT','/intro-prefs',{businessId:m1.business.id,open:true})).statusCode).toBe(403);
  for(const m of [m1,m3]) expect((await req(m.user,'PUT','/intro-prefs',{businessId:m.business.id,open:true})).statusCode).toBe(200);
  const cands=(await req(admin,'GET','/intro-candidates?sponsorBusinessId='+s.business.id+'&q=Relation')).json().businesses.map((b:any)=>b.name);
  expect(cands).toEqual(expect.arrayContaining(['Relation Member Roofing','Relation Member Third']));expect(cands).not.toContain('Relation Member Closed');
  const i1=await req(admin,'POST','/introductions',{sponsorBusinessId:s.business.id,memberBusinessId:m1.business.id,purpose:'Both serve roofing contractors in Dallas'});expect(i1.statusCode,i1.body).toBe(201);
  expect(await titles(m1.user)).toContain('THE NET would like to introduce you to sponsor Relation Sponsor Bank');
  // The package includes one introduction a quarter.
  const lim=await req(admin,'POST','/introductions',{sponsorBusinessId:s.business.id,memberBusinessId:m3.business.id,purpose:'A second introduction this quarter'});
  expect(lim.statusCode).toBe(409);expect(lim.json().error).toBe('sponsor_intro_limit');
  // Before the member answers, the sponsor does not see it.
  expect((await req(s.user,'GET','/my-relationship?businessId='+s.business.id)).json().introductions).toEqual([]);
  expect((await asU(s.user,'select * from sponsor_introductions')).rows).toEqual([]);
  const forM1=(await req(m1.user,'GET','/intro-prefs?businessId='+m1.business.id)).json().introductions;
  expect(forM1).toEqual([expect.objectContaining({id:i1.json().id,sponsor:'Relation Sponsor Bank',member:'Relation Member Roofing',status:'proposed'})]);
  expect([403,404]).toContain((await req(m3.user,'POST','/introductions/'+i1.json().id+'/answer',{decision:'accept'})).statusCode);
  expect((await req(m1.user,'POST','/introductions/'+i1.json().id+'/answer',{decision:'accept'})).json().status).toBe('accepted');
  expect((await req(m1.user,'POST','/introductions/'+i1.json().id+'/answer',{decision:'decline'})).statusCode).toBe(400);
  expect((await req(s.user,'GET','/my-relationship?businessId='+s.business.id)).json().introductions).toEqual([expect.objectContaining({member:'Relation Member Roofing',status:'accepted'})]);
  expect(await titles(s.user)).toContain('Relation Member Roofing accepted an introduction from THE NET');
  expect(await titles(admin)).toContain('Relation Member Roofing accepted the introduction to Relation Sponsor Bank');
  // A declined introduction: lift the limit for this check, then the member says no with a note and the sponsor never sees it.
  await t.db.system(x=>x.query('update sponsor_tiers set intros_per_quarter=null where key=$1',[key]));
  const i2=await req(admin,'POST','/introductions',{sponsorBusinessId:s.business.id,memberBusinessId:m3.business.id,purpose:'Third member could use the bank'});expect(i2.statusCode).toBe(201);
  expect((await req(m3.user,'POST','/introductions/'+i2.json().id+'/answer',{decision:'decline',note:'Not looking right now'})).json().status).toBe('declined');
  expect((await req(s.user,'GET','/my-relationship?businessId='+s.business.id)).json().introductions.map((i:any)=>i.member)).toEqual(['Relation Member Roofing']);
  expect((await req(admin,'GET','/'+s.business.id+'/relationship')).json().introductions.map((i:any)=>[i.member,i.status,i.declineNote])).toEqual(expect.arrayContaining([['Relation Member Third','declined','Not looking right now'],['Relation Member Roofing','accepted',null]]));
  // Nobody can rewrite an introduction in the database.
  await expect(t.db.system(x=>x.query("update sponsor_introductions set purpose='changed' where id=$1",[i1.json().id]))).rejects.toThrow(/sponsor_intro_locked/);
  // Turning introductions off stops new ones.
  expect((await req(m1.user,'PUT','/intro-prefs',{businessId:m1.business.id,open:false})).statusCode).toBe(200);
  expect((await req(admin,'POST','/introductions',{sponsorBusinessId:s.business.id,memberBusinessId:m1.business.id,purpose:'Another roofing introduction'})).json().error).toBe('sponsor_intro_not_open');
 });

 it('the pipeline shows the program stages, with inquiries first and the sponsor manager on each sponsor',async()=>{
  const q=await req(null,'POST','/inquiries',{company:'Relation Outside Insurer',contactName:'Pat Lee',email:'pat@example.org'});expect(q.statusCode).toBe(201);
  const p=(await req(admin,'GET','/pipeline')).json();
  expect(p.stages.map((x:any)=>x.key)).toEqual(['inquiry','conversation','proposal_sent','prospecting','agreement','signed','offer','accepted','active','renewal','renewed','ended','declined']);
  expect(p.stages.find((x:any)=>x.key==='inquiry').items).toContainEqual(expect.objectContaining({inquiryId:q.json().id,business:'Relation Outside Insurer'}));
  const act=p.stages.find((x:any)=>x.key==='active').items.find((i:any)=>i.business==='Relation Sponsor Bank');expect(act.manager).toBeTruthy();
 });
});
