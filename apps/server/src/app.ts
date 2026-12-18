import sharp from 'sharp';
import Fastify, { type FastifyInstance } from 'fastify';
import fastifyCookie from '@fastify/cookie';
import fastifyJwt from '@fastify/jwt';
import fastifyMultipart from '@fastify/multipart';
import fastifyRateLimit from '@fastify/rate-limit';
import fastifyWebsocket from '@fastify/websocket';
import fastifySwagger from '@fastify/swagger';
import fastifySwaggerUi from '@fastify/swagger-ui';
import fastifyStatic from '@fastify/static';
import { serializerCompiler, validatorCompiler, jsonSchemaTransform } from 'fastify-type-provider-zod';
import { ZodError } from 'zod';
import fs from 'node:fs';
import path from 'node:path';
import type { Ctx } from './context.js';
import { HttpError, authenticate, guard } from './http.js';
import { authRoutes } from './routes/auth.js';
import { orgsRoutes } from './routes/orgs.js';
import { orgRoutes } from './routes/org/index.js';
import { pcoOauthRoutes } from './routes/pco-oauth.js';
import { googleAuthRoutes } from './routes/google-auth.js';
import { deviceRoutes, serveBlob } from './routes/device.js';
import { adminWsRoutes } from './routes/admin-ws.js';
import { submitRoutes } from './routes/submit.js';
import { verifyAssetSig } from './security.js';

export async function buildApp(ctx: Ctx, loggerInstance: any): Promise<FastifyInstance> {
  const app = Fastify({ loggerInstance, trustProxy: true, bodyLimit: 2 * 1024 * 1024 });
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  await app.register(fastifySwagger, { openapi: { info: { title: 'ChurchScreens API', version: '0.1.0' }, servers: [{ url: '/' }] }, transform: jsonSchemaTransform });
  await app.register(fastifySwaggerUi, { routePrefix: '/api/docs' });
  await app.register(fastifyCookie);
  await app.register(fastifyJwt, { secret: ctx.cfg.SESSION_SECRET, cookie: { cookieName: 'cs_session', signed: false } });
  await app.register(fastifyRateLimit, { global: true, max: 1200, timeWindow: '1 minute', allowList: (req) => req.url.startsWith('/blob/') || req.url.startsWith('/device/v1/assets/') });
  await app.register(fastifyMultipart, { limits: { fields: 20, files: 1, fileSize: 50 * 1024 * 1024 * 1024 } });
  await app.register(fastifyWebsocket, { options: { maxPayload: 256 * 1024 } });
  // tus uploads send raw bytes; hand the stream to the route.
  app.addContentTypeParser('application/offset+octet-stream', (_req, payload, done) => done(null, payload));

  app.setErrorHandler((err: any, req, reply) => {
    if (err instanceof HttpError) return reply.code(err.status).send({ error: { message: err.message, code: err.code } });
    if (err instanceof ZodError || err.validation || err.code === 'FST_ERR_VALIDATION') {
      const issues = err.issues ?? err.validation?.[0]?.params?.issues ?? err.validation;
      const first = Array.isArray(issues) ? issues[0] : null;
      const msg = first?.message && first?.path?.length ? `${first.path.join('.')}: ${first.message}` : first?.message ?? 'Check the highlighted fields and try again.';
      return reply.code(400).send({ error: { message: msg, code: 'invalid', issues: Array.isArray(issues) ? issues.map((i: any) => ({ path: i.path, message: i.message })) : undefined } });
    }
    if (err.statusCode && err.statusCode < 500) return reply.code(err.statusCode).send({ error: { message: err.message, code: err.code ?? 'error' } });
    req.log.error({ err }, 'request failed');
    return reply.code(500).send({ error: { message: 'Something went wrong on the server. Try again, and check the server log if it keeps happening.', code: 'internal' } });
  });

  // Brand mark for HTML emails (PNG, because mail clients don't render SVG).
  let markPng: Buffer | null = null;
  app.get('/email-mark.png', async (_req, reply) => {
    markPng ??= await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path fill="#1D5C4D" d="M10 60V30a22 22 0 0 1 44 0v30z"/><path fill="#E9A23B" d="M22 50V32a10 10 0 0 1 20 0v18z"/></svg>'), { density: 300 }).resize(96, 96).png().toBuffer();
    return reply.header('Cache-Control', 'public, max-age=604800').type('image/png').send(markPng);
  });
  app.get('/healthz', async () => ({ ok: true }));
  app.get('/api/v1/outbox', { preHandler: guard(app, ctx, 'owner') }, async () => {
    if (ctx.cfg.NODE_ENV === 'production') throw new HttpError(404, 'Not found.', 'not_found');
    return ctx.mail.outbox;
  });

  await app.register(async (api) => {
    await authRoutes(api, ctx);
    await pcoOauthRoutes(api, ctx);
    await googleAuthRoutes(api, ctx);
    await orgsRoutes(api, ctx);
    await submitRoutes(api, ctx);
    await api.register(orgRoutes(ctx));
    await api.register(orgRoutes(ctx), { prefix: '/orgs/:org' });
    await api.register(async (ws) => adminWsRoutes(ws, ctx));
  }, { prefix: '/api/v1' });
  await app.register(async (dev) => deviceRoutes(dev, ctx), { prefix: '/device/v1' });

  // Signed, time-limited media URLs for <img>/<video> in the admin UI.
  app.get('/blob/:sha256', async (req, reply) => {
    const { sha256 } = req.params as { sha256: string };
    const { exp, sig, dl } = req.query as { exp?: string; sig?: string; dl?: string };
    if (!/^[a-f0-9]{64}$/.test(sha256) || !verifyAssetSig(ctx.cfg.SESSION_SECRET, sha256, Number(exp), sig ?? '')) throw new HttpError(403, 'This link has expired.', 'expired');
    if (dl) { const safe = dl.replace(/[^\w.\- ()]+/g, '_').slice(0, 120) || 'download'; reply.header('Content-Disposition', `attachment; filename="${safe}"; filename*=UTF-8''${encodeURIComponent(safe)}`); }
    return serveBlob(ctx, req, reply, sha256);
  });
  void authenticate;

  // The React app, with SPA fallback.
  const dist = ctx.cfg.WEB_DIST ? path.resolve(ctx.cfg.WEB_DIST) : path.resolve(process.cwd(), '../web/dist');
  if (fs.existsSync(path.join(dist, 'index.html'))) {
    await app.register(fastifyStatic, { root: dist, wildcard: false, index: 'index.html', setHeaders: (res, p) => { if (p.includes('/assets/')) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable'); } });
    app.setNotFoundHandler((req, reply) => {
      if (req.method === 'GET' && !req.url.startsWith('/api/') && !req.url.startsWith('/device/') && !req.url.startsWith('/blob/') && req.url !== '/email-mark.png') return reply.header('Cache-Control', 'no-cache').type('text/html').send(fs.createReadStream(path.join(dist, 'index.html')));
      return reply.code(404).send({ error: { message: 'Not found.', code: 'not_found' } });
    });
  } else app.log.warn(`Web app not found at ${dist}; serving the API only. Run \`npm run build -w @churchscreens/web\`.`);
  return app;
}
