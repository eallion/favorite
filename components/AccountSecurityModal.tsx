import React, { useEffect, useState } from 'react';
import { X, Loader2, ShieldCheck, KeyRound, Trash2, Plus, Copy, Check } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { startRegistration } from '@simplewebauthn/browser';
import type { ApiKeyPermissions, ApiKeySummary, AuthUser, PasskeyCredential } from '../types';
import { toast } from './Toast';
import {
  changePassword,
  deletePasskey,
  getTotpStatus,
  listPasskeys,
  regenerateRecoveryCodes,
  totpDisable,
  totpEnable,
  totpSetup,
  webauthnRegisterOptions,
  webauthnRegisterVerify,
} from '../src/api/auth';
import { createApiKey, deleteApiKey, listApiKeys } from '../src/api/apiKeys';
import { useAuthContext } from '../src/contexts/AuthContext';
import { useConfirm } from './ConfirmDialog';

interface AccountSecurityModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: AuthUser;
  embedded?: boolean;
}

type Section = 'password' | 'totp' | 'passkey' | 'apikeys';

const AccountSecurityModal: React.FC<AccountSecurityModalProps> = ({ isOpen, onClose, user, embedded = false }) => {
  const { refreshAuth } = useAuthContext();
  const confirm = useConfirm();
  const [section, setSection] = useState<Section>('password');
  const [busy, setBusy] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  const [totpPassword, setTotpPassword] = useState('');
  const [totpUri, setTotpUri] = useState('');
  const [totpSecret, setTotpSecret] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [totpEnabled, setTotpEnabled] = useState(false);

  const [passkeyPassword, setPasskeyPassword] = useState('');
  const [passkeyName, setPasskeyName] = useState('');
  const [passkeys, setPasskeys] = useState<PasskeyCredential[]>([]);
  const [copied, setCopied] = useState(false);

  const [apiKeys, setApiKeys] = useState<ApiKeySummary[]>([]);
  const [apiKeyName, setApiKeyName] = useState('');
  const [apiKeyPermissions, setApiKeyPermissions] = useState<ApiKeyPermissions>({
    read: true,
    write: true,
    delete: false,
  });
  const [newApiKeySecret, setNewApiKeySecret] = useState('');
  const [apiKeyCopied, setApiKeyCopied] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setSection('password');
    setCurrentPassword('');
    setNewPassword('');
    setTotpPassword('');
    setTotpUri('');
    setTotpSecret('');
    setTotpCode('');
    setRecoveryCodes([]);
    setPasskeyPassword('');
    setPasskeyName('');
    setCopied(false);
    setApiKeys([]);
    setApiKeyName('');
    setApiKeyPermissions({ read: true, write: true, delete: false });
    setNewApiKeySecret('');
    setApiKeyCopied(false);
  }, [isOpen]);

  const loadPasskeys = async () => {
    try {
      const result = await listPasskeys();
      setPasskeys(result.credentials || []);
    } catch (error: any) {
      toast.error(error?.message || '加载 Passkey 失败');
    }
  };

  const loadTotpStatus = async () => {
    try {
      const result = await getTotpStatus();
      setTotpEnabled(Boolean(result.enabled));
    } catch {
      setTotpEnabled(false);
    }
  };

  const loadApiKeys = async () => {
    try {
      const result = await listApiKeys();
      setApiKeys(result.keys || []);
    } catch (error: any) {
      toast.error(error?.message || '加载 API Key 失败');
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    if (section === 'passkey') void loadPasskeys();
    if (section === 'totp') void loadTotpStatus();
    if (section === 'apikeys' && user.role === 'admin') void loadApiKeys();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, section]);

  if (!isOpen) return null;

  const run = async (task: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await task();
    } catch (error: any) {
      toast.error(error?.message || '操作失败');
    } finally {
      setBusy(false);
    }
  };

  const handleChangePassword = () =>
    run(async () => {
      if (!currentPassword || !newPassword) return;
      if (newPassword.length < 8) throw new Error('新密码至少 8 位');
      await changePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      await refreshAuth();
      toast.success('密码已更新');
    });

  const handleTotpSetup = () =>
    run(async () => {
      if (!totpPassword) return;
      const result = await totpSetup(totpPassword);
      setTotpUri(result.uri);
      setTotpSecret(result.secret);
      setTotpPassword('');
    });

  const handleTotpEnable = () =>
    run(async () => {
      if (!totpCode) return;
      const result = await totpEnable(totpCode.trim());
      setRecoveryCodes(result.recoveryCodes || []);
      setTotpUri('');
      setTotpSecret('');
      setTotpCode('');
      setTotpEnabled(true);
      await refreshAuth();
      toast.success('两步验证已启用');
    });

  const handleTotpDisable = () =>
    run(async () => {
      if (!totpPassword) return;
      const ok = await confirm({
        title: '关闭两步验证',
        description: '确定关闭两步验证吗？关闭后登录将只验证密码。',
        confirmText: '关闭',
        danger: true,
      });
      if (!ok) return;
      await totpDisable({ password: totpPassword });
      setTotpPassword('');
      setRecoveryCodes([]);
      setTotpEnabled(false);
      await refreshAuth();
      toast.success('两步验证已关闭');
    });

  const handleRegenerateRecovery = () =>
    run(async () => {
      if (!totpPassword) return;
      const ok = await confirm({
        title: '重新生成恢复码',
        description: '确定重新生成恢复码吗？旧的恢复码将立即失效。',
        confirmText: '重新生成',
        danger: true,
      });
      if (!ok) return;
      const result = await regenerateRecoveryCodes(totpPassword);
      setRecoveryCodes(result.recoveryCodes || []);
      setTotpPassword('');
      toast.success('恢复码已重新生成');
    });

  const handleAddPasskey = () =>
    run(async () => {
      if (!passkeyPassword) throw new Error('请输入当前密码');
      const { options, challengeId } = await webauthnRegisterOptions(passkeyPassword);
      const response = await startRegistration({ optionsJSON: options });
      await webauthnRegisterVerify(challengeId, response, passkeyName || 'Passkey');
      setPasskeyPassword('');
      setPasskeyName('');
      await loadPasskeys();
      toast.success('Passkey 已添加');
    });

  const handleDeletePasskey = (id: string) =>
    run(async () => {
      if (!passkeyPassword) throw new Error('请输入当前密码');
      const passkey = passkeys.find((item) => item.id === id);
      const ok = await confirm({
        title: '删除 Passkey',
        description: `确定删除“${passkey?.name || 'Passkey'}”吗？删除后无法使用该 Passkey 登录。`,
        confirmText: '删除',
        danger: true,
      });
      if (!ok) return;
      await deletePasskey(id, passkeyPassword);
      setPasskeyPassword('');
      await loadPasskeys();
      toast.success('Passkey 已删除');
    });

  const handleCreateApiKey = () =>
    run(async () => {
      const name = apiKeyName.trim();
      if (!name) throw new Error('请输入 API Key 名称');
      if (!apiKeyPermissions.read && !apiKeyPermissions.write && !apiKeyPermissions.delete) {
        throw new Error('至少选择一项权限');
      }
      const result = await createApiKey({ name, permissions: apiKeyPermissions });
      setNewApiKeySecret(result.secret);
      setApiKeyCopied(false);
      setApiKeyName('');
      setApiKeyPermissions({ read: true, write: true, delete: false });
      await loadApiKeys();
      toast.success('API Key 已创建');
    });

  const handleDeleteApiKey = (id: string) =>
    run(async () => {
      const key = apiKeys.find((item) => item.id === id);
      const ok = await confirm({
        title: '删除 API Key',
        description: `确定删除“${key?.name || 'API Key'}”吗？使用该 Key 的扩展将立即无法访问。`,
        confirmText: '删除',
        danger: true,
      });
      if (!ok) return;
      await deleteApiKey(id);
      await loadApiKeys();
      toast.success('API Key 已删除');
    });

  const copyApiKey = async () => {
    try {
      await navigator.clipboard.writeText(newApiKeySecret);
      setApiKeyCopied(true);
      setTimeout(() => setApiKeyCopied(false), 1500);
    } catch {
      toast.error('复制失败，请手动复制');
    }
  };

  const copyRecoveryCodes = async () => {
    try {
      await navigator.clipboard.writeText(recoveryCodes.join('\n'));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error('复制失败，请手动复制');
    }
  };

  const inputClass =
    'w-full h-11 px-3 py-2.5 rounded-lg border border-slate-300 dark:border-slate-600 dark:bg-slate-700 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none';
  const labelClass = 'block text-xs font-medium text-slate-500 mb-1';
  const tabClass = (active: boolean) =>
    `flex-1 py-2 rounded-lg text-xs font-medium transition-colors ${
      active
        ? 'bg-blue-100 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400'
        : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
    }`;

  return (
    <div className={embedded ? '' : "fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm"}>
      <div className={embedded ? '' : "bg-white dark:bg-slate-800 rounded-2xl shadow-2xl w-full max-w-3xl overflow-hidden border border-slate-200 dark:border-slate-700 flex flex-col max-h-[90vh]"}>
        {!embedded && (
          <div className="flex justify-between items-center p-4 border-b border-slate-200 dark:border-slate-700 shrink-0">
            <div>
              <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <ShieldCheck size={20} /> 账号与安全
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                {user.displayName || user.username} · {user.role === 'admin' ? '管理员' : '编辑'}
              </p>
            </div>
            <button
              onClick={onClose}
              className="p-1 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-full transition-colors"
            >
              <X className="w-5 h-5 dark:text-slate-400" />
            </button>
          </div>
        )}

        <div className="p-4 flex gap-2 shrink-0 border-b border-slate-100 dark:border-slate-700/60">
          <button className={tabClass(section === 'password')} onClick={() => setSection('password')}>
            修改密码
          </button>
          <button className={tabClass(section === 'totp')} onClick={() => setSection('totp')}>
            两步验证
          </button>
          <button className={tabClass(section === 'passkey')} onClick={() => setSection('passkey')}>
            Passkey
          </button>
          {user.role === 'admin' && (
            <button className={tabClass(section === 'apikeys')} onClick={() => setSection('apikeys')}>
              API Key
            </button>
          )}
        </div>

        <div className={embedded ? 'p-0 space-y-4' : 'p-6 space-y-4 overflow-y-auto'}>
          {section === 'password' && (
            <>
              <div>
                <label className={labelClass}>当前密码</label>
                <input
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className={inputClass}
                  placeholder="当前密码"
                />
              </div>
              <div>
                <label className={labelClass}>新密码</label>
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className={inputClass}
                  placeholder="新密码（至少 8 位）"
                />
              </div>
              <p className="text-xs text-slate-400">
                修改密码后会撤销其他设备的登录会话，当前会话保持登录。
              </p>
              <button
                onClick={handleChangePassword}
                disabled={busy || !currentPassword || !newPassword}
                className="w-full py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-medium transition-colors flex items-center justify-center gap-2"
              >
                {busy ? <Loader2 className="animate-spin w-4 h-4" /> : <KeyRound size={16} />}
                保存新密码
              </button>
            </>
          )}

          {section === 'totp' && (
            <>
              {recoveryCodes.length > 0 && (
                <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-medium text-amber-700 dark:text-amber-300">
                      一次性恢复码（仅显示一次）
                    </span>
                    <button onClick={copyRecoveryCodes} className="text-amber-700 dark:text-amber-300">
                      {copied ? <Check size={14} /> : <Copy size={14} />}
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-1 font-mono text-xs text-amber-800 dark:text-amber-200">
                    {recoveryCodes.map((code) => (
                      <span key={code}>{code}</span>
                    ))}
                  </div>
                </div>
              )}

              {!totpUri && (
                <>
                  <p className="text-xs text-slate-500">
                    当前状态：{totpEnabled ? '已启用' : '未启用'}
                  </p>
                  <div>
                    <label className={labelClass}>当前密码</label>
                    <input
                      type="password"
                      value={totpPassword}
                      onChange={(e) => setTotpPassword(e.target.value)}
                      className={inputClass}
                      placeholder="验证当前密码"
                    />
                  </div>
                  <button
                    onClick={handleTotpSetup}
                    disabled={busy || !totpPassword || totpEnabled}
                    className="w-full py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-medium transition-colors flex items-center justify-center gap-2"
                  >
                    {busy ? <Loader2 className="animate-spin w-4 h-4" /> : <ShieldCheck size={16} />}
                    生成 TOTP 密钥
                  </button>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      onClick={handleTotpDisable}
                      disabled={busy || !totpPassword || !totpEnabled}
                      className="py-2 rounded-lg bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400 text-xs font-medium disabled:opacity-50"
                    >
                      关闭两步验证
                    </button>
                    <button
                      onClick={handleRegenerateRecovery}
                      disabled={busy || !totpPassword || !totpEnabled}
                      className="py-2 rounded-lg bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium disabled:opacity-50"
                    >
                      重新生成恢复码
                    </button>
                  </div>
                </>
              )}

              {totpUri && (
                <>
                  <div className="flex flex-col items-center gap-3 p-4 rounded-lg bg-slate-50 dark:bg-slate-700/40">
                    <QRCodeSVG value={totpUri} size={160} />
                    <code className="text-xs break-all text-slate-500 dark:text-slate-400 text-center">
                      {totpSecret}
                    </code>
                  </div>
                  <div>
                    <label className={labelClass}>验证码</label>
                    <input
                      type="text"
                      value={totpCode}
                      onChange={(e) => setTotpCode(e.target.value)}
                      className={`${inputClass} text-center tracking-widest`}
                      placeholder="6 位验证码"
                    />
                  </div>
                  <button
                    onClick={handleTotpEnable}
                    disabled={busy || !totpCode}
                    className="w-full py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-medium transition-colors flex items-center justify-center gap-2"
                  >
                    {busy ? <Loader2 className="animate-spin w-4 h-4" /> : <ShieldCheck size={16} />}
                    启用两步验证
                  </button>
                </>
              )}
            </>
          )}

          {section === 'passkey' && (
            <>
              <div className="space-y-2">
                {passkeys.length === 0 && (
                  <p className="text-xs text-slate-400">尚未添加 Passkey。</p>
                )}
                {passkeys.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-slate-50 dark:bg-slate-700/40"
                  >
                    <div className="min-w-0">
                      <p className="text-sm text-slate-700 dark:text-slate-200 truncate">{item.name}</p>
                      <p className="text-xs text-slate-400">
                        {item.deviceType === 'multiDevice' ? '可同步' : '单设备'}
                        {item.backedUp ? ' · 已备份' : ''}
                      </p>
                    </div>
                    <button
                      onClick={() => handleDeletePasskey(item.id)}
                      disabled={busy}
                      className="p-1.5 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded disabled:opacity-50"
                      title="删除"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>

              <div className="pt-3 border-t border-slate-100 dark:border-slate-700/60 space-y-3">
                <div>
                  <label className={labelClass}>当前密码（添加或删除 Passkey 必须验证）</label>
                  <input
                    type="password"
                    value={passkeyPassword}
                    onChange={(e) => setPasskeyPassword(e.target.value)}
                    className={inputClass}
                    placeholder="当前密码"
                  />
                </div>
                <div>
                  <label className={labelClass}>Passkey 名称</label>
                  <input
                    type="text"
                    value={passkeyName}
                    onChange={(e) => setPasskeyName(e.target.value)}
                    className={inputClass}
                    placeholder="例如：MacBook Touch ID"
                  />
                </div>
                <button
                  onClick={handleAddPasskey}
                  disabled={busy || !passkeyPassword}
                  className="w-full py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-medium transition-colors flex items-center justify-center gap-2"
                >
                  {busy ? <Loader2 className="animate-spin w-4 h-4" /> : <Plus size={16} />}
                  添加 Passkey
                </button>
                <p className="text-xs text-slate-400">
                  Passkey 使用当前域名作为 RP ID，需在正式 HTTPS 域名下使用。
                </p>
              </div>
            </>
          )}

          {section === 'apikeys' && user.role === 'admin' && (
            <>
              {newApiKeySecret && (
                <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-medium text-amber-700 dark:text-amber-300">
                      新 API Key（仅显示一次）
                    </span>
                    <button onClick={copyApiKey} className="text-amber-700 dark:text-amber-300">
                      {apiKeyCopied ? <Check size={14} /> : <Copy size={14} />}
                    </button>
                  </div>
                  <code className="block text-xs break-all font-mono text-amber-800 dark:text-amber-200">
                    {newApiKeySecret}
                  </code>
                  <p className="text-xs text-amber-700/80 dark:text-amber-300/80 mt-2">
                    请立即复制，并填入浏览器扩展的“访问密码”栏；关闭后无法再次查看。
                  </p>
                </div>
              )}

              <div className="space-y-2">
                {apiKeys.length === 0 && (
                  <p className="text-xs text-slate-400">尚未创建 API Key。</p>
                )}
                {apiKeys.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-start justify-between gap-2 p-2.5 rounded-lg bg-slate-50 dark:bg-slate-700/40"
                  >
                    <div className="min-w-0">
                      <p className="text-sm text-slate-700 dark:text-slate-200 truncate">{item.name}</p>
                      <p className="text-xs text-slate-400 font-mono">{item.prefix}…</p>
                      <div className="flex flex-wrap gap-1 mt-1">
                        {item.permissions.read && (
                          <span className="px-1.5 py-0.5 rounded bg-blue-100 dark:bg-blue-900/30 text-[10px] font-medium text-blue-600 dark:text-blue-300">
                            Read
                          </span>
                        )}
                        {item.permissions.write && (
                          <span className="px-1.5 py-0.5 rounded bg-green-100 dark:bg-green-900/30 text-[10px] font-medium text-green-600 dark:text-green-300">
                            Write
                          </span>
                        )}
                        {item.permissions.delete && (
                          <span className="px-1.5 py-0.5 rounded bg-red-100 dark:bg-red-900/30 text-[10px] font-medium text-red-600 dark:text-red-300">
                            Delete
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-400 mt-1">
                        {item.lastUsedAt
                          ? `最近使用：${new Date(item.lastUsedAt).toLocaleString()}`
                          : '尚未使用'}
                      </p>
                    </div>
                    <button
                      onClick={() => handleDeleteApiKey(item.id)}
                      disabled={busy}
                      className="p-1.5 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded disabled:opacity-50"
                      title="删除"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>

              <div className="pt-3 border-t border-slate-100 dark:border-slate-700/60 space-y-3">
                <div>
                  <label className={labelClass}>名称</label>
                  <input
                    type="text"
                    value={apiKeyName}
                    onChange={(e) => setApiKeyName(e.target.value)}
                    className={inputClass}
                    placeholder="例如：Chrome 扩展"
                    maxLength={80}
                  />
                </div>
                <div>
                  <label className={labelClass}>权限（默认 Read + Write）</label>
                  <div className="space-y-2">
                    <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={apiKeyPermissions.read}
                        onChange={(e) =>
                          setApiKeyPermissions((prev) => ({ ...prev, read: e.target.checked }))
                        }
                        className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                      />
                      <span>Read · 读取分类、链接与配置</span>
                    </label>
                    <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={apiKeyPermissions.write}
                        onChange={(e) =>
                          setApiKeyPermissions((prev) => ({ ...prev, write: e.target.checked }))
                        }
                        className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                      />
                      <span>Write · 添加链接、保存配置</span>
                    </label>
                    <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={apiKeyPermissions.delete}
                        onChange={(e) =>
                          setApiKeyPermissions((prev) => ({ ...prev, delete: e.target.checked }))
                        }
                        className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                      />
                      <span>Delete · 删除链接</span>
                    </label>
                  </div>
                </div>
                <button
                  onClick={handleCreateApiKey}
                  disabled={
                    busy ||
                    !apiKeyName.trim() ||
                    (!apiKeyPermissions.read && !apiKeyPermissions.write && !apiKeyPermissions.delete)
                  }
                  className="w-full py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-medium transition-colors flex items-center justify-center gap-2"
                >
                  {busy ? <Loader2 className="animate-spin w-4 h-4" /> : <Plus size={16} />}
                  创建 API Key
                </button>
                <p className="text-xs text-slate-400">
                  浏览器扩展仍通过 x-auth-password 发送 Key；默认 Read + Write 可读取分类并保存链接，Delete 需显式开启。
                </p>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default AccountSecurityModal;
