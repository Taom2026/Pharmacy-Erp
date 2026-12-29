import { useState } from 'react';
import { Eye, EyeOff, KeyRound, Lock, ShieldAlert, User } from 'lucide-react';
import {
  isNativeTauriRuntime,
  nativeAuthCompleteInitialSetup,
  nativeAuthUpdateAdminCredentials,
} from '../bridge/desktopBridge';
import {
  completeInitialAdminSetup,
  updateSystemAdminAccount,
  validateAdminPassword,
  validateAdminUsername,
} from '../store/adminAuthStore';
import { SYSTEM_BRAND } from '../store/brandingStore';
import { Language } from '../types/erp';

interface ForcePasswordChangeScreenProps {
  language: Language;
  isSystemAdmin: boolean;
  isInitialSetup?: boolean;
  adminId?: string;
  currentUsername: string;
  currentFullName: string;
  existingEmployeeUsernames?: string[];
  onComplete: (updated: {
    username: string;
    fullName: string;
    newPassword?: string;
    setupCompletedAt?: string | null;
  }) => Promise<void> | void;
  onCancelLogout: () => void;
}

export function ForcePasswordChangeScreen({
  language,
  isSystemAdmin,
  isInitialSetup = false,
  adminId,
  currentUsername,
  currentFullName,
  existingEmployeeUsernames = [],
  onComplete,
  onCancelLogout,
}: ForcePasswordChangeScreenProps) {
  const isAr = language === 'ar';
  const mandatoryAdminSetup = isSystemAdmin && isInitialSetup;
  const [newUsername, setNewUsername] = useState(mandatoryAdminSetup ? '' : currentUsername);
  const [newDisplayName, setNewDisplayName] = useState(currentFullName || (isAr ? 'مدير النظام' : 'System Administrator'));
  const [currentPassword, setCurrentPassword] = useState('');
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (mandatoryAdminSetup) {
      const trimmedUser = newUsername.trim();
      if (!trimmedUser) {
        setError(isAr ? 'يرجى إدخال اسم المستخدم الجديد.' : 'Please enter a new username.');
        return;
      }
      const uCheck = validateAdminUsername(trimmedUser);
      if (!uCheck.ok) {
        setError(isAr ? uCheck.errorAr : uCheck.errorEn);
        return;
      }
      if (uCheck.username === currentUsername.toLowerCase() || uCheck.username === 'admin') {
        setError(
          isAr
            ? 'يجب تغيير اسم المستخدم الافتراضي إلى اسم مستخدم جديد مختلف.'
            : 'You must change the default username to a new distinct username.',
        );
        return;
      }
      if (!currentPassword) {
        setError(isAr ? 'يرجى إدخال كلمة المرور الحالية للتحقق.' : 'Please enter your current password.');
        return;
      }
      const empSet = new Set(existingEmployeeUsernames.map((u) => u.trim().toLowerCase()));
      if (empSet.has(uCheck.username)) {
        setError(
          isAr
            ? 'اسم المستخدم هذا مستخدم بالفعل لحساب موظف. اختر اسماً آخر.'
            : 'This username is already used by an employee account.',
        );
        return;
      }
    }

    const pwCheck = validateAdminPassword(newPassword);
    if (!pwCheck.ok) {
      setError(isAr ? pwCheck.errorAr : pwCheck.errorEn);
      return;
    }
    if (newPassword !== confirmPassword) {
      setError(
        isAr ? 'تأكيد كلمة المرور الجديدة غير مطابق.' : 'Password confirmation does not match.',
      );
      return;
    }
    if (mandatoryAdminSetup && newPassword === currentPassword) {
      setError(
        isAr
          ? 'يجب اختيار كلمة مرور جديدة مختلفة عن كلمة المرور الحالية.'
          : 'New password must differ from the current password.',
      );
      return;
    }

    setSubmitting(true);
    try {
      if (mandatoryAdminSetup && adminId) {
        if (isNativeTauriRuntime()) {
          const nativeRes = await nativeAuthCompleteInitialSetup({
            adminId,
            currentPassword,
            newUsername: newUsername.trim(),
            newDisplayName: newDisplayName.trim(),
            newPassword,
            confirmPassword,
          });
          if (!nativeRes.ok) {
            setError(isAr ? `تعذّر حفظ الإعداد: ${nativeRes.reason}` : `Failed saving setup: ${nativeRes.reason}`);
            return;
          }
          if (!nativeRes.data.ok || !nativeRes.data.account) {
            setError(
              isAr
                ? (nativeRes.data.errorAr || 'تعذّر إكمال إعداد حساب مدير النظام.')
                : (nativeRes.data.errorEn || 'Unable to complete administrator setup.'),
            );
            return;
          }
          await onComplete({
            username: nativeRes.data.account.username ?? newUsername.trim().toLowerCase(),
            fullName: nativeRes.data.account.displayName ?? newDisplayName.trim(),
            setupCompletedAt: nativeRes.data.account.setupCompletedAt,
          });
          return;
        }

        const res = await completeInitialAdminSetup({
          adminId,
          currentPassword,
          newUsername: newUsername.trim(),
          newDisplayName: newDisplayName.trim(),
          newPassword,
          confirmPassword,
          existingEmployeeUsernames,
        });
        if (!res.ok) {
          setError(isAr ? res.errorAr : res.errorEn);
          return;
        }
        await onComplete({
          username: res.account.username,
          fullName: res.account.displayName,
          setupCompletedAt: res.account.setupCompletedAt,
        });
      } else if (isSystemAdmin && adminId) {
        if (isNativeTauriRuntime()) {
          const nativeRes = await nativeAuthUpdateAdminCredentials({
            adminId,
            callerIsSystemAdmin: true,
            currentPassword,
            newUsername: newUsername.trim(),
            newDisplayName: newDisplayName.trim(),
            newPassword,
          });
          if (!nativeRes.ok) {
            setError(isAr ? `تعذّر التحديث: ${nativeRes.reason}` : `Update failed: ${nativeRes.reason}`);
            return;
          }
          if (!nativeRes.data.ok || !nativeRes.data.account) {
            setError(
              isAr
                ? (nativeRes.data.errorAr || 'تعذّر تحديث بيانات الحساب.')
                : (nativeRes.data.errorEn || 'Unable to update account credentials.'),
            );
            return;
          }
          await onComplete({
            username: nativeRes.data.account.username ?? newUsername.trim().toLowerCase(),
            fullName: nativeRes.data.account.displayName ?? newDisplayName.trim(),
          });
          return;
        }

        const res = await updateSystemAdminAccount({
          adminId,
          callerIsSystemAdmin: true,
          currentPassword: currentPassword || undefined,
          newUsername: newUsername.trim(),
          newDisplayName: newDisplayName.trim(),
          newPassword,
          requireCurrentPassword: Boolean(currentPassword),
          existingEmployeeUsernames,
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
        className="w-full max-w-[480px] surface-panel rounded-xl border border-[var(--border-hairline)] overflow-hidden shadow-sm"
      >
        <div className="px-6 py-5 border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#D97706] dark:text-[#F59E0B]">
            <ShieldAlert className="w-4 h-4" />
            <span>
              {mandatoryAdminSetup
                ? isAr ? 'إعداد أمني إلزامي قبل بدء الاستخدام' : 'Mandatory First-Time Security Setup'
                : isAr ? 'إجراء أمني مطلوب' : 'Security Action Required'}
            </span>
          </div>
          <h1 className="text-lg font-bold tracking-tight">
            {mandatoryAdminSetup
              ? isAr ? 'إعداد حساب مدير النظام' : 'System Administrator Account Setup'
              : isAr ? 'تغيير كلمة المرور المؤقتة' : 'Change Temporary Password'}
          </h1>
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
            {mandatoryAdminSetup
              ? isAr
                ? `لحماية بيانات ${SYSTEM_BRAND.name}، يجب تغيير اسم المستخدم الافتراضي وكلمة المرور الافتراضية قبل الوصول إلى أي قسم في النظام.`
                : `To secure ${SYSTEM_BRAND.name}, you must change both the default username and password before accessing any module.`
              : isAr
                ? `لحماية بيانات ${SYSTEM_BRAND.name}، يجب تعيين كلمة مرور دائمة وقوية قبل استخدام النظام.`
                : `To protect ${SYSTEM_BRAND.name}, you must set a strong permanent password before accessing the workspace.`}
          </p>
        </div>

        <div className="p-6 space-y-4">
          {isSystemAdmin && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pb-2 border-b border-[var(--border-hairline)]">
              <div className="space-y-1.5">
                <label htmlFor="fpc-username" className="block text-xs font-semibold text-[var(--text-secondary)]">
                  {mandatoryAdminSetup
                    ? isAr ? 'اسم المستخدم الجديد' : 'New Username'
                    : isAr ? 'اسم المستخدم' : 'Username'}
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-[var(--text-muted)] absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
                  <input
                    id="fpc-username"
                    type="text"
                    required
                    autoFocus={mandatoryAdminSetup}
                    autoComplete="username"
                    dir="ltr"
                    maxLength={32}
                    value={newUsername}
                    onChange={(e) => {
                      setNewUsername(e.target.value);
                      setError(null);
                    }}
                    placeholder={isAr ? 'مثال: dr.ahmed' : 'e.g. dr.ahmed'}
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

          {isSystemAdmin && (
            <div className="space-y-1.5">
              <label htmlFor="fpc-curr-pw" className="block text-xs font-semibold text-[var(--text-secondary)]">
                {isAr ? 'كلمة المرور الحالية' : 'Current Password'}
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-[var(--text-muted)] absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
                <input
                  id="fpc-curr-pw"
                  type={showCurrentPassword ? 'text' : 'password'}
                  required={mandatoryAdminSetup}
                  dir="ltr"
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => {
                    setCurrentPassword(e.target.value);
                    setError(null);
                  }}
                  placeholder={isAr ? 'أدخل كلمة المرور الحالية للتحقق' : 'Enter current password'}
                  className="w-full h-11 ps-10 pe-11 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-sm font-mono text-[var(--text-primary)]"
                />
                <button
                  type="button"
                  onClick={() => setShowCurrentPassword((v) => !v)}
                  aria-label={
                    showCurrentPassword
                      ? isAr ? 'إخفاء كلمة المرور الحالية' : 'Hide current password'
                      : isAr ? 'إظهار كلمة المرور الحالية' : 'Show current password'
                  }
                  className="h-9 w-9 rounded-md absolute top-1/2 -translate-y-1/2 end-1 flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  {showCurrentPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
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
              placeholder={isAr ? 'أعد إدخال كلمة المرور الجديدة' : 'Re-enter new password'}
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
              {isAr ? 'تسجيل الخروج' : 'Sign out'}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="flex-1 h-11 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-white dark:text-[#0B1117] text-sm font-semibold transition-colors cursor-pointer"
            >
              {submitting
                ? isAr ? 'جاري الحفظ...' : 'Saving...'
                : mandatoryAdminSetup
                  ? isAr ? 'إكمال الإعداد والدخول' : 'Complete Setup & Enter'
                  : isAr ? 'حفظ والدخول إلى النظام' : 'Save & Enter System'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

