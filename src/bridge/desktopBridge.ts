// Typed Desktop IPC Bridge
// Uses real Tauri v2 Rust commands when executing inside the native Windows shell,
// and cleanly reports browser preview mode when running inside a web container.

import {
  DeviceRequestDto,
  LicenseStatusDto,
  OnlineRevocationCheckResultDto,
  RevocationImportResultDto,
} from '../types/licensing';

declare global {
  interface Window {
    __TAURI_INTERNALS__?: {
      invoke: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
    };
  }
}

export function isNativeTauriRuntime(): boolean {
  return typeof window !== 'undefined' && Boolean(window.__TAURI_INTERNALS__?.invoke);
}

export async function invokeDesktop<T>(
  command: string,
  args?: Record<string, unknown>
): Promise<{ ok: true; data: T } | { ok: false; reason: 'web_preview' | string }> {
  if (!isNativeTauriRuntime()) {
    return { ok: false, reason: 'web_preview' };
  }
  try {
    const data = await window.__TAURI_INTERNALS__!.invoke<T>(command, args);
    return { ok: true, data };
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : String(err) };
  }
}

export async function nativeWindowMinimize(): Promise<boolean> {
  const res = await invokeDesktop('window_minimize');
  return res.ok;
}

export async function nativeWindowToggleMaximize(): Promise<boolean> {
  const res = await invokeDesktop('window_toggle_maximize');
  return res.ok;
}

export async function nativeWindowClose(): Promise<boolean> {
  const res = await invokeDesktop('window_close');
  return res.ok;
}

export async function nativeAuditAppend(payload: {
  organization_id: string;
  branch_id: string;
  actor_user_id: string;
  action: string;
  resource_type: string;
  resource_id: string;
  summary: string;
}): Promise<void> {
  await invokeDesktop('audit_append', payload);
}

export interface NativeDbHealthReport {
  status: string;
  wal_mode: string;
  applied_migrations: number;
  pending_sync_count: number;
}

export interface NativeBackupSnapshot {
  file_name: string;
  size_bytes: number;
  sha256: string;
  created_at: string;
}

export async function nativeDbHealthCheck() {
  return invokeDesktop<NativeDbHealthReport>('db_health_check');
}

export async function nativeDbBackupSnapshot() {
  return invokeDesktop<NativeBackupSnapshot>('db_backup_snapshot');
}

export async function nativeListPrinters() {
  return invokeDesktop<string[]>('list_windows_printers');
}

export interface NativeAppInfo {
  version: string;
  os: string;
  arch: string;
}

export interface NativeUpdateCheckResult {
  available: boolean;
  version?: string;
  notes?: string;
  pub_date?: string;
}

export async function nativeGetAppInfo() {
  return invokeDesktop<NativeAppInfo>('get_app_info');
}

export async function nativeCheckAppUpdate() {
  return invokeDesktop<NativeUpdateCheckResult>('update_check');
}

export async function nativeInstallAppUpdate() {
  return invokeDesktop<boolean>('update_install_verified');
}

export async function nativeLicenseGetStatus() {
  return invokeDesktop<LicenseStatusDto>('license_get_status');
}

export async function nativeLicenseGetDeviceRequest() {
  return invokeDesktop<DeviceRequestDto>('license_get_device_request');
}

export async function nativeLicenseActivatePassword(installPassword: string) {
  return invokeDesktop<LicenseStatusDto>('license_activate_password', {
    installPassword,
  });
}

export async function nativeLicenseActivateKey(
  licenseKey: string,
  activationPassword?: string,
) {
  return invokeDesktop<LicenseStatusDto>('license_activate_key', {
    licenseKey,
    activationPassword: activationPassword?.trim() ? activationPassword.trim() : null,
  });
}

export async function nativeLicenseImportRevocationList(revocationToken: string) {
  return invokeDesktop<RevocationImportResultDto>('license_import_revocation_list', {
    revocationToken,
  });
}

export async function nativeLicenseCheckOnlineRevocation() {
  return invokeDesktop<OnlineRevocationCheckResultDto>('license_check_online_revocation');
}

export interface NativeAdminAccountStatusDto {
  initialized: boolean;
  adminId: string | null;
  username: string | null;
  displayName: string | null;
  orgId: string | null;
  isPrimary: boolean;
  isActive: boolean;
  mustChangePassword: boolean;
  initialSetupCompleted: boolean;
  setupCompletedAt: string | null;
}

export interface NativeAdminAuthResultDto {
  ok: boolean;
  locked: boolean;
  retryAfterSecs: number;
  account: NativeAdminAccountStatusDto | null;
  errorAr: string | null;
  errorEn: string | null;
}

export async function nativeAuthEnsureInitialAdmin(defaultOrgId?: string | null) {
  return invokeDesktop<NativeAdminAccountStatusDto>('auth_ensure_initial_admin', {
    defaultOrgId: defaultOrgId ?? null,
  });
}

export async function nativeAuthGetPrimaryStatus() {
  return invokeDesktop<NativeAdminAccountStatusDto>('auth_get_primary_status');
}

export async function nativeAuthLogin(username: string, password: string) {
  return invokeDesktop<NativeAdminAuthResultDto>('auth_login', {
    username,
    password,
  });
}

export async function nativeAuthCompleteInitialSetup(input: {
  adminId: string;
  currentPassword: string;
  newUsername: string;
  newDisplayName?: string;
  newPassword: string;
  confirmPassword: string;
}) {
  return invokeDesktop<NativeAdminAuthResultDto>('auth_complete_initial_setup', {
    adminId: input.adminId,
    currentPassword: input.currentPassword,
    newUsername: input.newUsername,
    newDisplayName: input.newDisplayName?.trim() ? input.newDisplayName.trim() : null,
    newPassword: input.newPassword,
    confirmPassword: input.confirmPassword,
  });
}

export async function nativeAuthUpdateAdminCredentials(input: {
  adminId: string;
  callerIsSystemAdmin: boolean;
  currentPassword: string;
  newUsername?: string;
  newDisplayName?: string;
  newPassword?: string;
}) {
  return invokeDesktop<NativeAdminAuthResultDto>('auth_update_admin_credentials', {
    adminId: input.adminId,
    callerIsSystemAdmin: input.callerIsSystemAdmin,
    currentPassword: input.currentPassword,
    newUsername: input.newUsername?.trim() ? input.newUsername.trim() : null,
    newDisplayName: input.newDisplayName?.trim() ? input.newDisplayName.trim() : null,
    newPassword: input.newPassword ? input.newPassword : null,
  });
}

export async function nativeAuthWipeAllData(input: {
  adminId: string;
  callerIsSystemAdmin: boolean;
  adminPassword: string;
}) {
  return invokeDesktop<NativeAdminAuthResultDto>('auth_wipe_all_data', {
    adminId: input.adminId,
    callerIsSystemAdmin: input.callerIsSystemAdmin,
    adminPassword: input.adminPassword,
  });
}

// Fast deterministic SHA-256-like fallback digest when crypto.subtle is unavailable;
// uses real Web Crypto SHA-256 whenever running in a secure context.
export async function computeAuditHash(input: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const enc = new TextEncoder().encode(input);
    const buf = await crypto.subtle.digest('SHA-256', enc);
    return Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193);
    h2 = Math.imul(h2 ^ (ch + i), 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export async function hashEmployeePin(pin: string, orgId: string, username: string): Promise<string> {
  return computeAuditHash(`ph_erp_pin_v1|${orgId}|${username.toLowerCase()}|${pin.trim()}`);
}

export function formatMoneyMinor(minor: number, currency = 'SDG'): string {
  const major = minor / 100;
  return `${major.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ${currency}`;
}

export function generateCsvDownload(filename: string, headers: string[], rows: (string | number)[][]): void {
  const escape = (val: string | number) => {
    const s = String(val ?? '');
    if (s.includes(',') || s.includes('"') || s.includes('\n')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
