import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { SignJWT, jwtVerify, EncryptJWT, jwtDecrypt } from 'jose';
import { getCookie, setCookie } from 'hono/cookie';
import { TOTP, Secret } from 'otpauth';
import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from '@simplewebauthn/server';
import { ApiError, apiError } from './_http.js';
import {
  getDb,
  getSettingsMap,
  getUserById,
  getActiveSession,
  hasUsers,
  mapUserRow,
  publicUser,
  rpc,
  unwrap,
  toMs,
} from './_db.js';
import { DEFAULT_WEBSITE } from './_schemas.js';
import {
  getClientIpHash,
  getRateLimitCount,
  isRateLimited,
  recordAttempt,
  sha256Hex,
} from './_ratelimit.js';

export { getClientIpHash, getRateLimitCount, isRateLimited, recordAttempt, sha256Hex };

const scryptAsync = promisify(crypto.scrypt);

export const SESSION_COOKIE = 'favorite_session';
export const MARKER_COOKIE = 'favorite_has_session';
export const PENDING_COOKIE = 'favorite_pending';
export const TOTP_SETUP_COOKIE = 'favorite_totp_setup';
const JWT_ISSUER = 'favorite';
const JWT_AUDIENCE = 'favorite-auth';
const PENDING_TTL_SECONDS = 600;
const TOTP_SETUP_TTL_SECONDS = 600;

export function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function timingSafeEqualStr(a, b) {
  const left = Buffer.from(String(a ?? ''));
  const right = Buffer.from(String(b ?? ''));
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

export function getCookieSecret(env) {
  const secret = String(env?.COOKIE_SECRET || '');
  if (Buffer.byteLength(secret, 'utf8') < 32) {
    throw new ApiError(503, 'AUTH_CONFIG_MISSING', '服务端 COOKIE_SECRET 未配置或长度不足 32 字节');
  }
  return secret;
}

export function deriveKey(env, label) {
  const secret = getCookieSecret(env);
  return Buffer.from(
    crypto.hkdfSync(
      'sha256',
      Buffer.from(secret, 'utf8'),
      Buffer.alloc(0),
      Buffer.from(String(label), 'utf8'),
      32,
    ),
  );
}

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const params = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
  const hash = await scryptAsync(String(password), salt, 64, params);
  return `scrypt$16384$8$1$${salt.toString('base64url')}$${Buffer.from(hash).toString('base64url')}`;
}

export async function verifyPassword(password, stored) {
  try {
    if (!stored || typeof stored !== 'string') return false;
    const parts = stored.split('$');
    if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
    const N = Number(parts[1]);
    const r = Number(parts[2]);
    const p = Number(parts[3]);
    const salt = Buffer.from(parts[4], 'base64url');
    const expected = Buffer.from(parts[5], 'base64url');
    const actual = await scryptAsync(String(password), salt, expected.length, {
      N,
      r,
      p,
      maxmem: 64 * 1024 * 1024,
    });
    const actualBuf = Buffer.from(actual);
    if (actualBuf.length !== expected.length) return false;
    return crypto.timingSafeEqual(actualBuf, expected);
  } catch {
    return false;
  }
}

export function encryptSecret(env, plaintext) {
  const key = deriveKey(env, 'totp-encrypt');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    ciphertext: Buffer.concat([encrypted, tag]).toString('base64url'),
    nonce: iv.toString('base64url'),
  };
}

export function decryptSecret(env, ciphertext, nonce) {
  const key = deriveKey(env, 'totp-encrypt');
  const raw = Buffer.from(ciphertext, 'base64url');
  const iv = Buffer.from(nonce, 'base64url');
  const data = raw.subarray(0, raw.length - 16);
  const tag = raw.subarray(raw.length - 16);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
}

export function hashRecoveryCode(env, code) {
  const normalized = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const key = deriveKey(env, 'recovery-pepper');
  return crypto.createHmac('sha256', key).update(normalized).digest('base64url');
}

export function generateRecoveryCodes(env, count = 8) {
  const codes = [];
  const hashes = [];
  for (let i = 0; i < count; i++) {
    const raw = crypto.randomBytes(10).toString('hex').toUpperCase();
    const code = raw.match(/.{1,4}/g).join('-');
    codes.push(code);
    hashes.push(hashRecoveryCode(env, code));
  }
  return { codes, hashes };
}

function cookieOptions(c, env, maxAge, httpOnly = true) {
  const appOrigin = env?.APP_ORIGIN || '';
  let secure = appOrigin.startsWith('https://');
  if (!secure) {
    try {
      secure = new URL(c.req.url).protocol === 'https:';
    } catch {
      secure = false;
    }
  }
  const opts = {
    path: '/',
    sameSite: 'Lax',
    httpOnly,
    secure,
  };
  if (typeof maxAge === 'number') opts.maxAge = maxAge;
  return opts;
}

export function setAuthCookies(c, env, token, maxAge) {
  setCookie(c, SESSION_COOKIE, token, cookieOptions(c, env, maxAge, true));
  setCookie(c, MARKER_COOKIE, '1', cookieOptions(c, env, maxAge, false));
}

export function clearSessionCookies(c, env) {
  setCookie(c, SESSION_COOKIE, '', cookieOptions(c, env, 0, true));
  setCookie(c, MARKER_COOKIE, '', cookieOptions(c, env, 0, false));
}

export function clearPendingCookie(c, env) {
  setCookie(c, PENDING_COOKIE, '', cookieOptions(c, env, 0, true));
}

export function clearTotpSetupCookie(c, env) {
  setCookie(c, TOTP_SETUP_COOKIE, '', cookieOptions(c, env, 0, true));
}

export function clearAllAuthCookies(c, env) {
  clearSessionCookies(c, env);
  clearPendingCookie(c, env);
  clearTotpSetupCookie(c, env);
}

export async function signPendingToken(env, payload) {
  const key = new Uint8Array(deriveKey(env, 'auth-sign'));
  return new SignJWT(payload)
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(JWT_ISSUER)
    .setAudience(JWT_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${PENDING_TTL_SECONDS}s`)
    .setJti(randomToken(12))
    .sign(key);
}

export async function verifyPendingToken(env, token) {
  try {
    const key = new Uint8Array(deriveKey(env, 'auth-sign'));
    const { payload } = await jwtVerify(token, key, {
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
    });
    return payload;
  } catch {
    return null;
  }
}

export async function encryptFlowToken(env, payload, ttlSeconds = TOTP_SETUP_TTL_SECONDS) {
  const key = new Uint8Array(deriveKey(env, 'auth-encrypt'));
  return new EncryptJWT(payload)
    .setProtectedHeader({ alg: 'dir', enc: 'A256GCM' })
    .setIssuer(JWT_ISSUER)
    .setAudience(JWT_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${ttlSeconds}s`)
    .setJti(randomToken(12))
    .encrypt(key);
}

export async function decryptFlowToken(env, token) {
  try {
    const key = new Uint8Array(deriveKey(env, 'auth-encrypt'));
    const { payload } = await jwtDecrypt(token, key, {
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
    });
    return payload;
  } catch {
    return null;
  }
}

export function setPendingCookie(c, env, token) {
  setCookie(c, PENDING_COOKIE, token, cookieOptions(c, env, PENDING_TTL_SECONDS, true));
}

export function setTotpSetupCookie(c, env, token) {
  setCookie(c, TOTP_SETUP_COOKIE, token, cookieOptions(c, env, TOTP_SETUP_TTL_SECONDS, true));
}

export function getSessionExpirySeconds(settingsRows) {
  const website = settingsRows?.website || {};
  const expiry = website.passwordExpiry || DEFAULT_WEBSITE.passwordExpiry;
  const unit = expiry?.unit || 'week';
  const value = Math.max(1, Number(expiry?.value) || 1);
  const multipliers = {
    day: 86400,
    week: 604800,
    month: 2592000,
    year: 31536000,
    permanent: 31536000,
  };
  return Math.min((multipliers[unit] || 604800) * value, 365 * 86400);
}

export async function issueSession(c, env, db, user, maxAgeOverride) {
  const settings = await getSettingsMap(db);
  const maxAge = maxAgeOverride ?? getSessionExpirySeconds(settings);
  const id = crypto.randomUUID();
  const token = randomToken(32);
  const tokenHash = sha256Hex(token);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + maxAge * 1000);
  unwrap(
    await db.from('favorite_sessions').insert({
      id,
      user_id: user.id,
      token_hash: tokenHash,
      expires_at: expiresAt.toISOString(),
      created_at: now.toISOString(),
      last_seen_at: now.toISOString(),
      user_agent: String(c.req.header('user-agent') || '').slice(0, 300),
      ip_hash: getClientIpHash(c),
    }),
  );
  try {
    unwrap(
      await db
        .from('favorite_users')
        .update({ last_login_at: now.toISOString(), updated_at: now.toISOString() })
        .eq('id', user.id),
    );
  } catch {
    // 登录时间更新失败不影响登录流程
  }
  setAuthCookies(c, env, token, maxAge);
  clearPendingCookie(c, env);
  return { id, token, maxAge, expiresAt: expiresAt.toISOString() };
}

export async function getAuthContext(c, env, db) {
  const token = getCookie(c, SESSION_COOKIE);
  if (!token) return null;
  const session = await getActiveSession(db, sha256Hex(token));
  if (!session) return null;
  const user = await getUserById(db, session.user_id);
  if (!user || !user.is_active) return null;
  const lastSeen = toMs(session.last_seen_at) || 0;
  if (Date.now() - lastSeen > 45 * 60 * 1000) {
    try {
      await db
        .from('favorite_sessions')
        .update({ last_seen_at: new Date().toISOString() })
        .eq('id', session.id);
    } catch {
      // 活跃时间更新失败不影响鉴权
    }
  }
  return { session, user };
}

export async function requireAuth(c, env, db, { admin = false, allowMustChange = false } = {}) {
  const ctx = await getAuthContext(c, env, db);
  if (!ctx) {
    apiError(401, 'AUTH_REQUIRED', '请先登录');
  }
  if (!allowMustChange && ctx.user.must_change_password) {
    apiError(403, 'PASSWORD_CHANGE_REQUIRED', '首次登录或密码重置后需要先修改密码');
  }
  if (admin && ctx.user.role !== 'admin') {
    apiError(403, 'FORBIDDEN', '需要管理员权限');
  }
  return ctx;
}

export async function getMeResponse(c, env, db) {
  const setupRequired = !(await hasUsers(db));
  const ctx = await getAuthContext(c, env, db);
  if (!ctx) {
    if (getCookie(c, SESSION_COOKIE) || getCookie(c, MARKER_COOKIE)) {
      clearSessionCookies(c, env);
    }
    return { setupRequired, authenticated: false, user: null };
  }
  return {
    setupRequired: false,
    authenticated: true,
    user: publicUser(ctx.user),
  };
}

export function getWebAuthnConfig(c, env) {
  const configured = String(env?.APP_ORIGIN || '').replace(/\/$/, '');
  let origin = configured;
  if (!origin) {
    const reqUrl = new URL(c.req.url);
    if (['localhost', '127.0.0.1', '::1'].includes(reqUrl.hostname)) {
      origin = reqUrl.origin;
    } else {
      apiError(503, 'APP_ORIGIN_MISSING', '服务端未配置 APP_ORIGIN，无法进行 Passkey 校验');
    }
  }
  let parsed;
  try {
    parsed = new URL(origin);
  } catch {
    apiError(503, 'APP_ORIGIN_INVALID', 'APP_ORIGIN 配置格式不正确');
  }
  return { origin, rpID: parsed.hostname, rpName: 'favorite' };
}

export async function createAuthChallenge(db, { userId = null, purpose, challenge, payload = {}, ttlSeconds = 300 }) {
  const id = crypto.randomUUID();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttlSeconds * 1000);
  unwrap(
    await db.from('favorite_auth_challenges').insert({
      id,
      user_id: userId,
      purpose,
      challenge,
      payload,
      expires_at: expiresAt.toISOString(),
      created_at: now.toISOString(),
    }),
  );
  return id;
}

export async function consumeAuthChallenge(db, id, purpose, tokenHash = null) {
  if (!id) apiError(400, 'CHALLENGE_MISSING', '缺少认证挑战');
  const row = await rpc(db, 'favorite_consume_auth_challenge', {
    p_id: id,
    p_token_hash: tokenHash,
    p_purpose: purpose,
  });
  if (!row) apiError(400, 'CHALLENGE_INVALID', '认证挑战无效或已过期');
  return row;
}

export function isTOTPEnabled(userTotpRow) {
  return Boolean(userTotpRow && userTotpRow.enabled_at);
}

export function generateTotpSetup(env, user) {
  const secret = new Secret({ size: 20 });
  const totp = new TOTP({
    issuer: 'favorite',
    label: user.username,
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret,
  });
  const encrypted = encryptSecret(env, secret.base32);
  return {
    secret: secret.base32,
    uri: totp.toString(),
    ...encrypted,
  };
}

export async function verifyTOTPCode(db, env, user, userTotpRow, code) {
  const token = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(token)) return false;
  const secretBase32 = decryptSecret(env, userTotpRow.secret_ciphertext, userTotpRow.secret_nonce);
  const totp = new TOTP({
    issuer: 'favorite',
    label: user.username,
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: Secret.fromBase32(secretBase32),
  });
  const delta = totp.validate({ token, window: 1 });
  if (delta === null) return false;
  const step = totp.counter() + delta;
  const result = await rpc(db, 'favorite_consume_totp_step', { p_user_id: user.id, p_step: step });
  return Boolean(result?.ok);
}

export async function maybeCleanup(db) {
  if (Math.random() > 0.05) return;
  try {
    await rpc(db, 'favorite_cleanup_expired_auth_data', {});
  } catch {
    // Cleanup is opportunistic; never fail request.
  }
}

export async function assertReauthPassword(db, user, password, ipHash) {
  if (await isRateLimited(db, 'reauth', user.id, ipHash, { identifier: 10, ip: 40 })) {
    apiError(429, 'RATE_LIMITED', '操作过于频繁，请稍后再试');
  }
  const ok = await verifyPassword(password, user.password_hash);
  if (!ok) {
    await recordAttempt(db, 'reauth', user.id, ipHash);
    apiError(403, 'REAUTH_FAILED', '当前密码验证失败');
  }
}

export function buildUserResponse(row) {
  return publicUser(row);
}

export function userRowFromDb(row) {
  return mapUserRow(row);
}

export async function getTotpRow(db, userId) {
  return unwrap(
    await db.from('favorite_user_totp').select('*').eq('user_id', userId).maybeSingle(),
  );
}

export async function getWebAuthnCredentialById(db, credentialId) {
  return unwrap(
    await db
      .from('favorite_webauthn_credentials')
      .select('*')
      .eq('id', credentialId)
      .maybeSingle(),
  );
}

export async function listWebAuthnCredentials(db, userId) {
  const rows = unwrap(
    await db
      .from('favorite_webauthn_credentials')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false }),
  );
  return Array.isArray(rows) ? rows : [];
}

export function toWebAuthnCredential(row) {
  return {
    id: row.id,
    publicKey: Buffer.from(row.public_key, 'base64url'),
    counter: Number(row.counter || 0),
    transports: Array.isArray(row.transports) ? row.transports : [],
  };
}

export async function verifyPasskeyRegistration({
  c,
  env,
  db,
  user,
  challengeId,
  response,
  name,
}) {
  const config = getWebAuthnConfig(c, env);
  const challengeRow = await consumeAuthChallenge(db, challengeId, 'webauthn_register');
  if (challengeRow.userId !== user.id) apiError(400, 'CHALLENGE_INVALID', '认证挑战不匹配');
  let verification;
  try {
    verification = await verifyRegistrationResponse({
      response,
      expectedChallenge: challengeRow.challenge,
      expectedOrigin: config.origin,
      expectedRPID: config.rpID,
      requireUserPresence: true,
      requireUserVerification: false,
    });
  } catch {
    apiError(400, 'PASSKEY_VERIFY_FAILED', 'Passkey 验证失败');
  }
  if (!verification.verified || !verification.registrationInfo) {
    apiError(400, 'PASSKEY_VERIFY_FAILED', 'Passkey 注册验证失败');
  }
  const info = verification.registrationInfo;
  const credential = info.credential;
  const id = credential.id;
  const publicKey = Buffer.from(credential.publicKey).toString('base64url');
  const transports = Array.isArray(credential.transports)
    ? credential.transports
    : Array.isArray(response?.response?.transports)
      ? response.response.transports
      : [];
  unwrap(
    await db.from('favorite_webauthn_credentials').insert({
      id,
      user_id: user.id,
      public_key: publicKey,
      counter: Number(credential.counter || 0),
      transports,
      device_type: info.credentialDeviceType || 'singleDevice',
      backed_up: Boolean(info.credentialBackedUp),
      name: String(name || 'Passkey').slice(0, 80),
      created_at: new Date().toISOString(),
    }),
  );
  return { id, name: String(name || 'Passkey').slice(0, 80), createdAt: Date.now() };
}

export async function verifyPasskeyAuthentication({ c, env, db, challengeId, response }) {
  const config = getWebAuthnConfig(c, env);
  const challengeRow = await consumeAuthChallenge(db, challengeId, 'webauthn_login');
  const credentialId = response?.id;
  if (!credentialId) apiError(400, 'PASSKEY_INVALID', 'Passkey 响应缺少凭据 ID');
  const credRow = await getWebAuthnCredentialById(db, credentialId);
  if (!credRow) apiError(401, 'PASSKEY_NOT_FOUND', 'Passkey 未注册');
  const user = await getUserById(db, credRow.user_id);
  if (!user || !user.is_active) apiError(401, 'AUTH_FAILED', '账号不可用');
  let verification;
  try {
    verification = await verifyAuthenticationResponse({
      response,
      expectedChallenge: challengeRow.challenge,
      expectedOrigin: config.origin,
      expectedRPID: config.rpID,
      credential: toWebAuthnCredential(credRow),
      requireUserVerification: false,
    });
  } catch {
    apiError(401, 'PASSKEY_VERIFY_FAILED', 'Passkey 验证失败');
  }
  if (!verification.verified) apiError(401, 'PASSKEY_VERIFY_FAILED', 'Passkey 验证失败');
  const info = verification.authenticationInfo;
  const oldCounter = Number(credRow.counter || 0);
  const newCounter = Number(info.newCounter || 0);
  if (newCounter > 0 && newCounter <= oldCounter) {
    apiError(401, 'PASSKEY_COUNTER_INVALID', 'Passkey 计数器异常');
  }
  unwrap(
    await db
      .from('favorite_webauthn_credentials')
      .update({
        counter: newCounter > oldCounter ? newCounter : oldCounter,
        last_used_at: new Date().toISOString(),
        device_type: info.credentialDeviceType || credRow.device_type,
        backed_up: Boolean(info.credentialBackedUp),
      })
      .eq('id', credRow.id),
  );
  return user;
}

export { generateRegistrationOptions, generateAuthenticationOptions };
