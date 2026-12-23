import { createHmac } from 'node:crypto';
import { verifiedSubject } from './throttle';

const secret = 'x'.repeat(32);
const sign = (claims: object) => {
  const head = Buffer.from('{"alg":"HS256"}').toString('base64url');
  const body = Buffer.from(JSON.stringify(claims)).toString('base64url');
  return `Bearer ${head}.${body}.${createHmac('sha256', secret).update(`${head}.${body}`).digest('base64url')}`;
};

describe('verifiedSubject', () => {
  it('accepts a signed access token', () => {
    expect(verifiedSubject(sign({ typ: 'access', sub: 'u1' }), secret)).toBe('u1');
  });
  it('rejects forged, expired and missing tokens', () => {
    expect(verifiedSubject(sign({ typ: 'access', sub: 'u1' }), 'y'.repeat(32))).toBeNull();
    expect(verifiedSubject(sign({ typ: 'access', sub: 'u1', exp: 1 }), secret)).toBeNull();
    expect(verifiedSubject(undefined, secret)).toBeNull();
  });
});
