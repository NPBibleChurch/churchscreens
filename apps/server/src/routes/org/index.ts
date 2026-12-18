import type { FastifyInstance } from 'fastify';
import type { Ctx } from '../../context.js';
import { settingsRoutes } from './settings.js';
import { assetRoutes } from './assets.js';
import { slideRoutes } from './slides.js';
import { playlistRoutes } from './playlists.js';
import { screenRoutes } from './screens.js';
import { scheduleRoutes } from './schedules.js';
import { aiRoutes } from './ai.js';
import { pcoRoutes } from './pco.js';
import { googleRoutes } from './google.js';
import { alertRoutes } from './alerts.js';
import { webhookRoutes } from './webhooks.js';
import { submissionRoutes } from './submissions.js';
import { dataRoutes } from './data.js';

/** Everything scoped to one organization. Mounted at `/api/v1` (self-hosted) and `/api/v1/orgs/:org`. */
export function orgRoutes(ctx: Ctx) {
  return async (app: FastifyInstance) => {
    await settingsRoutes(app, ctx);
    await assetRoutes(app, ctx);
    await slideRoutes(app, ctx);
    await playlistRoutes(app, ctx);
    await screenRoutes(app, ctx);
    await scheduleRoutes(app, ctx);
    await aiRoutes(app, ctx);
    await pcoRoutes(app, ctx);
    await googleRoutes(app, ctx);
    await alertRoutes(app, ctx);
    await webhookRoutes(app, ctx);
    await submissionRoutes(app, ctx);
    await dataRoutes(app, ctx);
  };
}
