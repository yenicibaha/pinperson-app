import crypto from 'node:crypto';

/**
 * Celebrity ids are readable ("lamine-yamal"), so sending them in modes where
 * the name is hidden gives the answer away. This turns an id into a one-off
 * encrypted token; the same face gets a different token every time.
 */
export interface PortraitCodec {
  encode(id: string): string;
  decode(token: string): string | null;
}

const PAD = 64; // constant length, so the token does not leak the name length

export function createPortraitCodec(secret: string): PortraitCodec {
  const key = crypto.createHmac('sha256', secret).update('portrait-token-v1').digest();
  return {
    encode(id) {
      const iv = crypto.randomBytes(12);
      const c = crypto.createCipheriv('aes-256-gcm', key, iv);
      const body = Buffer.concat([c.update(id.padEnd(PAD, ' '), 'utf8'), c.final()]);
      return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64url');
    },
    decode(token) {
      try {
        if (!/^[A-Za-z0-9_-]{40,200}$/.test(token)) return null;
        const buf = Buffer.from(token, 'base64url');
        const d = crypto.createDecipheriv('aes-256-gcm', key, buf.subarray(0, 12), { authTagLength: 16 });
        d.setAuthTag(buf.subarray(12, 28));
        return Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString('utf8').trim();
      } catch {
        return null;
      }
    },
  };
}
