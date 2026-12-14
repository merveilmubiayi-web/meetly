import { isIP } from 'node:net';

function normalizeIpv6Subnet(address: string): string {
  const normalized = address.toLowerCase().split('%')[0];
  const mappedIpv4 = normalized.match(/^(?:::ffff:|0:0:0:0:0:ffff:)(\\d+\\.\\d+\\.\\d+\\.\\d+)$/);
  if (mappedIpv4 && isIP(mappedIpv4[1]) === 4) return mappedIpv4[1];

  const [leftPart, rightPart = ''] = normalized.split('::');
  const left = leftPart ? leftPart.split(':') : [];
  const right = rightPart ? rightPart.split(':') : [];
  const missing = Math.max(0, 8 - left.length - right.length);
  const groups = [...left, ...Array(missing).fill('0'), ...right];

  // Group IPv6 privacy addresses into their /64 network to prevent easy
  // rate-limit evasion by rotating interface identifiers.
  return `${groups
    .slice(0, 4)
    .map((group) => Number.parseInt(group || '0', 16).toString(16).padStart(4, '0'))
    .join(':')}::/64`;
}

export function getTrustedClientIp(request: Record<string, unknown>): string {
  const headers = request.headers as Record<string, unknown> | undefined;
  const forwardedClientIp = headers?.['cf-connecting-ip'];
  const candidate =
    typeof forwardedClientIp === 'string'
      ? forwardedClientIp.trim()
      : Array.isArray(forwardedClientIp) && typeof forwardedClientIp[0] === 'string'
        ? forwardedClientIp[0].trim()
        : '';

  // Render's Cloudflare ingress overwrites CF-Connecting-IP with the visitor
  // address. Do not trust caller-controlled X-Forwarded-For on this platform.
  if (candidate && isIP(candidate) === 4) return candidate;
  if (candidate && isIP(candidate) === 6) return normalizeIpv6Subnet(candidate);

  const socket = request.socket as { remoteAddress?: unknown } | undefined;
  const fallback =
    typeof request.ip === 'string'
      ? request.ip
      : typeof socket?.remoteAddress === 'string'
        ? socket.remoteAddress
        : 'unknown';

  return isIP(fallback) === 6 ? normalizeIpv6Subnet(fallback) : fallback;
}
