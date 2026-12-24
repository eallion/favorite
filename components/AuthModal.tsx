import React, { useEffect, useState } from 'react';
import { Lock, ArrowRight, Loader2, X, KeyRound, ShieldCheck } from 'lucide-react';
import type { AuthUser } from '../types';
import { toast } from './Toast';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  setupRequired: boolean;
  mustChangePassword: boolean;
  onLogin: (username: string, password: string) => Promise<{ requires2fa: boolean; user?: AuthUser }>;
  onCompleteTotp: (code: string) => Promise<AuthUser>;
  onWebauthnLogin: (username?: string) => Promise<AuthUser>;
  onSetup: (payload: { token: string; username: string; displayName?: string; password: string }) => Promise<AuthUser>;
  onChangePassword: (currentPassword: string, newPassword: string) => Promise<AuthUser>;
  onLogout?: () => Promise<void> | void;
}

type Mode = 'login' | 'totp' | 'setup' | 'change-password';

const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  onClose,
  setupRequired,
  mustChangePassword,
  onLogin,
  onCompleteTotp,
  onWebauthnLogin,
  onSetup,
  onChangePassword,
  onLogout,
}) => {
  const [mode, setMode] = useState<Mode>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [token, setToken] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    setPassword('');
    setCode('');
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    if (mustChangePassword) setMode('change-password');
    else if (setupRequired) setMode('setup');
    else setMode('login');
  }, [isOpen, mustChangePassword, setupRequired]);

  if (!isOpen) return null;

  const run = async (task: () => Promise<void>) => {
    setIsLoading(true);
    setError('');
    try {
      await task();
    } catch (e: any) {
      setError(e?.message || '操作失败，请稍后重试');
    } finally {
      setIsLoading(false);
    }
  };

  const handleLogin = () =>
    run(async () => {
      if (!username || !password) return;
      const result = await onLogin(username.trim(), password);
      if (result.requires2fa) {
        setMode('totp');
        setCode('');
        return;
      }
      onClose();
    });

  const handleTotp = () =>
    run(async () => {
      if (!code) return;
      await onCompleteTotp(code.trim());
      onClose();
    });

  const handlePasskey = () =>
    run(async () => {
      await onWebauthnLogin(username.trim() || undefined);
      onClose();
    });

  const handleSetup = () =>
    run(async () => {
      if (!token || !username || !password) return;
      await onSetup({
        token: token.trim(),
        username: username.trim(),
        displayName: displayName.trim() || username.trim(),
        password,
      });
      toast.success('管理员初始化完成');
      onClose();
    });

  const handleChangePassword = () =>
    run(async () => {
      if (!currentPassword || !newPassword) return;
      if (newPassword.length < 8) throw new Error('新密码至少 8 位');
      if (newPassword !== confirmPassword) throw new Error('两次输入的新密码不一致');
      await onChangePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      toast.success('密码已更新');
      onClose();
    });

  const handleLogout = () =>
    run(async () => {
      await onLogout?.();
      onClose();
    });

  const titles: Record<Mode, string> = {
    login: '身份验证',
    totp: '两步验证',
    setup: '初始化管理员',
    'change-password': '修改密码',
  };

  const descriptions: Record<Mode, string> = {
    login: '请输入账号密码登录，也可以使用 Passkey 登录',
    totp: '请输入身份验证器中的 6 位验证码，或使用一次性恢复码',
    setup: '系统尚未创建账号，请使用部署时配置的 DEV_ADMIN_TOKEN 创建首个管理员',
    'change-password': '当前账号需要先修改密码才能继续使用',
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/80 backdrop-blur-md">
      <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden border border-slate-200 dark:border-slate-700 relative">
        {!mustChangePassword && (
          <button
            type="button"
            onClick={onClose}
            className="absolute top-4 right-4 p-1.5 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-full transition-colors z-10"
            title="关闭"
          >
            <X className="w-5 h-5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300" />
          </button>
        )}

        <div className="p-8">
          <div className="flex flex-col items-center mb-6">
            <div className="w-16 h-16 bg-blue-100 dark:bg-blue-900/30 rounded-full flex items-center justify-center mb-4 text-blue-600 dark:text-blue-400">
              {mode === 'totp' ? <ShieldCheck size={32} /> : mode === 'setup' ? <KeyRound size={32} /> : <Lock size={32} />}
            </div>
            <h2 className="text-xl font-bold dark:text-white">{titles[mode]}</h2>
            <p className="text-sm text-slate-500 dark:text-slate-400 text-center mt-2">{descriptions[mode]}</p>
          </div>

          <div className="space-y-4">
            {mode === 'setup' && (
              <>
                <input
                  type="password"
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-600 dark:bg-slate-700 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none transition-all"
                  placeholder="初始化令牌 DEV_ADMIN_TOKEN"
                  autoFocus
                />
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-600 dark:bg-slate-700 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none transition-all"
                  placeholder="管理员用户名"
                />
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-600 dark:bg-slate-700 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none transition-all"
                  placeholder="显示名称（可选）"
                />
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-600 dark:bg-slate-700 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none transition-all"
                  placeholder="管理员密码（至少 8 位）"
                />
              </>
            )}

            {mode === 'login' && (
              <>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-600 dark:bg-slate-700 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none transition-all"
                  placeholder="用户名"
                  autoFocus
                />
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleLogin()}
                  className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-600 dark:bg-slate-700 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none transition-all"
                  placeholder="密码"
                />
              </>
            )}

            {mode === 'totp' && (
              <input
                type="text"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleTotp()}
                className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-600 dark:bg-slate-700 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none transition-all text-center tracking-widest"
                placeholder="验证码或恢复码"
                autoFocus
              />
            )}

            {mode === 'change-password' && (
              <>
                <input
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-600 dark:bg-slate-700 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none transition-all"
                  placeholder="当前密码"
                  autoFocus
                />
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-600 dark:bg-slate-700 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none transition-all"
                  placeholder="新密码（至少 8 位）"
                />
                <input
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleChangePassword()}
                  className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-600 dark:bg-slate-700 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none transition-all"
                  placeholder="确认新密码"
                />
              </>
            )}

            {error && <div className="text-red-500 text-sm text-center font-medium">{error}</div>}

            {mode === 'setup' && (
              <button
                type="button"
                onClick={handleSetup}
                disabled={isLoading || !token || !username || !password}
                className="w-full bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold py-3 px-4 rounded-xl transition-colors shadow-lg shadow-blue-500/30 flex items-center justify-center gap-2"
              >
                {isLoading ? <Loader2 className="animate-spin" /> : <>创建管理员 <ArrowRight size={18} /></>}
              </button>
            )}

            {mode === 'login' && (
              <>
                <button
                  type="button"
                  onClick={handleLogin}
                  disabled={isLoading || !username || !password}
                  className="w-full bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold py-3 px-4 rounded-xl transition-colors shadow-lg shadow-blue-500/30 flex items-center justify-center gap-2"
                >
                  {isLoading ? <Loader2 className="animate-spin" /> : <>登录 <ArrowRight size={18} /></>}
                </button>
                <button
                  type="button"
                  onClick={handlePasskey}
                  disabled={isLoading}
                  className="w-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 dark:hover:bg-slate-600 disabled:opacity-50 text-slate-700 dark:text-slate-200 font-medium py-2.5 px-4 rounded-xl transition-colors flex items-center justify-center gap-2"
                >
                  <KeyRound size={16} /> 使用 Passkey 登录
                </button>
              </>
            )}

            {mode === 'totp' && (
              <>
                <button
                  type="button"
                  onClick={handleTotp}
                  disabled={isLoading || !code}
                  className="w-full bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold py-3 px-4 rounded-xl transition-colors shadow-lg shadow-blue-500/30 flex items-center justify-center gap-2"
                >
                  {isLoading ? <Loader2 className="animate-spin" /> : <>验证 <ArrowRight size={18} /></>}
                </button>
                <button
                  type="button"
                  onClick={handlePasskey}
                  disabled={isLoading}
                  className="w-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 dark:hover:bg-slate-600 disabled:opacity-50 text-slate-700 dark:text-slate-200 font-medium py-2.5 px-4 rounded-xl transition-colors flex items-center justify-center gap-2"
                >
                  <KeyRound size={16} /> 使用 Passkey 登录
                </button>
                <button
                  type="button"
                  onClick={() => { setMode('login'); setCode(''); setError(''); }}
                  className="w-full text-xs text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 transition-colors"
                >
                  返回重新输入密码
                </button>
              </>
            )}

            {mode === 'change-password' && (
              <>
                <button
                  type="button"
                  onClick={handleChangePassword}
                  disabled={isLoading || !currentPassword || !newPassword || !confirmPassword}
                  className="w-full bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold py-3 px-4 rounded-xl transition-colors shadow-lg shadow-blue-500/30 flex items-center justify-center gap-2"
                >
                  {isLoading ? <Loader2 className="animate-spin" /> : <>保存新密码 <ArrowRight size={18} /></>}
                </button>
                {onLogout && (
                  <button
                    type="button"
                    onClick={handleLogout}
                    disabled={isLoading}
                    className="w-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 dark:hover:bg-slate-600 disabled:opacity-50 text-slate-700 dark:text-slate-200 font-medium py-2.5 px-4 rounded-xl transition-colors"
                  >
                    退出登录
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default AuthModal;
