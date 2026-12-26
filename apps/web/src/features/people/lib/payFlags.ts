import type { PayFlag, UserDetailDto } from '@edhas/contracts';

export const PAY_FLAG_LABEL: Record<PayFlag, string> = { NOT_ON_PAYROLL: 'Not on payroll', CTC_NOT_SET: 'CTC not set', BANK_MISSING: 'Bank missing' };
export const PAY_FLAG_TONE: Record<PayFlag, 'neutral' | 'warning'> = { NOT_ON_PAYROLL: 'neutral', CTC_NOT_SET: 'warning', BANK_MISSING: 'warning' };

/** The same rule the server applies: Admin changes anyone's pay; HR field staff and the Accountant only. */
export function mayChangePay(actorRole: string | undefined, targetRole: UserDetailDto['role']): boolean {
  return actorRole === 'ADMIN' || (actorRole === 'HR' && (targetRole === 'FIELD' || targetRole === 'ACCOUNTANT'));
}
