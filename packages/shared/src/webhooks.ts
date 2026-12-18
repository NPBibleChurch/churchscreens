/** Things a webhook can announce. The label is what people see when they choose. */
export const WEBHOOK_EVENTS = [
  { id: 'slide.submitted', label: 'A slide is waiting for approval' },
  { id: 'slide.approved', label: 'A slide was approved' },
  { id: 'slide.rejected', label: 'A slide was sent back' },
  { id: 'slide.published', label: 'A slide went live' },
  { id: 'screen.offline', label: 'A screen went offline' },
  { id: 'screen.online', label: 'A screen came back online' },
  { id: 'alert.sent', label: 'An urgent message was sent' },
  { id: 'asset.failed', label: 'A file could not be processed' },
] as const;
export type WebhookEventId = (typeof WEBHOOK_EVENTS)[number]['id'];
export const WEBHOOK_EVENT_IDS = WEBHOOK_EVENTS.map((e) => e.id) as [WebhookEventId, ...WebhookEventId[]];
export type WebhookFormat = 'slack' | 'json';
