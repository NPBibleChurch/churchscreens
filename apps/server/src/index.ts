import http from 'node:http';
import pino from 'pino';
import { loadConfig } from './config.js';
import { connectDb } from './db.js';
import { createStorage } from './storage.js';
import { createMailer } from './mail.js';
import { Events } from './events.js';
import { Jobs } from './jobs.js';
import { Timelines } from './services/timeline.js';
import { buildApp } from './app.js';
import type { Ctx } from './context.js';

async function main() {
  const cfg = loadConfig();
  const log = pino({ level: cfg.LOG_LEVEL, transport: cfg.NODE_ENV === 'production' ? undefined : { target: 'pino-pretty', options: { colorize: true, ignore: 'pid,hostname' } } });
  const d = await connectDb(cfg);

  if (cfg.SELF_HOSTED) {
    const n = await d.c.orgs.countDocuments({});
    if (n > 1) {
      log.fatal(`SELF_HOSTED=true but this database holds ${n} organizations. Set SELF_HOSTED=false to host several organizations. Refusing to start so no data is silently hidden.`);
      process.exit(1);
    }
  }

  const events = new Events(d);
  const jobs = new Jobs(d, cfg);
  const timelines = new Timelines(d, events);
  const ctx: Ctx = { cfg, d, storage: createStorage(cfg), mail: createMailer(cfg, log as any), events, jobs, timelines, log: log as any };
  jobs.bind(ctx);

  const shutdown: (() => Promise<void>)[] = [];
  if (cfg.ROLE === 'web') {
    const app = await buildApp(ctx, log);
    await events.tail();
    await app.listen({ port: cfg.PORT, host: cfg.HOST });
    shutdown.push(() => app.close());
    if (cfg.RUN_WORKER) { await jobs.startWorker(); log.info('worker running in the web process (RUN_WORKER=true)'); }
  } else {
    await jobs.startWorker();
    const srv = http.createServer((req, res) => { if (req.url === '/healthz') { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"ok":true}'); } else { res.writeHead(404); res.end(); } }).listen(cfg.PORT, cfg.HOST);
    shutdown.push(async () => { srv.close(); });
    log.info(`worker ready (concurrency ${cfg.WORKER_CONCURRENCY}); /healthz on :${cfg.PORT}`);
  }
  const stop = async () => { log.info('shutting down'); events.stop(); try { await jobs.stop(); } catch { /* not started */ } for (const s of shutdown) await s(); await d.client.close(); process.exit(0); };
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
}
main().catch((e) => { console.error(e); process.exit(1); });
