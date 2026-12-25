import { useState } from 'react';
import { Eye, EyeOff, Lock, ShieldAlert, User } from 'lucide-react';
import {
  updateSystemAdminAccount,
  validateAdminPassword,
} from '../store/adminAuthStore';
import { SYSTEM_BRAND } from '../store/brandingStore';
import { Language } from '../types/erp';

interface ForcePasswordChangeScreenProps {
  language: Language;
  isSystemAdmin: boolean;
  adminId?: string;
  currentUsername: string;
  currentFullName: string;
  onComplete: (updated: { username: string; fullName: string; newPassword?: string }) => Promise<void> | void;
  onCancelLogout: () => void;
}

export function ForcePasswordChangeScreen({
  language,
  isSystemAdmin,
  adminId,
  currentUsername,
  currentFullName,
  onComplete,
  onCancelLogout,
}: ForcePasswordChangeScreenProps) {
  const isAr = language === 'ar';
  const [newUsername, setNewUsername] = useState(currentUsername);
  const [newDisplayName, setNewDisplayName] = useState(currentFullName);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const pwCheck = validateAdminPassword(newPassword);
    if (!pwCheck.ok) {
      setError(isAr ? pwCheck.errorAr : pwCheck.errorEn);
      return;
    }
    if (newPassword !== confirmPassword) {
      setError(
        isAr ? 'تأكيد كلمة المرور غير مطابق.' : 'Password confirmation does not match.',
      );
      return;
    }

    setSubmitting(true);
    try {
      if (isSystemAdmin && adminId) {
        const res = await updateSystemAdminAccount({
          adminId,
          newUsername: newUsername.trim(),
          newDisplayName: newDisplayName.trim(),
          newPassword,
          requireCurrentPassword: false,
        });
        if (!res.ok) {
          setError(isAr ? res.errorAr : res.errorEn);
          return;
        }
        await onComplete({
          username: res.account.username,
          fullName: res.account.displayName,
        });
      } else {
        await onComplete({
          username: currentUsername,
          fullName: currentFullName,
          newPassword,
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[var(--canvas)] text-[var(--text-primary)] flex items-center justify-center p-4 sm:p-6">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-[460px] surface-panel rounded-xl border border-[var(--border-hairline)] overflow-hidden shadow-sm"
      >
        <div className="px-6 py-5 border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#D97706] dark:text-[#F59E0B]">
            <ShieldAlert className="w-4 h-4" />
            <span>{isAr ? 'إجراء أمني مطلوب' : 'Security Action Required'}</span>
          </div>
          <h1 className="text-lg font-bold tracking-tight">
            {isAr ? 'تغيير كلمة المرور المؤقتة' : 'Change Temporary Password'}
          </h1>
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
            {isAr
              ? `لحماية بيانات ${SYSTEM_BRAND.name}، يجب تعيين كلمة مرور دائمة وقوية قبل استخدام النظام.`
              : `To protect ${SYSTEM_BRAND.name}, you must set a strong permanent password before accessing the workspace.`}
          </p>
        </div>

        <div className="p-6 space-y-4">
          {isSystemAdmin && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pb-2 border-b border-[var(--border-hairline)]">
              <div className="space-y-1.5">
                <label htmlFor="fpc-username" className="block text-xs font-semibold text-[var(--text-secondary)]">
                  {isAr ? 'اسم المستخدم' : 'Username'}
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-[var(--text-muted)] absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
                  <input
                    id="fpc-username"
                    type="text"
                    required
                    dir="ltr"
                    maxLength={32}
                    value={newUsername}
                    onChange={(e) => {
                      setNewUsername(e.target.value);
                      setError(null);
                    }}
                    className="w-full h-10 ps-9 pe-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-sm font-mono text-[var(--text-primary)]"
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <label htmlFor="fpc-name" className="block text-xs font-semibold text-[var(--text-secondary)]">
                  {isAr ? 'الاسم الظاهر' : 'Display Name'}
                </label>
                <input
                  id="fpc-name"
                  type="text"
                  required
                  maxLength={80}
                  value={newDisplayName}
                  onChange={(e) => {
                    setNewDisplayName(e.target.value);
                    setError(null);
                  }}
                  className="w-full h-10 px-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-sm text-[var(--text-primary)]"
                />
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="fpc-new-pw" className="block text-xs font-semibold text-[var(--text-secondary)]">
              {isAr ? 'كلمة المرور الجديدة' : 'New Password'}
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-[var(--text-muted)] absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
              <input
                id="fpc-new-pw"
                type={showPassword ? 'text' : 'password'}
                required
                dir="ltr"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => {
                  setNewPassword(e.target.value);
                  setError(null);
                }}
                placeholder={isAr ? '8 أحرف على الأقل (حروف وأرقام)' : 'At least 8 chars (letters & digits)'}
                className="w-full h-11 ps-10 pe-11 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-sm font-mono text-[var(--text-primary)]"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? (isAr ? 'إخفاء كلمة المرور' : 'Hide password') : (isAr ? 'إظهار كلمة المرور' : 'Show password')}
                className="h-9 w-9 rounded-md absolute top-1/2 -translate-y-1/2 end-1 flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="fpc-confirm-pw" className="block text-xs font-semibold text-[var(--text-secondary)]">
              {isAr ? 'تأكيد كلمة المرور الجديدة' : 'Confirm New Password'}
            </label>
            <input
              id="fpc-confirm-pw"
              type={showPassword ? 'text' : 'password'}
              required
              dir="ltr"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => {
                setConfirmPassword(e.target.value);
                setError(null);
              }}
              className="w-full h-11 px-3.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-sm font-mono text-[var(--text-primary)]"
            />
          </div>

          {error && (
            <div
              role="alert"
              className="text-xs font-medium text-[#DC2626] dark:text-[#EF4444] bg-[#DC2626]/8 border border-[#DC2626]/25 rounded-lg px-3.5 py-2.5"
            >
              {error}
            </div>
          )}

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={onCancelLogout}
              className="h-11 px-4 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              {isAr ? 'خروج' : 'Sign out'}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="flex-1 h-11 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-white dark:text-[#0B1117] text-sm font-semibold transition-colors cursor-pointer"
            >
              {submitting
                ? isAr ? 'جاري التحديث...' : 'Updating...'
                : isAr ? 'حفظ والدخول إلى النظام' : 'Save & Enter System'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
