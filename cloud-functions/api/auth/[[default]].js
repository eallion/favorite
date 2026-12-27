import crypto from 'node:crypto';
import { Hono } from 'hono';
import { z } from 'zod';
import { secureHeaders } from 'hono/secure-headers';
import { bodyLimit } from 'hono/body-limit';
import {
  ApiError,
  apiError,
  checkOrigin,
  readJson,
  setupErrorHandling,
} from '../_shared/_http.js';
import {
  getDb,
  getSettingsMap,
  getUserById,
  hasUsers,
  mapUserRow,
  publicUser,
  rpc,
  unwrap,
  toMs,
} from '../_shared/_db.js';
import {
  accountCreateSchema,
  accountUpdateSchema,
  loginSchema,
  passwordChangeSchema,
  reauthSchema,
  setupSchema,
  totpDisableSchema,
  totpEnableSchema,
  totpSetupSchema,
  verifyCodeSchema,
} from '../_shared/_schemas.js';
import {
  SESSION_COOKIE,
  PENDING_COOKIE,
  TOTP_SETUP_COOKIE,
  assertReauthPassword,
  clearAllAuthCookies,
  clearPendingCookie,
  clearSessionCookies,
  clearTotpSetupCookie,
  consumeAuthChallenge,
  createAuthChallenge,
  decryptFlowToken,
  decryptSecret,
  encryptFlowToken,
  generateRecoveryCodes,
  generateTotpSetup,
  getAuthContext,
  getClientIpHash,
  getMeResponse,
  getTotpRow,
  getWebAuthnConfig,
  getRateLimitCount,
  hashPassword,
  hashRecoveryCode,
  isRateLimited,
  issueSession,
  listWebAuthnCredentials,
  maybeCleanup,
  recordAttempt,
  requireAuth,
  setPendingCookie,
  setTotpSetupCookie,
  signPendingToken,
  timingSafeEqualStr,
  verifyPasskeyAuthentication,
  verifyPasskeyRegistration,
  verifyPassword,
  verifyPendingToken,
  verifyTOTPCode,
  generateRegistrationOptions,
  generateAuthenticationOptions,
} from '../_shared/_auth.js';
import { getCookie } from 'hono/cookie';
import { TOTP, Secret } from 'otpauth';

const HonoApp = Hono;
const app = new HonoApp().basePath('/api/auth');
setupErrorHandling(app);
app.use('*', secureHeaders());
app.use('*', bodyLimit({ maxSize: 6 * 1024 * 1024 }));
app.use('*', async (c, next) => {
  checkOrigin(c, c.env);
  await next();
});

const webauthnVerifySchema = z.object({
  challengeId: z.string().min(1).max(128),
  response: z.record(z.string(), z.unknown()),
  name: z.string().max(80).optional(),
});
const webauthnLoginOptionsSchema = z.object({
  username: z.string().trim().max(128).optional(),
});
const passkeyDeleteSchema = z.object({
  password: z.string().min(1).max(256),
});

function publicAccount(row) {
  const u = mapUserRow(row);
  return {
    id: u.id,
    username: u.username,
    displayName: u.displayName,
    avatarUrl: u.avatarUrl || '',
    role: u.role,
    isActive: u.isActive,
    mustChangePassword: u.mustChangePassword,
    createdAt: u.createdAt,
    lastLoginAt: u.lastLoginAt,
  };
}

function generateTemporaryPassword() {
  return `Cn-${crypto.randomBytes(9).toString('base64url')}`;
}

let dummyPasswordHashPromise;
function getDummyPasswordHash() {
  if (!dummyPasswordHashPromise) dummyPasswordHashPromise = hashPassword('favorite-dummy-password');
  return dummyPasswordHashPromise;
}

app.post('/setup', async (c) => {
  const env = c.env;
  const db = getDb(env);
  const body = setupSchema.parse(await readJson(c));
  const expected = String(env.DEV_ADMIN_TOKEN || '');
  if (!expected) apiError(503, 'SETUP_TOKEN_MISSING', '服务端未配置 DEV_ADMIN_TOKEN');
  if (!timingSafeEqualStr(body.token, expected)) {
    apiError(403, 'INVALID_SETUP_TOKEN', '初始化令牌无效');
  }
  if (await hasUsers(db)) apiError(409, 'INITIAL_SETUP_COMPLETE', '系统已完成初始化');
  const passwordHash = await hashPassword(body.password);
  const result = await rpc(db, 'favorite_setup_initial_admin', {
    p_id: crypto.randomUUID(),
    p_username: body.username.toLowerCase(),
    p_display_name: body.displayName || body.username,
    p_password_hash: passwordHash,
  });
  const user = await getUserById(db, result.id);
  await issueSession(c, env, db, user);
  return c.json({ success: true, user: publicUser(user) });
});

app.post('/login', async (c) => {
  const env = c.env;
  const db = getDb(env);
  const body = loginSchema.parse(await readJson(c));
  const username = body.username.toLowerCase();
  const ipHash = getClientIpHash(c);
  if (await isRateLimited(db, 'login', username, ipHash, { identifier: 10, ip: 40 })) {
    apiError(429, 'RATE_LIMITED', '登录尝试过于频繁，请稍后再试');
  }
  const user = unwrap(
    await db.from('favorite_users').select('*').eq('username', username).maybeSingle(),
  );
  let ok = false;
  if (user && user.is_active) {
    ok = await verifyPassword(body.password, user.password_hash);
  } else {
    await verifyPassword(body.password, await getDummyPasswordHash());
  }
  if (!ok) {
    await recordAttempt(db, 'login', username, ipHash);
    apiError(401, 'LOGIN_FAILED', '用户名或密码错误');
  }
  const totp = await getTotpRow(db, user.id);
  if (totp?.enabled_at) {
    const token = await signPendingToken(env, {
      sub: user.id,
      purpose: 'login_pending',
    });
    setPendingCookie(c, env, token);
    return c.json({
      success: false,
      requires2fa: true,
      methods: ['totp', 'recovery', 'passkey'],
    });
  }
  clearPendingCookie(c, env);
  await issueSession(c, env, db, user);
  await maybeCleanup(db);
  return c.json({ success: true, user: publicUser(user) });
});

app.post('/login/totp', async (c) => {
  const env = c.env;
  const db = getDb(env);
  const pending = getCookie(c, PENDING_COOKIE);
  const payload = pending ? await verifyPendingToken(env, pending) : null;
  if (!payload || payload.purpose !== 'login_pending' || !payload.sub) {
    clearPendingCookie(c, env);
    apiError(401, 'PENDING_EXPIRED', '登录验证已过期，请重新输入密码');
  }
  const body = verifyCodeSchema.parse(await readJson(c));
  const user = await getUserById(db, payload.sub);
  if (!user || !user.is_active) {
    clearPendingCookie(c, env);
    apiError(401, 'AUTH_FAILED', '账号不可用');
  }
  const ipHash = getClientIpHash(c);
  if (await isRateLimited(db, 'totp', user.id, ipHash, { identifier: 5, ip: 30 })) {
    clearPendingCookie(c, env);
    apiError(429, 'RATE_LIMITED', '验证失败次数过多，请重新登录');
  }
  const totp = await getTotpRow(db, user.id);
  let ok = false;
  if (totp?.enabled_at) {
    ok = await verifyTOTPCode(db, env, user, totp, body.code);
  }
  if (!ok) {
    const codeHash = hashRecoveryCode(env, body.code);
    const consumed = await rpc(db, 'favorite_consume_recovery_code', {
      p_user_id: user.id,
      p_code_hash: codeHash,
    });
    ok = Boolean(consumed?.ok);
  }
  if (!ok) {
    await recordAttempt(db, 'totp', user.id, ipHash);
    const counts = await getRateLimitCount(db, 'totp', user.id, ipHash);
    if (counts.byIdentifier >= 4) clearPendingCookie(c, env);
    apiError(401, 'TOTP_FAILED', '验证码或恢复码错误');
  }
  clearPendingCookie(c, env);
  await issueSession(c, env, db, user);
  await maybeCleanup(db);
  return c.json({ success: true, user: publicUser(user) });
});

app.post('/webauthn/login/options', async (c) => {
  const db = getDb(c.env);
  const ipHash = getClientIpHash(c);
  if (await isRateLimited(db, 'passkey_login', 'options', ipHash, { identifier: 120, ip: 120 })) {
    apiError(429, 'RATE_LIMITED', '登录尝试过于频繁，请稍后再试');
  }
  const raw = await readJson(c).catch(() => ({}));
  const body = webauthnLoginOptionsSchema.parse(raw || {});
  const config = getWebAuthnConfig(c, c.env);
  let allowCredentials;
  if (body.username) {
    const user = unwrap(
      await db.from('favorite_users').select('*').eq('username', body.username.toLowerCase()).maybeSingle(),
    );
    if (user?.is_active) {
      const creds = await listWebAuthnCredentials(db, user.id);
      allowCredentials = creds.map((row) => ({
        id: row.id,
        transports: Array.isArray(row.transports) ? row.transports : undefined,
      }));
    }
  }
  const options = await generateAuthenticationOptions({
    rpID: config.rpID,
    allowCredentials,
    userVerification: 'preferred',
  });
  const challengeId = await createAuthChallenge(db, {
    purpose: 'webauthn_login',
    challenge: options.challenge,
  });
  return c.json({ options, challengeId });
});

app.post('/webauthn/login/verify', async (c) => {
  const db = getDb(c.env);
  const ipHash = getClientIpHash(c);
  if (await isRateLimited(db, 'passkey_login', 'verify', ipHash, { identifier: 120, ip: 120 })) {
    apiError(429, 'RATE_LIMITED', '登录尝试过于频繁，请稍后再试');
  }
  const body = webauthnVerifySchema.parse(await readJson(c));
  let user;
  try {
    user = await verifyPasskeyAuthentication({
      c,
      env: c.env,
      db,
      challengeId: body.challengeId,
      response: body.response,
    });
  } catch (error) {
    await recordAttempt(db, 'passkey_login', 'verify', ipHash);
    throw error;
  }
  await issueSession(c, c.env, db, user);
  await maybeCleanup(db);
  return c.json({ success: true, user: publicUser(user) });
});

app.post('/logout', async (c) => {
  const db = getDb(c.env);
  const token = getCookie(c, SESSION_COOKIE);
  if (token) {
    try {
      await db
        .from('favorite_sessions')
        .update({ revoked_at: new Date().toISOString() })
        .eq('token_hash', crypto.createHash('sha256').update(token).digest('hex'))
        .then((res) => unwrap(res));
    } catch {
      // Still clear cookies.
    }
  }
  clearAllAuthCookies(c, c.env);
  return c.json({ success: true });
});

app.get('/me', async (c) => {
  const db = getDb(c.env);
  const result = await getMeResponse(c, c.env, db);
  await maybeCleanup(db);
  c.header('Cache-Control', 'private, no-store');
  return c.json(result);
});

app.post('/verify-password', async (c) => {
  const db = getDb(c.env);
  const ctx = await requireAuth(c, c.env, db);
  const body = reauthSchema.parse(await readJson(c));
  const ipHash = getClientIpHash(c);
  if (await isRateLimited(db, 'reauth', ctx.user.id, ipHash, { identifier: 10, ip: 40 })) {
    apiError(429, 'RATE_LIMITED', '操作过于频繁，请稍后再试');
  }
  const ok = await verifyPassword(body.password, ctx.user.password_hash);
  if (!ok) {
    await recordAttempt(db, 'reauth', ctx.user.id, ipHash);
    return c.json({ valid: false });
  }
  return c.json({ valid: true });
});

app.post('/password', async (c) => {
  const db = getDb(c.env);
  const ctx = await requireAuth(c, c.env, db, { allowMustChange: true });
  const body = passwordChangeSchema.parse(await readJson(c));
  const ipHash = getClientIpHash(c);
  if (await isRateLimited(db, 'password_change', ctx.user.id, ipHash, { identifier: 10, ip: 40 })) {
    apiError(429, 'RATE_LIMITED', '操作过于频繁，请稍后再试');
  }
  const ok = await verifyPassword(body.currentPassword, ctx.user.password_hash);
  if (!ok) {
    await recordAttempt(db, 'password_change', ctx.user.id, ipHash);
    apiError(403, 'CURRENT_PASSWORD_INVALID', '当前密码错误');
  }
  const hash = await hashPassword(body.newPassword);
  await rpc(db, 'favorite_change_current_password', {
    p_user_id: ctx.user.id,
    p_current_session_id: ctx.session.id,
    p_password_hash: hash,
  });
  const updated = await getUserById(db, ctx.user.id);
  return c.json({ success: true, user: publicUser(updated) });
});

app.post('/totp/setup', async (c) => {
  const db = getDb(c.env);
  const ctx = await requireAuth(c, c.env, db);
  const body = totpSetupSchema.parse(await readJson(c));
  await assertReauthPassword(db, ctx.user, body.password, getClientIpHash(c));
  const existing = await getTotpRow(db, ctx.user.id);
  if (existing?.enabled_at) apiError(409, 'TOTP_ALREADY_ENABLED', '已启用 TOTP，请先验证并关闭后再重设');
  const setup = generateTotpSetup(c.env, ctx.user);
  const flow = await encryptFlowToken(c.env, {
    sub: ctx.user.id,
    purpose: 'totp_setup',
    ciphertext: setup.ciphertext,
    nonce: setup.nonce,
  });
  setTotpSetupCookie(c, c.env, flow);
  return c.json({ uri: setup.uri, secret: setup.secret });
});

app.post('/totp/enable', async (c) => {
  const db = getDb(c.env);
  const ctx = await requireAuth(c, c.env, db);
  const body = totpEnableSchema.parse(await readJson(c));
  const flowToken = getCookie(c, TOTP_SETUP_COOKIE);
  const flow = flowToken ? await decryptFlowToken(c.env, flowToken) : null;
  if (!flow || flow.sub !== ctx.user.id || flow.purpose !== 'totp_setup') {
    clearTotpSetupCookie(c, c.env);
    apiError(400, 'TOTP_SETUP_EXPIRED', 'TOTP 设置已过期，请重新开始');
  }
  const secretBase32 = decryptSecret(c.env, flow.ciphertext, flow.nonce);
  const totp = new TOTP({
    issuer: 'favorite',
    label: ctx.user.username,
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: Secret.fromBase32(secretBase32),
  });
  const delta = totp.validate({ token: body.code, window: 1 });
  if (delta === null) apiError(400, 'TOTP_CODE_INVALID', 'TOTP 验证码错误');
  const step = totp.counter() + delta;
  const now = new Date().toISOString();
  unwrap(
    await db.from('favorite_user_totp').upsert({
      user_id: ctx.user.id,
      secret_ciphertext: flow.ciphertext,
      secret_nonce: flow.nonce,
      enabled_at: now,
      last_used_step: step,
      created_at: now,
      updated_at: now,
    }),
  );
  const { codes, hashes } = generateRecoveryCodes(c.env);
  await rpc(db, 'favorite_replace_recovery_codes', {
    p_user_id: ctx.user.id,
    p_hashes: hashes,
  });
  clearTotpSetupCookie(c, c.env);
  return c.json({ success: true, recoveryCodes: codes });
});

app.post('/totp/disable', async (c) => {
  const db = getDb(c.env);
  const ctx = await requireAuth(c, c.env, db);
  const body = totpDisableSchema.parse(await readJson(c));
  const ipHash = getClientIpHash(c);
  if (await isRateLimited(db, 'totp_disable', ctx.user.id, ipHash, { identifier: 5, ip: 30 })) {
    apiError(429, 'RATE_LIMITED', '验证失败次数过多，请稍后再试');
  }
  const totp = await getTotpRow(db, ctx.user.id);
  if (!totp?.enabled_at) apiError(400, 'TOTP_NOT_ENABLED', '尚未启用 TOTP');
  let ok = false;
  if (body.code) ok = await verifyTOTPCode(db, c.env, ctx.user, totp, body.code);
  if (!ok && body.password) ok = await verifyPassword(body.password, ctx.user.password_hash);
  if (!ok) {
    await recordAttempt(db, 'totp_disable', ctx.user.id, ipHash);
    apiError(403, 'TOTP_VERIFY_FAILED', '密码或 TOTP 验证码错误');
  }
  unwrap(await db.from('favorite_user_totp').delete().eq('user_id', ctx.user.id));
  unwrap(await db.from('favorite_user_recovery_codes').delete().eq('user_id', ctx.user.id));
  unwrap(
    await db
      .from('favorite_sessions')
      .update({ revoked_at: new Date().toISOString() })
      .eq('user_id', ctx.user.id)
      .neq('id', ctx.session.id)
      .is('revoked_at', null),
  );
  return c.json({ success: true });
});

app.get('/totp/status', async (c) => {
  const db = getDb(c.env);
  const ctx = await requireAuth(c, c.env, db);
  const totp = await getTotpRow(db, ctx.user.id);
  return c.json({ enabled: Boolean(totp?.enabled_at) });
});

app.post('/totp/recovery-codes', async (c) => {
  const db = getDb(c.env);
  const ctx = await requireAuth(c, c.env, db);
  const body = reauthSchema.parse(await readJson(c));
  await assertReauthPassword(db, ctx.user, body.password, getClientIpHash(c));
  const { codes, hashes } = generateRecoveryCodes(c.env);
  await rpc(db, 'favorite_replace_recovery_codes', {
    p_user_id: ctx.user.id,
    p_hashes: hashes,
  });
  return c.json({ recoveryCodes: codes });
});

app.post('/webauthn/register/options', async (c) => {
  const db = getDb(c.env);
  const ctx = await requireAuth(c, c.env, db);
  const body = reauthSchema.parse(await readJson(c));
  await assertReauthPassword(db, ctx.user, body.password, getClientIpHash(c));
  const config = getWebAuthnConfig(c, c.env);
  const existing = await listWebAuthnCredentials(db, ctx.user.id);
  const options = await generateRegistrationOptions({
    rpName: config.rpName,
    rpID: config.rpID,
    userName: ctx.user.username,
    userID: new TextEncoder().encode(ctx.user.id),
    userDisplayName: ctx.user.display_name || ctx.user.username,
    excludeCredentials: existing.map((row) => ({
      id: row.id,
      transports: Array.isArray(row.transports) ? row.transports : undefined,
    })),
    authenticatorSelection: {
      residentKey: 'preferred',
      userVerification: 'preferred',
    },
  });
  const challengeId = await createAuthChallenge(db, {
    userId: ctx.user.id,
    purpose: 'webauthn_register',
    challenge: options.challenge,
  });
  return c.json({ options, challengeId });
});

app.post('/webauthn/register/verify', async (c) => {
  const db = getDb(c.env);
  const ctx = await requireAuth(c, c.env, db);
  const body = webauthnVerifySchema.parse(await readJson(c));
  const credential = await verifyPasskeyRegistration({
    c,
    env: c.env,
    db,
    user: ctx.user,
    challengeId: body.challengeId,
    response: body.response,
    name: body.name,
  });
  return c.json({ success: true, credential });
});

app.get('/webauthn/credentials', async (c) => {
  const db = getDb(c.env);
  const ctx = await requireAuth(c, c.env, db);
  const rows = await listWebAuthnCredentials(db, ctx.user.id);
  return c.json({
    credentials: rows.map((row) => ({
      id: row.id,
      name: row.name || 'Passkey',
      createdAt: toMs(row.created_at),
      lastUsedAt: toMs(row.last_used_at),
      deviceType: row.device_type || 'singleDevice',
      backedUp: Boolean(row.backed_up),
    })),
  });
});

app.delete('/webauthn/credentials/:id', async (c) => {
  const db = getDb(c.env);
  const ctx = await requireAuth(c, c.env, db);
  const body = passkeyDeleteSchema.parse(await readJson(c));
  await assertReauthPassword(db, ctx.user, body.password, getClientIpHash(c));
  const id = c.req.param('id');
  const existing = unwrap(
    await db
      .from('favorite_webauthn_credentials')
      .select('id,user_id')
      .eq('id', id)
      .maybeSingle(),
  );
  if (!existing || existing.user_id !== ctx.user.id) apiError(404, 'PASSKEY_NOT_FOUND', 'Passkey 不存在');
  unwrap(await db.from('favorite_webauthn_credentials').delete().eq('id', id));
  unwrap(
    await db
      .from('favorite_sessions')
      .update({ revoked_at: new Date().toISOString() })
      .eq('user_id', ctx.user.id)
      .neq('id', ctx.session.id)
      .is('revoked_at', null),
  );
  return c.json({ success: true });
});

app.get('/accounts', async (c) => {
  const db = getDb(c.env);
  const ctx = await requireAuth(c, c.env, db);
  if (ctx.user.role !== 'admin') {
    return c.json({ accounts: [publicAccount(ctx.user)] });
  }
  const rows = unwrap(
    await db.from('favorite_users').select('*').order('created_at', { ascending: true }),
  );
  return c.json({ accounts: (rows || []).map(publicAccount) });
});

app.post('/accounts', async (c) => {
  const db = getDb(c.env);
  const ctx = await requireAuth(c, c.env, db, { admin: true });
  const body = accountCreateSchema.parse(await readJson(c));
  const hash = await hashPassword(body.password);
  const result = await rpc(db, 'favorite_create_account', {
    p_actor_id: ctx.user.id,
    p_username: body.username.toLowerCase(),
    p_display_name: body.displayName || body.username,
    p_role: body.role,
    p_password_hash: hash,
    p_must_change: true,
  });
  const row = await getUserById(db, result.id);
  return c.json({ account: publicAccount(row) });
});

app.patch('/accounts/:id', async (c) => {
  const db = getDb(c.env);
  const ctx = await requireAuth(c, c.env, db);
  const id = c.req.param('id');
  const body = accountUpdateSchema.parse(await readJson(c));
  const target = await getUserById(db, id);
  if (!target) apiError(404, 'ACCOUNT_NOT_FOUND', '账号不存在');
  if (ctx.user.role !== 'admin') {
    if (id !== ctx.user.id) apiError(403, 'FORBIDDEN', '无操作权限');
    if (body.role !== undefined || body.isActive !== undefined) {
      apiError(403, 'FORBIDDEN', '无操作权限');
    }
    const patch = { updated_at: new Date().toISOString() };
    if (body.displayName !== undefined) patch.display_name = body.displayName;
    if (body.avatarUrl !== undefined) patch.avatar_url = body.avatarUrl;
    unwrap(await db.from('favorite_users').update(patch).eq('id', id));
    const updated = await getUserById(db, id);
    return c.json({ account: publicAccount(updated) });
  }
  await rpc(db, 'favorite_update_account_admin', {
    p_actor_id: ctx.user.id,
    p_target_id: id,
    p_display_name: body.displayName ?? target.display_name,
    p_role: body.role ?? target.role,
    p_is_active: body.isActive ?? target.is_active,
  });
  if (body.avatarUrl !== undefined) {
    unwrap(
      await db
        .from('favorite_users')
        .update({ avatar_url: body.avatarUrl, updated_at: new Date().toISOString() })
        .eq('id', id),
    );
  }
  const updated = await getUserById(db, id);
  return c.json({ account: publicAccount(updated) });
});

app.post('/accounts/:id/reset-password', async (c) => {
  const db = getDb(c.env);
  const ctx = await requireAuth(c, c.env, db, { admin: true });
  const id = c.req.param('id');
  const temporaryPassword = generateTemporaryPassword();
  const hash = await hashPassword(temporaryPassword);
  await rpc(db, 'favorite_reset_account_credentials', {
    p_actor_id: ctx.user.id,
    p_target_id: id,
    p_password_hash: hash,
    p_must_change: true,
  });
  c.header('Cache-Control', 'no-store');
  return c.json({ success: true, temporaryPassword, mustChangePassword: true });
});

app.post('/accounts/:id/reset-factors', async (c) => {
  const db = getDb(c.env);
  const ctx = await requireAuth(c, c.env, db, { admin: true });
  const id = c.req.param('id');
  await rpc(db, 'favorite_reset_account_factors', {
    p_actor_id: ctx.user.id,
    p_target_id: id,
  });
  return c.json({ success: true });
});

app.delete('/accounts/:id', async (c) => {
  const db = getDb(c.env);
  const ctx = await requireAuth(c, c.env, db, { admin: true });
  const id = c.req.param('id');
  await rpc(db, 'favorite_delete_account', {
    p_actor_id: ctx.user.id,
    p_target_id: id,
  });
  return c.json({ success: true });
});

export const onRequest = (context) => {
  const env = { ...(context.env || {}), __clientIp: context.clientIp || context.env?.__clientIp || '' };
  return app.fetch(context.request, env, context);
};

// Makers 构建器会把导入 Hono 的函数识别为 framework 并剥离路由前缀；
// 保留 onRequest 与 fetch 两个入口，确保两种模式都能拿到完整 /api/auth 路径。
export const fetch = (request, env = {}) => {
  const url = new URL(request.url);
  const path = url.pathname === '/' ? '/api/auth' : `/api/auth${url.pathname}`;
  const target = new URL(`${path}${url.search}`, url);
  const nextEnv = {
    ...(env || {}),
    __clientIp: env?.__clientIp || request.headers.get('eo-connecting-ip') || '',
  };
  return app.fetch(new Request(target, request), nextEnv);
};

export default { fetch };
