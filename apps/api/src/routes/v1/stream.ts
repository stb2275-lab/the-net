import type { FastifyPluginAsync } from 'fastify';
import pg from 'pg';

interface Client { userId: string | null; send: (data: string) => void }

/**
 * Server-sent events stream used by the website and the mobile apps for live updates. One Postgres LISTEN connection per API instance
 * fans change notices out to connected clients. A notice carries only a topic and an id; the client refetches through the normal API,
 * so row level security still decides what each person can see.
 */
export const streamRoutes: FastifyPluginAsync = async (app) => {
  const clients = new Set<Client>();
  let listener: pg.Client | null = null;
  async function ensureListener() {
    if (listener) return;
    listener = new pg.Client({ connectionString: app.cfg.DATABASE_URL_OWNER });
    await listener.connect();
    await listener.query('listen thenet_changes');
    listener.on('notification', msg => {
      if (!msg.payload) return;
      let n: { topic: string; id: string; users: string[]; pub: boolean };
      try { n = JSON.parse(msg.payload); } catch { return; }
      const line = `event: change\ndata: ${JSON.stringify({ topic: n.topic, id: n.id })}\n\n`;
      for (const c of clients) if (n.pub || (c.userId && n.users.includes(c.userId))) c.send(line);
    });
    listener.on('error', () => { listener = null; });
  }
  app.addHook('onClose', async () => { await listener?.end().catch(() => {}); });

  app.get('/stream', { schema: { hide: true } }, async (req, reply) => {
    await ensureListener();
    reply.raw.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive', 'x-accel-buffering': 'no' });
    const client: Client = { userId: req.auth?.userId ?? null, send: d => reply.raw.write(d) };
    clients.add(client);
    reply.raw.write(`event: ready\ndata: {}\n\n`);
    const ping = setInterval(() => reply.raw.write(`: ping\n\n`), 25000);
    req.raw.on('close', () => { clearInterval(ping); clients.delete(client); });
    return reply;
  });
};
