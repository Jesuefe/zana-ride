import { LAYOUT_MARKER, codeEmail, emailShell, wrapFragment } from './layout';
import { noticeEmail } from './notice-template';

describe('email layout', () => {
  it('every layout carries the marker, logo and support footer', () => {
    for (const html of [
      wrapFragment('<p>hello</p>'),
      codeEmail({ kicker: 'Code', title: 'Your code', code: '123 456', sub: '5 minutes', paragraph: 'Enter it.', warning: 'Do not share.' }),
      noticeEmail({ preheader: 'p', kicker: 'k', title: 't', paragraphs: ['a'], button: { label: 'Go', url: 'https://app.zanaride.rw' } }),
    ]) {
      expect(html).toContain(LAYOUT_MARKER);
      expect(html).toContain('/email/zana-mark.png');
      expect(html).toContain('support@zanaride.rw');
    }
  });
  it('escapes user text in notices', () => {
    const html = noticeEmail({ preheader: 'x', kicker: 'k', title: '<b>t</b>', paragraphs: ['<script>alert(1)</script>'] });
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });
  it('car hero swaps the dark block for the animated picture', () => {
    const html = noticeEmail({ preheader: 'x', kicker: 'k', title: 't', paragraphs: [], hero: 'car' });
    expect(html).toContain('hero-car.gif');
    expect(emailShell({ preheader: '', body: '' })).not.toContain('hero-car.gif');
  });
});
