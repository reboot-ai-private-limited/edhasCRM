import { describe, expect, it } from 'vitest';
import { planDcrApprovalSwitch } from './dcrApprovalSwitchMigration.js';

describe('planDcrApprovalSwitch', () => {
  it('carries "approval not required" over as DCR in the auto-approve list', () => {
    expect(planDcrApprovalSwitch('false', 'NONE')).toEqual({ change: true, value: 'DCR' });
    expect(planDcrApprovalSwitch('false', null)).toEqual({ change: true, value: 'DCR' });
  });

  it('keeps what the list already names', () => {
    expect(planDcrApprovalSwitch('false', 'DOCTOR_SERVICE')).toEqual({ change: true, value: 'DOCTOR_SERVICE,DCR' });
  });

  it('does nothing when daily reports need approval, or there was no switch', () => {
    expect(planDcrApprovalSwitch('true', 'NONE')).toMatchObject({ change: false });
    expect(planDcrApprovalSwitch(null, 'NONE')).toMatchObject({ change: false });
  });

  it('does nothing a second time', () => {
    expect(planDcrApprovalSwitch('false', 'DCR')).toMatchObject({ change: false });
    expect(planDcrApprovalSwitch('false', ' doctor_service , dcr ')).toMatchObject({ change: false });
  });
});
