import React, { useState } from 'react';
import { X, Lock, AlertCircle } from 'lucide-react';

interface CategoryActionAuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  onVerify: (password: string) => Promise<boolean>;
  onVerified: () => void;
  actionType: 'edit' | 'delete';
  categoryName: string;
}

const STYLES = {
  edit: {
    iconBg: 'bg-amber-100 dark:bg-amber-900/30',
    iconText: 'text-amber-600 dark:text-amber-400',
    focus: 'focus:ring-amber-500',
    errorBg: 'bg-amber-50 dark:bg-amber-900/20',
    errorBorder: 'border-amber-200 dark:border-amber-800',
    errorText: 'text-amber-700 dark:text-amber-300',
    button: 'bg-amber-600 hover:bg-amber-700',
  },
  delete: {
    iconBg: 'bg-red-100 dark:bg-red-900/30',
    iconText: 'text-red-600 dark:text-red-400',
    focus: 'focus:ring-red-500',
    errorBg: 'bg-red-50 dark:bg-red-900/20',
    errorBorder: 'border-red-200 dark:border-red-800',
    errorText: 'text-red-700 dark:text-red-300',
    button: 'bg-red-600 hover:bg-red-700',
  },
};

const CategoryActionAuthModal: React.FC<CategoryActionAuthModalProps> = ({
  isOpen,
  onClose,
  onVerify,
  onVerified,
  actionType,
  categoryName,
}) => {
  const [password, setPassword] = useState('');
  const [isVerifying, setIsVerifying] = useState(false);
  const [error, setError] = useState('');
  const styles = STYLES[actionType];

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password.trim()) {
      setError('请输入密码');
      return;
    }

    setIsVerifying(true);
    setError('');

    try {
      const success = await onVerify(password);
      if (success) {
        setPassword('');
        onVerified();
      } else {
        setError('密码错误，请重试');
      }
    } catch {
      setError('验证失败，请重试');
    } finally {
      setIsVerifying(false);
    }
  };

  const handleClose = () => {
    setPassword('');
    setError('');
    onClose();
  };

  const actionText = actionType === 'edit' ? '编辑' : '删除';

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
      <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden border border-slate-200 dark:border-slate-700 p-6 relative">
        <button onClick={handleClose} className="absolute top-4 right-4 p-1 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-full">
          <X size={20} className="text-slate-400" />
        </button>

        <div className="flex flex-col items-center mb-6">
          <div className={`w-14 h-14 rounded-full flex items-center justify-center mb-4 ${styles.iconBg} ${styles.iconText}`}>
            <Lock size={28} />
          </div>
          <h2 className="text-lg font-bold dark:text-white">验证操作权限</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 text-center mt-2">
            您正在{actionText}分类 "<span className="font-medium">{categoryName}</span>"
          </p>
          <div className={`flex items-center gap-2 mt-2 p-2 rounded-lg border ${styles.errorBg} ${styles.errorBorder}`}>
            <AlertCircle size={16} className={styles.iconText} />
            <p className={`text-xs ${styles.errorText}`}>
              请输入当前登录账号的密码进行验证
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={`w-full p-3 rounded-xl border border-slate-300 dark:border-slate-600 dark:bg-slate-700 dark:text-white focus:ring-2 ${styles.focus} outline-none transition-all text-center tracking-widest`}
              placeholder="请输入当前密码"
              autoFocus
              disabled={isVerifying}
            />
          </div>

          {error && (
            <div className={`p-2 rounded-lg flex items-center gap-2 ${styles.errorBg} ${styles.errorBorder} border`}>
              <AlertCircle size={16} className={styles.iconText} />
              <p className={`text-sm ${styles.errorText}`}>{error}</p>
            </div>
          )}

          <div className="flex gap-2">
            <button
              type="button"
              onClick={handleClose}
              className="flex-1 px-4 py-2.5 bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-xl hover:bg-slate-200 dark:hover:bg-slate-600 transition-colors font-medium"
              disabled={isVerifying}
            >
              取消
            </button>
            <button
              type="submit"
              className={`flex-1 px-4 py-2.5 text-white rounded-xl transition-colors font-medium disabled:opacity-50 ${styles.button}`}
              disabled={isVerifying}
            >
              {isVerifying ? '验证中...' : `确认${actionText}`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default CategoryActionAuthModal;
