import { ReactNode } from 'react';
import { HelpCircle } from 'lucide-react';

interface FormFieldProps {
  id?: string;
  label: string;
  hint?: string;
  tooltip?: string;
  required?: boolean;
  error?: string | null;
  className?: string;
  children: ReactNode;
}

export function FormField({
  id,
  label,
  hint,
  tooltip,
  required = false,
  error,
  className = '',
  children,
}: FormFieldProps) {
  return (
    <div className={`space-y-1 ${className}`}>
      <div className="flex items-center gap-1.5">
        <label
          htmlFor={id}
          className="block text-[11px] font-semibold text-[var(--text-secondary)]"
        >
          {label}
          {required && <span className="text-[#DC2626] ms-0.5">*</span>}
        </label>
        {tooltip && (
          <span
            title={tooltip}
            aria-label={tooltip}
            className="inline-flex text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-help"
          >
            <HelpCircle className="w-3 h-3" />
          </span>
        )}
      </div>
      {children}
      {error ? (
        <p className="text-[10px] font-medium text-[#DC2626]" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="text-[10px] text-[var(--text-muted)] leading-snug">{hint}</p>
      ) : null}
    </div>
  );
}
