import React, { useEffect, useRef, useState } from 'react';
import {
  X, Loader2, UserCog, Plus, Trash2, KeyRound, ShieldOff,
  UserCheck, UserX, Copy, Check, Camera,
} from 'lucide-react';
import type { AccountSummary } from '../types';
import { toast } from './Toast';
import { useConfirm } from './ConfirmDialog';
import {
  createAccount,
  deleteAccount,
  listAccounts,
  resetAccountFactors,
  resetAccountPassword,
  updateAccount,
} from '../src/api/auth';
import { uploadIconFile } from '../src/api/icons';
import { useAuthContext } from '../src/contexts/AuthContext';

interface AccountManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  embedded?: boolean;
}

const ROLE_LABEL: Record<string, string> = { admin: '管理员', editor: '编辑' };

function formatTime(ms?: number): string {
  if (!ms) return '从未登录';
  try {
    return new Date(ms).toLocaleString('zh-CN', { hour12: false });
  } catch {
    return '—';
  }
}

export function AccountManagerModal({ isOpen, onClose, embedded = false }: AccountManagerModalProps) {
  const { user, refreshAuth } = useAuthContext();
  const confirm = useConfirm();
  const isAdmin = user?.role === 'admin';

  const [accounts, setAccounts] = useState<AccountSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [tempPassword, setTempPassword] = useState('');
  const [copied, setCopied] = useState(false);
  const [uploadingAvatarId, setUploadingAvatarId] = useState<string | null>(null);
  const [avatarTargetId, setAvatarTargetId] = useState<string | null>(null);
  const avatarInputRef = useRef<HTMLInputElement>(null);

  const [form, setForm] = useState({
    username: '',
    displayName: '',
    role: 'editor' as 'admin' | 'editor',
    password: '',
  });

  const load = async () => {
    setLoading(true);
    try {
      const result = await listAccounts();
      setAccounts(result.accounts || []);
    } catch (error: any) {
      toast.error(error?.message || '加载账号失败');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    setShowCreate(false);
    setCreating(false);
    setTempPassword('');
    setCopied(false);
    setUploadingAvatarId(null);
    setAvatarTargetId(null);
    setForm({ username: '', displayName: '', role: 'editor', password: '' });
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  if (!isOpen) return null;

  const run = async (id: string, task: () => Promise<void>) => {
    if (busyId) return;
    setBusyId(id);
    try {
      await task();
      await load();
    } catch (error: any) {
      if (error?.message !== '__cancel__') {
        toast.error(error?.message || '操作失败');
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleCreate = async () => {
    if (creating) return;
    if (!form.username.trim()) {
      toast.error('请填写用户名');
      return;
    }
    if (form.password.length < 8) {
      toast.error('初始密码至少 8 位');
      return;
    }
    setCreating(true);
    try {
      await createAccount({
        username: form.username.trim(),
        displayName: form.displayName.trim() || form.username.trim(),
        role: form.role,
        password: form.password,
      });
      setForm({ username: '', displayName: '', role: 'editor', password: '' });
      setShowCreate(false);
      toast.success('账号已创建，首次登录需修改密码');
      await load();
    } catch (error: any) {
      toast.error(error?.message || '创建账号失败');
    } finally {
      setCreating(false);
    }
  };

  const triggerAvatarUpload = (id: string) => {
    setAvatarTargetId(id);
    if (avatarInputRef.current) {
      avatarInputRef.current.value = '';
      avatarInputRef.current.click();
    }
  };

  const handleAvatarFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    const targetId = avatarTargetId;
    event.target.value = '';
    if (!file || !targetId) return;
    if (!file.type.startsWith('image/')) {
      toast.error('请选择图片文件');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      toast.error('头像大小不能超过 2MB');
      return;
    }
    setUploadingAvatarId(targetId);
    try {
      const uploaded = await uploadIconFile(file, 'avatar');
      await updateAccount(targetId, { avatarUrl: uploaded.url });
      toast.success('头像已更新');
      await load();
      if (targetId === user?.id) await refreshAuth();
    } catch (error: any) {
      toast.error(error?.message || '上传头像失败');
    } finally {
      setUploadingAvatarId(null);
      setAvatarTargetId(null);
    }
  };

  const handleRemoveAvatar = async (account: AccountSummary) => {
    if (uploadingAvatarId) return;
    setUploadingAvatarId(account.id);
    try {
      await updateAccount(account.id, { avatarUrl: '' });
      toast.success('头像已移除');
      await load();
      if (account.id === user?.id) await refreshAuth();
    } catch (error: any) {
      toast.error(error?.message || '移除头像失败');
    } finally {
      setUploadingAvatarId(null);
    }
  };

  const handleToggleActive = (account: AccountSummary) =>
    run(account.id, async () => {
      const nextActive = !account.isActive;
      const ok = await confirm({
        title: nextActive ? '启用账号' : '禁用账号',
        description: nextActive
          ? `确定启用「${account.displayName || account.username}」吗？`
          : `确定禁用「${account.displayName || account.username}」吗？目标账号的登录会话会立即失效。`,
        confirmText: nextActive ? '启用' : '禁用',
        danger: !nextActive,
      });
      if (!ok) throw new Error('__cancel__');
      await updateAccount(account.id, { isActive: nextActive });
      toast.success(nextActive ? '账号已启用' : '账号已禁用');
    });

  const handleRoleChange = (account: AccountSummary, role: 'admin' | 'editor') =>
    run(account.id, async () => {
      if (role === account.role) return;
      const ok = await confirm({
        title: '修改角色',
        description: `将「${account.displayName || account.username}」的角色改为${ROLE_LABEL[role]}？降级为编辑会立即撤销其登录会话。`,
        confirmText: '修改',
        danger: role === 'editor',
      });
      if (!ok) throw new Error('__cancel__');
      await updateAccount(account.id, { role });
      toast.success('角色已更新');
    });

  const handleResetPassword = (account: AccountSummary) =>
    run(account.id, async () => {
      const ok = await confirm({
        title: '重置密码',
        description: `确定重置「${account.displayName || account.username}」的密码吗？目标账号会被强制下线，并需要在下次登录时修改密码。`,
        confirmText: '重置',
        danger: true,
      });
      if (!ok) throw new Error('__cancel__');
      const result = await resetAccountPassword(account.id);
      setTempPassword(result.temporaryPassword);
      setCopied(false);
      toast.success('临时密码已生成，仅显示一次');
    });

  const handleResetFactors = (account: AccountSummary) =>
    run(account.id, async () => {
      const ok = await confirm({
        title: '重置二次验证',
        description: `确定清除「${account.displayName || account.username}」的两步验证、Passkey 与恢复码吗？目标账号会被强制下线。`,
        confirmText: '重置',
        danger: true,
      });
      if (!ok) throw new Error('__cancel__');
      await resetAccountFactors(account.id);
      toast.success('二次验证已重置');
    });

  const handleDelete = (account: AccountSummary) =>
    run(account.id, async () => {
      const ok = await confirm({
        title: '删除账号',
        description: `确定删除「${account.displayName || account.username}」吗？此操作不可撤销。`,
        confirmText: '删除',
        danger: true,
      });
      if (!ok) throw new Error('__cancel__');
      await deleteAccount(account.id);
      toast.success('账号已删除');
    });

  const copyTempPassword = async () => {
    try {
      await navigator.clipboard.writeText(tempPassword);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error('复制失败，请手动复制');
    }
  };

  const inputClass =
    'w-full h-11 px-3 py-2.5 rounded-lg border border-slate-300 dark:border-slate-600 dark:bg-slate-700 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none';
  const labelClass = 'block text-xs font-medium text-slate-500 mb-1';

  return (
    <div className={embedded ? '' : "fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm"}>
      <input
        ref={avatarInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleAvatarFileChange}
      />
      <div className={embedded ? '' : "bg-white dark:bg-slate-800 rounded-2xl shadow-2xl w-full max-w-3xl overflow-hidden border border-slate-200 dark:border-slate-700 flex flex-col max-h-[90vh]"}>
        {!embedded && (
          <div className="flex justify-between items-center p-4 border-b border-slate-200 dark:border-slate-700 shrink-0">
            <div>
              <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <UserCog size={20} /> 账号管理
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                {isAdmin ? '创建账号、调整角色、重置凭证与二次验证' : '管理个人头像与账号信息'}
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

        <div className={embedded ? 'p-0 space-y-3' : 'p-4 space-y-3 overflow-y-auto'}>
          <p className="text-xs text-slate-400">
            点击头像右下角的相机图标上传头像，支持 JPG / PNG / WebP，最大 2MB。
          </p>
          {tempPassword && (
            <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800">
              <div className="flex items-center justify-between mb-1">
                <span className="text-xs font-medium text-amber-700 dark:text-amber-300">
                  临时密码（仅显示一次，请立即转交并提示对方登录后修改）
                </span>
                <button onClick={copyTempPassword} className="text-amber-700 dark:text-amber-300">
                  {copied ? <Check size={14} /> : <Copy size={14} />}
                </button>
              </div>
              <code className="block text-sm font-mono break-all text-amber-800 dark:text-amber-200">
                {tempPassword}
              </code>
            </div>
          )}

          {loading && accounts.length === 0 ? (
            <div className="flex items-center justify-center py-8 text-slate-400">
              <Loader2 className="animate-spin w-5 h-5" />
            </div>
          ) : (
            <div className="space-y-2">
              {accounts.map((account) => {
                const isSelf = account.id === user?.id;
                const busy = busyId === account.id;
                return (
                  <div
                    key={account.id}
                    className="p-3 rounded-lg bg-slate-50 dark:bg-slate-700/40 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="relative shrink-0">
                          <div className="w-10 h-10 rounded-full overflow-hidden bg-gradient-to-br from-blue-500 to-purple-500 text-white text-sm font-semibold flex items-center justify-center">
                            {account.avatarUrl ? (
                              <img src={account.avatarUrl} alt="" className="w-full h-full object-cover" />
                            ) : (
                              (account.displayName || account.username || 'U').charAt(0).toUpperCase()
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => triggerAvatarUpload(account.id)}
                            disabled={busy || uploadingAvatarId === account.id}
                            className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-600 flex items-center justify-center text-slate-500 hover:text-blue-600 dark:hover:text-blue-400 shadow-sm disabled:opacity-50"
                            title="上传头像（最大 2MB）"
                          >
                            {uploadingAvatarId === account.id ? (
                              <Loader2 size={11} className="animate-spin" />
                            ) : (
                              <Camera size={11} />
                            )}
                          </button>
                          {account.avatarUrl && (
                            <button
                              type="button"
                              onClick={() => handleRemoveAvatar(account)}
                              disabled={busy || uploadingAvatarId === account.id}
                              className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-600 flex items-center justify-center text-slate-400 hover:text-red-500 shadow-sm disabled:opacity-50"
                              title="移除头像"
                            >
                              <X size={9} />
                            </button>
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm text-slate-800 dark:text-slate-100 truncate">
                            {account.displayName || account.username}
                            {isSelf && <span className="ml-2 text-xs text-slate-400">当前账号</span>}
                          </p>
                          <p className="text-xs text-slate-400 truncate">@{account.username}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <span
                          className={`px-1.5 py-0.5 rounded text-xs ${
                            account.isActive
                              ? 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-300'
                              : 'bg-slate-200 dark:bg-slate-700 text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {account.isActive ? '正常' : '已禁用'}
                        </span>
                        {account.mustChangePassword && (
                          <span className="px-1.5 py-0.5 rounded text-xs bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300">
                            需改密
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      <select
                        value={account.role}
                        disabled={busy || isSelf || !isAdmin}
                        onChange={(e) => handleRoleChange(account, e.target.value as 'admin' | 'editor')}
                        className="h-8 px-2 text-xs rounded-lg border border-slate-300 dark:border-slate-600 dark:bg-slate-700 dark:text-white outline-none disabled:opacity-50"
                      >
                        <option value="admin">管理员</option>
                        <option value="editor">编辑</option>
                      </select>
                      <span className="text-xs text-slate-400">
                        最近登录：{formatTime(account.lastLoginAt)}
                      </span>
                      {isAdmin && (
                        <div className="flex items-center gap-1 ml-auto">
                          <button
                            onClick={() => handleResetPassword(account)}
                            disabled={busy}
                            className="p-1.5 text-slate-400 hover:text-blue-500 hover:bg-slate-200 dark:hover:bg-slate-600 rounded disabled:opacity-50"
                            title="重置密码"
                          >
                            <KeyRound size={14} />
                          </button>
                          <button
                            onClick={() => handleResetFactors(account)}
                            disabled={busy}
                            className="p-1.5 text-slate-400 hover:text-amber-500 hover:bg-slate-200 dark:hover:bg-slate-600 rounded disabled:opacity-50"
                            title="重置二次验证"
                          >
                            <ShieldOff size={14} />
                          </button>
                          <button
                            onClick={() => handleToggleActive(account)}
                            disabled={busy || isSelf}
                            className={`p-1.5 rounded disabled:opacity-50 ${
                              account.isActive
                                ? 'text-slate-400 hover:text-amber-500 hover:bg-slate-200 dark:hover:bg-slate-600'
                                : 'text-slate-400 hover:text-green-500 hover:bg-slate-200 dark:hover:bg-slate-600'
                            }`}
                            title={account.isActive ? '禁用账号' : '启用账号'}
                          >
                            {account.isActive ? <UserX size={14} /> : <UserCheck size={14} />}
                          </button>
                          <button
                            onClick={() => handleDelete(account)}
                            disabled={busy || isSelf}
                            className="p-1.5 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded disabled:opacity-30"
                            title={isSelf ? '不能删除当前登录账号' : '删除账号'}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {isAdmin && (
          <div className="pt-2 border-t border-slate-100 dark:border-slate-700/60">
            {!showCreate ? (
              <button
                onClick={() => setShowCreate(true)}
                className="w-full py-2.5 rounded-lg bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-sm font-medium hover:bg-slate-200 dark:hover:bg-slate-600 transition-colors flex items-center justify-center gap-2"
              >
                <Plus size={16} /> 添加账号
              </button>
            ) : (
              <div className="space-y-3">
                <div>
                  <label className={labelClass}>用户名</label>
                  <input
                    type="text"
                    value={form.username}
                    onChange={(e) => setForm({ ...form, username: e.target.value })}
                    className={inputClass}
                    placeholder="登录用户名"
                  />
                </div>
                <div>
                  <label className={labelClass}>显示名称（可选）</label>
                  <input
                    type="text"
                    value={form.displayName}
                    onChange={(e) => setForm({ ...form, displayName: e.target.value })}
                    className={inputClass}
                    placeholder="显示名称"
                  />
                </div>
                <div className="flex gap-2">
                  <div className="flex-1">
                    <label className={labelClass}>角色</label>
                    <select
                      value={form.role}
                      onChange={(e) => setForm({ ...form, role: e.target.value as 'admin' | 'editor' })}
                      className={inputClass}
                    >
                      <option value="editor">编辑</option>
                      <option value="admin">管理员</option>
                    </select>
                  </div>
                  <div className="flex-1">
                    <label className={labelClass}>初始密码</label>
                    <input
                      type="password"
                      value={form.password}
                      onChange={(e) => setForm({ ...form, password: e.target.value })}
                      className={inputClass}
                      placeholder="至少 8 位"
                    />
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => {
                      setShowCreate(false);
                      setForm({ username: '', displayName: '', role: 'editor', password: '' });
                    }}
                    className="flex-1 py-2.5 rounded-lg bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-sm font-medium hover:bg-slate-200 dark:hover:bg-slate-600 transition-colors"
                  >
                    取消
                  </button>
                  <button
                    onClick={handleCreate}
                    disabled={creating}
                    className="flex-1 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-medium transition-colors flex items-center justify-center gap-2"
                  >
                    {creating ? <Loader2 className="animate-spin w-4 h-4" /> : <Plus size={16} />}
                    创建账号
                  </button>
                </div>
                <p className="text-xs text-slate-400">
                  新账号首次登录会被要求修改密码；系统始终至少保留一个启用状态的管理员。
                </p>
              </div>
            )}
          </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default AccountManagerModal;
