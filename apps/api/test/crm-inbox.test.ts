import { describe,it,expect,beforeAll,afterAll } from 'vitest';
import { makeApp,makeAdmin,makeActiveMember,register,type TestApp,type User } from './helpers.js';

let t:TestApp;let owner:User;let peer:User;let manager:User;let admin:User;let biz:string;
beforeAll(async()=>{
 t=await makeApp();admin=await makeAdmin(t);
 const a=await makeActiveMember(t,admin,'Inbox Owner'),b=await makeActiveMember(t,admin,'Inbox Peer');
 owner=a.user;peer=b.user;biz=a.business.id;manager=await register(t,'Inbox Manager');
 await t.db.system(s=>s.query("insert into business_members(business_id,user_id,role,status) values($1,$2,'manager','active')",[biz,manager.id]));
});
afterAll(async()=>{await t.app.close();await t.db.close()});
const req=(u:User,method:'GET'|'POST'|'PATCH',url:string,payload?:Record<string,unknown>)=>t.app.inject({method,url,headers:u.auth,payload});
describe('CRM inbox PostgreSQL and participant authorization',()=>{
 it('links a real conversation, encrypts private notes, and never grants transcript access',async()=>{
  const root='/v1/crm/'+biz;
  const contact=await req(owner,'POST',root+'/contacts',{firstName:'Inbox Peer'});
  expect(contact.statusCode,contact.body).toBe(201);
  const contactId=contact.json().contact.id;
  const conv=await req(owner,'POST','/v1/messages/conversations',{memberIds:[peer.id]});
  expect(conv.statusCode,conv.body).toBe(201);
  const conversationId=conv.json().id;
  const transcript='/v1/messages/conversations/'+conversationId+'/messages';
  expect((await req(owner,'POST',transcript,{body:'Public conversation content'})).statusCode).toBe(201);
  const options=await req(owner,'GET',root+'/inbox/options?conversationId='+conversationId);
  expect(options.statusCode,options.body).toBe(200);expect(options.json().contacts.some((x:any)=>x.id===contactId)).toBe(true);
  const payload={contactId,conversationId,confirm:true};
  const link=await req(owner,'POST',root+'/inbox',payload);
  expect(link.statusCode,link.body).toBe(201);
  const id=link.json().id;
  expect((await req(owner,'POST',root+'/inbox',payload)).json()).toMatchObject({id,created:false});
  const detail=root+'/inbox/'+id,note={body:'Internal negotiation note',requestKey:'private_note_test_01'};
  expect((await req(owner,'POST',detail+'/notes',note)).statusCode).toBe(201);
  expect((await req(owner,'POST',detail+'/notes',note)).json().created).toBe(false);
  const stored=(await t.db.system(s=>s.query('select body_enc from crm_inbox_notes where thread_id=$1',[id]))).rows;
  expect(stored).toHaveLength(1);expect(stored[0].body_enc).not.toContain(note.body);
  const team=await req(manager,'GET',detail);
  expect(team.statusCode,team.body).toBe(200);
  expect(team.json().thread.conversationId).toBeNull();expect(team.json().notes[0].body).toBe(note.body);
  expect((await req(manager,'GET',transcript)).statusCode).toBe(404);
  expect((await req(peer,'GET',detail)).statusCode).toBe(403);
  expect((await req(admin,'GET',detail)).statusCode).toBe(403);
  expect((await req(peer,'GET',transcript)).json().messages).toHaveLength(1);
  expect((await req(manager,'PATCH',detail,{status:'archived'})).statusCode).toBe(200);
  expect((await req(owner,'POST',detail+'/notes',{...note,requestKey:'private_note_test_02'})).statusCode).toBe(400);
 });
});
