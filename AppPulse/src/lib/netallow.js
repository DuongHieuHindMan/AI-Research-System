// The internal-network layer of the gate: a machine that connects directly (LAN, not through a proxy on this host)
// is let through to the Gmail step only from an allowed IP. Plain functions, no database, so tests load them alone.

// RFC 1918 private ranges: the default when LAN_ALLOWED_IPS is empty.
export const PRIVATE_RANGES = ['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16'];

const LOOPBACK = new Set(['127.0.0.1', '::1']);

/** The TCP peer's address, an IPv4-mapped IPv6 one (::ffff:1.2.3.4) written as plain IPv4. */
export function peerAddress(req) {
  return String(req.socket?.remoteAddress || '').replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/i, '');
}

export const isLoopback = ip => LOOPBACK.has(ip) || /^127\.\d+\.\d+\.\d+$/.test(ip);

function ipv4ToInt(ip) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  if (parts.some(p => p > 255)) return null;
  return ((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3];
}

/**
 * Parses LAN_ALLOWED_IPS: comma- or space-separated IPv4 addresses and CIDR ranges (192.168.1.0/24), or exact IPv6
 * addresses. Empty means the private ranges. Entries that do not parse are returned in `invalid` and ignored.
 */
export function parseAllowList(raw) {
  const entries = String(raw ?? '').split(/[\s,]+/).map(s => s.trim()).filter(Boolean);
  const list = entries.length ? entries : PRIVATE_RANGES;
  const rules = [];
  const invalid = [];
  for (const entry of list) {
    const [addr, bitsRaw] = entry.split('/');
    const base = ipv4ToInt(addr);
    if (base != null) {
      const bits = bitsRaw == null ? 32 : Number(bitsRaw);
      if (!Number.isInteger(bits) || bits < 0 || bits > 32) { invalid.push(entry); continue; }
      const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
      rules.push({ entry, kind: 'v4', net: (base & mask) >>> 0, mask });
    } else if (bitsRaw == null && addr.includes(':')) {
      rules.push({ entry, kind: 'v6', ip: addr.toLowerCase() });
    } else {
      invalid.push(entry);
    }
  }
  return { rules, invalid, usingDefault: !entries.length };
}

export function ipMatches(ip, rules) {
  const n = ipv4ToInt(ip);
  const lower = String(ip).toLowerCase();
  return rules.some(r => (r.kind === 'v4' ? n != null && ((n & r.mask) >>> 0) === r.net : r.ip === lower));
}

/**
 * True when the request may go on to the Gmail step. The TCP peer decides, never a header a client can write:
 * a loopback peer is this machine or a proxy running on it (Cloudflare Tunnel), whose visitors sign in with Google;
 * any other peer connected straight to the server and must be on the allow list.
 */
export function networkAllowed(req, rules) {
  const ip = peerAddress(req);
  return isLoopback(ip) || ipMatches(ip, rules);
}
