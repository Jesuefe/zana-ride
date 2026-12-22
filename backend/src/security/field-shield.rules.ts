// Field defence: pure rules that look at what people type or upload into any Zana field.
// It catches script and SQL injection, command injection, phishing links and disguised files,
// so malware cannot be pushed in through a form, a chat message or a "photo" upload.

export type Severity = 'WARN' | 'HIGH';
export type FieldFinding = { rule: string; severity: Severity; field: string; kind: 'INJECTION' | 'PHISHING' | 'FILE' };

const MAX_DEPTH = 6;
const MAX_STRINGS = 400;
const LONG_BASE64 = 2000;

/** Domains Zana really owns. Anything that only looks like them is a phishing signal. */
export const OWN_DOMAINS = ['zanaride.rw', 'ajumalink.com'];
const SHORTENERS = ['bit.ly', 'tinyurl.com', 't.co', 'goo.gl', 'is.gd', 'cutt.ly', 'rebrand.ly', 'shorturl.at', 'ow.ly', 'rb.gy'];
const BAD_FILE_EXT = /\.(apk|exe|msi|scr|bat|cmd|ps1|vbs|jar|dll|sh|bin|dmg|iso)(?:$|[?#])/i;
const LURE_WORDS = /(login|signin|sign-in|verify|verification|secure|account|password|wallet|momo|payment|confirm|update|suspend|unlock)/i;

const INJECTION: Array<[string, RegExp]> = [
  ['script-tag', /<\s*script\b/i],
  ['inline-event-handler', /<[a-z][^>]{0,200}\son[a-z]{3,20}\s*=/i],
  ['javascript-url', /(?:^|[\s"'(=])javascript\s*:/i],
  ['vbscript-url', /vbscript\s*:/i],
  ['html-data-url', /data\s*:\s*text\/html/i],
  ['embedded-frame', /<\s*(iframe|object|embed|applet|meta\s+http-equiv)\b/i],
  ['svg-with-script', /<\s*svg\b[^>]*(onload|<script)/i],
  ['sql-union-select', /\bunion\b[\s/*]+(all[\s/*]+)?select\b/i],
  ['sql-stacked-drop', /;\s*(drop|truncate|alter|delete)\s+(table|database|from)\b/i],
  ['sql-tautology', /['"]\s*(or|and)\s+['"]?\d+['"]?\s*=\s*['"]?\d+/i],
  ['sql-time-delay', /\b(sleep\s*\(\s*\d+|pg_sleep\s*\(|benchmark\s*\(|waitfor\s+delay)\b/i],
  ['sql-exec', /\b(xp_cmdshell|load_file\s*\(|into\s+(out|dump)file)\b/i],
  ['log4shell', /\$\{\s*(jndi|env|sys|lower|upper)\s*:/i],
  ['command-injection', /(?:[;&|`]\s*|\$\()\s*(cat|curl|wget|bash|sh|nc|ncat|python|perl|php|powershell|rm)\s+[^\s]/i],
  ['path-traversal', /(?:\.\.[\\/]){3,}/],
  ['php-tag', /<\?php\b/i],
];

/** Starting bytes that mean "this is a program or a web page, not a picture or document". */
const BAD_MAGIC: Array<[string, (b: Buffer) => boolean, Severity]> = [
  ['windows-executable', (b) => b.length > 1 && b[0] === 0x4d && b[1] === 0x5a, 'HIGH'],
  ['linux-executable', (b) => b.length > 3 && b[0] === 0x7f && b[1] === 0x45 && b[2] === 0x4c && b[3] === 0x46, 'HIGH'],
  ['shell-script', (b) => b.length > 1 && b[0] === 0x23 && b[1] === 0x21, 'HIGH'],
  ['php-script', (b) => b.slice(0, 5).toString('latin1').toLowerCase() === '<?php', 'HIGH'],
  ['html-document', (b) => /^\s*<(!doctype html|html|script|svg|iframe)/i.test(b.slice(0, 40).toString('latin1')), 'HIGH'],
  ['zip-or-apk-package', (b) => b.length > 3 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04, 'WARN'],
];

const ALLOWED_DATA_MIME = /^(image\/(png|jpe?g|webp|gif|heic|heif)|application\/pdf|audio\/[a-z0-9.+-]+|video\/(mp4|webm|3gpp))$/i;

function hostOf(url: string): string | null {
  const m = url.match(/^(?:[a-z][a-z0-9+.-]*:)?\/\/(?:[^/@\s]*@)?([^/:?#\s]+)/i);
  return m ? m[1].toLowerCase() : null;
}

function isOwn(host: string): boolean {
  return OWN_DOMAINS.some((d) => host === d || host.endsWith('.' + d));
}

/** Links inside text: flag the ones that look like phishing or a program download. */
export function scanLinks(text: string): Array<{ rule: string; severity: Severity }> {
  const out: Array<{ rule: string; severity: Severity }> = [];
  const urls = text.match(/(?:https?:\/\/|www\.)[^\s<>"')]+/gi) || [];
  for (const raw of urls.slice(0, 20)) {
    const url = raw.startsWith('www.') ? 'http://' + raw : raw;
    const host = hostOf(url);
    if (!host) continue;
    if (BAD_FILE_EXT.test(url) && !isOwn(host)) { out.push({ rule: 'link-to-program-download', severity: 'HIGH' }); continue; }
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) { out.push({ rule: 'link-to-bare-ip', severity: 'WARN' }); continue; }
    if (host.includes('xn--')) { out.push({ rule: 'link-lookalike-characters', severity: 'HIGH' }); continue; }
    if (!isOwn(host) && /zana/i.test(host)) { out.push({ rule: 'link-impersonates-zana', severity: 'HIGH' }); continue; }
    if (SHORTENERS.includes(host)) { out.push({ rule: 'link-shortener', severity: 'WARN' }); continue; }
    if (!isOwn(host) && LURE_WORDS.test(url.slice(url.indexOf(host)))) out.push({ rule: 'link-credential-lure', severity: 'WARN' });
  }
  return out;
}

/** Check the first bytes of an embedded file (a data: URL or a long base64 string). */
export function scanFile(value: string): Array<{ rule: string; severity: Severity }> {
  const out: Array<{ rule: string; severity: Severity }> = [];
  let b64 = value;
  const m = value.match(/^data:([^;,]*)(?:;[^,]*)?,/i);
  if (m) {
    const mime = (m[1] || '').trim();
    if (/^text\/html|javascript|x-sh|x-msdownload|x-dosexec|android\.package|java-archive|x-executable/i.test(mime)) {
      return [{ rule: 'data-url-program-type', severity: 'HIGH' }];
    }
    if (mime && !ALLOWED_DATA_MIME.test(mime)) out.push({ rule: 'data-url-unexpected-type', severity: 'WARN' });
    b64 = value.slice(m[0].length);
  } else if (!(value.length >= LONG_BASE64 && /^[A-Za-z0-9+/=\s]+$/.test(value.slice(0, 400)))) {
    return out;
  }
  let head: Buffer;
  try { head = Buffer.from(b64.slice(0, 96).replace(/\s+/g, ''), 'base64'); } catch { return out; }
  for (const [rule, test, severity] of BAD_MAGIC) if (test(head)) { out.push({ rule: `file-${rule}`, severity }); break; }
  return out;
}

export function scanString(field: string, value: string): FieldFinding[] {
  const found: FieldFinding[] = [];
  if (!value || typeof value !== 'string') return found;
  const looksFile = value.startsWith('data:') || value.length >= LONG_BASE64;
  if (looksFile) {
    for (const f of scanFile(value)) found.push({ rule: f.rule, severity: f.severity, field, kind: 'FILE' });
    if (value.length > 20_000) return found; // a real photo: do not run text patterns over megabytes
  }
  const sample = value.length > 8000 ? value.slice(0, 8000) : value;
  for (const [rule, re] of INJECTION) if (re.test(sample)) found.push({ rule, severity: 'HIGH', field, kind: 'INJECTION' });
  if (/https?:\/\/|www\./i.test(sample)) for (const l of scanLinks(sample)) found.push({ rule: l.rule, severity: l.severity, field, kind: 'PHISHING' });
  return found;
}

/** Walk a request body, query or params and scan every string in it. */
export function scanValue(value: unknown, field = '', depth = 0, budget = { n: MAX_STRINGS }): FieldFinding[] {
  if (depth > MAX_DEPTH || budget.n <= 0 || value == null) return [];
  if (typeof value === 'string') { budget.n--; return scanString(field, value); }
  if (Array.isArray(value)) return value.slice(0, 100).flatMap((v, i) => scanValue(v, `${field}[${i}]`, depth + 1, budget));
  if (typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>).slice(0, 100).flatMap(([k, v]) => scanValue(v, field ? `${field}.${k}` : k, depth + 1, budget));
  }
  return [];
}

/** Requests we never scan: payment-provider webhooks carry their own signatures and arbitrary JSON. */
export function isExemptPath(path: string): boolean {
  return /\/webhooks\//.test(path);
}
