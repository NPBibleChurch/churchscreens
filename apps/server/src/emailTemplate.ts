// HTML + plain-text email layout, built from the ChurchScreens design tokens (design-system/tokens.css).
// Table-based with inline styles so it holds up in Gmail, Apple Mail and Outlook.

export interface EmailContent {
  /** Hidden inbox preview text. */
  preheader?: string;
  heading: string;
  /** Plain paragraphs. Use `{b}…{/b}` for bold. */
  paragraphs: string[];
  /** A quoted callout, such as a reviewer's note. */
  quote?: { label?: string; text: string };
  /** Label/value rows, such as a slide's details. */
  details?: { label: string; value: string }[];
  /** Titled lists, such as the sections of a digest. Each row has a main line and a smaller note under it. */
  sections?: { title: string; rows: { label: string; note?: string }[]; empty?: string }[];
  button?: { label: string; url: string };
  /** Small print under the card. */
  footnote?: string;
}

const T = {
  ground: '#F5F6F2', surface: '#FFFFFF', sunk: '#ECEEE8', line: '#DCE0D8',
  ink: '#18211F', muted: '#4A5650', faint: '#5F6B64',
  pine: '#1D5C4D', onPine: '#FFFFFF', pineSoft: '#EAF3EF',
  candle: '#E9A23B', candleSoft: '#FDF5E6', candleInk: '#8A560B',
  offline: '#C4533E', offlineSoft: '#F8E1DC', offlineInk: '#9C3726',
  live: '#1E7A46', liveSoft: '#E3F3EA', liveInk: '#17663A',
};
const SANS = `Figtree, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif`;
const DISPLAY = `'Bricolage Grotesque', Figtree, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif`;

export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const rich = (s: string) => esc(s).replace(/\{b\}/g, `<strong style="font-weight:700;color:${T.ink}">`).replace(/\{\/b\}/g, '</strong>');
const plain = (s: string) => s.replace(/\{\/?b\}/g, '');

export function renderEmail(c: EmailContent, opts: { publicUrl: string }): { html: string; text: string } {
  const logo = `${opts.publicUrl.replace(/\/$/, '')}/email-mark.png`;
  const paras = c.paragraphs.map((p) => `<p style="margin:0 0 16px;font:400 16px/24px ${SANS};color:${T.muted}">${rich(p)}</p>`).join('');
  const quote = c.quote ? `
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 20px"><tr>
      <td style="background:${T.candleSoft};border-left:4px solid ${T.candle};border-radius:6px;padding:14px 16px">
        ${c.quote.label ? `<div style="font:600 12px/16px ${SANS};letter-spacing:.04em;text-transform:uppercase;color:${T.candleInk};margin-bottom:6px">${esc(c.quote.label)}</div>` : ''}
        <div style="font:400 16px/24px ${SANS};color:${T.ink};white-space:pre-wrap">${esc(c.quote.text)}</div>
      </td></tr></table>` : '';
  const details = c.details?.length ? `
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 20px;border:1px solid ${T.line};border-radius:8px;border-collapse:separate">
      ${c.details.map((d, i) => `<tr>
        <td style="padding:10px 14px;width:130px;font:600 13px/20px ${SANS};color:${T.faint};${i ? `border-top:1px solid ${T.line};` : ''}">${esc(d.label)}</td>
        <td style="padding:10px 14px;font:500 15px/20px ${SANS};color:${T.ink};${i ? `border-top:1px solid ${T.line};` : ''}">${esc(d.value)}</td></tr>`).join('')}
    </table>` : '';
  const sections = (c.sections ?? []).map((sec) => `
    <h2 style="margin:24px 0 8px;font:700 16px/22px ${DISPLAY};letter-spacing:-.005em;color:${T.ink}">${esc(sec.title)}</h2>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 4px;border:1px solid ${T.line};border-radius:8px;border-collapse:separate">
      ${sec.rows.length ? sec.rows.map((row, i) => `<tr><td style="padding:10px 14px;${i ? `border-top:1px solid ${T.line};` : ''}">
        <div style="font:600 15px/20px ${SANS};color:${T.ink}">${esc(row.label)}</div>${row.note ? `<div style="font:400 13px/18px ${SANS};color:${T.faint}">${esc(row.note)}</div>` : ''}</td></tr>`).join('')
        : `<tr><td style="padding:12px 14px;font:400 14px/20px ${SANS};color:${T.faint}">${esc(sec.empty ?? 'Nothing to show.')}</td></tr>`}
    </table>`).join('');
  const button = c.button ? `
    <table role="presentation" cellspacing="0" cellpadding="0" style="margin:8px 0 8px"><tr>
      <td style="background:${T.pine};border-radius:8px"><a href="${esc(c.button.url)}" style="display:inline-block;padding:12px 22px;font:600 16px/24px ${SANS};color:${T.onPine};text-decoration:none;border-radius:8px">${esc(c.button.label)}</a></td>
    </tr></table>
    <p style="margin:12px 0 0;font:400 13px/20px ${SANS};color:${T.faint}">Or paste this link into your browser:<br><a href="${esc(c.button.url)}" style="color:${T.pine};word-break:break-all">${esc(c.button.url)}</a></p>` : '';

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${esc(c.heading)}</title></head>
<body style="margin:0;padding:0;background:${T.ground};-webkit-text-size-adjust:100%">
${c.preheader ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${esc(c.preheader)}</div>` : ''}
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:${T.ground}"><tr><td align="center" style="padding:32px 16px">
  <table role="presentation" width="560" cellspacing="0" cellpadding="0" style="width:100%;max-width:560px">
    <tr><td style="padding:0 4px 20px">
      <table role="presentation" cellspacing="0" cellpadding="0"><tr>
        <td style="padding-right:10px;vertical-align:middle"><img src="${esc(logo)}" width="28" height="28" alt="" style="display:block;border:0"></td>
        <td style="vertical-align:middle;font:700 20px/28px ${DISPLAY};letter-spacing:-.01em;color:${T.ink}">ChurchScreens</td>
      </tr></table>
    </td></tr>
    <tr><td style="background:${T.surface};border:1px solid ${T.line};border-radius:12px;padding:32px 32px 28px">
      <h1 style="margin:0 0 16px;font:700 24px/30px ${DISPLAY};letter-spacing:-.015em;color:${T.ink}">${esc(c.heading)}</h1>
      ${paras}${quote}${details}${sections}${button}
    </td></tr>
    <tr><td style="padding:20px 8px 0;font:400 13px/20px ${SANS};color:${T.faint};text-align:center">
      ${c.footnote ? `${esc(c.footnote)}<br>` : ''}Sent by ChurchScreens, open-source digital signage for churches.
    </td></tr>
  </table>
</td></tr></table></body></html>`;

  const text = [
    c.heading, '',
    ...c.paragraphs.flatMap((p) => [plain(p), '']),
    ...(c.quote ? [`${c.quote.label ? c.quote.label + ':\n' : ''}${c.quote.text}`, ''] : []),
    ...(c.details ?? []).map((d) => `${d.label}: ${d.value}`), ...(c.details?.length ? [''] : []),
    ...(c.sections ?? []).flatMap((sec) => [sec.title.toUpperCase(), ...(sec.rows.length ? sec.rows.map((r) => `- ${r.label}${r.note ? ` (${r.note})` : ''}`) : [`- ${sec.empty ?? 'Nothing to show.'}`]), '']),
    ...(c.button ? [`${c.button.label}: ${c.button.url}`, ''] : []),
    ...(c.footnote ? [c.footnote] : []),
  ].join('\n').trim() + '\n';
  return { html, text };
}
