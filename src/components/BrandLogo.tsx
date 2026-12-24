import { useState } from 'react';
import { LogoPresetId, PharmacyBranding } from '../store/brandingStore';

interface BrandLogoProps {
  branding?: Pick<PharmacyBranding, 'logoDataUrl' | 'logoPreset'>;
  presetOverride?: LogoPresetId;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  inverted?: boolean;
  alt?: string;
}

const SIZE_MAP: Record<NonNullable<BrandLogoProps['size']>, { box: string; icon: number; radius: string }> = {
  xs: { box: 'w-5 h-5', icon: 12, radius: 'rounded-[5px]' },
  sm: { box: 'w-7 h-7', icon: 16, radius: 'rounded-md' },
  md: { box: 'w-10 h-10', icon: 22, radius: 'rounded-lg' },
  lg: { box: 'w-14 h-14', icon: 30, radius: 'rounded-xl' },
  xl: { box: 'w-16 h-16', icon: 34, radius: 'rounded-xl' },
};

function EmblemGlyph({ preset, size, colorClass }: { preset: LogoPresetId; size: number; colorClass: string }) {
  if (preset === 'capsule') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={colorClass}>
        <g transform="rotate(-45 12 12)">
          <rect x="7" y="3" width="10" height="18" rx="5" stroke="currentColor" strokeWidth="2.1" />
          <path d="M7 12H17" stroke="currentColor" strokeWidth="2.1" />
          <path d="M8.5 7.5C8.5 5.8 9.8 4.8 11.2 4.8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </g>
      </svg>
    );
  }
  if (preset === 'leaf') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={colorClass}>
        <path
          d="M19 5C11.5 5 6 9.2 6 16.5C6 17.8 6.2 19 6.5 19.5C7 19.8 8.2 20 9.5 20C16.8 20 20 13.8 19 5Z"
          stroke="currentColor"
          strokeWidth="2.1"
          strokeLinejoin="round"
        />
        <path d="M6 19L13.5 11.5" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
        <path d="M11 10.5V14.5M9 12.5H13" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    );
  }
  if (preset === 'shield') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={colorClass}>
        <path
          d="M12 3L5 6V11.8C5 16.2 7.9 20.1 12 21.5C16.1 20.1 19 16.2 19 11.8V6L12 3Z"
          stroke="currentColor"
          strokeWidth="2.1"
          strokeLinejoin="round"
        />
        <path d="M12 8.5V15.5M8.5 12H15.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" className={colorClass}>
      <path d="M12 5V19M5 12H19" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" />
    </svg>
  );
}

export function BrandLogo({
  branding,
  presetOverride,
  size = 'sm',
  inverted = false,
  alt = 'Pharmacy Logo',
}: BrandLogoProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const spec = SIZE_MAP[size];
  const preset = presetOverride ?? branding?.logoPreset ?? 'cross';
  const showImage = Boolean(!presetOverride && branding?.logoDataUrl && !imgFailed);

  if (showImage && branding?.logoDataUrl) {
    return (
      <div
        className={`${spec.box} ${spec.radius} shrink-0 overflow-hidden flex items-center justify-center ${
          inverted
            ? 'bg-white/95 border border-white/30'
            : 'bg-white border border-[var(--border-hairline)]'
        } p-0.5`}
      >
        <img
          src={branding.logoDataUrl}
          alt={alt}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-contain"
        />
      </div>
    );
  }

  return (
    <div
      className={`${spec.box} ${spec.radius} shrink-0 flex items-center justify-center ${
        inverted
          ? 'bg-white/15 border border-white/30 backdrop-blur-sm'
          : 'bg-[var(--accent)]'
      }`}
      aria-label={alt}
    >
      <EmblemGlyph
        preset={preset}
        size={spec.icon}
        colorClass={inverted ? 'text-white' : 'text-white dark:text-[#0B1117]'}
      />
    </div>
  );
}
