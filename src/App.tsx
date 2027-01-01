import { useEffect, useState } from 'react';
import {
  isNativeTauriRuntime,
  nativeAuthEnsureInitialAdmin,
  nativeAuthGetPrimaryStatus,
  nativeLicenseGetStatus,
  nativeWindowClose,
  nativeWindowMinimize,
  nativeWindowToggleMaximize,
} from './bridge/desktopBridge';
import { ActivationScreen } from './components/ActivationScreen';
import { BrandingCustomizerModal } from './components/BrandingCustomizerModal';
import { CommandPalette } from './components/CommandPalette';
import { DesktopHeader, HeaderAlertItem } from './components/DesktopHeader';
import { DesktopSidebar } from './components/DesktopSidebar';
import { DesktopStatusBar } from './components/DesktopStatusBar';
import { DownloadPortalPage } from './components/DownloadPortalPage';
import { ForcePasswordChangeScreen } from './components/ForcePasswordChangeScreen';
import { LoginScreen } from './components/LoginScreen';
import { PharmacyEmblem, TitleBar } from './components/TitleBar';
import {
  DashboardView,
  InventoryTabId,
  InventoryView,
  PosSalesView,
  ProductsView,
} from './components/erp/CoreOpsViews';
import {
  AccountingView,
  BanksView,
  BranchesView,
  CashboxesView,
  CustomersView,
  EmployeesView,
  OrganizationsView,
  PrescriptionsView,
  PurchasingView,
  SuppliersView,
} from './components/erp/FinanceAdminViews';
import { MedicalClaimsView } from './components/erp/MedicalClaimsView';
import {
  ReportsView,
  SettingsSectionId,
  SettingsView,
} from './components/erp/SystemOpsViews';
import { ArchitectureView, DatabaseView, InspectionView } from './components/views/CoreSpecViews';
import { ERP_MODULES } from './data/architectureData';
import { translations } from './data/translations';
import {
  ensureInitialSystemAdmin,
  isInitialAdminSetupRequired,
  loadAllSystemAdmins,
} from './store/adminAuthStore';
import {
  applyBrandingAccent,
  canManageOrgBranding,
  loadBranding,
  PharmacyBranding,
  resolveBrandName,
  saveBranding,
} from './store/brandingStore';
import {
  appendSecurityAuditEvent,
  isMultiBranchEnabled,
  loadErpState,
  resolveDefaultLocationId,
  saveErpState,
  updateEmployeeAccount,
} from './store/erpStore';
import {
  applyFontScaleToDocument,
  clearUserFontScaleOverride,
  FontScalePreference,
  loadAdminDefaultFontScale,
  loadFontScalePreference,
  saveAdminDefaultFontScale,
  saveUserFontScale,
} from './store/fontScaleStore';
import {
  canAccessModule,
  resolveEffectivePermissions,
} from './store/permissions';
import {
  APP_VERSION,
  checkForCloudUpdate,
  compareSemver,
  loadUpdaterConfig,
  saveUpdaterConfig,
} from './store/updaterStore';
import { ErpModuleId, ErpState, Language, RoleId, Theme } from './types/erp';
import { LicenseStatusDto } from './types/licensing';

const PREFS_KEY = 'pharmacy_erp_prefs_v1';

interface Session {
  orgId: string;
  branchId: string;
  userId: string;
  username: string;
  fullName: string;
  roleId: RoleId;
  isSystemAdmin: boolean;
  mustChangePassword?: boolean;
  initialSetupCompleted?: boolean;
}

export default function App() {
  const [language, setLanguage] = useState<Language>(() => {
    try {
      return JSON.parse(localStorage.getItem(PREFS_KEY) || '{}').language === 'en' ? 'en' : 'ar';
    } catch {
      return 'ar';
    }
  });
  const [theme, setTheme] = useState<Theme>(() => {
    try {
      return JSON.parse(localStorage.getItem(PREFS_KEY) || '{}').theme === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return Boolean(JSON.parse(localStorage.getItem(PREFS_KEY) || '{}').sidebarCollapsed);
    } catch {
      return false;
    }
  });

  const isDesktopRuntime = isNativeTauriRuntime();
  const isDevPreview = import.meta.env.DEV && !isDesktopRuntime;
  const [devPreviewMode, setDevPreviewMode] = useState<'desktop' | 'portal'>(() => {
    if (!import.meta.env.DEV) return 'portal';
    try {
      return new URLSearchParams(window.location.search).get('view') === 'portal'
        ? 'portal'
        : 'desktop';
    } catch {
      return 'desktop';
    }
  });
  const [licenseStatus, setLicenseStatus] = useState<LicenseStatusDto | null>(null);
  const [licenseChecking, setLicenseChecking] = useState<boolean>(isDesktopRuntime);
  const [erpState, setErpState] = useState<ErpState>(() => loadErpState());
  const [session, setSession] = useState<Session | null>(() => {
    if (!isDesktopRuntime && import.meta.env.DEV) {
      const initialOrg = loadErpState().organizations[0];
      const orgId = initialOrg?.id || 'org-main';
      return {
        orgId,
        branchId: resolveDefaultLocationId(loadErpState(), orgId) || 'br-main-01',
        userId: 'dev-preview-owner',
        username: 'admin-preview',
        fullName: 'معاينة مدير النظام (Windows)',
        roleId: 'owner',
        isSystemAdmin: true,
        mustChangePassword: false,
        initialSetupCompleted: true,
      };
    }
    if (!isDesktopRuntime) return null;
    try {
      const saved = localStorage.getItem('pharmacy_erp_session_v1');
      if (!saved) return null;
      const parsed = JSON.parse(saved) as Partial<Session>;
      if (!parsed.userId || !parsed.username || !parsed.orgId || !parsed.roleId) return null;
      const matchesAdmin = loadAllSystemAdmins().some((a) => a.id === parsed.userId);
      const isSysAdm = typeof parsed.isSystemAdmin === 'boolean' ? parsed.isSystemAdmin : matchesAdmin;
      const setupStillRequired =
        isSysAdm && (parsed.initialSetupCompleted === false || isInitialAdminSetupRequired(parsed.userId));
      return {
        orgId: parsed.orgId,
        branchId: parsed.branchId || 'br-main-01',
        userId: parsed.userId,
        username: parsed.username,
        fullName: parsed.fullName || parsed.username,
        roleId: parsed.roleId,
        isSystemAdmin: isSysAdm,
        mustChangePassword: Boolean(parsed.mustChangePassword) || setupStillRequired,
        initialSetupCompleted:
          typeof parsed.initialSetupCompleted === 'boolean'
            ? parsed.initialSetupCompleted && !setupStillRequired
            : !setupStillRequired,
      };
    } catch {
      return null;
    }
  });

  const [isOnline, setIsOnline] = useState(true);
  const [availableUpdateVersion, setAvailableUpdateVersion] = useState<string | null>(() => {
    const saved = loadUpdaterConfig().lastAvailableVersion;
    return saved && compareSemver(saved, APP_VERSION) > 0 ? saved : null;
  });
  const [branding, setBranding] = useState<PharmacyBranding>(() => loadBranding());
  const [adminDefaultFontScale, setAdminDefaultFontScale] = useState<number>(() => loadAdminDefaultFontScale());
  const [fontScalePref, setFontScalePref] = useState<FontScalePreference>(() => {
    const initial = loadFontScalePreference(session?.userId);
    applyFontScaleToDocument(initial.scale);
    return initial;
  });
  const [showBrandingModal, setShowBrandingModal] = useState(false);
  const [activeModule, setActiveModule] = useState<ErpModuleId>('dashboard');
  const [activeInventoryTab, setActiveInventoryTab] = useState<InventoryTabId>('overview');
  const [activeSettingsSection, setActiveSettingsSection] = useState<SettingsSectionId>('general');
  const [showDocsModal, setShowDocsModal] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [docsTab, setDocsTab] = useState<'inspection' | 'architecture' | 'database'>('architecture');
  const [isMaximized, setIsMaximized] = useState(() => isDesktopRuntime);
  const [isMinimized, setIsMinimized] = useState(false);
  const [showCloseNotice, setShowCloseNotice] = useState(false);

  const t = translations[language];
  const isAr = language === 'ar';

  useEffect(() => {
    const nextPref = loadFontScalePreference(session?.userId);
    setFontScalePref(nextPref);
    setAdminDefaultFontScale(loadAdminDefaultFontScale());
  }, [session?.userId]);

  useEffect(() => {
    applyFontScaleToDocument(fontScalePref.scale);
  }, [fontScalePref.scale]);

  useEffect(() => {
    const html = document.documentElement;
    html.lang = language;
    html.dir = isAr ? 'rtl' : 'ltr';
    html.classList.toggle('dark', theme === 'dark');
    applyBrandingAccent(branding.accentPreset, theme);
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify({ language, theme, sidebarCollapsed }));
    } catch {
      // Ignore storage quota errors
    }
  }, [language, theme, sidebarCollapsed, isAr, branding.accentPreset]);

  const handleChangeFontScale = (scale: number) => {
    const next = saveUserFontScale(session?.userId, scale);
    setFontScalePref(next);
    if (!session?.userId) {
      setAdminDefaultFontScale(next.scale);
    }
  };

  const handleSaveAdminDefaultFontScale = (scale: number) => {
    const saved = saveAdminDefaultFontScale(scale);
    setAdminDefaultFontScale(saved.scale);
    if (session?.userId) {
      const next = clearUserFontScaleOverride(session.userId);
      setFontScalePref(next);
    } else {
      setFontScalePref(saved);
    }
  };

  const handleResetFontScaleToDefault = () => {
    if (session?.userId) {
      setFontScalePref(clearUserFontScaleOverride(session.userId));
    } else {
      setFontScalePref(loadFontScalePreference(null));
    }
  };

  const handleUpdateBranding = (next: PharmacyBranding) => {
    setBranding(next);
    saveBranding(next);
  };

  const refreshLicenseStatus = async (options?: { silent?: boolean }) => {
    if (!isDesktopRuntime) return;
    if (!options?.silent) setLicenseChecking(true);
    try {
      const res = await nativeLicenseGetStatus();
      if (res.ok) {
        setLicenseStatus(res.data);
      } else {
        setLicenseStatus({
          valid: false,
          status: 'keystore_unavailable',
          messageAr: `تعذّر التحقق من ترخيص الجهاز: ${res.reason}`,
          messageEn: `Failed to verify device license: ${res.reason}`,
          deviceRequestCode: null,
          deviceKeyFingerprint: null,
          licenseId: null,
          customerName: null,
          edition: null,
          issuedAt: null,
          expiresAt: null,
          offlineMode: true,
          revocationSequence: 0,
          lastRevocationCheckAt: null,
          remainingAttempts: 0,
          lockedUntilEpochSecs: null,
          requiresActivationPassword: false,
          platformSupported: true,
        });
      }
    } finally {
      if (!options?.silent) setLicenseChecking(false);
    }
  };

  useEffect(() => {
    const initialOrgId = erpState.organizations[0]?.id ?? 'org-main';
    const initialBranchId = resolveDefaultLocationId(erpState, initialOrgId) || 'br-main-01';
    ensureInitialSystemAdmin({ orgId: initialOrgId, branchId: initialBranchId });
    if (!isDesktopRuntime) return;
    void refreshLicenseStatus();
    void nativeAuthEnsureInitialAdmin(initialOrgId);
  }, [isDesktopRuntime]);

  useEffect(() => {
    if (!session || !isOnline) return;
    const cfg = loadUpdaterConfig();
    if (!cfg.autoCheckOnStart) return;
    let cancelled = false;
    void (async () => {
      const res = await checkForCloudUpdate(cfg, APP_VERSION);
      if (cancelled) return;
      if (res.status === 'update_available') {
        setAvailableUpdateVersion(res.update.version);
        saveUpdaterConfig({
          ...cfg,
          lastCheckedAt: res.checkedAt,
          lastAvailableVersion: res.update.version,
        });
      } else if (res.status === 'up_to_date' || res.status === 'no_release') {
        setAvailableUpdateVersion(null);
        saveUpdaterConfig({
          ...cfg,
          lastCheckedAt: res.checkedAt,
          lastAvailableVersion: null,
        });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [session?.userId, isOnline]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowCloseNotice(false);
        setShowDocsModal(false);
        setShowBrandingModal(false);
        setCommandPaletteOpen(false);
      } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((prev) => !prev);
      } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        setSidebarCollapsed((prev) => !prev);
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        setLanguage((prev) => (prev === 'ar' ? 'en' : 'ar'));
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleUpdateState = (next: ErpState) => {
    setErpState(next);
    saveErpState(next);
  };

  const handleLogin = (newSession: Session) => {
    setSession(newSession);
    setActiveModule('dashboard');
    if (isDevPreview && newSession.userId === 'dev-preview-owner') return;
    try {
      localStorage.setItem('pharmacy_erp_session_v1', JSON.stringify(newSession));
    } catch {
      // Ignore storage errors
    }
  };

  const handleAuthEvent = (evt: {
    orgId: string;
    branchId: string;
    actor: string;
    action: 'LOGIN_SUCCESS' | 'LOGIN_FAILED';
    summary: string;
  }) => {
    void (async () => {
      const next = await appendSecurityAuditEvent(erpState, {
        ...evt,
        resourceType: 'auth_session',
        resourceId: evt.actor,
      });
      handleUpdateState(next);
    })();
  };

  const handleLogout = () => {
    if (session) {
      const current = session;
      void (async () => {
        const next = await appendSecurityAuditEvent(erpState, {
          orgId: current.orgId,
          branchId: current.branchId,
          actor: current.username,
          action: 'LOGOUT',
          resourceType: 'auth_session',
          resourceId: current.username,
          summary: `User "${current.username}" signed out`,
        });
        handleUpdateState(next);
      })();
    }
    setSession(null);
    try {
      localStorage.removeItem('pharmacy_erp_session_v1');
    } catch {
      // Ignore storage errors
    }
  };

  useEffect(() => {
    if (!session) return;
    if (import.meta.env.DEV && !isDesktopRuntime && session.userId === 'dev-preview-owner') {
      return;
    }
    if (session.isSystemAdmin) {
      if (isDesktopRuntime) {
        let cancelled = false;
        void (async () => {
          const statusRes = await nativeAuthGetPrimaryStatus();
          if (cancelled || !statusRes.ok) return;
          const st = statusRes.data;
          if (st.initialized && (!st.initialSetupCompleted || st.mustChangePassword) && session.initialSetupCompleted !== false) {
            setSession((prev) =>
              prev && prev.userId === session.userId
                ? { ...prev, mustChangePassword: true, initialSetupCompleted: false }
                : prev,
            );
          }
        })();
        return () => {
          cancelled = true;
        };
      }
      const adm = loadAllSystemAdmins().find((a) => a.id === session.userId);
      if (!adm || !adm.isActive) {
        setSession(null);
        try {
          localStorage.removeItem('pharmacy_erp_session_v1');
        } catch {
          // Ignore storage errors
        }
      }
      return;
    }
    const emp = erpState.employees.find(
      (e) => e.id === session.userId && e.orgId === session.orgId
    );
    if (!emp || !emp.isActive) {
      setSession(null);
      try {
        localStorage.removeItem('pharmacy_erp_session_v1');
      } catch {
        // Ignore storage errors
      }
    }
  }, [session, erpState.employees, isDesktopRuntime]);

  const handleMinimize = async () => {
    const handled = await nativeWindowMinimize();
    if (!handled) setIsMinimized(true);
  };

  const handleToggleMaximize = async () => {
    const handled = await nativeWindowToggleMaximize();
    if (!handled) setIsMaximized((prev) => !prev);
  };

  const handleClose = async () => {
    const handled = await nativeWindowClose();
    if (!handled) setShowCloseNotice(true);
  };

  // Website / browser visitors can ONLY access the official Download Portal.
  // Login and workspace access are strictly restricted to the Windows Desktop app.
  // In local Vite dev server only (import.meta.env.DEV, stripped from prod builds),
  // developers can preview the Windows Desktop window frame inside the emulator.
  if (!isDesktopRuntime && !(isDevPreview && devPreviewMode === 'desktop')) {
    return (
      <>
        <DownloadPortalPage
          language={language}
          theme={theme}
          branding={branding}
          primaryOrg={erpState.organizations[0]}
          onToggleLanguage={() => setLanguage((p) => (p === 'ar' ? 'en' : 'ar'))}
          onToggleTheme={() => setTheme((p) => (p === 'dark' ? 'light' : 'dark'))}
        />
        {isDevPreview && (
          <div className="no-print fixed bottom-3 end-3 z-50 flex items-center gap-1 rounded-full border border-[var(--border-strong)] bg-[var(--surface)]/95 backdrop-blur px-2.5 py-1.5 shadow-lg text-xs">
            <button
              type="button"
              onClick={() => {
                if (!session) {
                  const orgId = erpState.organizations[0]?.id || 'org-main';
                  setSession({
                    orgId,
                    branchId: resolveDefaultLocationId(erpState, orgId) || 'br-main-01',
                    userId: 'dev-preview-owner',
                    username: 'admin-preview',
                    fullName: isAr ? 'معاينة مدير النظام (Windows)' : 'System Admin Preview (Windows)',
                    roleId: 'owner',
                    isSystemAdmin: true,
                    mustChangePassword: false,
                  });
                }
                setDevPreviewMode('desktop');
              }}
              className="px-3 py-1 rounded-full bg-[var(--accent)] text-white dark:text-[#0B1117] font-semibold cursor-pointer"
            >
              {isAr ? 'فتح محاكي Windows' : 'Open Windows Preview'}
            </button>
          </div>
        )}
      </>
    );
  }

  // Windows Desktop installation protection: fail closed until live CNG/DPAPI challenge-response passes.
  if (!isDevPreview && (licenseChecking || !licenseStatus)) {
    return (
      <div
        dir={isAr ? 'rtl' : 'ltr'}
        className="min-h-screen bg-[var(--canvas)] flex items-center justify-center p-6"
      >
        <div className="surface-panel rounded-lg px-6 py-5 flex items-center gap-3 border border-[var(--border-hairline)]">
          <PharmacyEmblem />
          <div className="space-y-0.5">
            <div className="text-sm font-bold text-[var(--text-primary)]">
              {isAr ? 'جاري التحقق من ترخيص الجهاز...' : 'Verifying device license...'}
            </div>
            <div className="text-[11px] text-[var(--text-muted)]">
              {isAr ? 'Windows CNG + DPAPI' : 'Windows CNG + DPAPI'}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!isDevPreview && licenseStatus && !licenseStatus.valid) {
    return (
      <ActivationScreen
        language={language}
        theme={theme}
        branding={branding}
        primaryOrg={erpState.organizations[0]}
        status={licenseStatus}
        onRefreshStatus={refreshLicenseStatus}
        onActivated={(next) => setLicenseStatus(next)}
        onToggleLanguage={() => setLanguage((p) => (p === 'ar' ? 'en' : 'ar'))}
        onToggleTheme={() => setTheme((p) => (p === 'dark' ? 'light' : 'dark'))}
      />
    );
  }

  if (!session) {
    return (
      <LoginScreen
        state={erpState}
        language={language}
        branding={branding}
        onLogin={handleLogin}
        onAuthEvent={handleAuthEvent}
      />
    );
  }

  // Enforce mandatory initial administrator account setup (or forced password rotation)
  // before granting access to the dashboard, POS, inventory, accounting, or any other module.
  const needsAdminInitialSetup =
    session.isSystemAdmin &&
    !(import.meta.env.DEV && !isDesktopRuntime && session.userId === 'dev-preview-owner') &&
    (session.initialSetupCompleted === false ||
      (!isDesktopRuntime && isInitialAdminSetupRequired(session.userId)));
  if (session.mustChangePassword || needsAdminInitialSetup) {
    return (
      <ForcePasswordChangeScreen
        language={language}
        isSystemAdmin={session.isSystemAdmin}
        isInitialSetup={needsAdminInitialSetup}
        adminId={session.isSystemAdmin ? session.userId : undefined}
        currentUsername={session.username}
        currentFullName={session.fullName}
        existingEmployeeUsernames={erpState.employees.map((e) => e.username)}
        onCancelLogout={handleLogout}
        onComplete={async ({ username, fullName, newPassword }) => {
          let nextState = erpState;
          if (!session.isSystemAdmin && newPassword) {
            const updated = await updateEmployeeAccount(nextState, {
              orgId: session.orgId,
              branchId: session.branchId,
              actor: session.username,
              employeeId: session.userId,
              newPassword,
              mustChangePassword: false,
            });
            if (updated.ok) nextState = updated.state;
          }
          nextState = await appendSecurityAuditEvent(nextState, {
            orgId: session.orgId,
            branchId: session.branchId,
            actor: username,
            action: needsAdminInitialSetup ? 'INITIAL_ADMIN_SETUP_COMPLETED' : 'PASSWORD_CHANGED',
            resourceType: session.isSystemAdmin ? 'system_admin' : 'employee',
            resourceId: session.userId,
            summary: needsAdminInitialSetup
              ? `Primary administrator completed initial account setup (new username: "${username}")`
              : `User "${username}" completed mandatory temporary password change`,
          });
          handleUpdateState(nextState);
          const nextSession: Session = {
            ...session,
            username,
            fullName,
            mustChangePassword: false,
            initialSetupCompleted: true,
          };
          handleLogin(nextSession);
        }}
      />
    );
  }

  const multiBranchEnabled = isMultiBranchEnabled(erpState);
  const org = erpState.organizations.find((o) => o.id === session.orgId) ?? erpState.organizations[0];
  const orgBranches = erpState.branches.filter((b) => b.orgId === org.id);
  const defaultLocationId = resolveDefaultLocationId(erpState, org.id);
  const activeEmployee = session.isSystemAdmin
    ? undefined
    : erpState.employees.find((e) => e.id === session.userId && e.orgId === org.id);
  const resolvedBranchId = multiBranchEnabled
    ? (activeEmployee?.assignedLocationId && orgBranches.some((b) => b.id === activeEmployee.assignedLocationId)
        ? activeEmployee.assignedLocationId
        : session.branchId)
    : defaultLocationId;
  const activeBranch =
    orgBranches.find((b) => b.id === resolvedBranchId) ??
    orgBranches.find((b) => b.id === defaultLocationId) ??
    orgBranches[0];
  const pendingSyncCount = erpState.outbox.filter(
    (e) => e.orgId === org.id && (e.status === 'pending' || e.status === 'retry_wait')
  ).length;
  const effectivePermissions = resolveEffectivePermissions(
    session.roleId,
    activeEmployee?.customPermissions,
    session.isSystemAdmin,
  );
  const authorizedModules = ERP_MODULES.filter((m) =>
    canAccessModule(m.id, effectivePermissions, {
      multiBranchEnabled,
      isSystemAdmin: session.isSystemAdmin,
    }),
  );
  const isModuleAuthorized = authorizedModules.some((m) => m.id === activeModule);
  const effectiveModule = isModuleAuthorized ? activeModule : (authorizedModules[0]?.id ?? 'dashboard');
  const activeModuleTitle =
    ERP_MODULES.find((m) => m.id === effectiveModule)?.label[language] ?? effectiveModule;

  const canGo = (mod: ErpModuleId) => authorizedModules.some((m) => m.id === mod);
  const todayMidnight = new Date().setHours(0, 0, 0, 0);
  const headerAlerts: HeaderAlertItem[] = [];
  const activeBranchBatches = erpState.batches.filter(
    (b) => b.orgId === org.id && b.branchId === activeBranch.id && b.qty > 0
  );
  if (canGo('inventory')) {
    for (const bat of activeBranchBatches) {
      const expMs = new Date(`${bat.expiryDate}T00:00:00`).getTime();
      const left = Math.round((expMs - todayMidnight) / 86_400_000);
      if (left <= 90) {
        const prod = erpState.products.find((p) => p.id === bat.productId);
        headerAlerts.push({
          id: `exp-${bat.id}`,
          severity: left < 0 ? 'danger' : 'warning',
          title: left < 0
            ? (isAr ? `منتهي الصلاحية: ${prod?.tradeNameAr ?? bat.productId}` : `Expired: ${prod?.tradeNameEn ?? bat.productId}`)
            : (isAr ? `تنبيه صلاحية: ${prod?.tradeNameAr ?? bat.productId}` : `Expiry Alert: ${prod?.tradeNameEn ?? bat.productId}`),
          meta: `${bat.lotNumber} · ${bat.expiryDate} (${left}d)`,
          targetModule: 'inventory',
        });
      }
    }
    const lowStock = erpState.products
      .filter((p) => p.orgId === org.id)
      .filter((p) => activeBranchBatches.filter((b) => b.productId === p.id).reduce((s, b) => s + b.qty, 0) <= p.reorderLevel);
    if (lowStock.length > 0) {
      headerAlerts.push({
        id: 'low-stock',
        severity: 'warning',
        title: isAr ? `${lowStock.length} أدوية منخفضة المخزون (وصلت لحد إعادة الطلب)` : `${lowStock.length} low-stock medicine(s) at or below reorder level`,
        meta: lowStock.slice(0, 2).map((p) => p.sku).join(', '),
        targetModule: 'inventory',
      });
    }
  }
  if (canGo('prescriptions')) {
    const pendingRx = erpState.prescriptions.filter(
      (r) => r.orgId === org.id && r.branchId === activeBranch.id && r.status === 'pending'
    ).length;
    if (pendingRx > 0) {
      headerAlerts.push({
        id: 'pending-rx',
        severity: 'info',
        title: isAr ? `${pendingRx} وصفة طبية بانتظار الصرف` : `${pendingRx} prescription(s) awaiting dispense`,
        meta: activeBranch.code,
        targetModule: 'prescriptions',
      });
    }
  }
  if (canGo('settings') && pendingSyncCount > 0) {
    headerAlerts.push({
      id: 'sync-pending',
      severity: 'info',
      title: isAr ? `${pendingSyncCount} حدث مزامنة معلق في الطابور` : `${pendingSyncCount} queued sync outbox event(s)`,
      meta: isOnline ? 'ready to sync' : 'offline mode',
      targetModule: 'settings',
    });
  }
  if (canGo('settings') && availableUpdateVersion) {
    headerAlerts.push({
      id: 'desktop-update',
      severity: 'info',
      title: isAr
        ? `يتوفر تحديث جديد لنسخة سطح المكتب (v${availableUpdateVersion})`
        : `Desktop update available (v${availableUpdateVersion})`,
      meta: isAr ? 'افتح الإعدادات للتنزيل الآمن' : 'Open Settings to update',
      targetModule: 'settings',
    });
  }

  if (isMinimized) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--canvas)] p-6">
        <button
          type="button"
          onClick={() => setIsMinimized(false)}
          className="surface-panel rounded-lg px-5 py-3 flex items-center gap-3 cursor-pointer"
        >
          <PharmacyEmblem />
          <span className="text-sm font-semibold">{t.windowControls.minimizedNotice}</span>
        </button>
      </div>
    );
  }

  const sharedProps = {
    state: erpState,
    language,
    orgId: org.id,
    branchId: activeBranch.id,
    actor: session.username,
    roleId: session.roleId,
    permissions: effectivePermissions,
    isSystemAdmin: session.isSystemAdmin,
    onUpdateState: handleUpdateState,
    onNavigate: (mod: ErpModuleId) => {
      if (authorizedModules.some((m) => m.id === mod)) {
        setActiveModule(mod);
      }
    },
  };

  return (
    <div
      className={`min-h-screen bg-[var(--canvas)] ${
        isMaximized ? 'p-0' : 'p-4 md:p-6 flex items-center justify-center'
      }`}
    >
      <div
        className={`desktop-window-frame flex flex-col overflow-hidden ${
          isMaximized
            ? 'h-screen w-full'
            : 'h-[calc(100vh-3rem)] w-full max-w-[1400px] rounded-lg border border-[var(--border-strong)] shadow-lg'
        }`}
      >
        <TitleBar
          t={{
            ...t,
            phaseTag: isAr
              ? `إصدار إنتاجي رسمي · V${APP_VERSION}`
              : `Official Stable Release · V${APP_VERSION}`,
          }}
          branding={branding}
          brandTitle={resolveBrandName(branding, org, language)}
          isMaximized={isMaximized}
          onMinimize={handleMinimize}
          onToggleMaximize={handleToggleMaximize}
          onClose={handleClose}
        />

        <div className="flex flex-1 min-h-0 overflow-hidden">
          <DesktopSidebar
            language={language}
            collapsed={sidebarCollapsed}
            permissions={effectivePermissions}
            multiBranchEnabled={multiBranchEnabled}
            isSystemAdmin={session.isSystemAdmin}
            activeModule={activeModule}
            activeInventoryTab={activeInventoryTab}
            activeSettingsSection={activeSettingsSection}
            pendingSyncCount={pendingSyncCount}
            onSelectModule={setActiveModule}
            onSelectInventoryTab={setActiveInventoryTab}
            onSelectSettingsSection={setActiveSettingsSection}
          />

          <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
            <DesktopHeader
              language={language}
              theme={theme}
              sidebarCollapsed={sidebarCollapsed}
              isOnline={isOnline}
              org={org}
              branding={branding}
              branches={orgBranches}
              activeBranchId={activeBranch.id}
              multiBranchEnabled={multiBranchEnabled}
              userFullName={session.fullName}
              activeRole={session.roleId}
              activeModuleTitle={activeModuleTitle}
              alerts={headerAlerts}
              onOpenCommandPalette={() => setCommandPaletteOpen(true)}
              onNavigateModule={(mod) => {
                if (authorizedModules.some((m) => m.id === mod)) setActiveModule(mod);
              }}
              onToggleSidebar={() => setSidebarCollapsed((p) => !p)}
              onChangeBranch={(brId) => setSession({ ...session, branchId: brId })}
              onToggleOnline={() => setIsOnline((p) => !p)}
              onToggleLanguage={() => setLanguage((p) => (p === 'ar' ? 'en' : 'ar'))}
              onToggleTheme={() => setTheme((p) => (p === 'dark' ? 'light' : 'dark'))}
              onLogout={handleLogout}
            />

            <main className="flex-1 overflow-y-auto px-5 py-6 md:px-7">
              <div className="max-w-[1320px] mx-auto space-y-5">
                {effectiveModule === 'dashboard' && <DashboardView {...sharedProps} />}
                {effectiveModule === 'organizations' && multiBranchEnabled && <OrganizationsView {...sharedProps} />}
                {effectiveModule === 'branches' && multiBranchEnabled && <BranchesView {...sharedProps} />}
                {effectiveModule === 'products' && <ProductsView {...sharedProps} branding={branding} />}
                {effectiveModule === 'inventory' && (
                  <InventoryView {...sharedProps} initialTab={activeInventoryTab} />
                )}
                {effectiveModule === 'purchasing' && <PurchasingView {...sharedProps} branding={branding} />}
                {effectiveModule === 'sales_pos' && (
                  <PosSalesView {...sharedProps} branding={branding} />
                )}
                {effectiveModule === 'customers' && <CustomersView {...sharedProps} branding={branding} />}
                {effectiveModule === 'suppliers' && <SuppliersView {...sharedProps} branding={branding} />}
                {effectiveModule === 'prescriptions' && <PrescriptionsView {...sharedProps} branding={branding} />}
                {effectiveModule === 'accounting' && <AccountingView {...sharedProps} />}
                {effectiveModule === 'cashboxes' && <CashboxesView {...sharedProps} />}
                {effectiveModule === 'banks' && <BanksView {...sharedProps} />}
                {effectiveModule === 'employees' && <EmployeesView {...sharedProps} />}
                {effectiveModule === 'medical_claims' && (
                  <MedicalClaimsView
                    state={erpState}
                    language={language}
                    orgId={org.id}
                    branchId={activeBranch.id}
                    actor={session.username}
                    isSystemAdmin={session.isSystemAdmin}
                    permissions={effectivePermissions}
                    branding={branding}
                    onUpdateState={handleUpdateState}
                  />
                )}
                {effectiveModule === 'reports' && (
                  <ReportsView
                    state={erpState}
                    language={language}
                    orgId={org.id}
                    branchId={activeBranch.id}
                    actor={session.username}
                    permissions={effectivePermissions}
                    isSystemAdmin={session.isSystemAdmin}
                    branding={branding}
                    onUpdateState={handleUpdateState}
                  />
                )}
                {effectiveModule === 'settings' && (
                  <SettingsView
                    state={erpState}
                    language={language}
                    theme={theme}
                    isOnline={isOnline}
                    orgId={org.id}
                    branchId={activeBranch.id}
                    actor={session.username}
                    currentUserId={session.userId}
                    isSystemAdmin={session.isSystemAdmin}
                    permissions={effectivePermissions}
                    branding={branding}
                    initialSection={activeSettingsSection}
                    fontScalePref={fontScalePref}
                    adminDefaultFontScale={adminDefaultFontScale}
                    onChangeFontScale={handleChangeFontScale}
                    onSaveAdminDefaultFontScale={handleSaveAdminDefaultFontScale}
                    onResetFontScaleToDefault={handleResetFontScaleToDefault}
                    onOpenBranding={
                      session.isSystemAdmin || canManageOrgBranding(session.roleId)
                        ? () => setShowBrandingModal(true)
                        : undefined
                    }
                    onCurrentAdminUpdated={(adm) => {
                      const nextSession: Session = {
                        ...session,
                        username: adm.username,
                        fullName: adm.displayName,
                      };
                      setSession(nextSession);
                      try {
                        localStorage.setItem('pharmacy_erp_session_v1', JSON.stringify(nextSession));
                      } catch {
                        // Ignore storage errors
                      }
                    }}
                    onUpdateFound={setAvailableUpdateVersion}
                    onLicenseStatusChanged={(next) => setLicenseStatus(next)}
                    onToggleLanguage={() => setLanguage((p) => (p === 'ar' ? 'en' : 'ar'))}
                    onToggleTheme={() => setTheme((p) => (p === 'dark' ? 'light' : 'dark'))}
                    onToggleOnline={() => setIsOnline((p) => !p)}
                    onUpdateState={handleUpdateState}
                    onOpenDocs={() => setShowDocsModal(true)}
                  />
                )}
              </div>
            </main>
          </div>
        </div>

        <DesktopStatusBar
          language={language}
          isOnline={isOnline}
          branchDbId={activeBranch.branchDbId}
          pendingSyncCount={pendingSyncCount}
          lastSyncAt={erpState.lastSyncAt}
        />
      </div>

      {/* Architecture Docs Viewer Modal */}
      {showDocsModal && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="surface-panel rounded-lg w-full max-w-5xl max-h-[88vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3 border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] flex items-center justify-between gap-3">
              <div className="flex items-center gap-1 text-xs">
                {(['inspection', 'architecture', 'database'] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setDocsTab(tab)}
                    className={`h-8 px-3 rounded cursor-pointer font-medium ${
                      docsTab === tab ? 'bg-[var(--surface)] text-[var(--accent)] font-semibold' : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    {t.sections[tab].label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setShowDocsModal(false)}
                className="h-8 px-3 rounded border border-[var(--border-hairline)] text-xs font-medium cursor-pointer"
              >
                {isAr ? 'إغلاق' : 'Close'}
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5">
              {docsTab === 'inspection' && <InspectionView t={t} language={language} />}
              {docsTab === 'architecture' && <ArchitectureView t={t} />}
              {docsTab === 'database' && <DatabaseView t={t} language={language} />}
            </div>
          </div>
        </div>
      )}

      {/* Close Confirmation Notice */}
      {showCloseNotice && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="surface-panel rounded-lg max-w-md w-full p-6 space-y-4 shadow-xl">
            <h2 className="text-base font-semibold">{t.windowControls.closeNoticeTitle}</h2>
            <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
              {t.windowControls.closeNoticeBody}
            </p>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setShowCloseNotice(false)}
                className="px-4 py-2 rounded-md bg-[var(--accent)] text-white dark:text-[#0B1117] text-sm font-semibold cursor-pointer"
              >
                {t.windowControls.keepOpen}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Global Ctrl+K Command Palette */}
      <CommandPalette
        open={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        state={erpState}
        orgId={org.id}
        language={language}
        theme={theme}
        isOnline={isOnline}
        roleId={session.roleId}
        permissions={effectivePermissions}
        multiBranchEnabled={multiBranchEnabled}
        isSystemAdmin={session.isSystemAdmin}
        onNavigate={(mod) => {
          if (authorizedModules.some((m) => m.id === mod)) setActiveModule(mod);
        }}
        onToggleLanguage={() => setLanguage((p) => (p === 'ar' ? 'en' : 'ar'))}
        onToggleTheme={() => setTheme((p) => (p === 'dark' ? 'light' : 'dark'))}
        onToggleOnline={() => setIsOnline((p) => !p)}
        onOpenDocs={() => setShowDocsModal(true)}
        onLogout={handleLogout}
      />
      {(session.isSystemAdmin || canManageOrgBranding(session.roleId)) && (
        <BrandingCustomizerModal
          open={showBrandingModal}
          language={language}
          branding={branding}
          activeOrg={org}
          onClose={() => setShowBrandingModal(false)}
          onSave={handleUpdateBranding}
        />
      )}
      {isDevPreview && (
        <div className="no-print fixed bottom-3 end-3 z-50 flex items-center gap-2 rounded-full border border-[var(--border-strong)] bg-[var(--surface)]/95 backdrop-blur px-3 py-1.5 shadow-lg text-[11px]">
          <span className="font-semibold text-[var(--text-secondary)]">
            {isAr ? 'محاكي سطح المكتب (Windows)' : 'Windows Desktop Preview'}
          </span>
          <button
            type="button"
            onClick={() => setDevPreviewMode('portal')}
            className="px-2.5 py-0.5 rounded-full border border-[var(--border-hairline)] hover:bg-[var(--surface-subtle)] text-[var(--text-primary)] font-medium cursor-pointer"
          >
            {isAr ? 'بوابة التحميل' : 'Download Portal'}
          </button>
        </div>
      )}
    </div>
  );
}
