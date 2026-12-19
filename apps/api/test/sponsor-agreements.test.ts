// RR-53 (Steven, 17 December 2026, with the V8 source: "use tthis build out and fix anything and take all the correct build information to complete").
// Sponsorship agreement desk ported from V8 docs/api/SPONSORSHIP.md: fixed offer terms, owner accept with attestation, exact external receipt,
// staff activation, exclusive slot overlap check, deliverable evidence, renewal due within 30 days, staff pipeline and automatic end of term.
import {describe,it,expect,beforeAll,afterAll} from 'vitest';
import {makeApp,makeAdmin,makeActiveMember,type TestApp,type User} from './helpers.js';
import {endExpiredSponsorships} from '../src/routes/v1/sponsor-agreements.js';
let t:TestApp,admin:User,a:Awaited<ReturnType<typeof makeActiveMember>>,b:typeof a;
const prefix='/v1/spotlight/sponsors';
const req=(u:User|null,method:string,path:string,payload?:any)=>t.app.inject({method:method as any,url:prefix+path,headers:u?.auth,payload});
let dbToday:string;const today=()=>dbToday, future=(days:number)=>new Date(Date.parse(dbToday+'T00:00:00Z')+days*864e5).toISOString().slice(0,10);
let tier:string;
beforeAll(async()=>{t=await makeApp();dbToday=(await t.db.system(s=>s.query("select (now() at time zone 'America/Chicago')::date::text today"))).rows[0].today;admin=await makeAdmin(t);a=await makeActiveMember(t,admin,'Sponsor Contract Alpha');b=await makeActiveMember(t,admin,'Sponsor Contract Beta');const r=await req(admin,'POST','/tiers',{key:'contract_test',name:'Gold',priceCents:10000,interval:'event',benefits:['Recognition']});expect(r.statusCode,r.body).toBe(201);tier=r.json().id;});
afterAll(async()=>{await t.app.close();await t.db.close()});
const sp=(u:User,method:string,url:string,payload?:any)=>t.app.inject({method:method as any,url:'/v1/sponsorship'+url,headers:u.auth,payload});
const pdf=(s:string)=>Buffer.from('%PDF-1.4\n% '+s+'\n%%EOF').toString('base64');
// Our join steps come first: apply, the office sends the signed-agreement PDF, the sponsor signs it, the office approves.
async function application(m:typeof a){const r=await req(m.user,'POST','/applications',{businessId:m.business.id,tierId:tier,message:'Private application information'});expect(r.statusCode,r.body).toBe(201);const id=r.json().id;
 const up=await sp(admin,'POST','/applications/'+id+'/agreement',{title:'Sponsorship agreement',fileName:'agreement.pdf',contentBase64:pdf('agreement '+id)});expect(up.statusCode,up.body).toBe(201);
 const sg=await sp(m.user,'POST','/applications/'+id+'/sign',{fullName:'Owner Name',title:'Owner',agreementSha256:up.json().sha256,agree:true});expect(sg.statusCode,sg.body).toBe(200);
 expect((await sp(admin,'POST','/applications/'+id+'/decision',{decision:'approved',note:'Offer terms'})).statusCode).toBe(200);return id;}
const body=(applicationId:string,overrides:Record<string,unknown>={})=>({applicationId,startsOn:today(),endsOn:future(25),amountCents:10000,slot:'home',exclusive:true,terms:'Exact fixed sponsorship agreement terms for this period.',deliverables:['Recognition','Event introduction'],...overrides});
async function offer(id:string,overrides:Record<string,unknown>={}){const r=await req(admin,'POST','/agreements',body(id,overrides));expect(r.statusCode,r.body).toBe(201);return r.json().id as string;}
const path=(id:string)=>'/agreements/'+id;
async function accept(m:typeof a,id:string){const r=await req(m.user,'POST',path(id)+'/respond',{decision:'accept',attest:true});expect(r.statusCode,r.body).toBe(200);}
async function receipt(id:string,reference:string){const r=await req(admin,'POST',path(id)+'/receipt',{amountCents:10000,confirmed:true,reference});expect(r.statusCode,r.body).toBe(200);}
describe('sponsorship terms lifecycle',()=>{
 it('requires owner acceptance, exact recorded external receipt and staff activation; protects private terms and fulfillment data',async()=>{
  const appId=await application(a), id=await offer(appId);
  expect((await req(null,'GET','/current')).json().sponsors).not.toContainEqual(expect.objectContaining({name:'Sponsor Contract Alpha'}));
  expect((await req(b.user,'GET','/agreements?businessId='+a.business.id)).statusCode).toBe(403);
  expect((await req(b.user,'POST',path(id)+'/respond',{decision:'accept',attest:true})).statusCode).toBe(404);
  expect((await req(a.user,'POST',path(id)+'/respond',{decision:'accept',attest:false})).statusCode).toBe(400);
  expect((await req(admin,'POST',path(id)+'/activate',{confirmed:true})).statusCode).toBe(409);
  expect((await req(admin,'POST','/agreements',body(appId))).statusCode).toBe(409);
  await accept(a,id);await accept(a,id);
  expect((await req(admin,'POST',path(id)+'/receipt',{amountCents:9999,confirmed:true,reference:'external-1'})).statusCode).toBe(409);
  expect((await req(admin,'POST',path(id)+'/activate',{confirmed:true})).statusCode).toBe(409);
  await receipt(id,'external-1');await receipt(id,'external-1');
  {const activation=await req(admin,'POST',path(id)+'/activate',{confirmed:true});expect(activation.statusCode,activation.body).toBe(200);}
  const result=await req(null,'GET','/current');expect(result.statusCode,result.body).toBe(200);
  expect(result.json().sponsors).toContainEqual(expect.objectContaining({name:'Sponsor Contract Alpha',tier:'Gold',placements:['home']}));
  expect(result.body).not.toContain('Private application information');expect(result.body).not.toContain('external-1');
  const mine=(await req(a.user,'GET','/agreements?businessId='+a.business.id)).json().agreements.find((g:any)=>g.id===id);
  expect(mine).toMatchObject({amountCents:10000,status:'active',renewalDue:true});
  expect(mine.deliverables).toHaveLength(2);
  const item=path(id)+'/deliverables/'+mine.deliverables[0].id;
  expect((await req(a.user,'POST',item,{evidence:'Recognition recorded'})).statusCode).toBe(403);
  expect((await req(admin,'POST',item,{evidence:'Recognition recorded'})).statusCode).toBe(200);
  expect((await req(a.user,'GET','/agreements?businessId='+a.business.id)).json().agreements[0].deliverables[0].completedAt).toBeTruthy();
  expect((await sp(admin,'POST','/applications/'+appId+'/decision',{decision:'ended',note:'Early end'})).statusCode).toBe(409);
  const anon=await t.db.tx({associationId:(await t.db.system(s=>s.query("select id from associations where slug='the-net'"))).rows[0].id,userId:null,mfa:false},s=>s.query('select * from sponsor_applications where id=$1',[appId]));expect(anon.rowCount).toBe(0);
  const renewal=await offer(appId,{startsOn:future(26),endsOn:future(60),amountCents:0,exclusive:false});
  expect(renewal).toBeTruthy();
 });
 it('serializes exclusive placement activation and retains history when closed',async()=>{
  const appId=await application(b), id=await offer(appId);
  await accept(b,id);
  expect((await req(admin,'POST',path(id)+'/receipt',{amountCents:10000,confirmed:true,reference:'EXTERNAL-1'})).statusCode).toBe(409);
  await receipt(id,'external-2');
  const activation=await req(admin,'POST',path(id)+'/activate',{confirmed:true});expect(activation.statusCode,activation.body).toBe(409);
  const mine=(await req(a.user,'GET','/agreements?businessId='+a.business.id)).json().agreements.find((g:any)=>g.status==='active');
  expect((await req(admin,'POST',path(mine.id)+'/end',{reason:'Agreed early closing'})).statusCode).toBe(200);
  {const activation=await req(admin,'POST',path(id)+'/activate',{confirmed:true});expect(activation.statusCode,activation.body).toBe(200);}
  const pub=(await req(null,'GET','/current')).json().sponsors;
  expect(pub).not.toContainEqual(expect.objectContaining({name:'Sponsor Contract Alpha'}));
  expect(pub).toContainEqual(expect.objectContaining({name:'Sponsor Contract Beta'}));
  expect((await req(admin,'POST',path(id)+'/end',{reason:'Test term ended'})).statusCode).toBe(200);
 });

 it('permits exactly one concurrent exclusive booking',async()=>{
  const appA=(await req(a.user,'GET','/applications?businessId='+a.business.id)).json().applications.find((x:any)=>x.status==='approved').id;
  const appB=(await req(b.user,'GET','/applications?businessId='+b.business.id)).json().applications.find((x:any)=>x.status==='approved').id;
  const ids=await Promise.all([offer(appA,{slot:'feed',amountCents:0,endsOn:future(20)}),offer(appB,{slot:'feed',amountCents:0,endsOn:future(20)})]);
  await Promise.all([accept(a,ids[0]!),accept(b,ids[1]!)]);
  const activations=await Promise.all(ids.map(id=>req(admin,'POST',path(id)+'/activate',{confirmed:true})));
  expect(activations.map(r=>r.statusCode).sort()).toEqual([200,409]);
  for(let i=0;i<ids.length;i++)expect((await req(admin,'POST',path(ids[i]! )+'/end',{reason:'Test agreement cleanup'})).statusCode).toBe(200);
 });

 it('shows every application in one pipeline stage and ends terms after their last day',async()=>{
  expect((await req(a.user,'GET','/pipeline')).statusCode).toBe(403);
  const p=(await req(admin,'GET','/pipeline')).json();
  const stageOf=(name:string)=>p.stages.filter((s:any)=>s.items.some((i:any)=>i.business===name)).map((s:any)=>s.key);
  // RR-192: the sponsor program stages from the inquiry form through renewal.
  expect(p.stages.map((s:any)=>s.key)).toEqual(['inquiry','conversation','proposal_sent','prospecting','agreement','signed','offer','accepted','active','renewal','renewed','ended','declined']);
  expect(stageOf('Sponsor Contract Beta')).toEqual(['ended']);
  const appB=(await req(b.user,'GET','/applications?businessId='+b.business.id)).json().applications.find((x:any)=>x.status==='approved').id;
  const id=await offer(appB,{slot:'events',amountCents:0,exclusive:false,endsOn:future(10)});
  await accept(b,id);expect((await req(admin,'POST',path(id)+'/activate',{confirmed:true})).statusCode).toBe(200);
  expect(stageOf('Sponsor Contract Beta')).toEqual(['ended']);
  expect((await req(admin,'GET','/pipeline')).json().stages.find((s:any)=>s.key==='renewal').items).toContainEqual(expect.objectContaining({business:'Sponsor Contract Beta',agreementId:id}));
  // Move the term into the past as the system would see it a month later, then run the hourly job.
  await t.db.system(s=>s.query("alter table sponsor_agreements disable trigger sponsor_terms_immutable"));
  try{await t.db.system(s=>s.query("update sponsor_agreements set starts_on=starts_on-40,ends_on=ends_on-40 where id=$1",[id]));}finally{await t.db.system(s=>s.query("alter table sponsor_agreements enable trigger sponsor_terms_immutable"));}
  expect(await t.db.system(s=>endExpiredSponsorships(s))).toBeGreaterThanOrEqual(1);
  const g=(await req(b.user,'GET','/agreements?businessId='+b.business.id)).json().agreements.find((x:any)=>x.id===id);
  expect(g).toMatchObject({status:'ended',endReason:'Term ended'});
  expect((await req(null,'GET','/current')).json().sponsors).not.toContainEqual(expect.objectContaining({name:'Sponsor Contract Beta'}));
  const n=(await t.db.system(s=>s.query("select count(*)::int n from notifications where event_key='sponsor.ended' and user_id=$1",[b.user.id]))).rows[0].n;
  expect(n).toBeGreaterThanOrEqual(1);
 });
});
