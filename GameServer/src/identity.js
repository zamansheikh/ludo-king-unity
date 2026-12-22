'use strict';

const crypto = require('crypto');

// Turns a launch token (or a guest's device id) into a stable player id.
//
// Launch tokens are replaced every few minutes, so the id has to come from a
// claim inside the token, never from the token text. Set JWT_SECRET (HS256) or
// JWT_PUBLIC_KEY (RS256, PEM) in production: without one, claims are read but
// not verified and anyone could pose as another player.

const SECRET = process.env.JWT_SECRET || '';
const PUBLIC_KEY = (process.env.JWT_PUBLIC_KEY || '').replace(/\\n/g, '\n');
const ID_CLAIMS = process.env.JWT_ID_CLAIM ? [process.env.JWT_ID_CLAIM] : ['sub', 'userId', 'user_id', 'id'];
const verifies = !!(SECRET || PUBLIC_KEY);

const hash = (text) => crypto.createHash('sha256').update(text).digest('hex').slice(0, 16);

function signatureOk(alg, signed, signature) {
  if (SECRET) {
    if (alg !== 'HS256') return false;
    const expected = crypto.createHmac('sha256', SECRET).update(signed).digest();
    return expected.length === signature.length && crypto.timingSafeEqual(expected, signature);
  }
  return alg === 'RS256' && crypto.verify('RSA-SHA256', Buffer.from(signed), PUBLIC_KEY, signature);
}

/** Claims of a JWT, or null when it is malformed or (if configured) fails verification. */
function claimsOf(token) {
  try {
    const [head, body, sig] = token.split('.');
    if (!head || !body) return null;
    const read = (part) => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
    const claims = read(body);
    if (verifies) {
      if (!signatureOk(read(head).alg, `${head}.${body}`, Buffer.from(sig || '', 'base64url'))) return null;
      if (claims.exp && claims.exp * 1000 < Date.now()) return null;
    }
    return claims;
  } catch { return null; }
}

/** Player id for a signed-in player, or null when the token is not acceptable. */
function idFromToken(token) {
  const claims = claimsOf(token);
  const name = claims && ID_CLAIMS.find((c) => claims[c] !== undefined && claims[c] !== null && claims[c] !== '');
  if (name) return `u_${hash(String(claims[name]))}`;
  return verifies ? null : `u_${hash(token)}`;
}

/** Hashed, because ids are shown to opponents and a raw device id would let them pose as the guest. */
function idFromDevice(deviceId) {
  const device = String(deviceId || '').replace(/[^\w-]/g, '').slice(0, 40);
  return `d_${hash(device || crypto.randomUUID())}`;
}

module.exports = { idFromToken, idFromDevice, verifies };
