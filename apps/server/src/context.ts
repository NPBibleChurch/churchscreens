import type { FastifyBaseLogger } from 'fastify';
import type { Config } from './config.js';
import type { Database } from './db.js';
import type { Storage } from './storage.js';
import type { Mailer } from './mail.js';
import type { Events } from './events.js';
import type { Jobs } from './jobs.js';
import type { Timelines } from './services/timeline.js';

export interface Ctx { cfg: Config; d: Database; storage: Storage; mail: Mailer; events: Events; jobs: Jobs; timelines: Timelines; log: FastifyBaseLogger }
