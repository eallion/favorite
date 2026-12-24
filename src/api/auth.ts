import { apiDelete, apiGet, apiPatch, apiPost } from './client';
import type { AccountSummary } from '../../types';

export interface AuthMeResult {
  setupRequired: boolean;
  authenticated: boolean;
  user: import('../../types').AuthUser | null;
}

export function fetchMe(): Promise<AuthMeResult> {
  return apiGet<AuthMeResult>('/api/auth/me');
}

export function setupAdmin(payload: {
  token: string;
  username: string;
  displayName?: string;
  password: string;
}) {
  return apiPost<{ success: boolean; user: import('../../types').AuthUser }>('/api/auth/setup', payload, {
    skipAuthEvent: true,
  });
}

export function login(username: string, password: string) {
  return apiPost<{
    success: boolean;
    requires2fa?: boolean;
    methods?: string[];
    user?: import('../../types').AuthUser;
  }>('/api/auth/login', { username, password }, { skipAuthEvent: true });
}

export function loginTotp(code: string) {
  return apiPost<{ success: boolean; user: import('../../types').AuthUser }>('/api/auth/login/totp', { code }, {
    skipAuthEvent: true,
  });
}

export function webauthnLoginOptions(username?: string) {
  return apiPost<{ options: any; challengeId: string }>('/api/auth/webauthn/login/options', username ? { username } : {});
}

export function webauthnLoginVerify(challengeId: string, response: any) {
  return apiPost<{ success: boolean; user: import('../../types').AuthUser }>('/api/auth/webauthn/login/verify', {
    challengeId,
    response,
  });
}

export function logout() {
  return apiPost<{ success: boolean }>('/api/auth/logout', {}, { skipAuthEvent: true });
}

export function changePassword(currentPassword: string, newPassword: string) {
  return apiPost<{ success: boolean; user: import('../../types').AuthUser }>('/api/auth/password', {
    currentPassword,
    newPassword,
  });
}

export function totpSetup(password: string) {
  return apiPost<{ uri: string; secret: string }>('/api/auth/totp/setup', { password });
}

export function totpEnable(code: string) {
  return apiPost<{ success: boolean; recoveryCodes: string[] }>('/api/auth/totp/enable', { code });
}

export function totpDisable(payload: { password?: string; code?: string }) {
  return apiPost<{ success: boolean }>('/api/auth/totp/disable', payload);
}

export function regenerateRecoveryCodes(password: string) {
  return apiPost<{ recoveryCodes: string[] }>('/api/auth/totp/recovery-codes', { password });
}

export function webauthnRegisterOptions(password: string) {
  return apiPost<{ options: any; challengeId: string }>('/api/auth/webauthn/register/options', {
    password,
  });
}

export function webauthnRegisterVerify(challengeId: string, response: any, name?: string) {
  return apiPost<{ success: boolean; credential: any }>('/api/auth/webauthn/register/verify', {
    challengeId,
    response,
    name,
  });
}

export function deletePasskey(id: string, password: string) {
  return apiDelete<{ success: boolean }>(
    `/api/auth/webauthn/credentials/${encodeURIComponent(id)}`,
    { password },
  );
}

export function listAccounts() {
  return apiGet<{ accounts: AccountSummary[] }>('/api/auth/accounts');
}

export function createAccount(payload: {
  username: string;
  displayName?: string;
  role: 'admin' | 'editor';
  password: string;
}) {
  return apiPost<{ account: AccountSummary }>('/api/auth/accounts', payload);
}

export function updateAccount(
  id: string,
  payload: { displayName?: string; avatarUrl?: string; role?: 'admin' | 'editor'; isActive?: boolean },
) {
  return apiPatch<{ account: AccountSummary }>(`/api/auth/accounts/${encodeURIComponent(id)}`, payload);
}

export function resetAccountPassword(id: string) {
  return apiPost<{ success: boolean; temporaryPassword: string; mustChangePassword: boolean }>(
    `/api/auth/accounts/${encodeURIComponent(id)}/reset-password`,
  );
}

export function resetAccountFactors(id: string) {
  return apiPost<{ success: boolean }>(`/api/auth/accounts/${encodeURIComponent(id)}/reset-factors`);
}

export function deleteAccount(id: string) {
  return apiDelete<{ success: boolean }>(`/api/auth/accounts/${encodeURIComponent(id)}`);
}

export function listPasskeys() {
  return apiGet<{ credentials: import('../../types').PasskeyCredential[] }>('/api/auth/webauthn/credentials');
}

export function getTotpStatus() {
  return apiGet<{ enabled: boolean }>('/api/auth/totp/status');
}

export function verifyCurrentPassword(password: string) {
  return apiPost<{ valid: boolean }>('/api/auth/verify-password', { password });
}
