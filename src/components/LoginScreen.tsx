import { useEffect, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import {
  isNativeTauriRuntime,
  nativeAuthEnsureInitialAdmin,
  nativeAuthLogin,
} from '../bridge/desktopBridge';
import {
  ensureInitialSystemAdmin,
  getLoginLockStatus,
  recordLoginFailure,
  resetLoginAttempts,
  verifyAdminCredentials,
} from '../store/adminAuthStore';
import {
  PharmacyBranding,
  resolveBrandName,
  SYSTEM_BRAND,
} from '../store/brandingStore';
import {
  isMultiBranchEnabled,
  resolveDefaultLocationId,
  verifyEmployeePassword,
} from '../store/erpStore';
import { ErpState, Language, RoleId } from '../types/erp';
import { BrandLogo } from './BrandLogo';

interface LoginScreenProps {
  state: ErpState;
  language: Language;
  branding: PharmacyBranding;
  onLogin: (session: {
    orgId: string;
    branchId: string;
    userId: string;
    username: string;
    fullName: string;
    roleId: RoleId;
    isSystemAdmin: boolean;
    mustChangePassword?: boolean;
    initialSetupCompleted?: boolean;
  }) => void;
  onAuthEvent?: (event: {
    orgId: string;
    branchId: string;
    actor: string;
    action: 'LOGIN_SUCCESS' | 'LOGIN_FAILED';
    summary: string;
  }) => void;
}

export function LoginScreen({
  state,
  language,
  branding,
  onLogin,
  onAuthEvent,
}: LoginScreenProps) {
  const isAr = language === 'ar';
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const primaryOrg = state.organizations[0];
  const displayName = resolveBrandName(branding, primaryOrg, language);

  useEffect(() => {
    const defaultOrgId = primaryOrg?.id ?? 'org-main';
    const defaultBranchId = resolveDefaultLocationId(state, defaultOrgId) || 'br-main-01';
    if (isNativeTauriRuntime()) {
      void nativeAuthEnsureInitialAdmin(defaultOrgId);
    } else {
      ensureInitialSystemAdmin({ orgId: defaultOrgId, branchId: defaultBranchId });
    }
  }, [primaryOrg?.id]);

  const handleFailure = (attemptedUsername: string, customError?: string) => {
    const rl = recordLoginFailure();
    const defaultOrgId = primaryOrg?.id ?? 'org-main';
    const defaultBranchId = resolveDefaultLocationId(state, defaultOrgId);
    onAuthEvent?.({
      orgId: defaultOrgId,
      branchId: defaultBranchId,
      actor: attemptedUsername || 'unknown',
      action: 'LOGIN_FAILED',
      summary: `Failed login attempt for username "${attemptedUsername || 'unknown'}" (attempt ${rl.failedAttempts})`,
    });
    if (customError) {
      setError(customError);
    } else if (rl.locked) {
      setError(
        isAr
          ? `تم تجاوز الحد المسموح للمحاولات الخاطئة. يرجى الانتظار ${rl.retryAfterSecs} ثانية.`
          : `Too many failed attempts. Please wait ${rl.retryAfterSecs} seconds.`,
      );
    } else {
      setError(
        isAr
          ? 'اسم المستخدم أو كلمة المرور غير صحيحة.'
          : 'Invalid username or password.',
      );
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const lock = getLoginLockStatus();
    if (lock.locked) {
      setError(
        isAr
          ? `تم قفل الدخول مؤقتاً. حاول بعد ${lock.retryAfterSecs} ثانية.`
          : `Login temporarily locked. Try again in ${lock.retryAfterSecs}s.`,
      );
      return;
    }

    const cleanUser = username.trim().toLowerCase();
    if (!cleanUser || !password) {
      setError(
        isAr
          ? 'يرجى إدخال اسم المستخدم وكلمة المرور.'
          : 'Please enter your username and password.',
      );
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      // 1. On native Tauri Windows Desktop, verify against authoritative SQLite system_admins first.
      if (isNativeTauriRuntime()) {
        const nativeRes = await nativeAuthLogin(cleanUser, password);
        if (nativeRes.ok && nativeRes.data.ok && nativeRes.data.account?.adminId) {
          const adm = nativeRes.data.account;
          const orgId = adm.orgId && state.organizations.some((o) => o.id === adm.orgId)
            ? adm.orgId
            : (primaryOrg?.id ?? 'org-main');
          const branchId = resolveDefaultLocationId(state, orgId);
          resetLoginAttempts();
          onAuthEvent?.({
            orgId,
            branchId,
            actor: adm.username ?? cleanUser,
            action: 'LOGIN_SUCCESS',
            summary: `System administrator "${adm.username ?? cleanUser}" signed in`,
          });
          onLogin({
            orgId,
            branchId,
            userId: adm.adminId!,
            username: adm.username ?? cleanUser,
            fullName: adm.displayName ?? (isAr ? 'مدير النظام' : 'System Administrator'),
            roleId: 'owner',
            isSystemAdmin: true,
            mustChangePassword: adm.mustChangePassword || !adm.initialSetupCompleted,
            initialSetupCompleted: adm.initialSetupCompleted,
          });
          return;
        }
        if (!nativeRes.ok) {
          setError(
            isAr
              ? `تعذّر التحقق من حساب المستخدم في قاعدة البيانات المحلية: ${nativeRes.reason}`
              : `Unable to verify account against local database: ${nativeRes.reason}`,
          );
          return;
        }
        if (nativeRes.data.locked) {
          const msg = isAr
            ? (nativeRes.data.errorAr || `تم قفل الدخول مؤقتاً. حاول بعد ${nativeRes.data.retryAfterSecs} ثانية.`)
            : (nativeRes.data.errorEn || `Login temporarily locked. Try again in ${nativeRes.data.retryAfterSecs}s.`);
          setError(msg);
          return;
        }
      } else {
        // 1b. Web preview / non-Tauri fallback: check decoupled local System Administrator store
        const adminCheck = await verifyAdminCredentials(cleanUser, password);
        if (adminCheck.ok) {
          const adminAccount = adminCheck.account;
          const orgId = state.organizations.some((o) => o.id === adminAccount.orgId)
            ? adminAccount.orgId
            : (primaryOrg?.id ?? 'org-main');
          const branchId = isMultiBranchEnabled(state) && state.branches.some((b) => b.id === adminAccount.branchId && b.orgId === orgId)
            ? adminAccount.branchId
            : resolveDefaultLocationId(state, orgId);

          resetLoginAttempts();
          onAuthEvent?.({
            orgId,
            branchId,
            actor: adminAccount.username,
            action: 'LOGIN_SUCCESS',
            summary: `System administrator "${adminAccount.username}" signed in`,
          });
          onLogin({
            orgId,
            branchId,
            userId: adminAccount.id,
            username: adminAccount.username,
            fullName: adminAccount.displayName,
            roleId: 'owner',
            isSystemAdmin: true,
            mustChangePassword: adminAccount.mustChangePassword || !adminAccount.initialSetupCompleted,
            initialSetupCompleted: adminAccount.initialSetupCompleted,
          });
          return;
        }
      }

      // 2. Otherwise search active employee accounts across organizations
      const matchingEmployees = state.employees.filter(
        (u) => u.isActive && u.username.toLowerCase() === cleanUser,
      );
      for (const emp of matchingEmployees) {
        const valid = await verifyEmployeePassword(emp, password);
        if (valid) {
          const orgId = state.organizations.some((o) => o.id === emp.orgId)
            ? emp.orgId
            : (primaryOrg?.id ?? 'org-main');
          const assignedLoc = emp.assignedLocationId || emp.branchId;
          const branchId =
            isMultiBranchEnabled(state) && state.branches.some((b) => b.id === assignedLoc && b.orgId === orgId)
              ? assignedLoc
              : resolveDefaultLocationId(state, orgId);

          resetLoginAttempts();
          onAuthEvent?.({
            orgId,
            branchId,
            actor: emp.username,
            action: 'LOGIN_SUCCESS',
            summary: `User "${emp.username}" (${emp.roleId}) signed in`,
          });
          onLogin({
            orgId,
            branchId,
            userId: emp.id,
            username: emp.username,
            fullName: emp.fullName,
            roleId: emp.roleId,
            isSystemAdmin: false,
            mustChangePassword: Boolean(emp.mustChangePassword),
            initialSetupCompleted: true,
          });
          return;
        }
      }

      handleFailure(cleanUser);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[var(--canvas)] text-[var(--text-primary)] flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-[400px] space-y-6">
        <div className="flex flex-col items-center text-center space-y-2.5">
          <BrandLogo branding={branding} size="lg" alt={displayName} />
          <div className="space-y-0.5">
            <h1 className="text-lg font-bold tracking-tight text-[var(--text-primary)]" dir="ltr">
              {SYSTEM_BRAND.name}
            </h1>
            {displayName !== SYSTEM_BRAND.name && (
              <p className="text-xs font-medium text-[var(--text-secondary)]">
                {displayName}
              </p>
            )}
          </div>
        </div>

        <form
          onSubmit={handleSubmit}
          className="surface-panel rounded-xl border border-[var(--border-hairline)] p-6 sm:p-7 shadow-sm space-y-5"
        >
          <div className="space-y-1.5">
            <label
              htmlFor="login-username"
              className="block text-xs font-semibold text-[var(--text-secondary)]"
            >
              {isAr ? 'اسم المستخدم' : 'Username'}
            </label>
            <input
              id="login-username"
              type="text"
              required
              autoFocus
              autoComplete="username"
              dir="ltr"
              value={username}
              onChange={(e) => {
                setUsername(e.target.value);
                setError(null);
              }}
              placeholder={isAr ? 'أدخل اسم المستخدم' : 'Enter username'}
              className="w-full h-11 px-3.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-sm font-mono text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)] transition-colors"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="login-password"
              className="block text-xs font-semibold text-[var(--text-secondary)]"
            >
              {isAr ? 'كلمة المرور' : 'Password'}
            </label>
            <div className="relative">
              <input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="current-password"
                dir="ltr"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setError(null);
                }}
                placeholder={isAr ? 'أدخل كلمة المرور' : 'Enter password'}
                className="w-full h-11 ps-3.5 pe-11 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-sm font-mono text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)] transition-colors"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={
                  showPassword
                    ? isAr ? 'إخفاء كلمة المرور' : 'Hide password'
                    : isAr ? 'إظهار كلمة المرور' : 'Show password'
                }
                className="h-9 w-9 rounded-md absolute top-1/2 -translate-y-1/2 end-1 flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="text-xs font-medium text-[#DC2626] dark:text-[#EF4444] bg-[#DC2626]/8 border border-[#DC2626]/25 rounded-lg px-3.5 py-2.5"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full h-11 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-white dark:text-[#0B1117] text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
          >
            {submitting
              ? isAr ? 'جاري التحقق...' : 'Signing in...'
              : isAr ? 'تسجيل الدخول' : 'Log In'}
          </button>
        </form>

        {branding.showVersionBadge && (
          <div className="text-center text-[11px] text-[var(--text-muted)] font-mono tabular-nums" dir="ltr">
            V{SYSTEM_BRAND.version} · {SYSTEM_BRAND.releaseChannel}
          </div>
        )}
      </div>
    </div>
  );
}
