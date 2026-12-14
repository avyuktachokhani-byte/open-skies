import { isIP } from 'node:net';

/** Rate-limit key used when no usable address is known. */
export const UNKNOWN_IP = 'unknown';

/**
 * Canonical rate-limit key for an address: IPv4 as is (also when IPv4-mapped), IPv6 reduced to
 * its /64 network, because one subscriber controls a whole /64 and could otherwise rotate
 * through it to dodge per-IP limits. Returns null for anything that is not an IP address.
 */
export function normalizeIp(value: string): string | null {
  let ip = value.trim();
  if (ip.length === 0 || ip.length > 64) {
    return null;
  }
  // "[::1]:1234" and "1.2.3.4:1234" (some proxies append the port).
  const bracketed = /^\[([^\]]+)\](?::\d+)?$/.exec(ip);
  if (bracketed) {
    ip = bracketed[1];
  } else if (/^\d{1,3}(\.\d{1,3}){3}:\d+$/.test(ip)) {
    ip = ip.slice(0, ip.lastIndexOf(':'));
  }
  const zone = ip.indexOf('%');
  if (zone !== -1) {
    ip = ip.slice(0, zone);
  }
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(ip);
  if (mapped) {
    ip = mapped[1];
  }
  const family = isIP(ip);
  if (family === 4) {
    return ip;
  }
  if (family !== 6) {
    return null;
  }
  // Expand "::" and keep the first four groups.
  const [head, tail] = ip.toLowerCase().split('::');
  const headGroups = head ? head.split(':') : [];
  const tailGroups = tail ? tail.split(':') : [];
  const missing = Math.max(0, 8 - headGroups.length - tailGroups.length);
  const groups = [...headGroups, ...(ip.includes('::') ? new Array<string>(missing).fill('0') : []), ...tailGroups];
  return `${groups
    .slice(0, 4)
    .map((group) => group.replace(/^0+(?=.)/, ''))
    .join(':')}::/64`;
}

export interface ClientIpSource {
  /** Reads a request header (case-insensitive name). */
  header: (name: string) => string | null | undefined;
  /** Address of the TCP peer, when the server can see it. */
  remoteAddress?: string | null;
  /**
   * True when the request came through a proxy that sets the forwarding headers itself, as
   * Vercel does (it overwrites what the client sent). False when clients connect directly:
   * then the headers are whatever the client wrote and must be ignored.
   */
  trustProxy: boolean;
}

/**
 * The client's address for per-IP limits. Never returns a value the client could choose freely:
 * forwarding headers are read only behind a trusted proxy, and then the right-most
 * `x-forwarded-for` entry is used — the one the proxy appended — not anything further left
 * that the client may have injected.
 */
export function clientIp(source: ClientIpSource): string {
  if (source.trustProxy) {
    for (const name of ['x-vercel-forwarded-for', 'x-real-ip', 'x-forwarded-for']) {
      const value = source.header(name);
      if (!value || value.length > 1024) {
        continue;
      }
      const parts = value.split(',');
      const ip = normalizeIp(parts[parts.length - 1]);
      if (ip) {
        return ip;
      }
    }
  }
  return (source.remoteAddress && normalizeIp(source.remoteAddress)) || UNKNOWN_IP;
}
