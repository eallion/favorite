import React, { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { startAuthentication } from '@simplewebauthn/browser';
import { STORAGE_KEYS } from '../constants';
import { clearAICredentialsCache } from '../api/ai';
import { useCatalogQuery, CATALOG_QUERY_KEY } from '../hooks/useCatalogQuery';
import {
  changePassword as apiChangePassword,
  fetchMe,
  login as apiLogin,
  loginTotp as apiLoginTotp,
  logout as apiLogout,
  setupAdmin,
  webauthnLoginOptions,
  webauthnLoginVerify,
} from '../api/auth';
import type { AuthMeResponse, AuthUser, CatalogData } from '../../types';

interface AuthContextValue {
  user: AuthUser | null;
  setupRequired: boolean;
  isAuthenticated: boolean;
  isCheckingAuth: boolean;
  mustChangePassword: boolean;
  authExpiredAt: number;
  login: (username: string, password: string) => Promise<{ requires2fa: boolean; methods?: string[]; user?: AuthUser }>;
  completeTotpLogin: (code: string) => Promise<AuthUser>;
  webauthnLogin: (username?: string) => Promise<AuthUser>;
  setup: (payload: { token: string; username: string; displayName?: string; password: string }) => Promise<AuthUser>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<AuthUser>;
  logout: () => Promise<void>;
  refreshAuth: () => Promise<void>;
  clearAuth: () => void;
}

const AuthContext = React.createContext<AuthContextValue | null>(null);
const ME_QUERY_KEY = ['auth', 'me'] as const;

function hasMarkerCookie(): boolean {
  if (typeof document === 'undefined') return false;
  return document.cookie.split(';').some((part) => part.trim().startsWith(`${STORAGE_KEYS.MARKER_COOKIE}=`));
}

function clearMarkerCookie() {
  if (typeof document === 'undefined') return;
  document.cookie = `${STORAGE_KEYS.MARKER_COOKIE}=; Max-Age=0; Path=/; SameSite=Lax`;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const catalogQuery = useCatalogQuery();
  const [authExpiredAt, setAuthExpiredAt] = useState(0);
  const [markerPresent, setMarkerPresent] = useState<boolean>(() => hasMarkerCookie());

  const shouldCheckAuth =
    markerPresent ||
    catalogQuery.data?.meta?.setupRequired === true ||
    (!catalogQuery.data && catalogQuery.isLoading);

  const meQuery = useQuery<AuthMeResponse>({
    queryKey: ME_QUERY_KEY,
    queryFn: fetchMe,
    enabled: shouldCheckAuth,
    staleTime: 0,
    gcTime: 5 * 60 * 1000,
    retry: 0,
  });

  const me = meQuery.data;

  useEffect(() => {
    if (markerPresent || !hasMarkerCookie()) return;
    setMarkerPresent(true);
  }, [catalogQuery.dataUpdatedAt, catalogQuery.isFetched, markerPresent]);

  useEffect(() => {
    if (!me) return;
    if (me.authenticated) {
      setMarkerPresent(true);
    } else {
      setMarkerPresent(hasMarkerCookie());
    }
    const catalog = queryClient.getQueryData<CatalogData>(CATALOG_QUERY_KEY);
    if (catalog && catalog.meta.setupRequired !== me.setupRequired) {
      queryClient.setQueryData<CatalogData>(CATALOG_QUERY_KEY, {
        ...catalog,
        meta: { ...catalog.meta, setupRequired: me.setupRequired },
      });
    }
  }, [me, queryClient]);

  useEffect(() => {
    const handler = () => {
      clearMarkerCookie();
      clearAICredentialsCache();
      setMarkerPresent(false);
      queryClient.setQueryData<AuthMeResponse>(ME_QUERY_KEY, (old) => ({
        setupRequired: old?.setupRequired ?? false,
        authenticated: false,
        user: null,
      }));
      setAuthExpiredAt(Date.now());
    };
    window.addEventListener('favorite:auth-expired', handler);
    return () => window.removeEventListener('favorite:auth-expired', handler);
  }, [queryClient]);

  const setAuthenticatedUser = (user: AuthUser, setupRequired = false) => {
    queryClient.setQueryData<AuthMeResponse>(ME_QUERY_KEY, {
      setupRequired,
      authenticated: true,
      user,
    });
    setMarkerPresent(true);
    const catalog = queryClient.getQueryData<CatalogData>(CATALOG_QUERY_KEY);
    if (catalog && catalog.meta.setupRequired !== setupRequired) {
      queryClient.setQueryData<CatalogData>(CATALOG_QUERY_KEY, {
        ...catalog,
        meta: { ...catalog.meta, setupRequired },
      });
    }
  };

  const login = async (username: string, password: string) => {
    const result = await apiLogin(username, password);
    if (result.requires2fa) {
      return { requires2fa: true, methods: result.methods || ['totp', 'recovery', 'passkey'] };
    }
    if (!result.user) throw new Error('登录响应缺少用户信息');
    setAuthenticatedUser(result.user, false);
    return { requires2fa: false, user: result.user };
  };

  const completeTotpLogin = async (code: string) => {
    const result = await apiLoginTotp(code);
    if (!result.user) throw new Error('登录响应缺少用户信息');
    setAuthenticatedUser(result.user, false);
    return result.user;
  };

  const webauthnLogin = async (username?: string) => {
    const { options, challengeId } = await webauthnLoginOptions(username);
    const response = await startAuthentication({ optionsJSON: options });
    const result = await webauthnLoginVerify(challengeId, response);
    if (!result.user) throw new Error('登录响应缺少用户信息');
    setAuthenticatedUser(result.user, false);
    return result.user;
  };

  const setup = async (payload: {
    token: string;
    username: string;
    displayName?: string;
    password: string;
  }) => {
    const result = await setupAdmin(payload);
    setAuthenticatedUser(result.user, false);
    return result.user;
  };

  const changePassword = async (currentPassword: string, newPassword: string) => {
    const result = await apiChangePassword(currentPassword, newPassword);
    setAuthenticatedUser(result.user, false);
    return result.user;
  };

  const clearAuth = () => {
    clearMarkerCookie();
    clearAICredentialsCache();
    setMarkerPresent(false);
    queryClient.setQueryData<AuthMeResponse>(ME_QUERY_KEY, (old) => ({
      setupRequired: old?.setupRequired ?? false,
      authenticated: false,
      user: null,
    }));
  };

  const logout = async () => {
    try {
      await apiLogout();
    } catch {
      // Always clear local state even if server logout fails.
    }
    clearAuth();
    await queryClient.invalidateQueries({ queryKey: CATALOG_QUERY_KEY, exact: true }).catch(() => {});
  };

  const refreshAuth = async () => {
    setMarkerPresent(hasMarkerCookie());
    await meQuery.refetch();
  };

  const isAuthenticated = Boolean(me?.authenticated && me?.user);
  const user = isAuthenticated ? me?.user ?? null : null;
  const setupRequired = me?.setupRequired ?? catalogQuery.data?.meta?.setupRequired ?? false;
  const isCheckingAuth =
    catalogQuery.isLoading || (shouldCheckAuth && meQuery.isLoading && !meQuery.data);

  return (
    <AuthContext.Provider
      value={{
        user,
        setupRequired,
        isAuthenticated,
        isCheckingAuth,
        mustChangePassword: Boolean(user?.mustChangePassword),
        authExpiredAt,
        login,
        completeTotpLogin,
        webauthnLogin,
        setup,
        changePassword,
        logout,
        refreshAuth,
        clearAuth,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuthContext() {
  const ctx = React.useContext(AuthContext);
  if (!ctx) throw new Error('useAuthContext must be used within AuthProvider');
  return ctx;
}
