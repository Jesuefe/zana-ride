import { backoffSeconds, deriveWebhookSecret, signWebhook, verifyWebhook, webhookUrlError } from './partner-webhook.rules';

describe('partner webhook rules', () => {
  it('signs and verifies, rejects tampering and stale timestamps', () => {
    const s = deriveWebhookSecret('master', 'p1', 1);
    const body = '{"a":1}';
    const h = signWebhook(s, body, 1000);
    expect(verifyWebhook(s, body, h, 1100)).toBe(true);
    expect(verifyWebhook(s, '{"a":2}', h, 1100)).toBe(false);
    expect(verifyWebhook(s, body, h, 2000)).toBe(false);
    expect(verifyWebhook(deriveWebhookSecret('master', 'p1', 2), body, h, 1100)).toBe(false);
    expect(verifyWebhook(s, body, 'garbage', 1100)).toBe(false);
  });
  it('derives distinct secrets per partner and version', () => {
    expect(deriveWebhookSecret('m', 'a', 1)).not.toBe(deriveWebhookSecret('m', 'b', 1));
    expect(deriveWebhookSecret('m', 'a', 1)).not.toBe(deriveWebhookSecret('m', 'a', 2));
  });
  it('accepts only public https urls', () => {
    expect(webhookUrlError('https://api.zizu.example/hooks/zana')).toBeNull();
    for (const bad of ['http://x.com/h', 'https://localhost/h', 'https://127.0.0.1/h', 'https://10.0.0.5/h', 'https://169.254.169.254/x', 'https://192.168.1.1/h', 'https://[::1]/h', 'https://a.com:8443/h', 'https://u:p@a.com/h', 'https://intranet/h', 'not a url']) {
      expect(webhookUrlError(bad)).not.toBeNull();
    }
  });
  it('backs off increasingly', () => {
    expect(backoffSeconds(1)).toBeLessThan(backoffSeconds(4));
    expect(backoffSeconds(99)).toBe(backoffSeconds(8));
  });
});
