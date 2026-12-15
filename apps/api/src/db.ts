import pg from 'pg';

export interface Ctx { userId: string | null; mfa: boolean; associationId?: string | null }
export type Tx = pg.PoolClient;

export class Db {
  constructor(readonly app: pg.Pool, readonly owner: pg.Pool) {}

  static connect(appUrl: string, ownerUrl: string, max = 20) {
    return new Db(new pg.Pool({ connectionString: appUrl, max }), new pg.Pool({ connectionString: ownerUrl, max: 5 }));
  }

  /** Runs fn in one transaction as the runtime role with the caller's identity applied to row level security. */
  async tx<T>(ctx: Ctx, fn: (t: Tx) => Promise<T>): Promise<T> {
    const c = await this.app.connect();
    try {
      await c.query('begin');
      await c.query(`select set_config('app.user_id', $1, true), set_config('app.mfa', $2, true), set_config('app.association_id', $3, true)`, [ctx.userId ?? '', ctx.mfa ? 'on' : 'off', ctx.associationId ?? '']);
      const out = await fn(c);
      await c.query('commit');
      return out;
    } catch (e) {
      await c.query('rollback').catch(() => {});
      throw e;
    } finally { c.release(); }
  }

  /** System context for background jobs and verified webhooks. Bypasses row level security, so every caller must be server-side only. */
  async system<T>(fn: (t: Tx) => Promise<T>): Promise<T> {
    const c = await this.owner.connect();
    try {
      await c.query('begin');
      const out = await fn(c);
      await c.query('commit');
      return out;
    } catch (e) { await c.query('rollback').catch(() => {}); throw e; }
    finally { c.release(); }
  }

  async close() { await this.app.end(); await this.owner.end(); }
}
