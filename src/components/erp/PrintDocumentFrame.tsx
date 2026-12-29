import React from 'react';
import { BrandLogo } from '../BrandLogo';
import {
  DEFAULT_BRANDING,
  PharmacyBranding,
  resolveDocumentIdentity,
  SYSTEM_BRAND,
} from '../../store/brandingStore';
import { DEVELOPER_NAME_AR, DEVELOPER_PHONE_LINE_AR } from '../../store/receiptDataBuilder';
import { Language, Organization } from '../../types/erp';

export interface PrintDocumentHeaderProps {
  branding?: PharmacyBranding;
  org?: Organization;
  language: Language;
  documentTitle: string;
  subtitle?: string;
  referenceNo?: string;
  periodLabel?: string;
  printDate?: string;
  printOnly?: boolean;
  fallback?: { pharmacyAddress?: string; pharmacyPhone?: string };
}

export interface PrintDocumentFooterProps {
  branding?: PharmacyBranding;
  language: Language;
  printOnly?: boolean;
}

export function PrintDocumentHeader({
  branding,
  org,
  language,
  documentTitle,
  subtitle,
  referenceNo,
  periodLabel,
  printDate,
  printOnly = false,
  fallback,
}: PrintDocumentHeaderProps) {
  const isAr = language === 'ar';
  const effectiveBranding = branding ?? DEFAULT_BRANDING;
  const identity = resolveDocumentIdentity(effectiveBranding, org, language, fallback);
  if (!identity.showHeader) return null;

  const issuedDate = printDate || new Date().toISOString().slice(0, 10);
  const phones = [identity.phone, identity.secondaryPhone].filter(Boolean);

  return (
    <div
      className={`print-doc-header ${printOnly ? 'print-only' : ''} border-b-2 border-[var(--text-primary)] pb-3 mb-4 text-[var(--text-primary)]`}
      dir={isAr ? 'rtl' : 'ltr'}
    >
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <BrandLogo
            branding={effectiveBranding}
            size="md"
            alt={identity.pharmacyName}
          />
          <div className="min-w-0 space-y-0.5">
            <div className="text-base font-bold leading-snug tracking-tight">
              {identity.pharmacyName}
            </div>
            {identity.address && (
              <div className="text-xs text-[var(--text-secondary)]">
                {identity.address}
              </div>
            )}
            {phones.length > 0 && (
              <div className="text-xs font-mono text-[var(--text-secondary)] tabular-nums" dir="ltr">
                {phones.join(' · ')}
              </div>
            )}
          </div>
        </div>

        <div className={`${isAr ? 'text-left' : 'text-right'} shrink-0 space-y-0.5`}>
          <div className="text-sm font-bold text-[var(--text-primary)]">
            {documentTitle}
          </div>
          {subtitle && (
            <div className="text-xs text-[var(--text-secondary)]">
              {subtitle}
            </div>
          )}
          <div className="text-[11px] font-mono text-[var(--text-muted)] tabular-nums space-y-0.5" dir="ltr">
            <div>
              {isAr ? 'التاريخ' : 'Date'}: {issuedDate}
            </div>
            {referenceNo && (
              <div>
                {isAr ? 'المرجع' : 'Ref'}: {referenceNo}
              </div>
            )}
            {periodLabel && (
              <div>
                {isAr ? 'الفترة' : 'Period'}: {periodLabel}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function PrintDocumentFooter({
  branding,
  language,
  printOnly = false,
}: PrintDocumentFooterProps) {
  const isAr = language === 'ar';
  const effectiveBranding = branding ?? DEFAULT_BRANDING;
  if (effectiveBranding.showDocFooter === false) return null;

  return (
    <div
      className={`print-doc-footer ${printOnly ? 'print-only' : ''} border-t border-[var(--border-hairline)] pt-2.5 mt-4 flex flex-wrap items-center justify-between gap-2 text-[10px] text-[var(--text-muted)]`}
      dir={isAr ? 'rtl' : 'ltr'}
    >
      <div className="font-mono font-semibold text-[var(--text-secondary)]" dir="ltr">
        {SYSTEM_BRAND.name}
      </div>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5" dir="rtl">
        <span className="font-medium">{DEVELOPER_NAME_AR}</span>
        <span>·</span>
        <span className="font-mono tabular-nums">{DEVELOPER_PHONE_LINE_AR}</span>
      </div>
    </div>
  );
}
