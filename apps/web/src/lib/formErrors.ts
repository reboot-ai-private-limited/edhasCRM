import { ApiError } from '@/lib/api/ApiError';

/** The server's refusal by field: a validation error's issues, or the one `field` a conflict names. Empty when it names none. */
export function serverFieldErrors(error: unknown): Record<string, string> {
  if (!(error instanceof ApiError)) return {};
  const data = error.data;
  if (Array.isArray(data)) return Object.fromEntries((data as Array<{ path?: Array<string | number>; message: string }>).filter((i) => i.path?.length).map((i) => [i.path!.join('.'), i.message]));
  const field = (data as { field?: unknown } | undefined)?.field;
  return typeof field === 'string' ? { [field]: error.message } : {};
}

/** After a refused save: bring the first highlighted field into view. */
export function focusFirstInvalid(): void {
  requestAnimationFrame(() => {
    const el = document.querySelector<HTMLElement>('[aria-invalid="true"]');
    el?.scrollIntoView({ block: 'center' });
    el?.focus();
  });
}
