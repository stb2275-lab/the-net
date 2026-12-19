// RR-190 (Steven, 19 December 2026, 03:30 UTC; sponsor program plan Section 9 items 1, 2 and 7): package fields with spots left, the package
// limit and one sponsor per category enforced in the database, the deliverables template, the public inquiry, network facts, renewal defaults.
import {describe,it,expect,beforeAll,afterAll} from 'vitest';
import {makeApp,makeAdmin,makeActiveMember,register,type TestApp,type User} from './helpers.js';
let t:TestApp,admin:User,a:Awaited<ReturnType<typeof makeActiveMember>>,b:typeof a,c:typeof a,member:User;
const req=(u:User|null,method:string,path:string,payload?:any)=>t.app.inject({method:method as any,url:'/v1/spotlight/sponsors'+path,headers:u?u.auth:{'x-thenet-association':'the-net'},payload});
const sp=(u:User,method:string,url:string,payload?:any)=>t.app.inject({method:method as any,url:'/v1/sponsorship'+url,headers:u.auth,payload});
const pdf=(s:string)=>Buffer.from('%PDF-1.4\n% '+s+'\n%%EOF').toString('base64');
let today:string;const future=(d:number)=>new Date(Date.parse(today+'T00:00:00Z')+d*864e5).toISOString().slice(0,10);
const key='np'+Date.now().toString(36);let tierId:string;
beforeAll(async()=>{t=await makeApp();today=(await t.db.system(s=>s.query("select (now() at time zone 'America/Chicago')::date::text d"))).rows[0].d;admin=await makeAdmin(t);
 a=await makeActiveMember(t,admin,'Package Alpha Bank');b=await makeActiveMember(t,admin,'Package Beta Bank');c=await makeActiveMember(t,admin,'Package Gamma Plumbing');member=await register(t,'Package Bystander');
 const inds=(await t.db.system(s=>s.query('select id from industries order by id limit 2'))).rows.map(r=>r.id);
 await t.db.system(s=>s.query('update businesses set primary_industry_id=$1 where id=any($2)',[inds[0],[a.business.id,b.business.id]]));
 await t.db.system(s=>s.query('update businesses set primary_industry_id=$1 where id=$2',[inds[1],c.business.id]));});
afterAll(async()=>{await t.app.close();await t.db.close()});
async function application(m:typeof a){const r=await req(m.user,'POST','/applications',{businessId:m.business.id,tierId});expect(r.statusCode,r.body).toBe(201);const id=r.json().id;
 const up=await sp(admin,'POST','/applications/'+id+'/agreement',{title:'Sponsorship agreement',fileName:'agreement.pdf',contentBase64:pdf('agreement '+id)});expect(up.statusCode,up.body).toBe(201);
 expect((await sp(m.user,'POST','/applications/'+id+'/sign',{fullName:'Owner Name',title:'Owner',agreementSha256:up.json().sha256,agree:true})).statusCode).toBe(200);
 expect((await sp(admin,'POST','/applications/'+id+'/decision',{decision:'approved',note:'Offer terms'})).statusCode).toBe(200);return id;}
// directory_footer: no other test books it, so these active terms never block another test's exclusive booking in a parallel run.
const offer=(appId:string,extra:any={})=>req(admin,'POST','/agreements',{applicationId:appId,startsOn:today,endsOn:future(200),amountCents:50000,slot:'directory_footer',terms:'Network Partner terms for this period.',...extra});
async function live(m:typeof a,id:string,ref:string){expect((await req(m.user,'POST','/agreements/'+id+'/respond',{decision:'accept',attest:true})).statusCode).toBe(200);
 expect((await req(admin,'POST','/agreements/'+id+'/receipt',{amountCents:50000,confirmed:true,reference:ref})).statusCode).toBe(200);
 return req(admin,'POST','/agreements/'+id+'/activate',{confirmed:true});}

describe('sponsor packages',()=>{
 it('the office sets package fields, the public sees them with spots left, and the template fills agreements',async()=>{
  expect((await req(member,'POST','/tiers',{key:key+'x',name:'Nope'})).statusCode).toBe(403);
  const r=await req(admin,'POST','/tiers',{key,name:'Network Partner Test',rank:1,kind:'annual',fits:'Regional companies that want to lead',activeLimit:1,categoryExclusive:true,
   placements:['Home page','Newsletter'],introsPerQuarter:4,speakingSeats:2,spotlightInterviews:1,deliverablesTemplate:['Presenting recognition at THE NET events','One Spotlight interview']});
  expect(r.statusCode,r.body).toBe(201);tierId=r.json().id;
  const pub=(await req(null,'GET','/tiers')).json().tiers.find((x:any)=>x.id===tierId);
  expect(pub).toMatchObject({fits:'Regional companies that want to lead',activeLimit:1,categoryExclusive:true,placements:['Home page','Newsletter'],introsPerQuarter:4,speakingSeats:2,spotlightInterviews:1,spotsLeft:1});
  {const u=await req(admin,'POST','/tiers/'+tierId,{name:'Network Partner Test',rank:1,kind:'annual',activeLimit:2,categoryExclusive:true,deliverablesTemplate:['Presenting recognition at THE NET events','One Spotlight interview']});expect(u.statusCode,u.body).toBe(200);}
  expect((await req(null,'GET','/tiers')).json().tiers.find((x:any)=>x.id===tierId).spotsLeft).toBe(2);

  const appA=await application(a);const o=await offer(appA);expect(o.statusCode,o.body).toBe(201);
  const g=(await req(a.user,'GET','/agreements?businessId='+a.business.id)).json().agreements.find((x:any)=>x.id===o.json().id);
  expect(g.deliverables.map((d:any)=>d.label)).toEqual(['Presenting recognition at THE NET events','One Spotlight interview']);
  expect((await live(a,o.json().id,'np-ref-a')).statusCode).toBe(200);
  expect((await req(null,'GET','/tiers')).json().tiers.find((x:any)=>x.id===tierId).spotsLeft).toBe(1);

  // Same category: refused. Different category: allowed until the package is full.
  const appB=await application(b);const ob=await offer(appB);expect(ob.statusCode).toBe(409);expect(ob.json().error).toBe('sponsor_category_taken');
  const appC=await application(c);const oc=await offer(appC);expect(oc.statusCode,oc.body).toBe(201);expect((await live(c,oc.json().id,'np-ref-c')).statusCode).toBe(200);
  expect((await req(null,'GET','/tiers')).json().tiers.find((x:any)=>x.id===tierId).spotsLeft).toBe(0);
  await req(admin,'POST','/tiers/'+tierId,{name:'Network Partner Test',rank:1,kind:'annual',activeLimit:2,categoryExclusive:false,deliverablesTemplate:[]});
  const ob2=await offer(appB,{deliverables:['Recognition']});expect(ob2.statusCode,ob2.body).toBe(201);
  const full=await live(b,ob2.json().id,'np-ref-b');expect(full.statusCode).toBe(409);expect(full.json().error).toBe('sponsor_package_full');
 });
 it('a company that is not a member asks for a conversation; only the office sees and moves it',async()=>{
  const r=await req(null,'POST','/inquiries',{company:'Outside Regional Bank',contactName:'Pat Lee',email:'pat@example.org',interest:'Network Partner',message:'We want to reach owners.'});
  expect(r.statusCode,r.body).toBe(201);
  expect((await req(member,'GET','/inquiries')).statusCode).toBe(403);
  const row=(await req(admin,'GET','/inquiries')).json().inquiries.find((x:any)=>x.id===r.json().id);expect(row).toMatchObject({company:'Outside Regional Bank',stage:'inquiry'});
  expect((await req(member,'POST','/inquiries/'+row.id,{stage:'conversation'})).statusCode).toBe(403);
  expect((await req(admin,'POST','/inquiries/'+row.id,{stage:'conversation',managerId:admin.id})).json().stage).toBe('conversation');
  expect((await req(admin,'POST','/inquiries/'+row.id,{stage:'closed'})).statusCode).toBe(400);
  expect((await req(admin,'POST','/inquiries/'+row.id,{stage:'closed',closeReason:'Chose to sponsor next year'})).statusCode).toBe(200);
  const n=(await t.db.system(s=>s.query("select count(*)::int n from notifications where event_key='sponsor.inquiry' and title like '%Outside Regional Bank%'"))).rows[0].n;expect(n).toBeGreaterThan(0);
 });
 it('network facts come from records and renewal notices default to 90 and 30 days',async()=>{
  const f=(await req(null,'GET','/facts')).json();
  expect(f.memberBusinesses).toBeGreaterThanOrEqual(3);expect(typeof f.reportedCents).toBe('number');
  await t.db.system(s=>s.query('delete from sponsor_renewal_settings'));
  expect((await req(admin,'GET','/renewal-settings')).json()).toMatchObject({firstDays:90,secondDays:30});
 });
});
