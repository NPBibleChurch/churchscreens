import nodemailer, { type Transporter } from 'nodemailer';
import type { Config } from './config.js';
import { renderEmail, type EmailContent } from './emailTemplate.js';

export interface OutboxItem { to: string; subject: string; text: string; html: string; at: Date }
export interface Mailer { send(to: string | string[], subject: string, content: EmailContent): Promise<void>; outbox: OutboxItem[] }

export function createMailer(cfg: Config, log: { info: (...a: any[]) => void; error: (...a: any[]) => void }): Mailer {
  const transport: Transporter = cfg.SMTP_HOST
    ? nodemailer.createTransport({ host: cfg.SMTP_HOST, port: cfg.SMTP_PORT, secure: cfg.SMTP_PORT === 465, auth: cfg.SMTP_USER ? { user: cfg.SMTP_USER, pass: cfg.SMTP_PASS } : undefined })
    : nodemailer.createTransport({ jsonTransport: true });
  const outbox: Mailer['outbox'] = [];
  return {
    outbox,
    async send(to, subject, content) {
      const list = Array.isArray(to) ? to : [to];
      const { html, text } = renderEmail(content, { publicUrl: cfg.PUBLIC_URL });
      for (const addr of list) {
        outbox.push({ to: addr, subject, text, html, at: new Date() });
        if (outbox.length > 50) outbox.shift();
        try {
          await transport.sendMail({ from: cfg.SMTP_FROM, to: addr, subject, text, html });
          if (!cfg.SMTP_HOST) log.info({ to: addr, subject }, `[mail not sent: SMTP_HOST unset]\n${text}`);
        } catch (e) { log.error({ err: e, to: addr }, 'mail failed'); }
      }
    },
  };
}
