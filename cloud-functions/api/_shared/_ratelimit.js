import crypto from 'node:crypto';
import { unwrap } from './_db.js';

// 独立限流模块：不依赖 Hono，供普通 onRequest 入口（favicon）与 Hono 入口共用。

export function sha256Hex(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

export function getClientIpHash(c) {
  const req = c?.req;
  const header = (name) => (typeof req?.header === 'function' ? req.header(name) : '') || '';
  const forwarded = header('x-forwarded-for').split(',')[0].trim();
  const ip = String(
    c?.env?.__clientIp ||
      header('eo-connecting-ip') ||
      forwarded ||
      header('x-real-ip') ||
      '',
  ).trim();
  return ip ? sha256Hex(`ip:${ip}`) : '';
}

export async function getRateLimitCount(db, scope, identifier, ipHash = '', windowMinutes = 15) {
  const since = new Date(Date.now() - windowMinutes * 60 * 1000).toISOString();
  const [identifierRows, ipRows] = await Promise.all([
    db
      .from('favorite_login_attempts')
      .select('id')
      .eq('scope', scope)
      .eq('identifier', identifier)
      .gte('failed_at', since)
      .limit(200),
    ipHash
      ? db
          .from('favorite_login_attempts')
          .select('id')
          .eq('scope', scope)
          .eq('ip_hash', ipHash)
          .gte('failed_at', since)
          .limit(200)
      : Promise.resolve({ data: [], error: null }),
  ]);
  const byIdentifier = Array.isArray(unwrap(identifierRows)) ? unwrap(identifierRows).length : 0;
  const byIp = Array.isArray(unwrap(ipRows)) ? unwrap(ipRows).length : 0;
  return { byIdentifier, byIp };
}

export async function isRateLimited(db, scope, identifier, ipHash, limits = {}) {
  const maxId = limits.identifier ?? 10;
  const maxIp = limits.ip ?? 30;
  const { byIdentifier, byIp } = await getRateLimitCount(db, scope, identifier, ipHash);
  return byIdentifier >= maxId || (ipHash && byIp >= maxIp);
}

export async function recordAttempt(db, scope, identifier, ipHash = '') {
  try {
    await db.from('favorite_login_attempts').insert({
      scope,
      identifier: String(identifier || '').slice(0, 200),
      ip_hash: String(ipHash || ''),
      failed_at: new Date().toISOString(),
    });
  } catch {
    // Do not block login flow on rate-limit logging failures.
  }
}
