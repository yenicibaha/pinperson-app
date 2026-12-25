import crypto from 'node:crypto';

/**
 * Server-issued, HMAC-signed anonymous identity.
 *
 * `playerId` is still a lightweight, account-less identifier, but it is now
 * minted AND signed by the server. A `playerToken` is `playerId.<sig>` where
 * `<sig>` is base64url(HMAC-SHA256(playerId, secret)). A client therefore can
 * no longer act as a `playerId` it was never issued: without the secret it
 * cannot forge a matching signature, so it cannot submit scores or ELO under
 * another player's id.
 *
 * Threat model (no accounts, no passwords): the guarantee is "a client cannot
 * present a valid token for an id the server did not sign for it". Since there
 * is no login, we cannot stop someone who already knows a victim's full token
 * from reusing it, but a token lives only in that player's own localStorage and
 * is never exposed by any API response.
 *
 * The server never signs an id chosen by the caller: ids are public (they are on
 * the leaderboard), so doing that would hand anyone a token for any player.
 */
export interface Identity {
  /** Mint a brand-new signed anonymous identity. */
  mint(): { playerId: string; playerToken: string };
  /** Constant-time verification that `token` is a valid signature for `playerId`. */
  verify(playerId: unknown, token: unknown): boolean;
}

function newPlayerId(): string {
  // Keep the historical `w-` prefix so legacy and new ids look alike.
  return 'w-' + crypto.randomBytes(8).toString('hex');
}

function signature(playerId: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(playerId).digest('base64url');
}

/**
 * Resolve the HMAC secret from the environment. If unset, generate a strong
 * random secret for this process so local/dev still works — but warn loudly,
 * because that means tokens do not survive a restart (every player re-bootstraps
 * a fresh id, losing ELO/streak continuity). Production MUST set a stable value.
 */
export function resolvePlayerIdSecret(): string {
  const fromEnv = process.env.PLAYER_ID_SECRET?.trim();
  if (process.env.NODE_ENV === 'production' && (!fromEnv || fromEnv.length < 32)) {
    // Starting with a throwaway key would silently cut every player off from their ELO.
    throw new Error('PLAYER_ID_SECRET (32+ random characters) is required in production');
  }
  if (fromEnv && fromEnv.length >= 16) {
    return fromEnv;
  }
  if (fromEnv && fromEnv.length < 16) {
    console.warn(
      '[server] PLAYER_ID_SECRET is set but shorter than 16 chars — please use a long random value.'
    );
    return fromEnv;
  }
  const generated = crypto.randomBytes(32).toString('base64url');
  console.warn(
    '[server] PLAYER_ID_SECRET not set — generated an ephemeral dev secret. ' +
      'Signed player identities will NOT survive a restart. Set PLAYER_ID_SECRET in production.'
  );
  return generated;
}

export function createIdentity(secret: string): Identity {
  return {
    mint() {
      const playerId = newPlayerId();
      return { playerId, playerToken: `${playerId}.${signature(playerId, secret)}` };
    },
    verify(playerId: unknown, token: unknown): boolean {
      if (typeof playerId !== 'string' || typeof token !== 'string') return false;
      if (!playerId || !token) return false;
      const expected = `${playerId}.${signature(playerId, secret)}`;
      const a = Buffer.from(token);
      const b = Buffer.from(expected);
      // timingSafeEqual requires equal-length buffers.
      if (a.length !== b.length) return false;
      return crypto.timingSafeEqual(a, b);
    },
  };
}
