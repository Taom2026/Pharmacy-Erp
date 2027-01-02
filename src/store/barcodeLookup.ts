import { Product } from '../types/erp';
import { BarcodeScannerConfig } from '../types/hardware';

export interface BarcodeLookupResult {
  status: 'found' | 'not_found' | 'duplicate' | 'invalid';
  barcode: string;
  product?: Product;
  matches?: Product[];
  matchedBy?: 'barcode' | 'alt_barcode' | 'package_unit' | 'internal_code' | 'sku';
  matchedUnit?: {
    id?: string;
    name: string;
    nameAr?: string;
    multiplier: number;
    purchasePriceMinor?: number;
    salePriceMinor: number;
    isSellable?: boolean;
    isPurchasable?: boolean;
  };
}

/** Validate raw scanned barcode content (strip prefix/suffix whitespace, reject control chars). */
export function normalizeBarcode(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // Reject non-printable ASCII control characters
  for (let i = 0; i < trimmed.length; i++) {
    const code = trimmed.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return null;
  }
  return trimmed;
}

/**
 * Reuses the existing product database (`Product[]`) — zero duplicate lookup stores.
 * Checks: main barcode, alternative barcodes, package unit barcodes, internal code, and SKU.
 */
export function lookupProductByBarcode(
  products: Product[],
  rawBarcode: string,
): BarcodeLookupResult {
  const normalized = normalizeBarcode(rawBarcode);
  if (!normalized) {
    return { status: 'invalid', barcode: String(rawBarcode ?? '') };
  }
  const needle = normalized.toLowerCase();

  const matches: {
    product: Product;
    matchedBy: BarcodeLookupResult['matchedBy'];
    matchedUnit?: BarcodeLookupResult['matchedUnit'];
  }[] = [];

  for (const p of products) {
    if (p.barcode && p.barcode.trim().toLowerCase() === needle) {
      matches.push({ product: p, matchedBy: 'barcode' });
      continue;
    }
    if (Array.isArray(p.altBarcodes) && p.altBarcodes.some((b) => b.trim().toLowerCase() === needle)) {
      matches.push({ product: p, matchedBy: 'alt_barcode' });
      continue;
    }
    if (Array.isArray(p.packageUnits)) {
      const unitMatch = p.packageUnits.find((u) => u.barcode && u.barcode.trim().toLowerCase() === needle);
      if (unitMatch) {
        matches.push({
          product: p,
          matchedBy: 'package_unit',
          matchedUnit: {
            id: unitMatch.id,
            name: unitMatch.name,
            nameAr: unitMatch.nameAr,
            multiplier: unitMatch.multiplier,
            purchasePriceMinor: unitMatch.purchasePriceMinor,
            salePriceMinor: unitMatch.salePriceMinor,
            isSellable: unitMatch.isSellable,
            isPurchasable: unitMatch.isPurchasable,
          },
        });
        continue;
      }
    }
    if (p.internalCode && p.internalCode.trim().toLowerCase() === needle) {
      matches.push({ product: p, matchedBy: 'internal_code' });
      continue;
    }
    if (p.sku && p.sku.trim().toLowerCase() === needle) {
      matches.push({ product: p, matchedBy: 'sku' });
    }
  }

  if (matches.length === 0) {
    return { status: 'not_found', barcode: normalized };
  }
  if (matches.length > 1) {
    return {
      status: 'duplicate',
      barcode: normalized,
      product: matches[0].product,
      matches: matches.map((m) => m.product),
      matchedBy: matches[0].matchedBy,
      matchedUnit: matches[0].matchedUnit,
    };
  }
  return {
    status: 'found',
    barcode: normalized,
    product: matches[0].product,
    matchedBy: matches[0].matchedBy,
    matchedUnit: matches[0].matchedUnit,
  };
}

export type ScanDetectionOutcome =
  | {
      kind: 'scan';
      barcode: string;
      durationMs: number;
      avgInterCharMs: number;
      detectionMethod: 'hid_timing_burst' | 'prefix_suffix_match';
    }
  | {
      kind: 'rejected';
      reason:
        | 'manual_typing'
        | 'invalid_length'
        | 'duplicate_suppressed'
        | 'missing_prefix'
        | 'timeout_reset';
      rawBuffer: string;
      durationMs: number;
      avgInterCharMs: number;
    }
  | { kind: 'buffering' };

/**
 * Pure, unit-testable USB HID Keyboard Wedge burst detector.
 * Distinguishes rapid laser/CCD barcode scanner input from manual human keyboard typing
 * using inter-character timing, total burst duration, timeout resets, prefix/suffix,
 * min/max length, and duplicate burst suppression.
 *
 * NOTE: Timing-based detection cannot prove physical USB device identity with certainty.
 */
export class ScannerKeystrokeDetector {
  private buffer = '';
  private startTs = 0;
  private lastTs = 0;
  private intervals: number[] = [];
  private lastAcceptedBarcode = '';
  private lastAcceptedTs = 0;

  reset(): void {
    this.buffer = '';
    this.startTs = 0;
    this.lastTs = 0;
    this.intervals = [];
  }

  feedKey(
    key: string,
    nowMs: number,
    config: BarcodeScannerConfig,
  ): ScanDetectionOutcome {
    const suffixKey =
      config.suffix === 'Tab'
        ? 'Tab'
        : config.suffix === 'Custom' && config.customSuffix
          ? config.customSuffix
          : 'Enter';

    // Reset stale buffer after inactivity timeout
    if (this.buffer.length > 0 && nowMs - this.lastTs > config.inputTimeoutMs) {
      const stale = this.buffer;
      const dur = this.lastTs - this.startTs;
      this.reset();
      if (key === suffixKey) {
        return {
          kind: 'rejected',
          reason: 'timeout_reset',
          rawBuffer: stale,
          durationMs: dur,
          avgInterCharMs: dur,
        };
      }
    }

    if (key === suffixKey) {
      if (this.buffer.length === 0) return { kind: 'buffering' };
      const raw = this.buffer;
      const durationMs = Math.max(0, nowMs - this.startTs);
      const avgInterCharMs =
        this.intervals.length > 0
          ? this.intervals.reduce((a, b) => a + b, 0) / this.intervals.length
          : 0;
      const maxGap = this.intervals.length > 0 ? Math.max(...this.intervals) : 0;
      this.reset();

      let cleaned = raw.trim();
      let matchedPrefix = false;
      if (config.prefix) {
        if (!cleaned.startsWith(config.prefix)) {
          return {
            kind: 'rejected',
            reason: 'missing_prefix',
            rawBuffer: raw,
            durationMs,
            avgInterCharMs,
          };
        }
        cleaned = cleaned.slice(config.prefix.length).trim();
        matchedPrefix = true;
      }

      if (cleaned.length < config.minLength || cleaned.length > config.maxLength) {
        return {
          kind: 'rejected',
          reason: 'invalid_length',
          rawBuffer: cleaned,
          durationMs,
          avgInterCharMs,
        };
      }

      // Check rapid burst signature (unless an explicit scanner prefix matched tightly)
      const isRapidBurst =
        durationMs <= config.maxTotalDurationMs &&
        avgInterCharMs <= config.maxInterCharMs &&
        maxGap <= config.maxInterCharMs * 2.2;

      if (!isRapidBurst && !matchedPrefix) {
        return {
          kind: 'rejected',
          reason: 'manual_typing',
          rawBuffer: cleaned,
          durationMs,
          avgInterCharMs,
        };
      }

      if (
        config.preventDuplicateMs > 0 &&
        cleaned === this.lastAcceptedBarcode &&
        nowMs - this.lastAcceptedTs < config.preventDuplicateMs
      ) {
        return {
          kind: 'rejected',
          reason: 'duplicate_suppressed',
          rawBuffer: cleaned,
          durationMs,
          avgInterCharMs,
        };
      }

      this.lastAcceptedBarcode = cleaned;
      this.lastAcceptedTs = nowMs;
      return {
        kind: 'scan',
        barcode: cleaned,
        durationMs: Math.round(durationMs),
        avgInterCharMs: Math.round(avgInterCharMs),
        detectionMethod: matchedPrefix ? 'prefix_suffix_match' : 'hid_timing_burst',
      };
    }

    // Only buffer single printable characters
    if (key.length !== 1) {
      return { kind: 'buffering' };
    }

    if (this.buffer.length === 0) {
      this.startTs = nowMs;
      this.lastTs = nowMs;
      this.buffer = key;
      this.intervals = [];
    } else {
      this.intervals.push(Math.max(0, nowMs - this.lastTs));
      this.lastTs = nowMs;
      if (this.buffer.length < config.maxLength + 16) {
        this.buffer += key;
      }
    }

    return { kind: 'buffering' };
  }
}

/** Play a subtle non-blocking Web Audio confirmation or alert tone. */
export function playScannerBeep(kind: 'ok' | 'error', enabled: boolean): void {
  if (!enabled || typeof window === 'undefined') return;
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = kind === 'ok' ? 'sine' : 'square';
    osc.frequency.setValueAtTime(kind === 'ok' ? 1046 : 320, ctx.currentTime);
    gain.gain.setValueAtTime(kind === 'ok' ? 0.08 : 0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + (kind === 'ok' ? 0.09 : 0.22));
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + (kind === 'ok' ? 0.1 : 0.24));
    osc.onended = () => {
      void ctx.close().catch(() => {});
    };
  } catch {
    // Ignore audio context restrictions gracefully
  }
}
