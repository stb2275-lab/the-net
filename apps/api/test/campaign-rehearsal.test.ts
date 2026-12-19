import {describe,it,expect,beforeAll,afterAll} from 'vitest';
import {makeApp,makeAdmin,makeActiveMember,type User,type TestApp} from './helpers.js';
let t:TestApp;let a:Awaited<ReturnType<typeof makeActiveMember>>,b:typeof a;
const req=(u:User,method:string,url:string,payload?:unknown)=>t.app.inject({method:method as any,url,headers:u.auth,payload:payload as any});
beforeAll(async()=>{t=await makeApp();const admin=await makeAdmin(t,'membership_admin');a=await makeActiveMember(t,admin,'Rehearsal Alpha');b=await makeActiveMember(t,admin,'Rehearsal Beta');await req(a.user,'PUT','/v1/crm/'+a.business.id+'/settings',{senderName:'Rehearsal business',mailingAddress:'100 Example St, Dallas, TX 75201',timeZone:'America/Chicago',smsStartHour:8,smsEndHour:21})});
afterAll(async()=>{await t.app.close();await t.db.close()});
describe('private campaign rehearsals',()=>{
 const base=()=>'/v1/crm/'+a.business.id, path=()=>base()+'/marketing/rehearsals';
 const create=async(email:string,ok:boolean)=>{const r=await req(a.user,'POST',base()+'/contacts',{firstName:'Fixture',email,emailOk:ok});expect(r.statusCode,r.body).toBe(201);return r.json().id??r.json().contact?.id};
 const payload=(ids:string[])=>({name:'Member updates',channel:'email',locale:'en',subject:'Network update',body:'Test announcement',segment:{kind:'selected',contactIds:ids}});
 it('records held messages once, cannot promote them, and isolates businesses',async()=>{
  const good=await create('allowed@example.test',true),bad=await create('notallowed@example.test',false);
  expect((await req(b.user,'GET',path())).statusCode).toBe(403);
  const p=await req(a.user,'POST',path(),payload([good,bad]));expect(p.statusCode,p.body).toBe(201);expect(p.json()).toMatchObject({matched:2,eligible:1,excluded:{permission_missing:1},sent:0});
  const id=p.json().id,record=path()+'/'+id+'/record';
  expect((await req(a.user,'POST',record)).json()).toMatchObject({held:1,sent:0});
  expect((await req(a.user,'POST',record)).json()).toMatchObject({held:1,sent:0});
  const out=(await t.db.system(s=>s.query("select id,status,hold_reason,body_text,attempts from outbound_messages where dedupe_key like $1",['crm-rehearsal:'+id+':%']))).rows;
  expect(out).toHaveLength(1);expect(out[0]).toMatchObject({status:'held',hold_reason:'rehearsal_only',attempts:0});expect(out[0].body_text).toContain('/v1/crm-public/unsubscribe/');
  await expect(t.db.system(s=>s.query("update outbound_messages set status='queued' where id=$1",[out[0].id]))).rejects.toThrow();
  await expect(t.db.system(s=>s.query("update outbound_messages set template_key='crm_workflow_email',dedupe_key='changed' where id=$1",[out[0].id]))).rejects.toThrow();
  expect((await req(a.user,'POST',path()+'/'+id+'/cancel')).statusCode).toBe(409);
 });
 it('refuses a stale preview and permits cancellation',async()=>{
  const c=await create('withdrawn@example.test',true);
  const p=await req(a.user,'POST',path(),payload([c]));expect(p.statusCode,p.body).toBe(201);
  await t.db.system(s=>s.query('update crm_contacts set email_ok=false where id=$1',[c]));
  expect((await req(a.user,'POST',path()+'/'+p.json().id+'/record')).json().error).toBe('audience_changed');
  expect((await req(a.user,'POST',path()+'/'+p.json().id+'/cancel')).json()).toMatchObject({cancelled:true,sent:0});
 });
});
