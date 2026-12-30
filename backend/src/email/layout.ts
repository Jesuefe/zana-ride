// One branded layout for every Zana email (design: "Zana email templates" canvas).
// White header with the logo, a dark hero carrying the key fact, white detail
// section, one big button, dark footer. Table-based and inline-styled so it
// renders the same in Gmail, Outlook, Apple Mail and phone clients.

export const ASSET_BASE = 'https://app.zanaride.rw';
export const LOGO_URL = `${ASSET_BASE}/email/zana-mark.png`;
export const HERO_CAR_URL = `${ASSET_BASE}/email/hero-car.gif`;
export const LAYOUT_MARKER = '<!-- zana-layout -->';

export const C = {
  green: '#00A082',
  greenDark: '#0B6E5A',
  ink: '#0B2A22',
  text: '#3B4147',
  strong: '#1A1D1F',
  muted: '#5B6670',
  line: '#E7EBE4',
  ground: '#EEF1EC',
  soft: '#F4F6F2',
  yellow: '#FFC244',
  onDark: '#A9C4B9',
};

export type Audience = 'ACCOUNT' | 'RIDER' | 'DRIVER' | 'SHOP' | 'ADMIN';

export const esc = (v: unknown) =>
  String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const FONT = "-apple-system,'Segoe UI',Helvetica,Arial,sans-serif";

export type Row = { label: string; value: string };

export const paragraph = (t: string) =>
  `<p style="margin:0 0 12px;font-size:15px;line-height:25px;color:${C.text};">${esc(t)}</p>`;

export function rowsBlock(rows: Row[], total?: { label: string; value: string }) {
  if (!rows.length && !total) return '';
  const body = rows
    .map(
      (r) => `<tr>
        <td style="padding:12px 0;border-top:1px solid ${C.line};font-size:13px;color:${C.muted};">${esc(r.label)}</td>
        <td align="right" style="padding:12px 0;border-top:1px solid ${C.line};font-size:15px;font-weight:600;color:${C.strong};">${esc(r.value)}</td>
      </tr>`,
    )
    .join('');
  const tot = total
    ? `<tr><td style="padding:16px 0 0;border-top:1px solid ${C.line};font-size:14px;font-weight:600;color:${C.strong};">${esc(total.label)}</td>
        <td align="right" style="padding:16px 0 0;border-top:1px solid ${C.line};font-size:26px;font-weight:800;color:${C.greenDark};">${esc(total.value)}</td></tr>`
    : '';
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:14px 0 6px;">${body}${tot}</table>`;
}

export function stepsBlock(steps: string[]) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:10px 0 6px;">${steps
    .map(
      (s, i) => `<tr>
      <td width="44" valign="middle" style="padding:8px 0;"><div style="width:30px;height:30px;border-radius:15px;background:#E3F5EF;color:${C.greenDark};font-weight:800;font-size:14px;line-height:30px;text-align:center;">${i + 1}</div></td>
      <td valign="middle" style="padding:8px 0;font-size:15px;line-height:22px;color:${C.strong};">${esc(s)}</td></tr>`,
    )
    .join('')}</table>`;
}

export function buttonBlock(label: string, url: string, caption?: string) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:24px 0 4px;"><tr><td align="center" style="background:${C.green};border-radius:14px;">
    <a href="${esc(url)}" style="display:block;padding:17px 24px;color:#ffffff;font-size:16px;font-weight:700;text-decoration:none;">${esc(label)}</a>
  </td></tr></table>${caption ? `<p style="margin:10px 0 0;text-align:center;font-size:13px;line-height:19px;color:${C.muted};">${esc(caption)}</p>` : ''}`;
}

export function tipBlock(text: string) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:22px 0 4px;background:${C.soft};border-radius:14px;"><tr>
    <td width="46" valign="top" style="padding:16px 0 16px 16px;"><div style="width:22px;height:22px;border-radius:11px;background:${C.yellow};color:${C.ink};font-weight:800;font-size:13px;line-height:22px;text-align:center;">i</div></td>
    <td valign="top" style="padding:16px 18px 16px 8px;font-size:14px;line-height:21px;color:${C.text};">${esc(text)}</td></tr></table>`;
}

export function noteBlock(text: string) {
  return `<p style="margin:16px 0 0;font-size:13px;line-height:20px;color:${C.muted};">${esc(text)}</p>`;
}

export function heroDark(o: { kicker: string; title: string; big?: string; sub?: string; accent?: string; spaced?: boolean }) {
  const accent = o.accent ?? C.yellow;
  return `<tr><td style="background:${C.ink};padding:34px 32px 36px;">
    <div style="font-size:12px;font-weight:700;letter-spacing:2px;color:${accent};">${esc(o.kicker.toUpperCase())}</div>
    <div style="margin-top:10px;font-size:30px;line-height:36px;font-weight:800;color:#ffffff;">${esc(o.title)}</div>
    ${o.big ? `<div style="margin-top:20px;font-size:46px;line-height:50px;font-weight:800;color:#ffffff;${o.spaced ? 'letter-spacing:8px;' : ''}">${esc(o.big)}</div>` : ''}
    ${o.sub ? `<div style="margin-top:8px;font-size:14px;line-height:20px;color:${C.onDark};">${esc(o.sub)}</div>` : ''}
  </td></tr>`;
}

/** Animated car on the Kigali skyline (GIF: animates in every app; Outlook shows the first frame). */
export function heroCar() {
  return `<tr><td style="padding:0;font-size:0;line-height:0;"><img src="${HERO_CAR_URL}" width="600" alt="A Zana rental car driving through Kigali" style="display:block;width:100%;max-width:600px;height:auto;border:0;"></td></tr>`;
}

/** Title block for emails that use the car picture instead of the dark hero. */
export function titleBlock(kicker: string, title: string) {
  return `<div style="font-size:12px;font-weight:700;letter-spacing:2px;color:${C.greenDark};">${esc(kicker.toUpperCase())}</div>
  <div style="margin:8px 0 14px;font-size:28px;line-height:34px;font-weight:800;color:${C.ink};">${esc(title)}</div>`;
}

export function emailShell(o: { preheader: string; audience?: Audience; hero?: string; body: string; title?: string }) {
  const tag = o.audience ?? 'ACCOUNT';
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><title>${esc(o.title ?? 'Zana')}</title></head>
${LAYOUT_MARKER}
<body style="margin:0;padding:0;background:${C.ground};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(o.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.ground};"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:22px;overflow:hidden;font-family:${FONT};">
  <tr><td style="padding:20px 32px;background:#ffffff;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
      <td width="52" valign="middle"><img src="${LOGO_URL}" width="40" height="31" alt="Zana" style="display:block;border:0;"></td>
      <td valign="middle" style="font-size:18px;font-weight:800;letter-spacing:3px;color:${C.ink};">ZANA</td>
      <td align="right" valign="middle"><span style="display:inline-block;font-size:11px;font-weight:700;letter-spacing:1.5px;color:${C.greenDark};border:1.5px solid ${C.greenDark};padding:5px 11px;border-radius:20px;">${esc(tag)}</span></td>
    </tr></table>
  </td></tr>
  ${o.hero ?? ''}
  <tr><td style="padding:30px 32px 30px;font-family:${FONT};">${o.body}</td></tr>
  <tr><td style="background:${C.ink};padding:26px 32px 26px;font-size:12px;line-height:19px;color:${C.onDark};">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
      <td style="font-size:15px;font-weight:800;letter-spacing:3px;color:#ffffff;">ZANA</td>
      <td align="right" style="font-size:13px;font-weight:600;"><a href="mailto:support@zanaride.rw" style="color:#ffffff;text-decoration:none;">support@zanaride.rw</a></td>
    </tr></table>
    <div style="margin-top:12px;">In the app: Profile &rsaquo; Help &nbsp;&middot;&nbsp; English &middot; Fran&ccedil;ais &middot; Kinyarwanda</div>
    <div style="margin-top:10px;">Zana &middot; Kigali, Rwanda. You are receiving this because of your activity on Zana.</div>
    <div style="margin-top:8px;"><a href="https://zanaride.rw/privacy" style="color:#ffffff;">Privacy</a></div>
  </td></tr>
</table>
</td></tr></table></body></html>`;
}

/** Wraps a plain HTML fragment (older emails) in the branded shell. */
export function wrapFragment(html: string, audience: Audience = 'ACCOUNT') {
  return emailShell({
    preheader: '',
    audience,
    body: `<div style="font-size:15px;line-height:25px;color:${C.text};">${html}</div>`,
  });
}

/** Big-code email (sign-in, password reset, PIN). */
export function codeEmail(o: { kicker: string; title: string; code: string; sub: string; paragraph: string; warning: string; audience?: Audience }) {
  return emailShell({
    preheader: `${o.kicker}: ${o.code}`,
    audience: o.audience ?? 'ACCOUNT',
    title: o.title,
    hero: heroDark({ kicker: o.kicker, title: o.title, big: o.code, sub: o.sub, spaced: true }),
    body: paragraph(o.paragraph) + tipBlock(o.warning),
  });
}
