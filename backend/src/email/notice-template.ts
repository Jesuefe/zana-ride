// Branded layout for operational emails (safety links, document reminders,
// statements, invoices, approvals, rentals). Built on the shared Zana layout.
import {
  Audience, C, buttonBlock, emailShell, esc, heroCar, heroDark, noteBlock, paragraph, rowsBlock, stepsBlock, tipBlock, titleBlock,
} from './layout';

export const escHtml = esc;

export type NoticeRow = { label: string; value: string; strong?: boolean; muted?: boolean };

export function noticeEmail(n: {
  preheader: string;
  kicker: string;
  title: string;
  paragraphs: string[];
  rows?: NoticeRow[];
  table?: { head: string[]; rows: string[][]; alignRight?: number[] };
  button?: { label: string; url: string; caption?: string };
  tone?: 'normal' | 'warning' | 'danger';
  note?: string;
  // new, all optional
  audience?: Audience;
  hero?: 'dark' | 'car';
  big?: string;
  sub?: string;
  tip?: string;
  steps?: string[];
  total?: { label: string; value: string };
}) {
  const accent = n.tone === 'danger' ? '#FF9B8F' : n.tone === 'warning' ? '#FFD27A' : C.yellow;
  const right = new Set(n.table?.alignRight ?? []);
  const table = n.table
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:10px 0 16px;">
        <tr>${n.table.head.map((h, i) => `<td ${right.has(i) ? 'align="right"' : ''} style="padding:8px 6px 8px 0;font-size:12px;color:${C.muted};border-bottom:2px solid ${C.line};">${esc(h)}</td>`).join('')}</tr>
        ${n.table.rows.map((r) => `<tr>${r.map((c, i) => `<td ${right.has(i) ? 'align="right"' : ''} style="padding:9px 6px 9px 0;font-size:13px;color:${C.strong};border-bottom:1px solid ${C.line};">${esc(c)}</td>`).join('')}</tr>`).join('')}
      </table>`
    : '';
  const useCar = n.hero === 'car';
  const body =
    (useCar ? titleBlock(n.kicker, n.title) : '') +
    n.paragraphs.map(paragraph).join('') +
    (n.steps ? stepsBlock(n.steps) : '') +
    rowsBlock((n.rows ?? []).map((r) => ({ label: r.label, value: r.value })), n.total) +
    table +
    (n.button ? buttonBlock(n.button.label, n.button.url, n.button.caption) : '') +
    (n.tip ? tipBlock(n.tip) : '') +
    (n.note ? noteBlock(n.note) : '');
  return emailShell({
    preheader: n.preheader,
    audience: n.audience ?? 'ACCOUNT',
    title: n.title,
    hero: useCar ? heroCar() : heroDark({ kicker: n.kicker, title: n.title, big: n.big, sub: n.sub, accent }),
    body,
  });
}
