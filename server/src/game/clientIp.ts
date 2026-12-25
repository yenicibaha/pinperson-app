import net from 'node:net';

/**
 * One key per visitor for the request limits. A single IPv6 customer usually owns a whole
 * /64, so counting full IPv6 addresses would let a bot start over with every request.
 */
export function clientKey(address: string | undefined): string {
  const ip = (address ?? '').trim().replace(/^::ffff:(?=\d+\.)/i, '');
  if (net.isIPv4(ip)) return ip;
  if (!net.isIPv6(ip)) return 'unknown';
  const [head, tail] = ip.split('%')[0].toLowerCase().split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const full = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return `${full.slice(0, 4).map((x) => x.replace(/^0+(?=.)/, '')).join(':')}::/64`;
}

/** At most `max` events per window for one key; used for live connections. */
export function createBurstGuard(max: number, windowMs = 60_000) {
  const seen = new Map<string, { count: number; until: number }>();
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [key, v] of seen) if (v.until <= now) seen.delete(key);
  }, windowMs);
  sweep.unref();
  return (key: string, now = Date.now()): boolean => {
    const v = seen.get(key);
    if (!v || v.until <= now) { seen.set(key, { count: 1, until: now + windowMs }); return true; }
    v.count += 1;
    return v.count <= max;
  };
}
