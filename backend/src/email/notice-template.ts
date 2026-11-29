// Branded, table-based layout for operational emails (safety links,
// document reminders, statements, invoices). Same visual language as the
// receipts: green header band, yellow rule, plain rows, one button.

const GREEN = '#00A082';
const YELLOW = '#FFC244';
const INK = '#1A1D1F';
const MUTED = '#6B7280';
const LINE = '#ECEAE4';

export const escHtml = (v: unknown) =>
  String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

export type NoticeRow = { label: string; value: string; strong?: boolean; muted?: boolean };

export function noticeEmail(n: {
  preheader: string;
  kicker: string;
  title: string;
  paragraphs: string[];
  rows?: NoticeRow[];
  table?: { head: string[]; rows: string[][]; alignRight?: number[] };
  button?: { label: string; url: string };
  tone?: 'normal' | 'warning' | 'danger';
  note?: string;
}) {
  const accent = n.tone === 'danger' ? '#DC2626' : n.tone === 'warning' ? '#D97706' : GREEN;
  const rows = (n.rows ?? [])
    .map((r) => `<tr>
      <td style="padding:9px 0;border-top:1px solid ${LINE};color:${r.muted ? MUTED : INK};font-size:14px;">${escHtml(r.label)}</td>
      <td align="right" style="padding:9px 0;border-top:1px solid ${LINE};color:${r.muted ? MUTED : INK};font-size:14px;${r.strong ? 'font-weight:700;' : ''}">${escHtml(r.value)}</td>
    </tr>`)
    .join('');
  const right = new Set(n.table?.alignRight ?? []);
  const table = n.table
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:8px 0 18px;">
        <tr>${n.table.head.map((h, i) => `<td ${right.has(i) ? 'align="right"' : ''} style="padding:8px 6px 8px 0;font-size:12px;color:${MUTED};border-bottom:2px solid ${LINE};">${escHtml(h)}</td>`).join('')}</tr>
        ${n.table.rows.map((r) => `<tr>${r.map((c, i) => `<td ${right.has(i) ? 'align="right"' : ''} style="padding:8px 6px 8px 0;font-size:13px;color:${INK};border-bottom:1px solid ${LINE};">${escHtml(c)}</td>`).join('')}</tr>`).join('')}
      </table>`
    : '';
  const button = n.button
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:22px 0 6px;"><tr><td style="background:${accent};border-radius:10px;">
        <a href="${escHtml(n.button.url)}" style="display:inline-block;padding:13px 22px;color:#ffffff;font-size:15px;font-weight:700;text-decoration:none;">${escHtml(n.button.label)}</a>
      </td></tr></table>
      <p style="margin:0 0 4px;font-size:12px;color:${MUTED};word-break:break-all;">${escHtml(n.button.url)}</p>`
    : '';
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escHtml(n.title)}</title></head>
<body style="margin:0;padding:0;background:#F4F3EF;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escHtml(n.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4F3EF;"><tr><td align="center" style="padding:24px 12px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px;overflow:hidden;font-family:-apple-system,'Segoe UI',Helvetica,Arial,sans-serif;">
    <tr><td style="background:${GREEN};padding:20px 28px;"><span style="color:#ffffff;font-size:20px;font-weight:800;letter-spacing:.3px;">Zana</span></td></tr>
    <tr><td style="height:4px;background:${YELLOW};font-size:0;line-height:0;">&nbsp;</td></tr>
    <tr><td style="padding:28px 28px 8px;">
      <p style="margin:0 0 6px;font-size:13px;font-weight:700;color:${accent};">${escHtml(n.kicker)}</p>
      <h1 style="margin:0 0 14px;font-size:22px;line-height:1.3;color:${INK};">${escHtml(n.title)}</h1>
      ${n.paragraphs.map((p) => `<p style="margin:0 0 12px;font-size:15px;line-height:1.6;color:${INK};">${escHtml(p)}</p>`).join('')}
      ${rows ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:8px 0 14px;">${rows}</table>` : ''}
      ${table}
      ${button}
    </td></tr>
    <tr><td style="padding:12px 28px 26px;">${n.note ? `<p style="margin:0;font-size:13px;line-height:1.5;color:${MUTED};">${escHtml(n.note)}</p>` : ''}</td></tr>
    <tr><td style="background:#F7F5EF;padding:16px 28px;border-top:1px solid ${LINE};font-size:12px;color:${MUTED};">Zana · Kigali, Rwanda · <a href="mailto:support@zanaride.rw" style="color:${MUTED};">support@zanaride.rw</a></td></tr>
  </table>
</td></tr></table></body></html>`;
}
