import type { ReactNode } from 'react';

/**
 * Label + control + hint/error. The control must carry the same `id` as `htmlFor`; the error is
 * announced (role="alert") and the control should set `aria-invalid` when `error` is present.
 */
export function FormField({
  label,
  htmlFor,
  hint,
  error,
  required,
  children,
}: {
  label: string;
  htmlFor: string;
  hint?: string;
  error?: string | undefined;
  /** `true` marks the field with a star, `false` says it is optional; left out, neither. */
  required?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="block text-sm font-medium text-text">
        {label}
        {required ? <span aria-hidden className="text-danger-fg"> *</span> : required === false ? <span className="font-normal text-text-subtle"> (optional)</span> : null}
      </label>
      {children}
      {error ? (
        <p role="alert" className="text-[13px] text-danger-fg">
          {error}
        </p>
      ) : hint ? (
        <p className="text-[13px] text-text-subtle">{hint}</p>
      ) : null}
    </div>
  );
}
