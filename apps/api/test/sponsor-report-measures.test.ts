// RR-193 (sponsor program plan Section 5 and build list items 5 and 7): the monthly sponsor report carries member offers claimed, reach at THE NET
// events that named the sponsor, introductions, what business members report doing with the sponsor (only once three or more have reported),
// and package delivery, each for the month, the month before and the year to date. Renewal notices open that report.
import {describe,it,expect,beforeAll,afterAll} from 'vitest';
import {makeApp,makeAdmin,makeActiveMember,makeNetworkHost,type TestApp,type User} from './helpers.js';
import {sponsorRenewalNotices} from '../src/routes/v1/sponsor-agreements.js';
let t:TestApp,admin:User,s:Awaited<ReturnType<typeof makeActiveMember>>,host:typeof s,m:(typeof s)[]=[];
const sp=(u:User,method:string,path:string,payload?:any)=>t.app.inject({method:method as any,url:'/v1/spotlight/sponsors'+path,headers:u.auth,payload});
const go=(u:User,method:string,url:string,payload?:any)=>t.app.inject({method:method as any,url:'/v1'+url,headers:u.auth,payload:payload??(method==='POST'?{}:undefined)});
const pdf=(x:string)=>Buffer.from('%PDF-1.4\n% '+x+'\n%%EOF').toString('base64');
let today:string,month:string;const future=(d:number)=>new Date(Date.parse(today+'T00:00:00Z')+d*864e5).toISOString().slice(0,10);
const key='mx'+Date.now().toString(36);let agreementId:string;
beforeAll(async()=>{t=await makeApp();today=(await t.db.system(x=>x.query("select (now() at time zone 'America/Chicago')::date::text d"))).rows[0].d;month=today.slice(0,7);admin=await makeAdmin(t);
 s=await makeActiveMember(t,admin,'Measures Sponsor Bank');host=await makeNetworkHost(t,admin,'Measures Events Office');
 for(const n of ['One','Two','Three']) m.push(await makeActiveMember(t,admin,'Measures Member '+n));
 const tier=await sp(admin,'POST','/tiers',{key,name:'Measures Partner',rank:3});expect(tier.statusCode).toBe(201);
 const id=(await sp(s.user,'POST','/applications',{businessId:s.business.id,tierId:tier.json().id})).json().id;
 const up=await go(admin,'POST','/sponsorship/applications/'+id+'/agreement',{title:'Agreement',fileName:'a.pdf',contentBase64:pdf('m '+id)});
 expect((await go(s.user,'POST','/sponsorship/applications/'+id+'/sign',{fullName:'Owner Name',title:'Owner',agreementSha256:up.json().sha256,agree:true})).statusCode).toBe(200);
 expect((await go(admin,'POST','/sponsorship/applications/'+id+'/decision',{decision:'approved',note:'Offer terms'})).statusCode).toBe(200);
 const g=await sp(admin,'POST','/agreements',{applicationId:id,startsOn:today,endsOn:future(20),amountCents:0,slot:'directory_footer',terms:'Measures test terms for the period.',deliverables:['Logo on the sponsor strip','Quarterly review']});
 agreementId=g.json().id;
 expect((await sp(s.user,'POST','/agreements/'+agreementId+'/respond',{decision:'accept',attest:true})).statusCode).toBe(200);
 expect((await sp(admin,'POST','/agreements/'+agreementId+'/activate',{confirmed:true})).statusCode).toBe(200);});
afterAll(async()=>{await t.app.close();await t.db.close()});

describe('sponsor report measures',()=>{
 it('counts offers, event reach, introductions, member reports and deliverables for the month, the month before and the year',async()=>{
  const report=async(u:User)=>(await go(u,'GET',`/governance/ads/report?businessId=${s.business.id}&month=${month}`));
  let r=(await report(s.user)).json();
  expect(r.program).toEqual({offersClaimed:0,sponsoredEvents:0,eventRegistrations:0,eventCheckIns:0,introductionsProposed:0,acceptedIntroductions:0,memberReporters:0,memberReportedCents:null,deliverablesDone:0,deliverablesTotal:2});
  expect(r.priorMonth.month).toMatch(/^\d{4}-\d{2}$/);expect(r.yearToDate.from).toBe(month.slice(0,4)+'-01-01');
  // A member offer from the sponsor, claimed by two members.
  const offer=(await t.db.system(x=>x.query(`insert into member_offers(association_id,business_id,title,details,created_by) select association_id,$1,'Free account review','A free review of your business accounts.',$2 from businesses where id=$1 returning id`,[s.business.id,s.user.id]))).rows[0].id;
  for(const [i,x] of m.slice(0,2).entries()) await t.db.system(q=>q.query(`insert into offer_claims(association_id,offer_id,claimant_business_id,claimant_user_id,code) select association_id,$1,$2,$3,$4 from member_offers where id=$1`,[offer,x.business.id,x.user.id,('MEASURES'+'AB'[i]+'Z').slice(0,10)]));
  // A THE NET event that names the sponsor, with two sign-ups and one check-in.
  const inH=(h:number)=>new Date(Date.now()+h*36e5).toISOString();
  const e=await go(host.user,'POST','/events',{organizerBusinessId:host.business.id,kind:'workshop',title:'Measures Breakfast',description:'Breakfast for members',startsAt:inH(1),endsAt:inH(2),timeZone:'America/Chicago',address:'100 Main St, Dallas, TX',sponsorBusinessIds:[s.business.id]});
  expect(e.statusCode,e.body).toBe(201);const ev=e.json().id;
  expect((await go(host.user,'POST',`/events/${ev}/publish`)).statusCode).toBeLessThan(300);
  for(const x of m.slice(0,2)) expect((await go(x.user,'POST',`/events/${ev}/register`,{policyAccepted:true})).statusCode).toBeLessThan(300);
  const reg=(await t.db.system(x=>x.query('select id from event_registrations where event_id=$1 and user_id=$2',[ev,m[0]!.user.id]))).rows[0].id;
  expect((await go(host.user,'POST',`/events/${ev}/attendees/${reg}/check-in`)).statusCode).toBeLessThan(300);
  // An introduction the member accepts.
  await sp(m[2]!.user,'PUT','/intro-prefs',{businessId:m[2]!.business.id,open:true});
  const intro=(await sp(admin,'POST','/introductions',{sponsorBusinessId:s.business.id,memberBusinessId:m[2]!.business.id,purpose:'Measures introduction for the report'})).json().id;
  expect((await sp(m[2]!.user,'POST','/introductions/'+intro+'/answer',{decision:'accept'})).statusCode).toBe(200);
  // One deliverable done.
  const d=(await sp(admin,'GET','/agreements?businessId='+s.business.id)).json();
  const dl=(await t.db.system(x=>x.query('select id from sponsor_deliverables where agreement_id=$1 order by ordinal limit 1',[agreementId]))).rows[0].id;
  expect((await sp(admin,'POST','/agreements/'+agreementId+'/deliverables/'+dl,{evidence:'Logo live on the strip'})).statusCode).toBe(200);
  // Two members report business with the sponsor: under three, the amount stays hidden.
  for(const x of m.slice(0,2)) expect((await go(x.user,'POST','/revenue-reports',{businessId:x.business.id,fromBusinessId:s.business.id,amountCents:100000,earnedOn:today})).statusCode).toBeLessThan(300);
  r=(await report(s.user)).json();
  expect(r.program).toMatchObject({offersClaimed:2,sponsoredEvents:1,eventRegistrations:2,eventCheckIns:1,introductionsProposed:1,acceptedIntroductions:1,memberReporters:2,memberReportedCents:null,deliverablesDone:1,deliverablesTotal:2});
  expect((await go(m[2]!.user,'POST','/revenue-reports',{businessId:m[2]!.business.id,fromBusinessId:s.business.id,amountCents:50000,earnedOn:today})).statusCode).toBeLessThan(300);
  r=(await report(s.user)).json();
  expect(r.program.memberReportedCents).toBe(250000);
  expect(r.yearToDate.program).toMatchObject({offersClaimed:2,eventRegistrations:2,acceptedIntroductions:1,memberReportedCents:250000});
  expect(r.priorMonth.program.offersClaimed).toBe(0);
  // Leave no revenue reports behind: revenue-reports.test.ts reads the network total, which hides under three businesses.
  await t.db.system(x=>x.query('delete from revenue_reports where from_business_id=$1',[s.business.id]));
  expect(r.definitions.memberReported).toMatch(/three or more/);
  // The office reads it too; another member cannot.
  expect((await report(admin)).statusCode).toBe(200);
  expect((await report(m[0]!.user)).statusCode).toBe(403);
  // Under the runtime role a member cannot call the measure function for another business.
  const assoc=(await t.db.system(x=>x.query("select id from associations where slug='the-net'"))).rows[0].id;
  await expect(t.db.tx({userId:m[0]!.user.id,mfa:false,associationId:assoc},x=>x.query('select app.sponsor_program_measures($1,$2::date,$3::date)',[s.business.id,today,today]))).rejects.toThrow(/not allowed/);
  void d;
 });

 it('renewal notices open the sponsor report with the year to date',async()=>{
  await t.db.system(x=>sponsorRenewalNotices(x));
  const n=(await t.db.system(x=>x.query("select title,link from notifications where user_id=$1 and event_key='sponsor.renewal'",[s.user.id]))).rows;
  expect(n).toEqual([expect.objectContaining({link:`/portal/governance?tab=ads&report=${s.business.id}`})]);
 });
});
