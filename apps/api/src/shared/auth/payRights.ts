import { AppError } from '@/shared/errors/AppError.js';

export const PAY_RIGHTS_MESSAGE = 'Only an Admin can change the pay of an HR or Admin account.';

/**
 * Who may change what someone is paid (CTC, "on payroll", bank details, changes to a salary draft). Admin: anyone. HR: field employees and the
 * Accountant, never their own or another HR's, nor an Admin's. Nobody else changes pay.
 */
export function mayChangePay(actorRole: string, targetRole: string): boolean {
  return actorRole === 'ADMIN' || (actorRole === 'HR' && (targetRole === 'FIELD' || targetRole === 'ACCOUNTANT'));
}

export function assertMayChangePay(actorRole: string, targetRole: string): void {
  if (!mayChangePay(actorRole, targetRole)) throw AppError.forbidden(PAY_RIGHTS_MESSAGE);
}
