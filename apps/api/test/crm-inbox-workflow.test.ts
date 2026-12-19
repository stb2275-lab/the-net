// RR-203: linking a member conversation in the CRM inbox can start a workflow, and Edit Conversation sets the linked thread's status.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';
import { processEvents } from '../src/lib/workflows/engine.js';

let t: TestApp; let owner: User; let peer: User; let biz: string;
const req = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url, headers: u.auth, payload: payload as any });
beforeAll(async () => {
  t = await makeApp(); const admin = await makeAdmin(t);
  const a = await makeActiveMember(t, admin, 'Inbox Workflow Owner'), b = await makeActiveMember(t, admin, 'Inbox Workflow Peer');
  owner = a.user; peer = b.user; biz = a.business.id;
  await processEvents(t.db, t.cfg, new Date());
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('CRM inbox in workflows', () => {
  it('a linked conversation starts the workflow, which sets the thread to waiting without touching messages', async () => {
    const root = `/v1/crm/${biz}`;
    const wf = await req(owner, 'POST', `${root}/workflows`, { name: 'Linked conversation', definition: { triggers: [{ type: 'conversation.applied' }], start: 'a',
      steps: [{ id: 'a', type: 'edit_conversation', config: { status: 'pending' }, next: null }] } });
    expect(wf.statusCode, wf.body).toBe(201);
    expect(wf.json().problems).toEqual([]);
    expect((await req(owner, 'POST', `${root}/workflows/${wf.json().workflow.id}/publish`)).statusCode).toBe(200);
    const contactId = (await req(owner, 'POST', `${root}/contacts`, { firstName: 'Inbox Workflow Peer' })).json().contact.id;
    const conversationId = (await req(owner, 'POST', '/v1/messages/conversations', { memberIds: [peer.id] })).json().id;
    expect((await req(owner, 'POST', `/v1/messages/conversations/${conversationId}/messages`, { body: 'Hello from the owner' })).statusCode).toBe(201);
    const link = await req(owner, 'POST', `${root}/inbox`, { contactId, conversationId, confirm: true });
    expect(link.statusCode, link.body).toBe(201);
    await processEvents(t.db, t.cfg, new Date());
    expect((await req(owner, 'GET', `${root}/inbox/${link.json().id}`)).json().thread.status).toBe('pending');
    const ev = (await t.db.system(s => s.query(`select payload from crm_workflow_events where business_id = $1 and type = 'conversation.applied'`, [biz]))).rows;
    expect(ev).toHaveLength(1);
    expect(JSON.stringify(ev[0].payload)).not.toContain('Hello from the owner');
    expect((await req(peer, 'GET', `/v1/messages/conversations/${conversationId}/messages`)).json().messages).toHaveLength(1);
  });
});
