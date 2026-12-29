import { useMemo, useState } from 'react';
import {
  Activity,
  Check,
  Copy,
  Edit3,
  KeyRound,
  Lock,
  Plus,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  UserPlus,
  UserX,
  X,
} from 'lucide-react';
import { ROLES } from '../../data/architectureData';
import {
  isNativeTauriRuntime,
  nativeAuthUpdateAdminCredentials,
} from '../../bridge/desktopBridge';
import {
  createSecondarySystemAdmin,
  generateTemporaryPassword,
  loadAllSystemAdmins,
  setSystemAdminActive,
  StoredAdminAccount,
  updateSystemAdminAccount,
} from '../../store/adminAuthStore';
import {
  addEmployeeLicensed,
  appendSecurityAuditEvent,
  isMultiBranchEnabled,
  resolveDefaultLocationId,
  updateEmployeeAccount,
} from '../../store/erpStore';
import {
  formatAuditDateTime,
  getAuditActionMeta,
  redactSensitiveAuditText,
} from '../../store/auditLogHelper';
import {
  canAccessAuditLog,
  PERMISSION_CATALOG,
  PermissionDefinition,
  ROLE_DEFAULT_PERMISSIONS,
  resolveEffectivePermissions,
} from '../../store/permissions';
import {
  Employee,
  ErpState,
  Language,
  PermissionId,
  RoleId,
} from '../../types/erp';

interface UserManagementPanelProps {
  state: ErpState;
  language: Language;
  orgId: string;
  activeBranchId: string;
  actor: string;
  currentUserId: string;
  isSystemAdmin: boolean;
  callerPermissions: Set<PermissionId>;
  onUpdateState: (next: ErpState) => void;
  onCurrentAdminUpdated?: (account: StoredAdminAccount) => void;
}

export function UserManagementPanel({
  state,
  language,
  orgId,
  activeBranchId,
  actor,
  currentUserId,
  isSystemAdmin,
  callerPermissions,
  onUpdateState,
  onCurrentAdminUpdated,
}: UserManagementPanelProps) {
  const isAr = language === 'ar';
  const multiBranch = isMultiBranchEnabled(state);
  const canManageUsers = isSystemAdmin || callerPermissions.has('settings.users');
  const canManageRoles = isSystemAdmin || callerPermissions.has('settings.roles');

  const [tab, setTab] = useState<'employees' | 'admins'>('employees');
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Employee list & form state
  const orgEmployees = useMemo(
    () => state.employees.filter((e) => e.orgId === orgId),
    [state.employees, orgId],
  );
  const orgBranches = useMemo(
    () => state.branches.filter((b) => b.orgId === orgId && b.isActive),
    [state.branches, orgId],
  );
  const defaultLocId = resolveDefaultLocationId(state, orgId);

  const [showEmpForm, setShowEmpForm] = useState(false);
  const [editingEmpId, setEditingEmpId] = useState<string | null>(null);
  const [empFullName, setEmpFullName] = useState('');
  const [empUsername, setEmpUsername] = useState('');
  const [empJobTitle, setEmpJobTitle] = useState('');
  const [empPhone, setEmpPhone] = useState('');
  const [empRole, setEmpRole] = useState<RoleId>('pharmacist');
  const [empAssignedLoc, setEmpAssignedLoc] = useState<string>('');
  const [empPassword, setEmpPassword] = useState('');
  const [empMustChange, setEmpMustChange] = useState(true);
  const [empPerms, setEmpPerms] = useState<PermissionId[]>(ROLE_DEFAULT_PERMISSIONS.pharmacist);
  const [busy, setBusy] = useState(false);

  // One-time revealed temp password after create/reset
  const [revealedTemp, setRevealedTemp] = useState<{ username: string; password: string } | null>(null);

  // Activity modal for selected employee
  const [activityUser, setActivityUser] = useState<string | null>(null);

  // Password reset inline modal
  const [resetTarget, setResetTarget] = useState<Employee | null>(null);
  const [resetPassword, setResetPassword] = useState('');

  // System Admin management state
  const [admins, setAdmins] = useState<StoredAdminAccount[]>(() => loadAllSystemAdmins());
  const myAdmin = admins.find((a) => a.id === currentUserId) ?? admins.find((a) => a.isPrimary);
  const [myAdminUsername, setMyAdminUsername] = useState(myAdmin?.username ?? 'admin');
  const [myAdminDisplayName, setMyAdminDisplayName] = useState(myAdmin?.displayName ?? '');
  const [myCurrPassword, setMyCurrPassword] = useState('');
  const [myNewPassword, setMyNewPassword] = useState('');

  const [showNewAdminForm, setShowNewAdminForm] = useState(false);
  const [newAdminName, setNewAdminName] = useState('');
  const [newAdminUser, setNewAdminUser] = useState('');
  const [newAdminPass, setNewAdminPass] = useState('');

  const groupedCatalog = useMemo(() => {
    const groups = new Map<string, { labelAr: string; labelEn: string; items: PermissionDefinition[] }>();
    for (const item of PERMISSION_CATALOG) {
      if (!groups.has(item.group)) {
        groups.set(item.group, {
          labelAr: item.groupLabelAr,
          labelEn: item.groupLabelEn,
          items: [],
        });
      }
      groups.get(item.group)!.items.push(item);
    }
    return Array.from(groups.entries());
  }, []);

  const copyText = async (value: string, key: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Ignore clipboard restrictions
    }
  };

  const canGrantPermission = (perm: PermissionId) =>
    isSystemAdmin || callerPermissions.has(perm);

  const openCreateEmployee = () => {
    const temp = generateTemporaryPassword(12);
    setEditingEmpId(null);
    setEmpFullName('');
    setEmpUsername('');
    setEmpJobTitle('');
    setEmpPhone('');
    setEmpRole('pharmacist');
    setEmpAssignedLoc(multiBranch ? defaultLocId : '');
    setEmpPassword(temp);
    setEmpMustChange(true);
    setEmpPerms(ROLE_DEFAULT_PERMISSIONS.pharmacist.filter(canGrantPermission));
    setShowEmpForm(true);
    setNotice(null);
  };

  const openEditEmployee = (emp: Employee) => {
    const effective = resolveEffectivePermissions(emp.roleId, emp.customPermissions, false);
    setEditingEmpId(emp.id);
    setEmpFullName(emp.fullName);
    setEmpUsername(emp.username);
    setEmpJobTitle(emp.jobTitle ?? '');
    setEmpPhone(emp.phone === '-' ? '' : emp.phone);
    setEmpRole(emp.roleId);
    setEmpAssignedLoc(emp.assignedLocationId ?? '');
    setEmpPassword('');
    setEmpMustChange(Boolean(emp.mustChangePassword));
    setEmpPerms(Array.from(effective));
    setShowEmpForm(true);
    setNotice(null);
  };

  const togglePerm = (perm: PermissionId) => {
    if (!canManageRoles || !canGrantPermission(perm)) return;
    setEmpPerms((prev) =>
      prev.includes(perm) ? prev.filter((p) => p !== perm) : [...prev, perm],
    );
  };

  const applyRolePreset = (roleId: RoleId) => {
    setEmpRole(roleId);
    if (canManageRoles) {
      setEmpPerms((ROLE_DEFAULT_PERMISSIONS[roleId] ?? []).filter(canGrantPermission));
    }
  };

  const handleSaveEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageUsers) return;
    setBusy(true);
    setNotice(null);
    try {
      const sanitizedPerms = canManageRoles
        ? empPerms.filter(canGrantPermission)
        : undefined;

      if (!editingEmpId) {
        const res = await addEmployeeLicensed(state, {
          orgId,
          branchId: activeBranchId,
          username: empUsername,
          fullName: empFullName,
          jobTitle: empJobTitle,
          roleId: empRole,
          phone: empPhone || '-',
          pin: empPassword,
          mustChangePassword: empMustChange,
          customPermissions: sanitizedPerms,
          assignedLocationId: multiBranch && empAssignedLoc ? empAssignedLoc : null,
          actor,
        });
        if (!res.ok) {
          setNotice({ type: 'err', text: res.error });
          return;
        }
        onUpdateState(res.state);
        setRevealedTemp({ username: empUsername.trim().toLowerCase(), password: empPassword });
        setShowEmpForm(false);
        setNotice({
          type: 'ok',
          text: isAr
            ? 'تم إنشاء حساب المستخدم وتشفير كلمة المرور بنجاح.'
            : 'User account created with encrypted temporary password.',
        });
      } else {
        const res = await updateEmployeeAccount(state, {
          orgId,
          branchId: activeBranchId,
          actor,
          employeeId: editingEmpId,
          fullName: empFullName,
          username: empUsername,
          jobTitle: empJobTitle,
          phone: empPhone || '-',
          roleId: canManageRoles ? empRole : undefined,
          assignedLocationId: multiBranch ? (empAssignedLoc || null) : undefined,
          customPermissions: sanitizedPerms,
          newPassword: empPassword || undefined,
          mustChangePassword: empPassword ? empMustChange : undefined,
        });
        if (!res.ok) {
          setNotice({ type: 'err', text: res.error });
          return;
        }
        onUpdateState(res.state);
        if (empPassword) {
          setRevealedTemp({ username: empUsername.trim().toLowerCase(), password: empPassword });
        }
        setShowEmpForm(false);
        setNotice({
          type: 'ok',
          text: isAr ? 'تم تحديث بيانات وصلاحيات الحساب.' : 'Account and permissions updated.',
        });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleToggleActive = async (emp: Employee) => {
    if (!canManageUsers) return;
    if (emp.id === currentUserId) {
      setNotice({
        type: 'err',
        text: isAr ? 'لا يمكنك تعطيل حسابك الحالي.' : 'You cannot deactivate your own active account.',
      });
      return;
    }
    const res = await updateEmployeeAccount(state, {
      orgId,
      branchId: activeBranchId,
      actor,
      employeeId: emp.id,
      isActive: !emp.isActive,
    });
    if (!res.ok) {
      setNotice({ type: 'err', text: res.error });
      return;
    }
    onUpdateState(res.state);
    setNotice({
      type: 'ok',
      text: !emp.isActive
        ? (isAr ? `تم تفعيل حساب ${emp.username}.` : `Activated account ${emp.username}.`)
        : (isAr ? `تم تعطيل حساب ${emp.username}.` : `Deactivated account ${emp.username}.`),
    });
  };

  const handleConfirmResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget || !canManageUsers) return;
    const res = await updateEmployeeAccount(state, {
      orgId,
      branchId: activeBranchId,
      actor,
      employeeId: resetTarget.id,
      newPassword: resetPassword,
      mustChangePassword: true,
    });
    if (!res.ok) {
      setNotice({ type: 'err', text: res.error });
      return;
    }
    onUpdateState(res.state);
    setRevealedTemp({ username: resetTarget.username, password: resetPassword });
    setResetTarget(null);
    setResetPassword('');
    setNotice({
      type: 'ok',
      text: isAr ? 'تمت إعادة تعيين كلمة المرور وإلزام المستخدم بتغييرها.' : 'Password reset. User must change it on next login.',
    });
  };

  const handleSaveMyAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSystemAdmin || !myAdmin) return;
    setNotice(null);
    const wantsUsernameChange = myAdminUsername.trim().toLowerCase() !== myAdmin.username.toLowerCase();
    const needsCurrentPassword = Boolean(myNewPassword || wantsUsernameChange);
    if (needsCurrentPassword && !myCurrPassword) {
      setNotice({
        type: 'err',
        text: isAr
          ? 'يرجى إدخال كلمة المرور الحالية لتأكيد تغيير اسم المستخدم أو كلمة المرور.'
          : 'Enter your current password to confirm changing your username or password.',
      });
      return;
    }

    setBusy(true);
    try {
      const existingEmployeeUsernames = state.employees.map((emp) => emp.username);
      if (isNativeTauriRuntime() && needsCurrentPassword) {
        const nativeRes = await nativeAuthUpdateAdminCredentials({
          adminId: myAdmin.id,
          callerIsSystemAdmin: isSystemAdmin,
          currentPassword: myCurrPassword,
          newUsername: myAdminUsername,
          newDisplayName: myAdminDisplayName,
          newPassword: myNewPassword || undefined,
        });
        if (!nativeRes.ok) {
          setNotice({ type: 'err', text: isAr ? `تعذّر التحديث: ${nativeRes.reason}` : `Update failed: ${nativeRes.reason}` });
          return;
        }
        if (!nativeRes.data.ok || !nativeRes.data.account) {
          setNotice({
            type: 'err',
            text: isAr
              ? (nativeRes.data.errorAr || 'تعذّر حفظ التغييرات.')
              : (nativeRes.data.errorEn || 'Unable to save changes.'),
          });
          return;
        }
      }

      const res = await updateSystemAdminAccount({
        adminId: myAdmin.id,
        callerIsSystemAdmin: isSystemAdmin,
        currentPassword: needsCurrentPassword ? myCurrPassword : undefined,
        newUsername: myAdminUsername,
        newDisplayName: myAdminDisplayName,
        newPassword: myNewPassword || undefined,
        requireCurrentPassword: needsCurrentPassword,
        existingEmployeeUsernames,
      });
      if (!res.ok && !isNativeTauriRuntime()) {
        setNotice({ type: 'err', text: isAr ? res.errorAr : res.errorEn });
        return;
      }
      const savedAccount: StoredAdminAccount = res.ok
        ? res.account
        : {
            ...myAdmin,
            username: myAdminUsername.trim().toLowerCase(),
            displayName: myAdminDisplayName.trim(),
            fullName: myAdminDisplayName.trim(),
            updatedAt: new Date().toISOString(),
          };
      setAdmins(loadAllSystemAdmins());
      setMyCurrPassword('');
      setMyNewPassword('');
      onCurrentAdminUpdated?.(savedAccount);
      const nextState = await appendSecurityAuditEvent(state, {
        orgId,
        branchId: activeBranchId,
        actor: savedAccount.username,
        action: myNewPassword ? 'ADMIN_PASSWORD_CHANGED' : 'ADMIN_PROFILE_UPDATED',
        resourceType: 'system_admin',
        resourceId: savedAccount.id,
        summary: myNewPassword
          ? `System administrator "${savedAccount.username}" updated password & profile`
          : `System administrator "${savedAccount.username}" updated profile`,
      });
      onUpdateState(nextState);
      setNotice({
        type: 'ok',
        text: isAr ? 'تم حفظ إعدادات حساب مدير النظام.' : 'System Administrator settings saved.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateSecondaryAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSystemAdmin) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await createSecondarySystemAdmin({
        orgId,
        branchId: activeBranchId,
        username: newAdminUser,
        displayName: newAdminName,
        password: newAdminPass,
      });
      if (!res.ok) {
        setNotice({ type: 'err', text: isAr ? res.errorAr : res.errorEn });
        return;
      }
      setAdmins(loadAllSystemAdmins());
      setRevealedTemp({ username: res.account.username, password: newAdminPass });
      setShowNewAdminForm(false);
      setNewAdminName('');
      setNewAdminUser('');
      setNewAdminPass('');
      const nextState = await appendSecurityAuditEvent(state, {
        orgId,
        branchId: activeBranchId,
        actor,
        action: 'SECONDARY_ADMIN_CREATED',
        resourceType: 'system_admin',
        resourceId: res.account.id,
        summary: `Created secondary system administrator "${res.account.username}"`,
      });
      onUpdateState(nextState);
      setNotice({
        type: 'ok',
        text: isAr ? 'تم إنشاء حساب مدير نظام إضافي.' : 'Secondary System Administrator created.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleAdminStatus = async (adm: StoredAdminAccount) => {
    if (!isSystemAdmin) return;
    const res = setSystemAdminActive(adm.id, !adm.isActive, isSystemAdmin);
    if (!res.ok) {
      setNotice({ type: 'err', text: isAr ? res.errorAr : res.errorEn });
      return;
    }
    setAdmins(res.admins);
    const nextState = await appendSecurityAuditEvent(state, {
      orgId,
      branchId: activeBranchId,
      actor,
      action: 'ADMIN_STATUS_CHANGED',
      resourceType: 'system_admin',
      resourceId: adm.id,
      summary: `Set system administrator "${adm.username}" active=${String(!adm.isActive)}`,
    });
    onUpdateState(nextState);
  };

  const canViewUserAudit = canAccessAuditLog(callerPermissions, isSystemAdmin);

  const activityLogs = useMemo(() => {
    if (!activityUser || !canViewUserAudit) return [];
    return state.auditLogs
      .filter((l) => l.orgId === orgId && l.actor.toLowerCase() === activityUser.toLowerCase())
      .slice(0, 40);
  }, [activityUser, canViewUserAudit, state.auditLogs, orgId]);

  if (!canManageUsers && !isSystemAdmin) {
    return (
      <div className="surface-panel rounded-lg p-6 text-sm text-[var(--text-secondary)]">
        {isAr
          ? 'ليست لديك صلاحية إدارة المستخدمين والصلاحيات.'
          : 'You do not have permission to manage users and permissions.'}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Segmented sub-tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-1">
          <button
            type="button"
            onClick={() => setTab('employees')}
            className={`h-8 px-3.5 rounded-md text-xs font-semibold cursor-pointer transition-colors ${
              tab === 'employees'
                ? 'bg-[var(--surface)] text-[var(--accent)] shadow-xs'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {isAr ? `حسابات الموظفين (${orgEmployees.length})` : `Employee Accounts (${orgEmployees.length})`}
          </button>
          {isSystemAdmin && (
            <button
              type="button"
              onClick={() => setTab('admins')}
              className={`h-8 px-3.5 rounded-md text-xs font-semibold cursor-pointer transition-colors ${
                tab === 'admins'
                  ? 'bg-[var(--surface)] text-[var(--accent)] shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {isAr ? `مديرو النظام (${admins.length})` : `System Administrators (${admins.length})`}
            </button>
          )}
        </div>

        {tab === 'employees' && canManageUsers && (
          <button
            type="button"
            onClick={openCreateEmployee}
            className="h-9 px-3.5 rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white dark:text-[#0B1117] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>{isAr ? 'إنشاء حساب موظف' : 'New User Account'}</span>
          </button>
        )}
        {tab === 'admins' && isSystemAdmin && (
          <button
            type="button"
            onClick={() => {
              setNewAdminName('');
              setNewAdminUser('');
              setNewAdminPass(generateTemporaryPassword(14));
              setShowNewAdminForm(true);
            }}
            className="h-9 px-3.5 rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white dark:text-[#0B1117] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{isAr ? 'إضافة مدير نظام' : 'Add Administrator'}</span>
          </button>
        )}
      </div>

      {notice && (
        <div
          role="status"
          className={`rounded-lg px-4 py-2.5 text-xs font-medium border ${
            notice.type === 'ok'
              ? 'bg-[#16A34A]/8 border-[#16A34A]/25 text-[#15803D] dark:text-[#4ADE80]'
              : 'bg-[#DC2626]/8 border-[#DC2626]/25 text-[#DC2626] dark:text-[#EF4444]'
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* One-time revealed temporary password banner */}
      {revealedTemp && (
        <div className="rounded-lg border border-[var(--accent)]/40 bg-[var(--accent-soft)] p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5 text-xs">
            <div className="font-semibold text-[var(--accent)] flex items-center gap-1.5">
              <KeyRound className="w-3.5 h-3.5" />
              <span>
                {isAr
                  ? 'كلمة المرور المؤقتة (تظهر هذه المرة فقط):'
                  : 'One-time temporary password (shown once):'}
              </span>
            </div>
            <div className="font-mono text-sm text-[var(--text-primary)] select-all" dir="ltr">
              {revealedTemp.username} / {revealedTemp.password}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => copyText(revealedTemp.password, 'temp')}
              className="h-8 px-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface)] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              {copiedKey === 'temp' ? <Check className="w-3.5 h-3.5 text-[#16A34A]" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{isAr ? 'نسخ' : 'Copy'}</span>
            </button>
            <button
              type="button"
              onClick={() => setRevealedTemp(null)}
              aria-label={isAr ? 'إغلاق' : 'Dismiss'}
              className="h-8 w-8 rounded-md border border-[var(--border-hairline)] bg-[var(--surface)] flex items-center justify-center cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* EMPLOYEES TAB */}
      {tab === 'employees' && (
        <div className="surface-panel rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-start">
              <thead className="bg-[var(--surface-subtle)] border-b border-[var(--border-hairline)] text-[var(--text-muted)]">
                <tr>
                  <th className="px-4 py-2.5 text-start font-semibold">{isAr ? 'الاسم الكامل' : 'Full Name'}</th>
                  <th className="px-4 py-2.5 text-start font-semibold">{isAr ? 'اسم المستخدم' : 'Username'}</th>
                  <th className="px-4 py-2.5 text-start font-semibold">{isAr ? 'المسمى / الدور' : 'Job Title / Role'}</th>
                  {multiBranch && (
                    <th className="px-4 py-2.5 text-start font-semibold">{isAr ? 'الفرع' : 'Location'}</th>
                  )}
                  <th className="px-4 py-2.5 text-start font-semibold">{isAr ? 'الصلاحيات' : 'Permissions'}</th>
                  <th className="px-4 py-2.5 text-start font-semibold">{isAr ? 'الحالة' : 'Status'}</th>
                  <th className="px-4 py-2.5 text-end font-semibold">{isAr ? 'إجراءات' : 'Actions'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {orgEmployees.length === 0 ? (
                  <tr>
                    <td colSpan={multiBranch ? 7 : 6} className="px-4 py-8 text-center text-[var(--text-muted)]">
                      {isAr ? 'لا توجد حسابات موظفين بعد.' : 'No employee accounts yet.'}
                    </td>
                  </tr>
                ) : (
                  orgEmployees.map((emp) => {
                    const roleLabel = ROLES.find((r) => r.id === emp.roleId)?.label[language] ?? emp.roleId;
                    const permCount = resolveEffectivePermissions(emp.roleId, emp.customPermissions, false).size;
                    const branch = orgBranches.find((b) => b.id === (emp.assignedLocationId || emp.branchId));
                    return (
                      <tr key={emp.id} className="hover:bg-[var(--surface-subtle)]/60">
                        <td className="px-4 py-3 font-medium text-[var(--text-primary)]">{emp.fullName}</td>
                        <td className="px-4 py-3 font-mono text-[var(--text-secondary)]" dir="ltr">{emp.username}</td>
                        <td className="px-4 py-3">
                          <div className="text-[var(--text-primary)]">{roleLabel}</div>
                          {emp.jobTitle && (
                            <div className="text-[11px] text-[var(--text-muted)]">{emp.jobTitle}</div>
                          )}
                        </td>
                        {multiBranch && (
                          <td className="px-4 py-3 text-[var(--text-secondary)]">
                            {emp.assignedLocationId ? (branch ? (isAr ? branch.nameAr : branch.nameEn) : emp.assignedLocationId) : (isAr ? 'كل الفروع' : 'All')}
                          </td>
                        )}
                        <td className="px-4 py-3 font-mono tabular-nums text-[var(--text-secondary)]">
                          {permCount}
                          {emp.customPermissions ? (isAr ? ' مخصّصة' : ' custom') : ''}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`text-[11px] font-semibold ${
                              emp.isActive
                                ? 'text-[#16A34A] dark:text-[#4ADE80]'
                                : 'text-[#DC2626] dark:text-[#F87171]'
                            }`}
                          >
                            {emp.isActive ? (isAr ? 'نشط' : 'Active') : (isAr ? 'معطّل' : 'Disabled')}
                          </span>
                          {emp.mustChangePassword && (
                            <div className="text-[10px] text-[#D97706]">
                              {isAr ? 'تغيير كلمة المرور مطلوب' : 'Password reset pending'}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditEmployee(emp)}
                              title={isAr ? 'تعديل الحساب والصلاحيات' : 'Edit account & permissions'}
                              className="h-7 px-2 rounded border border-[var(--border-hairline)] hover:bg-[var(--surface-subtle)] flex items-center gap-1 cursor-pointer"
                            >
                              <Edit3 className="w-3 h-3" />
                              <span className="hidden md:inline">{isAr ? 'تعديل' : 'Edit'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setResetTarget(emp);
                                setResetPassword(generateTemporaryPassword(12));
                              }}
                              title={isAr ? 'إعادة تعيين كلمة المرور' : 'Reset password'}
                              className="h-7 px-2 rounded border border-[var(--border-hairline)] hover:bg-[var(--surface-subtle)] flex items-center gap-1 cursor-pointer"
                            >
                              <KeyRound className="w-3 h-3" />
                            </button>
                            {canViewUserAudit && (
                              <button
                                type="button"
                                onClick={() => setActivityUser(emp.username)}
                                title={isAr ? 'سجل التدقيق للمستخدم' : 'View audit log'}
                                className="h-7 px-2 rounded border border-[var(--border-hairline)] hover:bg-[var(--surface-subtle)] flex items-center gap-1 cursor-pointer"
                              >
                                <Activity className="w-3 h-3" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleToggleActive(emp)}
                              title={emp.isActive ? (isAr ? 'تعطيل' : 'Deactivate') : (isAr ? 'تفعيل' : 'Activate')}
                              className="h-7 px-2 rounded border border-[var(--border-hairline)] hover:bg-[var(--surface-subtle)] flex items-center gap-1 cursor-pointer"
                            >
                              {emp.isActive ? (
                                <UserX className="w-3 h-3 text-[#DC2626]" />
                              ) : (
                                <UserCheck className="w-3 h-3 text-[#16A34A]" />
                              )}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SYSTEM ADMINISTRATORS TAB */}
      {tab === 'admins' && isSystemAdmin && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Current admin profile & security */}
          <form onSubmit={handleSaveMyAdmin} className="lg:col-span-5 surface-panel rounded-lg p-5 space-y-4">
            <div className="space-y-0.5">
              <h3 className="text-sm font-bold flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[var(--accent)]" />
                <span>{isAr ? 'حسابي (مدير النظام)' : 'My Administrator Account'}</span>
              </h3>
              <p className="text-[11px] text-[var(--text-muted)]">
                {isAr
                  ? 'حساب مدير النظام مستقل عن سجلات الموظفين ومحمي من الحذف.'
                  : 'System Administrator accounts are separate from employee records and protected from accidental deletion.'}
              </p>
            </div>

            <div className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[var(--text-secondary)]">
                  {isAr ? 'اسم المستخدم' : 'Username'}
                </label>
                <input
                  type="text"
                  required
                  dir="ltr"
                  value={myAdminUsername}
                  onChange={(e) => setMyAdminUsername(e.target.value)}
                  className="w-full h-9 px-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs font-mono"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[var(--text-secondary)]">
                  {isAr ? 'الاسم الظاهر' : 'Display Name'}
                </label>
                <input
                  type="text"
                  required
                  value={myAdminDisplayName}
                  onChange={(e) => setMyAdminDisplayName(e.target.value)}
                  className="w-full h-9 px-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs"
                />
              </div>
              <div className="pt-2 border-t border-[var(--border-hairline)] space-y-3">
                <div className="text-[11px] font-semibold text-[var(--text-muted)]">
                  {isAr
                    ? 'التحقق الأمني (مطلوب عند تغيير اسم المستخدم أو كلمة المرور)'
                    : 'Security Verification (required when changing username or password)'}
                </div>
                <input
                  type="password"
                  dir="ltr"
                  autoComplete="current-password"
                  placeholder={isAr ? 'كلمة المرور الحالية' : 'Current password'}
                  value={myCurrPassword}
                  onChange={(e) => setMyCurrPassword(e.target.value)}
                  className="w-full h-9 px-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs font-mono"
                />
                <input
                  type="password"
                  dir="ltr"
                  autoComplete="new-password"
                  placeholder={isAr ? 'كلمة المرور الجديدة (8 أحرف + أرقام)' : 'New password (8+ chars, letters & digits)'}
                  value={myNewPassword}
                  onChange={(e) => setMyNewPassword(e.target.value)}
                  className="w-full h-9 px-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs font-mono"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="w-full h-9 rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white dark:text-[#0B1117] text-xs font-semibold cursor-pointer disabled:opacity-60"
            >
              {isAr ? 'حفظ التغييرات' : 'Save Account Settings'}
            </button>
          </form>

          {/* All System Administrators list */}
          <div className="lg:col-span-7 surface-panel rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] flex items-center justify-between">
              <span className="text-xs font-bold">
                {isAr ? 'قائمة مديري النظام' : 'System Administrator Directory'}
              </span>
              <span className="text-[11px] font-mono text-[var(--text-muted)]">
                {admins.filter((a) => a.isActive).length} {isAr ? 'نشط' : 'active'}
              </span>
            </div>
            <div className="divide-y divide-[var(--border-hairline)]">
              {admins.map((adm) => (
                <div key={adm.id} className="px-5 py-3.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-[var(--text-primary)] truncate">
                        {adm.displayName}
                      </span>
                      {adm.isPrimary && (
                        <span className="text-[10px] font-semibold text-[var(--accent)] flex items-center gap-0.5">
                          <Lock className="w-3 h-3" />
                          {isAr ? 'أساسي' : 'Primary'}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] font-mono text-[var(--text-muted)]" dir="ltr">
                      {adm.username}
                      {adm.lastLoginAt ? ` · last login ${adm.lastLoginAt.slice(0, 10)}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`text-[11px] font-semibold ${
                        adm.isActive ? 'text-[#16A34A]' : 'text-[#DC2626]'
                      }`}
                    >
                      {adm.isActive ? (isAr ? 'نشط' : 'Active') : (isAr ? 'معطّل' : 'Disabled')}
                    </span>
                    {!adm.isPrimary && (
                      <button
                        type="button"
                        onClick={() => handleToggleAdminStatus(adm)}
                        className="h-7 px-2.5 rounded border border-[var(--border-hairline)] text-[11px] font-medium hover:bg-[var(--surface-subtle)] cursor-pointer"
                      >
                        {adm.isActive ? (isAr ? 'تعطيل' : 'Deactivate') : (isAr ? 'تفعيل' : 'Activate')}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Create / Edit Employee Modal */}
      {showEmpForm && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <form
            onSubmit={handleSaveEmployee}
            className="surface-panel rounded-xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden shadow-xl"
          >
            <div className="px-6 py-4 border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] flex items-center justify-between">
              <h3 className="text-sm font-bold">
                {editingEmpId
                  ? (isAr ? 'تعديل حساب المستخدم والصلاحيات' : 'Edit User Account & Permissions')
                  : (isAr ? 'إنشاء حساب موظف جديد' : 'Create Employee Account')}
              </h3>
              <button
                type="button"
                onClick={() => setShowEmpForm(false)}
                className="h-8 w-8 rounded-md hover:bg-[var(--canvas)] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[var(--text-secondary)]">
                    {isAr ? 'الاسم الكامل' : 'Full Name'}
                  </label>
                  <input
                    type="text"
                    required
                    value={empFullName}
                    onChange={(e) => setEmpFullName(e.target.value)}
                    className="w-full h-9 px-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[var(--text-secondary)]">
                    {isAr ? 'اسم المستخدم' : 'Username'}
                  </label>
                  <input
                    type="text"
                    required
                    dir="ltr"
                    value={empUsername}
                    onChange={(e) => setEmpUsername(e.target.value)}
                    className="w-full h-9 px-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[var(--text-secondary)]">
                    {isAr ? 'المسمى الوظيفي' : 'Job Title'}
                  </label>
                  <input
                    type="text"
                    value={empJobTitle}
                    onChange={(e) => setEmpJobTitle(e.target.value)}
                    placeholder={isAr ? 'مثال: صيدلي أول' : 'e.g. Senior Pharmacist'}
                    className="w-full h-9 px-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[var(--text-secondary)]">
                    {isAr ? 'رقم الهاتف (اختياري)' : 'Phone (Optional)'}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={empPhone}
                    onChange={(e) => setEmpPhone(e.target.value)}
                    className="w-full h-9 px-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[var(--text-secondary)]">
                    {isAr ? 'الدور الأساسي (قالب الصلاحيات)' : 'Assigned Role (Preset)'}
                  </label>
                  <select
                    value={empRole}
                    disabled={!canManageRoles}
                    onChange={(e) => applyRolePreset(e.target.value as RoleId)}
                    className="w-full h-9 px-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs cursor-pointer"
                  >
                    {ROLES.filter((r) => isSystemAdmin || r.id !== 'owner').map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.label[language]}
                      </option>
                    ))}
                  </select>
                </div>
                {multiBranch && (
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-[var(--text-secondary)]">
                      {isAr ? 'الفرع المخصص (اختياري)' : 'Assigned Location (Optional)'}
                    </label>
                    <select
                      value={empAssignedLoc}
                      onChange={(e) => setEmpAssignedLoc(e.target.value)}
                      className="w-full h-9 px-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs cursor-pointer"
                    >
                      <option value="">{isAr ? 'جميع الفروع' : 'All Branches'}</option>
                      {orgBranches.map((br) => (
                        <option key={br.id} value={br.id}>
                          {br.code} · {isAr ? br.nameAr : br.nameEn}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div className="border-t border-[var(--border-hairline)] pt-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-[var(--text-secondary)]">
                    {editingEmpId
                      ? (isAr ? 'تعيين كلمة مرور مؤقتة جديدة (اتركه فارغاً للإبقاء على الحالية)' : 'New Temporary Password (leave blank to keep current)')
                      : (isAr ? 'كلمة المرور المؤقتة' : 'Temporary Password')}
                  </label>
                  <button
                    type="button"
                    onClick={() => setEmpPassword(generateTemporaryPassword(12))}
                    className="text-[11px] font-semibold text-[var(--accent)] flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>{isAr ? 'توليد عشوائي' : 'Generate'}</span>
                  </button>
                </div>
                <input
                  type="text"
                  required={!editingEmpId}
                  dir="ltr"
                  value={empPassword}
                  onChange={(e) => setEmpPassword(e.target.value)}
                  className="w-full h-9 px-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs font-mono"
                />
                <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={empMustChange}
                    onChange={(e) => setEmpMustChange(e.target.checked)}
                  />
                  <span>
                    {isAr
                      ? 'إلزام المستخدم بتغيير كلمة المرور عند تسجيل الدخول القادم'
                      : 'Require password change on next login'}
                  </span>
                </label>
              </div>

              {/* Granular Permissions Matrix */}
              {canManageRoles && (
                <div className="border-t border-[var(--border-hairline)] pt-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-xs font-bold text-[var(--text-primary)]">
                      {isAr ? `الصلاحيات التفصيلية (${empPerms.length})` : `Granular Permissions (${empPerms.length})`}
                    </h4>
                    <div className="flex items-center gap-2 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setEmpPerms(PERMISSION_CATALOG.map((p) => p.id).filter(canGrantPermission))}
                        className="text-[var(--accent)] font-semibold cursor-pointer"
                      >
                        {isAr ? 'تحديد الكل' : 'Select all'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setEmpPerms([])}
                        className="text-[var(--text-muted)] font-semibold cursor-pointer"
                      >
                        {isAr ? 'مسح الكل' : 'Clear'}
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {groupedCatalog.map(([groupId, grp]) => (
                      <div key={groupId} className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)]/50 p-3 space-y-2">
                        <div className="text-[11px] font-bold text-[var(--text-primary)]">
                          {isAr ? grp.labelAr : grp.labelEn}
                        </div>
                        <div className="space-y-1.5">
                          {grp.items.map((item) => {
                            const allowed = canGrantPermission(item.id);
                            return (
                              <label
                                key={item.id}
                                className={`flex items-center gap-2 text-[11px] ${
                                  allowed ? 'cursor-pointer text-[var(--text-secondary)]' : 'opacity-45 cursor-not-allowed'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  disabled={!allowed}
                                  checked={empPerms.includes(item.id)}
                                  onChange={() => togglePerm(item.id)}
                                />
                                <span>{isAr ? item.labelAr : item.labelEn}</span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="px-6 py-3.5 border-t border-[var(--border-hairline)] bg-[var(--surface-subtle)] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowEmpForm(false)}
                className="h-9 px-4 rounded-md border border-[var(--border-hairline)] text-xs font-semibold cursor-pointer"
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={busy}
                className="h-9 px-4 rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white dark:text-[#0B1117] text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                {busy
                  ? (isAr ? 'جاري الحفظ...' : 'Saving...')
                  : (isAr ? 'حفظ الحساب' : 'Save Account')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Reset Password Modal */}
      {resetTarget && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleConfirmResetPassword} className="surface-panel rounded-xl w-full max-w-md p-6 space-y-4 shadow-xl">
            <h3 className="text-sm font-bold">
              {isAr ? `إعادة تعيين كلمة المرور: ${resetTarget.username}` : `Reset Password: ${resetTarget.username}`}
            </h3>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <label className="font-semibold text-[var(--text-secondary)]">
                  {isAr ? 'كلمة المرور المؤقتة الجديدة' : 'New Temporary Password'}
                </label>
                <button
                  type="button"
                  onClick={() => setResetPassword(generateTemporaryPassword(12))}
                  className="text-[var(--accent)] font-semibold cursor-pointer"
                >
                  {isAr ? 'توليد' : 'Regenerate'}
                </button>
              </div>
              <input
                type="text"
                required
                dir="ltr"
                value={resetPassword}
                onChange={(e) => setResetPassword(e.target.value)}
                className="w-full h-10 px-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs font-mono"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="h-9 px-3 rounded-md border border-[var(--border-hairline)] text-xs font-semibold cursor-pointer"
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                className="h-9 px-4 rounded-md bg-[var(--accent)] text-white dark:text-[#0B1117] text-xs font-semibold cursor-pointer"
              >
                {isAr ? 'تطبيق وإلزام التغيير' : 'Reset & Force Change'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* User Activity Drawer (restricted to security.audit_log permission) */}
      {activityUser && canViewUserAudit && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="surface-panel rounded-xl w-full max-w-2xl max-h-[80vh] flex flex-col overflow-hidden shadow-xl">
            <div className="px-5 py-3.5 border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] flex items-center justify-between">
              <h3 className="text-sm font-bold">
                {isAr ? 'سجل التدقيق للمستخدم:' : 'Audit Log:'}{' '}
                <span className="font-mono" dir="ltr">{activityUser}</span>
              </h3>
              <button
                type="button"
                onClick={() => setActivityUser(null)}
                className="h-8 w-8 rounded-md hover:bg-[var(--canvas)] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-[var(--border-hairline)]">
              {activityLogs.length === 0 ? (
                <div className="p-8 text-center text-xs text-[var(--text-muted)]">
                  {isAr ? 'لا توجد سجلات تدقيق لهذا المستخدم بعد.' : 'No recorded audit entries for this user yet.'}
                </div>
              ) : (
                activityLogs.map((log) => {
                  const meta = getAuditActionMeta(log.action, log.summary);
                  return (
                    <div key={log.id} className="px-5 py-3 text-xs space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[var(--accent)]">
                          {isAr ? meta.labelAr : meta.labelEn}
                        </span>
                        <span className="font-mono text-[11px] text-[var(--text-muted)]" dir="ltr">
                          {formatAuditDateTime(log.createdAt)}
                        </span>
                      </div>
                      <div className="text-[var(--text-secondary)]">
                        {redactSensitiveAuditText(log.summary)}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* New Secondary Admin Modal */}
      {showNewAdminForm && isSystemAdmin && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <form onSubmit={handleCreateSecondaryAdmin} className="surface-panel rounded-xl w-full max-w-md p-6 space-y-4 shadow-xl">
            <h3 className="text-sm font-bold">
              {isAr ? 'إضافة مدير نظام إضافي' : 'Add Secondary System Administrator'}
            </h3>
            <div className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[var(--text-secondary)]">
                  {isAr ? 'الاسم الظاهر' : 'Display Name'}
                </label>
                <input
                  type="text"
                  required
                  value={newAdminName}
                  onChange={(e) => setNewAdminName(e.target.value)}
                  className="w-full h-9 px-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[var(--text-secondary)]">
                  {isAr ? 'اسم المستخدم' : 'Username'}
                </label>
                <input
                  type="text"
                  required
                  dir="ltr"
                  value={newAdminUser}
                  onChange={(e) => setNewAdminUser(e.target.value)}
                  className="w-full h-9 px-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs font-mono"
                />
              </div>
              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <label className="font-semibold text-[var(--text-secondary)]">
                    {isAr ? 'كلمة المرور المؤقتة' : 'Temporary Password'}
                  </label>
                  <button
                    type="button"
                    onClick={() => setNewAdminPass(generateTemporaryPassword(14))}
                    className="text-[var(--accent)] font-semibold cursor-pointer"
                  >
                    {isAr ? 'توليد' : 'Generate'}
                  </button>
                </div>
                <input
                  type="text"
                  required
                  dir="ltr"
                  value={newAdminPass}
                  onChange={(e) => setNewAdminPass(e.target.value)}
                  className="w-full h-9 px-3 rounded-md border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-xs font-mono"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowNewAdminForm(false)}
                className="h-9 px-3 rounded-md border border-[var(--border-hairline)] text-xs font-semibold cursor-pointer"
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={busy}
                className="h-9 px-4 rounded-md bg-[var(--accent)] text-white dark:text-[#0B1117] text-xs font-semibold cursor-pointer"
              >
                {isAr ? 'إنشاء الحساب' : 'Create Admin'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
