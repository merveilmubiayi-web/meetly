import { getTrustedClientIp } from './client-ip-tracker';

describe('getTrustedClientIp', () => {
  it('uses Render Cloudflare client IP instead of caller-controlled X-Forwarded-For', () => {
    expect(
      getTrustedClientIp({
        headers: {
          'cf-connecting-ip': '198.51.100.24',
          'x-forwarded-for': '127.0.0.1',
        },
        ip: '10.0.0.4',
      }),
    ).toBe('198.51.100.24');
  });

  it('groups IPv6 privacy addresses by /64', () => {
    expect(
      getTrustedClientIp({
        headers: { 'cf-connecting-ip': '2001:db8:abcd:12::1234' },
      }),
    ).toBe('2001:0db8:abcd:0012::/64');
  });

  it('normalizes IPv4-mapped IPv6 addresses to their IPv4 identity', () => {
    expect(
      getTrustedClientIp({
        headers: { 'cf-connecting-ip': '::ffff:192.0.2.44' },
      }),
    ).toBe('192.0.2.44');
  });

  it('falls back to the socket address when the trusted header is invalid', () => {
    expect(
      getTrustedClientIp({
        headers: { 'cf-connecting-ip': 'not-an-ip', 'x-forwarded-for': '203.0.113.99' },
        ip: '10.0.0.5',
      }),
    ).toBe('10.0.0.5');
  });
});
