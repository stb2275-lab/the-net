import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { makeApp, makeAdmin, makeActiveMember, type TestApp, type User } from './helpers.js';

// F-12: Community Platform Specification prompt 12 asks for dedicated agents for each grant role. Each is listed with its tasks and stays off until an administrator turns the AI service on.
type M = { user: User; business: { id: string } };
let t: TestApp; let admin: User; let a: M;
const inj = (u: User, method: string, url: string, payload?: unknown) => t.app.inject({ method: method as any, url: '/v1/agents' + url, headers: u.auth, payload: payload as any });
const ROLES: [string, string][] = [['grantresearch', 'Grant Research Agent'], ['granteligibility', 'Eligibility Verification Agent'], ['grantprep', 'Application Preparation Agent'],
  ['grantbudget', 'Budget Development Agent'], ['grantnarrative', 'Narrative Writing Agent'], ['grantdocs', 'Supporting Documentation Agent'], ['grantdeadlines', 'Deadline Management Agent'],
  ['grantcompliance', 'Compliance Review Agent'], ['grantqa', 'Application Quality Assurance Agent']];

beforeAll(async () => {
  t = await makeApp();
  admin = await makeAdmin(t);
  a = await makeActiveMember(t, admin, 'Grant Roles Co');
});
afterAll(async () => { await t.app.close(); await t.db.close(); });

describe('grant role agents', () => {
  it('lists one agent for each grant role with at least one task, each reading the grant records', async () => {
    const list = (await inj(a.user, 'GET', '/')).json();
    for (const [key, name] of ROLES) {
      const ag = list.agents.find((x: any) => x.key === key);
      expect(ag, key).toBeTruthy();
      expect(ag.name).toBe(name);
      expect(ag.tasks.length).toBeGreaterThan(0);
      const ctx = await inj(a.user, 'GET', `/${key}/context?businessId=${a.business.id}`);
      expect(ctx.statusCode, key).toBe(200);
      expect(ctx.json().context).toContain('GRANT PROJECTS');
    }
  });
  it('each grant agent is off until the AI service is turned on', async () => {
    expect((await inj(admin, 'PUT', '/provider', { enabled: false })).statusCode).toBe(200);
    expect((await inj(a.user, 'GET', '/')).json().provider).toMatchObject({ enabled: false });
    for (const [key] of ROLES) expect((await inj(a.user, 'POST', `/${key}/tasks`, { businessId: a.business.id, taskIndex: 0 })).statusCode, key).toBe(503);
  });
});
