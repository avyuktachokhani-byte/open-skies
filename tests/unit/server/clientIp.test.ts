import { describe, expect, it } from 'vitest';
import { clientIp, normalizeIp, UNKNOWN_IP } from '@/server/clientIp';

const headers = (map: Record<string, string>) => (name: string) => map[name] ?? null;

describe('normalizeIp', () => {
  it('accepts IPv4 in its usual spellings', () => {
    expect(normalizeIp('203.0.113.7')).toBe('203.0.113.7');
    expect(normalizeIp(' 203.0.113.7 ')).toBe('203.0.113.7');
    expect(normalizeIp('203.0.113.7:51234')).toBe('203.0.113.7');
    expect(normalizeIp('::ffff:203.0.113.7')).toBe('203.0.113.7');
  });

  it('reduces IPv6 to its /64, so one subscriber cannot rotate through addresses', () => {
    expect(normalizeIp('2001:db8:1:2:aaaa:bbbb:cccc:dddd')).toBe('2001:db8:1:2::/64');
    expect(normalizeIp('2001:db8:1:2::1')).toBe('2001:db8:1:2::/64');
    expect(normalizeIp('2001:0db8:0001:0002:0:0:0:9')).toBe('2001:db8:1:2::/64');
    expect(normalizeIp('[2001:db8::5]:443')).toBe('2001:db8:0:0::/64');
    expect(normalizeIp('::1')).toBe('0:0:0:0::/64');
    expect(normalizeIp('fe80::1%eth0')).toBe('fe80:0:0:0::/64');
  });

  it('rejects everything that is not an address', () => {
    for (const bad of ['', 'localhost', '1.2.3', '999.1.1.1', '1.2.3.4, 5.6.7.8', '<script>', 'x'.repeat(100), '12345::']) {
      expect(normalizeIp(bad), bad).toBeNull();
    }
  });
});

describe('clientIp', () => {
  it('ignores forwarding headers unless a trusted proxy set them', () => {
    const spoofed = headers({ 'x-forwarded-for': '1.1.1.1', 'x-real-ip': '2.2.2.2' });
    expect(clientIp({ header: spoofed, remoteAddress: '198.51.100.4', trustProxy: false })).toBe('198.51.100.4');
    expect(clientIp({ header: spoofed, trustProxy: false })).toBe(UNKNOWN_IP);
  });

  it('behind a trusted proxy, takes the entry the proxy appended — not one the client injected', () => {
    // The client sent "x-forwarded-for: 1.1.1.1"; the proxy appended the address it saw.
    expect(clientIp({ header: headers({ 'x-forwarded-for': '1.1.1.1, 198.51.100.4' }), trustProxy: true })).toBe('198.51.100.4');
    expect(clientIp({ header: headers({ 'x-forwarded-for': '198.51.100.4' }), trustProxy: true })).toBe('198.51.100.4');
  });

  it('prefers the headers Vercel sets itself', () => {
    const header = headers({ 'x-forwarded-for': '1.1.1.1', 'x-real-ip': '198.51.100.4', 'x-vercel-forwarded-for': '198.51.100.5' });
    expect(clientIp({ header, trustProxy: true })).toBe('198.51.100.5');
  });

  it('falls back when a header holds no address, and never returns raw header text', () => {
    const header = headers({ 'x-real-ip': 'not-an-ip', 'x-forwarded-for': '"><script>alert(1)</script>' });
    expect(clientIp({ header, remoteAddress: '::ffff:198.51.100.4', trustProxy: true })).toBe('198.51.100.4');
    expect(clientIp({ header, trustProxy: true })).toBe(UNKNOWN_IP);
    expect(clientIp({ header: headers({ 'x-forwarded-for': `${'1.1.1.1,'.repeat(400)}2.2.2.2` }), trustProxy: true })).toBe(UNKNOWN_IP);
  });
});
