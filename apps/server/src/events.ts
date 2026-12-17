import { ObjectId, type Document } from 'mongodb';
import type { Database } from './db.js';

export interface BusEvent { type: string; orgId?: string; screenId?: string; [k: string]: unknown }

/**
 * Cross-process event bus. Everything (web and worker) writes to a small capped collection;
 * the web process tails it and fans out to admin and device WebSockets. No Redis, no replica set.
 */
export class Events {
  private handlers = new Set<(e: BusEvent) => void>();
  private running = false;
  constructor(private d: Database) {}
  async publish(e: BusEvent): Promise<void> { await this.d.c.events.insertOne({ ...e, at: new Date() } as Document); }
  on(h: (e: BusEvent) => void) { this.handlers.add(h); return () => this.handlers.delete(h); }
  async tail(): Promise<void> {
    if (this.running) return;
    this.running = true;
    let last: ObjectId | null = null;
    const latest = await this.d.c.events.find().sort({ $natural: -1 }).limit(1).toArray();
    last = (latest[0]?._id as ObjectId) ?? null;
    const loop = async () => {
      while (this.running) {
        try {
          const cursor = this.d.c.events.find(last ? { _id: { $gt: last } } : {}, { tailable: true, awaitData: true, maxAwaitTimeMS: 1500 } as any);
          for await (const doc of cursor) {
            last = doc._id as ObjectId;
            const { _id, at, ...evt } = doc as any;
            if (evt.type === 'init') continue;
            for (const h of this.handlers) { try { h(evt); } catch { /* handler errors never stop the bus */ } }
          }
        } catch { /* cursor died (e.g. capped rollover); retry */ }
        await new Promise((r) => setTimeout(r, 400));
      }
    };
    void loop();
  }
  stop() { this.running = false; }
}
